// Native checks against the real packaged WebView2 app, built with the isolated
// `e2e` feature (own data dir, fixture gists, in-memory tokens, offline GitHub,
// no registry/credential writes). Run: pnpm test:native
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const EXE = process.env.GISTDOCK_E2E_EXE ?? join(import.meta.dirname, "../../src-tauri/target/debug/gistdock.exe");
const PORT = 9339;
const TRICKY = "def f():\r\n\tif x:  \r\n\t\treturn \"ünïcødé ✓ \\n\"\r\n\r\n";
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

let dataDir = "";
let proc: ChildProcess | null = null;
let browser: Browser | null = null;

async function launch(): Promise<Page> {
  proc = spawn(EXE, [], {
    env: {
      ...process.env,
      GISTDOCK_DATA_DIR: dataDir,
      GISTDOCK_E2E_GISTS: "40",
      // Own WebView2 profile: otherwise a running installed GistDock (same app
      // identifier, same profile folder) owns the browser process, the
      // debugging port is ignored and the test cannot attach.
      WEBVIEW2_USER_DATA_FOLDER: join(dataDir, "webview2"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
    },
    stdio: "ignore",
  });
  for (let i = 0; i < 60; i++) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  if (!browser) throw new Error("could not attach to WebView2");
  let page: Page | undefined;
  for (let i = 0; i < 40 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("tauri.localhost"));
    if (!page) await new Promise((r) => setTimeout(r, 250));
  }
  if (!page) throw new Error("main window not found");
  await expect(page.getByRole("tablist", { name: "Open tabs" })).toBeVisible({ timeout: 20_000 });
  return page;
}

async function kill() {
  await browser?.close().catch(() => {});
  browser = null;
  if (proc?.pid) {
    try {
      execFileSync("taskkill", ["/F", "/T", "/PID", String(proc.pid)], { stdio: "ignore" });
    } catch {
      /* already gone */
    }
  }
  proc = null;
  await new Promise((r) => setTimeout(r, 1500));
}

/** Reads the Windows clipboard as raw UTF-8 bytes (no console re-encoding). */
function clipboardBytes(): Buffer {
  const out = join(dataDir, "clip.bin");
  execFileSync("powershell.exe", [
    "-NoProfile",
    "-STA",
    "-Command",
    `[IO.File]::WriteAllText('${out}', (Get-Clipboard -Raw), (New-Object System.Text.UTF8Encoding($false)))`,
  ]);
  return readFileSync(out);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  if (!existsSync(EXE)) throw new Error(`Build the e2e exe first: ${EXE}`);
  dataDir = mkdtempSync(join(tmpdir(), "gistdock-native-"));
});

test.afterAll(async () => {
  await kill();
  rmSync(dataDir, { recursive: true, force: true });
});

test("launches, migrates a fresh DB to v2 and shows fixture gists", async () => {
  const page = await launch();
  await expect(page.locator("[role=option][data-gist-id]").first()).toBeVisible();
  const info = await page.evaluate(() => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string) => Promise<{ schemaVersion: number; e2e: boolean }> } }).__TAURI_INTERNALS__.invoke("app_info"));
  expect(info.schemaVersion).toBe(2);
  expect(info.e2e).toBe(true);
});

/** v1.3: the Library tab is pinned first; its search filters in place. */
async function librarySearch(page: Page, q: string) {
  const lib = page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { name: /^Library/ });
  if ((await lib.getAttribute("aria-selected")) !== "true") await lib.click();
  await page.getByLabel("Search the library").fill(q);
}

test("one-click copy puts byte-exact content on the Windows clipboard", async () => {
  const page = (browser!.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("tauri.localhost")))!;
  await librarySearch(page, "Tricky bytes");
  await page.locator('[role=option][data-gist-id="e2e00000"] [data-row-copy]').click();
  await page.waitForTimeout(400);
  const bytes = clipboardBytes();
  expect(sha(bytes)).toBe(sha(Buffer.from(TRICKY, "utf8")));
  // Header copy in a tab + Ctrl+Shift+C give the same bytes.
  await page.locator('[role=option][data-gist-id="e2e00000"]').click({ modifiers: ["Alt"] });
  await page.keyboard.press("Control+Shift+C");
  await page.waitForTimeout(400);
  expect(sha(clipboardBytes())).toBe(sha(Buffer.from(TRICKY, "utf8")));
  await librarySearch(page, "");
});

test("unsaved draft survives a forced kill (crash) and is recovered", async () => {
  let page = (browser!.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("tauri.localhost")))!;
  await librarySearch(page, "Fixture gist 5 ");
  await page.locator('[role=option][data-gist-id="e2e00005"]').click({ modifiers: ["Alt"] });
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("textbox", { name: "Description" })).toBeVisible();
  await page.locator('[data-editing="true"] .cm-content').click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n// survives a crash ✓");
  await expect(page.getByText(/draft saved locally \d/)).toBeVisible({ timeout: 6000 });
  await kill(); // taskkill /F: no shutdown hooks run
  page = await launch();
  await expect(page.getByText(/Recovered 1 unsaved draft/)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".cm-content")).toContainText("// survives a crash ✓");
  // The copy-draft action copies exactly what was typed.
  await page.getByRole("button", { name: "Copy draft" }).click();
  await page.waitForTimeout(400);
  expect(clipboardBytes().toString("utf8")).toContain("// survives a crash ✓");
});

test("tabs and pins are restored after a restart", async () => {
  let page = (browser!.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("tauri.localhost")))!;
  await librarySearch(page, "Fixture gist 7 ");
  await page.locator('[role=option][data-gist-id="e2e00007"]').click({ modifiers: ["Alt"] });
  await page.getByRole("tablist", { name: "Open tabs" }).locator('[role=tab][aria-selected="true"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "Pin tab" }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  // design B: a pinned gist shows its title (up to 150 px) right after the Library
  await expect(page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab").nth(1)).toHaveClass(/max-w-\[150px\]/);
  const before = await page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab").count();
  await page.waitForTimeout(1500); // debounced workspace save
  await kill();
  page = await launch();
  const tabs = page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab");
  await expect(tabs).toHaveCount(before);
  await expect(tabs.first()).toHaveAccessibleName(/^Library/); // the Library is always first
  await expect(tabs.nth(1)).toHaveClass(/max-w-\[150px\]/); // pinned (title, pin dot), right after it
  await expect(tabs.nth(1)).toContainText("Fixture gist 7");
  await expect(tabs.nth(1)).toHaveAccessibleName(/Fixture gist 7/);
});

test("closing the window keeps the app in the tray (close-to-tray)", async () => {
  const pid = proc!.pid!;
  execFileSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Process -Id ${pid}).CloseMainWindow() | Out-Null`]);
  await new Promise((r) => setTimeout(r, 1500));
  const alive = execFileSync("powershell.exe", ["-NoProfile", "-Command", `[bool](Get-Process -Id ${pid} -ErrorAction SilentlyContinue)`]).toString().trim();
  expect(alive).toBe("True");
});
