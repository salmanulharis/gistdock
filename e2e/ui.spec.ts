import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

type Copy = { id: string | null; mode: string; filename: string | null; text: string };

async function fresh(page: Page, query = "") {
  await page.goto(`/${query}`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`/${query}`);
  await expect(page.getByRole("tablist", { name: "Open tabs" })).toBeVisible();
}
const copies = (page: Page) => page.evaluate(() => (window as unknown as { __copies: Copy[] }).__copies);
const calls = (page: Page) => page.evaluate(() => (window as unknown as { __calls: string[] }).__calls);
const tabs = (page: Page) => page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab");
const activeTab = (page: Page) => page.getByRole("tablist", { name: "Open tabs" }).locator('[role=tab][aria-selected="true"]');
const libraryTab = (page: Page) => page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { name: /^Library/ });
/** A row in the Library list (or card). */
const row = (page: Page, id: string) => page.locator(`[data-library-list] [data-gist-id="${id}"]`);
/** A row in the quick library (Ctrl+B) or the docked list. */
const qrow = (page: Page, id: string) => page.locator(`nav[aria-label="Gist explorer"] [data-gist-id="${id}"]`);
/** Shows the Library tab (the pinned first tab), then returns the row. */
async function lib(page: Page, id?: string) {
  if ((await libraryTab(page).getAttribute("aria-selected")) !== "true") await libraryTab(page).click();
  await expect(page.getByRole("navigation", { name: "Library sections" })).toBeVisible();
  return id ? row(page, id) : undefined!;
}
/** Opens a gist from the Library in a permanent tab (Alt+click; a plain click opens a preview tab). */
async function openKeep(page: Page, id: string) {
  await (await lib(page, id)).click({ modifiers: ["Alt"] });
  await expect(page.getByRole("navigation", { name: "Library sections" })).toHaveCount(0);
}
const axeSerious = async (page: Page, label: string, contrast = false) => {
  const b = new AxeBuilder({ page });
  const r = await (contrast ? b : b.disableRules(["color-contrast"])).analyze();
  return r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(" | ")}`);
};

test.describe("tabs", () => {
  test("preview tab is reused, distinguishable, and promoted by double-clicking the tab", async ({ page }) => {
    await fresh(page);
    await (await lib(page, "g00001")).click();
    await expect(activeTab(page)).toContainText("Fixture gist 1");
    await expect(activeTab(page).locator("span.italic")).toHaveCount(1);
    await expect(activeTab(page)).toHaveAccessibleName(/preview/);
    const before = await tabs(page).count();
    await (await lib(page, "g00002")).click();
    await expect(tabs(page)).toHaveCount(before); // replaced, not added
    await expect(activeTab(page)).toContainText("Fixture gist 2");
    await activeTab(page).dblclick();
    await expect(activeTab(page).locator("span.italic")).toHaveCount(0);
    await (await lib(page, "g00003")).click();
    await expect(tabs(page)).toHaveCount(before + 1);
  });

  test("Ctrl+click and middle-click open background tabs; no duplicates", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    // From the quick library over the reader: background opens keep the reader.
    await page.keyboard.press("Control+b");
    await qrow(page, "g00004").click({ modifiers: ["Control"] });
    await qrow(page, "g00005").click({ button: "middle" });
    await expect(activeTab(page)).toContainText("Fixture gist 1");
    await expect(tabs(page)).toHaveCount(4); // Library + 3
    // ...and from the Library itself, which also stays in front.
    await (await lib(page, "g00006")).click({ modifiers: ["Control"] });
    await expect(activeTab(page)).toHaveAccessibleName(/^Library/);
    await expect(tabs(page)).toHaveCount(5);
    await openKeep(page, "g00004");
    await expect(tabs(page)).toHaveCount(5);
    await expect(activeTab(page)).toContainText("Fixture gist 4");
  });

  test("close, reopen, cycle, jump, pin and move with the keyboard; the Library stays first", async ({ page }) => {
    await fresh(page);
    for (const id of ["g00001", "g00002", "g00003"]) await openKeep(page, id);
    await expect(tabs(page)).toHaveCount(4);
    await activeTab(page).click();
    await page.keyboard.press("Control+w");
    await expect(tabs(page)).toHaveCount(3);
    await page.keyboard.press("Control+Shift+T");
    await expect(tabs(page)).toHaveCount(4);
    await expect(activeTab(page)).toContainText("Fixture gist 3");
    await page.keyboard.press("Control+1");
    await expect(activeTab(page)).toHaveAccessibleName(/^Library/);
    // The Library can't be closed.
    await page.keyboard.press("Control+w");
    await expect(tabs(page)).toHaveCount(4);
    await expect(tabs(page).first()).toHaveAccessibleName(/^Library/);
    await page.keyboard.press("Control+Tab");
    await expect(activeTab(page)).toContainText("Fixture gist 1");
    await page.keyboard.press("Control+9");
    await expect(activeTab(page)).toContainText("Fixture gist 3");
    // pin via context menu → moves to the pinned group (after the Library, icon-only)
    await activeTab(page).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Pin tab" }).click();
    await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(tabs(page).nth(1).locator("span.truncate")).toHaveCount(0);
    await expect(tabs(page).first()).toHaveAccessibleName(/^Library/);
    // a pinned tab (and the Library) survive "close other tabs"
    await tabs(page).nth(2).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Close other tabs" }).click();
    await expect(tabs(page)).toHaveCount(3);
    // the Library's own menu has no Close
    await libraryTab(page).click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: /^Close$/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  test("tabs, active file and pins are restored after restart", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00004"); // two files
    await page.getByRole("tablist", { name: "Files" }).getByRole("tab", { name: /helper4/ }).click();
    await page.keyboard.press("Control+b");
    await qrow(page, "g00007").click({ modifiers: ["Control"] });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1200); // debounced workspace save
    await page.reload();
    await expect(tabs(page)).toHaveCount(3);
    await expect(tabs(page).first()).toHaveAccessibleName(/^Library/);
    await expect(activeTab(page)).toContainText("Fixture gist 4");
    await expect(page.getByRole("tablist", { name: "Files" }).getByRole("tab", { selected: true })).toContainText("helper4");
  });

  test("tab switcher and palette tab search", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00011");
    await openKeep(page, "g00012");
    await page.keyboard.press("Control+Shift+A");
    await page.getByPlaceholder("Search open tabs…").fill("gist 11");
    await page.keyboard.press("Enter");
    await expect(activeTab(page)).toContainText("Fixture gist 11");
    await page.keyboard.press("Control+k");
    await page.keyboard.type("@12");
    await expect(page.getByRole("option", { name: /Fixture gist 12/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(activeTab(page)).toContainText("Fixture gist 12");
  });

  test("back/forward navigation follows visited tabs (including the Library)", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    await openKeep(page, "g00002");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(activeTab(page)).toHaveAccessibleName(/^Library/);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(activeTab(page)).toContainText("Fixture gist 1");
    await page.getByRole("button", { name: "Forward" }).click();
    await page.getByRole("button", { name: "Forward" }).click();
    await expect(activeTab(page)).toContainText("Fixture gist 2");
  });
});

test.describe("copy", () => {
  test("every surface copies through the backend with the right mode", async ({ page }) => {
    await fresh(page);
    // Library row one-click copy (single file → auto)
    await row(page, "g00001").locator("[data-row-copy]").click();
    // Library search: Ctrl+Enter copies the selected result
    await page.getByLabel("Search the library").fill("snippet2.");
    await page.getByLabel("Search the library").press("Control+Enter");
    await page.getByLabel("Search the library").fill("");
    // gist tab header + file toolbar
    await openKeep(page, "g00004");
    await page.getByText("Copy file", { exact: true }).click();
    await page.keyboard.press("Control+Shift+C");
    // palette Ctrl+Enter
    await page.keyboard.press("Control+k");
    await page.keyboard.type("Fixture gist 3");
    await page.keyboard.press("Control+Enter");
    // quick library row copy
    await page.keyboard.press("Control+b");
    await qrow(page, "g00005").hover();
    await qrow(page, "g00005").locator("[data-row-copy]").click();
    await expect.poll(async () => (await copies(page)).length).toBeGreaterThanOrEqual(6);
    const c = await copies(page);
    expect(c[0]).toMatchObject({ id: "g00001", mode: "auto" });
    expect(c[1]).toMatchObject({ id: "g00002", mode: "auto" });
    expect(c.some((x) => x.id === "g00004" && x.mode === "file" && x.filename === "snippet4.md")).toBe(true);
    expect(c.some((x) => x.id === "g00004" && x.mode === "auto" && x.filename === null)).toBe(true);
    expect(c.some((x) => x.id === "g00003" && x.mode === "auto")).toBe(true);
    expect(c.at(-1)).toMatchObject({ id: "g00005", mode: "auto" });
  });

  test("byte-exact content reaches the copy call (CRLF, tabs, Unicode)", async ({ page }) => {
    await fresh(page);
    await row(page, "g00000").locator("[data-row-copy]").click();
    const [c] = await copies(page);
    expect(c.text).toBe("def f():\r\n\tif x:  \r\n\t\treturn \"ünïcødé ✓ \\n\"\r\n\r\n");
  });

  test("the hovered row shows a filled Copy button, then Copied", async ({ page }) => {
    await fresh(page);
    const btn = row(page, "g00002").locator("[data-row-copy]");
    await row(page, "g00002").hover();
    await expect(btn).toContainText("Copy");
    await btn.click();
    await expect(btn).toContainText("Copied");
  });
});

test.describe("drafts", () => {
  async function startEdit(page: Page, id: string) {
    await openKeep(page, id);
    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("button", { name: "Save to GitHub" })).toBeVisible();
  }

  test("saved-locally indicator appears only after a confirmed write", async ({ page }) => {
    await fresh(page);
    await startEdit(page, "g00001");
    await page.evaluate(() => ((window as unknown as { __failDraftSaves: boolean }).__failDraftSaves = true));
    await page.locator(".cm-content").click();
    await page.keyboard.type("// edit A");
    await expect(page.getByText(/Not saved locally: disk full/)).toBeVisible({ timeout: 4000 });
    await expect(page.getByText(/draft saved locally/)).toHaveCount(0);
    await page.evaluate(() => ((window as unknown as { __failDraftSaves: boolean }).__failDraftSaves = false));
    await expect(page.getByText(/draft saved locally \d/)).toBeVisible({ timeout: 8000 });
  });

  test("drafts survive a restart and are clearly recovered", async ({ page }) => {
    await fresh(page);
    await startEdit(page, "g00002");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("\n// recovered line");
    await expect(page.getByText(/draft saved locally \d/)).toBeVisible({ timeout: 4000 });
    await page.reload(); // simulated crash/restart
    await expect(page.getByText(/Recovered 1 unsaved draft/)).toBeVisible();
    await expect(page.locator(".cm-content")).toContainText("// recovered line");
    await expect(activeTab(page)).toHaveAccessibleName(/unsaved changes/);
  });

  test("switching previews never discards a tab with edits", async ({ page }) => {
    await fresh(page);
    await (await lib(page, "g00001")).click(); // preview
    await page.getByRole("button", { name: "Edit" }).click();
    await page.locator(".cm-content").click();
    await page.keyboard.type("x");
    await (await lib(page, "g00002")).click(); // would normally replace the preview
    await expect(tabs(page).filter({ hasText: "Fixture gist 1" })).toHaveCount(1);
    await expect(tabs(page).filter({ hasText: "Fixture gist 2" })).toHaveCount(1);
  });

  test("closing a dirty tab asks; keep-draft keeps it recoverable from the Library; discard needs confirmation", async ({ page }) => {
    await fresh(page);
    await startEdit(page, "g00003");
    await page.locator(".cm-content").click();
    await page.keyboard.type("y");
    await expect(page.getByText(/draft saved locally \d/)).toBeVisible({ timeout: 4000 });
    await page.keyboard.press("Control+w");
    await expect(page.getByRole("alertdialog")).toContainText("Save changes before closing?");
    await page.getByRole("button", { name: "Keep draft and close" }).click();
    await expect(tabs(page).filter({ hasText: "Fixture gist 3" })).toHaveCount(0);
    await lib(page);
    await page.getByRole("button", { name: /Unsaved drafts\s*1/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Fixture gist 3/ }).click();
    await expect(activeTab(page)).toContainText("Fixture gist 3");
    await page.getByRole("button", { name: "Discard…" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("Discard your changes?");
    await page.getByRole("button", { name: "Discard changes" }).click();
    await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
  });

  test("copy saved vs copy draft are distinct and exact", async ({ page }) => {
    await fresh(page);
    await startEdit(page, "g00006");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("// draft-only");
    await page.getByRole("button", { name: "Copy draft" }).click();
    await page.getByText("Copy saved", { exact: true }).last().click();
    const c = await copies(page);
    const draft = c.find((x) => x.mode === "text")!;
    expect(draft.text).toContain("// draft-only");
    expect(draft.id).toBeNull(); // draft copies don't count as gist copies
    const saved = c.find((x) => x.mode === "file")!;
    expect(saved.text).not.toContain("// draft-only");
  });

  test("conflict on save offers the three choices and applying works", async ({ page }) => {
    await fresh(page);
    await startEdit(page, "g00008");
    await page.locator(".cm-content").click();
    await page.keyboard.type("z");
    await page.evaluate(() => ((window as unknown as { __conflictNext: boolean }).__conflictNext = true));
    await page.getByRole("button", { name: "Save to GitHub" }).click();
    await expect(page.getByText("This gist changed on GitHub")).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep editing" })).toBeVisible();
    await page.getByRole("button", { name: /Apply my changes/ }).click();
    await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("gistdock.e2e.drafts") ?? "[]").length)).toBe(0);
  });

  test("new gist defaults to Secret", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+n");
    await expect(page.getByRole("radio", { name: "Secret" })).toHaveAttribute("aria-checked", "true");
    await page.locator(".cm-content").click();
    await page.keyboard.type("echo hi");
    await page.getByRole("button", { name: "Create secret gist" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __created?: { public: boolean } }).__created?.public)).toBe(false);
  });
});

test.describe("search", () => {
  test("full search highlights matches, filters, jumps to the line, and keeps state", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+Shift+F");
    await page.getByLabel("Search all gists").fill("wp_postmeta");
    await expect(page.locator("#search-results mark").first()).toHaveText(/wp_postmeta/i);
    await expect(page.getByText(/Contents indexed for 13 of 16 gists/)).toBeVisible();
    // whole-word + case toggles
    await page.getByRole("button", { name: "Match case" }).click();
    await expect(page.getByRole("button", { name: "Match case" })).toHaveAttribute("aria-pressed", "true");
    // jump: first hit row
    const hit = page.locator("#search-results [role=option].font-mono").first();
    const label = await hit.getAttribute("title");
    await hit.click();
    const [file, line] = label!.split(":");
    await expect(page.getByLabel("Editor status")).toContainText(`Ln ${line}`);
    if (await page.getByRole("tablist", { name: "Files" }).count()) await expect(page.getByRole("tablist", { name: "Files" }).getByRole("tab", { selected: true })).toContainText(file);
    // back to search: query and toggles preserved
    await page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { name: /Search: wp_postmeta/ }).click();
    await expect(page.getByLabel("Search all gists")).toHaveValue("wp_postmeta");
    await expect(page.getByRole("button", { name: "Match case" })).toHaveAttribute("aria-pressed", "true");
  });

  test("several Search tabs keep independent queries, options and results", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+Shift+F");
    await page.getByLabel("Search all gists").fill("wp_postmeta");
    await page.getByRole("button", { name: "Whole word" }).click();
    await page.getByRole("button", { name: "New search tab" }).click();
    await expect(page.getByLabel("Search all gists")).toHaveValue("");
    await page.getByLabel("Search all gists").fill("needle_4");
    await expect(tabs(page).filter({ hasText: /^Search:/ })).toHaveCount(2);
    await tabs(page).filter({ hasText: "Search: wp_postmeta" }).click();
    await expect(page.getByLabel("Search all gists")).toHaveValue("wp_postmeta");
    await expect(page.getByRole("button", { name: "Whole word" })).toHaveAttribute("aria-pressed", "true");
    await tabs(page).filter({ hasText: "Search: needle_4" }).click();
    await expect(page.getByLabel("Search all gists")).toHaveValue("needle_4");
    await expect(page.getByRole("button", { name: "Whole word" })).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#search-results [role=option][data-gist-id]")).toHaveCount(1);
    // both survive a restart
    await page.waitForTimeout(1200);
    await page.reload();
    await expect(tabs(page).filter({ hasText: /^Search:/ })).toHaveCount(2);
  });

  test("Alt+Left right after jumping to a match returns to the results (focus in the viewer)", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+Shift+F");
    await page.getByLabel("Search all gists").fill("wp_postmeta");
    const hit = page.locator("#search-results [role=option].font-mono").first();
    const line = (await hit.getAttribute("title"))!.split(":")[1];
    await hit.click();
    await expect(page.getByLabel("Editor status")).toContainText(`Ln ${line}`);
    await page.locator("#tab-panel .cm-content").first().focus();
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(activeTab(page)).toHaveAccessibleName(/Search: wp_postmeta/);
    await page.keyboard.press("Alt+ArrowRight");
    await expect(activeTab(page)).not.toHaveAccessibleName(/Search:/);
  });

  test("Library search matches description, filename and cached content, in place", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+f");
    await expect(page.getByLabel("Search the library")).toBeFocused();
    await page.keyboard.type("helper8");
    await expect(page.locator('#search-results [data-gist-id="g00008"]')).toBeVisible();
    await page.getByLabel("Search the library").fill("needle_13");
    await expect(page.locator('#search-results [data-gist-id="g00013"]')).toBeVisible();
    await expect(page.locator("#search-results [role=option][data-gist-id]")).toHaveCount(1);
    await expect(page.locator("#search-results mark").first()).toHaveText("needle_13");
    // Escape clears the search and the list returns.
    await page.getByLabel("Search the library").press("Escape");
    await expect(row(page, "g00013")).toBeVisible();
  });

  test("Library search: Open in new tab keeps a separate search; recent searches; preview resize/hide", async ({ page }) => {
    await fresh(page);
    const input = page.getByLabel("Search the library");
    await input.fill("wp_postmeta");
    await page.getByRole("button", { name: "Whole word" }).click();
    // preview pane on a 1360 px window, with a hide control
    const preview = page.getByRole("region", { name: "Preview" });
    await expect(preview).toBeVisible();
    const w0 = (await preview.boundingBox())!.width;
    const handle = page.locator("[role=separator]").last();
    const hb = (await handle.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + 40);
    await page.mouse.down();
    await page.mouse.move(hb.x - 80, hb.y + 40, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await preview.boundingBox())!.width).toBeGreaterThan(w0 + 40);
    await page.getByRole("button", { name: "Hide preview" }).click();
    await expect(preview).toHaveCount(0);
    await page.getByRole("button", { name: "Show preview" }).click();
    await expect(preview).toBeVisible();
    // opens a separate Search tab with the same query and options
    await page.getByRole("button", { name: "Open in new tab" }).click();
    await expect(activeTab(page)).toHaveAccessibleName(/Search: wp_postmeta/);
    await expect(page.getByLabel("Search all gists")).toHaveValue("wp_postmeta");
    await expect(page.getByRole("button", { name: "Whole word" })).toHaveAttribute("aria-pressed", "true");
    // the Library keeps its own search
    await lib(page);
    await expect(input).toHaveValue("wp_postmeta");
    await input.fill("needle");
    await expect(page.getByRole("navigation", { name: "Library sections" }).getByRole("button", { name: /wp_postmeta/ })).toBeVisible();
    // narrow windows hide the preview
    await page.setViewportSize({ width: 1200, height: 900 });
    await expect(preview).toHaveCount(0);
  });

  test("quick library filter matches content too", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    await page.keyboard.press("Control+f"); // outside the Library: the quick library's search
    await expect(page.getByLabel("Filter gists")).toBeFocused();
    await page.keyboard.type("needle_13");
    await expect(qrow(page, "g00013")).toBeVisible();
    await expect(page.locator('nav[aria-label="Gist explorer"] [role=option][data-gist-id]')).toHaveCount(1);
  });
});

test.describe("library and reader (v1.3)", () => {
  test("migration: Home and Browse become the pinned Library; Search tabs, gists and drafts are kept", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      localStorage.clear();
      const f = { query: "", visibility: "all", starredOnly: false, languages: [], tags: [], minFiles: null, collections: [], updated: "any", created: "any", sort: "updated", sortDir: "desc" };
      const ws = {
        tabs: {
          version: 1,
          activeId: "home1",
          closed: [{ id: "c1", kind: "browse", pinned: false, preview: false, files: {} }],
          tabs: [
            { id: "p1", kind: "gist", gistId: "g00002", pinned: true, preview: false, files: {} },
            { id: "home1", kind: "home", pinned: false, preview: false, files: {} },
            { id: "g1", kind: "gist", gistId: "g00001", pinned: false, preview: false, files: {} },
            { id: "s1", kind: "search", pinned: false, preview: false, files: {}, search: { query: "needle_4", filters: f, matchCase: true, wholeWord: false, collapsed: [], scrollTop: 0 } },
            { id: "s2", kind: "search", pinned: false, preview: false, files: {}, search: { query: "wp_postmeta", filters: f, matchCase: false, wholeWord: true, collapsed: [], scrollTop: 0 } },
            { id: "br", kind: "browse", pinned: false, preview: false, files: {} },
          ],
        },
        explorer: { scope: "mine", scopes: {}, browseView: "list", collectionsOpen: true, recentSearches: ["needle_4"] },
      };
      localStorage.setItem("gistdock.e2e.workspace", JSON.stringify(JSON.stringify(ws)));
    });
    await page.goto("/");
    await expect(tabs(page)).toHaveCount(5); // Library, pinned gist 2, gist 1, two searches
    await expect(tabs(page).first()).toHaveAccessibleName(/^Library/);
    await expect(activeTab(page)).toHaveAccessibleName(/^Library/); // Home was active
    await expect(tabs(page).nth(1)).toHaveAccessibleName(/Fixture gist 2.*pinned/);
    await expect(tabs(page).filter({ hasText: /^(Home|Browse)$/ })).toHaveCount(0);
    await tabs(page).filter({ hasText: "Search: needle_4" }).click();
    await expect(page.getByRole("button", { name: "Match case" })).toHaveAttribute("aria-pressed", "true");
    await tabs(page).filter({ hasText: "Search: wp_postmeta" }).click();
    await expect(page.getByRole("button", { name: "Whole word" })).toHaveAttribute("aria-pressed", "true");
  });

  test("Ctrl+B opens the quick library over the reader; Esc returns to the same place", async ({ page }) => {
    await page.setViewportSize({ width: 1360, height: 640 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90003");
    const scroller = page.locator("#tab-panel .overflow-y-auto").first();
    await scroller.evaluate((el) => (el.scrollTop = 900));
    await page.waitForTimeout(600);
    const tab = await activeTab(page).getAttribute("id");
    await page.keyboard.press("Control+b");
    const quick = page.getByRole("dialog", { name: "Quick library" });
    await expect(quick).toBeVisible();
    await expect(page.getByLabel("Filter gists")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(quick).toHaveCount(0);
    expect(await activeTab(page).getAttribute("id")).toBe(tab);
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(900);
    // the reading position also survives switching tabs
    await page.keyboard.press("Control+1");
    await page.keyboard.press("Control+2");
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(900);
  });

  test("Keep library docked: a list stays beside readers; Ctrl+B hides and shows it", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+,");
    await page.getByRole("switch", { name: "Keep library docked" }).click();
    await openKeep(page, "g00001");
    const docked = page.getByRole("navigation", { name: "Gist explorer" });
    await expect(docked).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Quick library" })).toHaveCount(0);
    await page.keyboard.press("Control+b");
    await expect(docked).toHaveCount(0);
    await page.keyboard.press("Control+b");
    await expect(docked).toBeVisible();
    await page.keyboard.press("Control+1"); // not on the Library itself
    await expect(docked).toHaveCount(0);
  });

  test("Ctrl+Shift+L and Ctrl+1 open the Library; extensions are hidden but available", async ({ page }) => {
    await fresh(page, "?extras=1");
    const r = row(page, "g90003");
    await expect(r).toContainText("Implementation-fix prompt");
    await expect(r).not.toContainText(".txt");
    await r.getByText("Implementation-fix prompt").hover();
    await expect(page.getByRole("tooltip")).toContainText("Implementation-fix prompt.txt");
    await r.click();
    await expect(activeTab(page)).toContainText("Implementation-fix prompt");
    await expect(activeTab(page)).not.toContainText(".txt");
    await expect(page.locator("#tab-panel h1")).toHaveText("Implementation-fix prompt");
    await expect(page.locator("#tab-panel").getByText("Implementation-fix prompt.txt")).toBeVisible(); // file row
    await page.keyboard.press("Control+Shift+L");
    await expect(activeTab(page)).toHaveAccessibleName(/^Library/);
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Show file extensions" }).click();
    await page.keyboard.press("Escape");
    await expect(row(page, "g90003")).toContainText("Implementation-fix prompt.txt");
  });

  test("excerpts show the first real sentence and can be turned off; rows are 64 px, Compact 42 px", async ({ page }) => {
    await fresh(page, "?extras=1");
    // title repeat and "====" underline are skipped
    await expect(row(page, "g90003")).toContainText("Read the failing test first");
    await expect(row(page, "g90002")).toContainText("Review the following change as a senior engineer");
    const h = () => row(page, "g00003").evaluate((el) => el.getBoundingClientRect().height);
    expect(await h()).toBe(64);
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Show excerpts" }).click();
    await page.keyboard.press("Escape");
    await expect(row(page, "g90003")).not.toContainText("Read the failing test first");
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("menuitemradio", { name: /Compact/ }).click();
    await expect.poll(h).toBe(42);
  });

  test("Cards layout (the former Browse view) is kept, copies in one click, and persists", async ({ page }) => {
    await fresh(page, "?extras=1");
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("menuitemradio", { name: "Cards" }).click();
    await page.keyboard.press("Escape");
    const card = row(page, "g90002");
    await expect(card).toHaveAttribute("role", "listitem");
    await expect(card).toContainText("Review the following change");
    await card.getByRole("button", { name: /^Copy / }).click();
    await expect.poll(async () => (await copies(page)).at(-1)?.id).toBe("g90002");
    await card.getByRole("button", { name: "Code review prompt — thorough and constructive", exact: true }).click();
    await expect(activeTab(page)).toContainText("Code review prompt");
    await page.reload();
    await lib(page);
    await expect(row(page, "g90002")).toHaveAttribute("role", "listitem");
  });

  test("reader: comfortable ~900 px left-aligned column, Narrow and Full width, optional serif", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    const col = page.locator("#tab-panel .reader-col").first();
    const box = async () => (await col.boundingBox())!;
    expect((await box()).width).toBe(996); // 900 px text + 2 × 48 px padding
    const main = (await page.locator("#tab-panel").boundingBox())!;
    expect(Math.round((await box()).x)).toBe(Math.round(main.x)); // left-aligned, not centered
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("menuitemradio", { name: /Narrow/ }).click();
    await expect.poll(async () => (await box()).width).toBe(816);
    await page.getByRole("menuitemradio", { name: /Full width/ }).click();
    await expect.poll(async () => (await box()).width).toBe(Math.round(main.width));
    await page.getByRole("menuitemradio", { name: "Serif" }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#tab-panel .reading .markdown-body")).toHaveCSS("font-family", /Sitka|Georgia/);
    await expect(page.locator("#tab-panel h1")).toHaveCSS("font-size", "27px");
  });

  test("Library sections: Starred, Most copied, a collection, and the drafts list", async ({ page }) => {
    await fresh(page);
    const nav = page.getByRole("navigation", { name: "Library sections" });
    await nav.getByRole("button", { name: /^Starred/ }).click();
    await expect(page.getByRole("heading", { name: "Starred" })).toBeVisible();
    await expect(page.locator("[data-library-list] [role=option]")).toHaveCount(3); // g0, g7, g14
    await nav.getByRole("button", { name: /^Most copied/ }).click();
    await expect(page.getByText("Nothing here yet")).toBeVisible();
    await nav.getByRole("button", { name: /^All gists/ }).click();
    await row(page, "g00009").locator("[data-row-copy]").click();
    await nav.getByRole("button", { name: /^Most copied/ }).click();
    await expect(row(page, "g00009")).toBeVisible();
    await expect(page.getByText(/Showing 1 of 1/)).toBeVisible();
  });
});

test.describe("keyboard & accessibility", () => {
  test("the Library list is fully keyboard-driven with v1.0 list keys", async ({ page }) => {
    await fresh(page);
    await page.getByLabel("Search the library").focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(activeTab(page).locator("span.italic")).toHaveCount(1);
    await page.keyboard.press("Control+1");
    await page.getByRole("listbox", { name: "Gists" }).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Alt+Enter");
    await expect(activeTab(page).locator("span.italic")).toHaveCount(0);
    await page.keyboard.press("Control+1");
    await page.getByRole("listbox", { name: "Gists" }).focus();
    await page.keyboard.press("Control+Enter");
    await expect.poll(async () => (await copies(page)).length).toBe(1);
    // type to search from the list
    await page.keyboard.type("needle");
    await expect(page.getByLabel("Search the library")).toBeFocused();
  });

  test("no serious accessibility violations in light and dark", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00004");
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.classList.toggle("dark", t === "dark"), theme);
      expect(await axeSerious(page, theme)).toEqual([]);
    }
  });

  test("settings: switches are named, theme buttons expose their state, no serious violations", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+,");
    await expect(page.getByRole("switch", { name: "Launch on Windows startup" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Minimize to system tray" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Global quick access" })).toBeVisible();
    for (const name of ["Show excerpts", "Show file extensions", "Keep library docked", "Search preview"]) await expect(page.getByRole("switch", { name })).toBeVisible();
    await expect(page.getByRole("button", { name: "System", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Dark", exact: true }).first().click();
    await expect(page.getByRole("button", { name: "Dark", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "System", exact: true }).first()).toHaveAttribute("aria-pressed", "false");
    expect(await axeSerious(page, "settings")).toEqual([]);
  });

  test("layout works narrow (quick library) and wide", async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 700 });
    await fresh(page);
    await openKeep(page, "g00002");
    await expect(page.getByRole("navigation", { name: "Gist explorer" })).toHaveCount(0);
    await page.getByRole("button", { name: "Library panel" }).click();
    await qrow(page, "g00001").click();
    await expect(page.getByRole("navigation", { name: "Gist explorer" })).toHaveCount(0); // closes after opening
    await expect(activeTab(page)).toContainText("Fixture gist 1");
    await page.setViewportSize({ width: 1900, height: 1000 });
    await page.keyboard.press("Control+1");
    await expect(page.getByRole("navigation", { name: "Library sections" })).toBeVisible();
  });
});

test.describe("performance", () => {
  test("5,000 gists: the Library stays virtualized and cached tab switches make no requests", async ({ page }) => {
    await fresh(page, "?gists=5000");
    const rendered = await page.locator("[role=option][data-gist-id]").count();
    expect(rendered).toBeLessThan(120);
    const ids = await page.locator("[data-library-list] [role=option][data-gist-id]").evaluateAll((els) => els.slice(0, 2).map((e) => e.getAttribute("data-gist-id")!));
    await openKeep(page, ids[0]);
    await openKeep(page, ids[1]);
    await expect(page.locator(".cm-content")).toBeVisible();
    const before = (await calls(page)).filter((c) => c === "get_gist").length;
    const t0 = Date.now();
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Control+PageUp");
      await page.keyboard.press("Control+PageDown");
    }
    await expect(page.locator(".cm-content")).toBeVisible();
    const elapsed = Date.now() - t0;
    const after = (await calls(page)).filter((c) => c === "get_gist").length;
    expect(after).toBe(before); // switching cached tabs fetches nothing
    expect(elapsed / 20).toBeLessThan(150); // < 150 ms per switch incl. test overhead
    // scrolling a long list stays cheap
    await lib(page);
    const list = page.getByRole("listbox", { name: "Gists" });
    await list.evaluate((el) => (el.scrollTop = 100_000));
    await expect(page.locator("[role=option][data-gist-id]").first()).toBeVisible();
    expect(await page.locator("[role=option][data-gist-id]").count()).toBeLessThan(120);
  });
});

test.describe("review regressions", () => {
  test("jumping to a match in a Markdown file stays in code view", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+Shift+F");
    await page.getByLabel("Search all gists").fill("needle_4");
    const hit = page.locator('#search-results [role=option][title^="snippet4.md"]').first();
    await hit.click();
    await page.waitForTimeout(800); // past the old 400 ms reset
    await expect(page.getByRole("radio", { name: "Code" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByLabel("Editor status")).toContainText("Ln 2");
  });

  test("Ctrl+Shift+L inside the editor stays with CodeMirror", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    await page.getByRole("button", { name: "Edit" }).click();
    await page.locator('[data-editing="true"] .cm-content').click();
    await page.keyboard.press("Control+Shift+L");
    await expect(activeTab(page)).toContainText("Fixture gist 1");
  });

  test("selection copy still works after switching tabs", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    await openKeep(page, "g00002");
    await page.keyboard.press("Control+PageUp");
    await page.keyboard.press("Control+PageDown");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+a");
    const btn = page.getByRole("button", { name: "Copy selected text" });
    await expect(btn).toBeEnabled();
    await btn.click();
    expect((await copies(page)).some((c) => c.mode === "text" && c.text.includes("needle_2"))).toBe(true);
  });

  test("Search tab: Ctrl+Enter right after typing acts on the new query", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+Shift+F");
    const input = page.getByLabel("Search all gists");
    await input.fill("Fixture gist");
    await input.pressSequentially(" 9 Markdown");
    await input.press("Control+Enter");
    const c = await copies(page);
    expect(c.at(-1)?.id).toBe("g00009");
  });
});

test.describe("delete", () => {
  test("a deleted gist disappears everywhere and Ctrl+Shift+T cannot resurrect it", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00003");
    await expect(activeTab(page)).toContainText("Fixture gist 3");
    const before = await tabs(page).count();
    await page.locator("#tab-panel").getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: /Delete permanently/ }).click();
    await page.getByRole("alertdialog").or(page.getByRole("dialog")).last().getByRole("button", { name: "Delete permanently" }).click();
    await expect(tabs(page)).toHaveCount(before - 1);
    await lib(page);
    await expect(row(page, "g00002")).toBeVisible();
    await expect(row(page, "g00003")).toHaveCount(0);
    await page.keyboard.press("Control+Shift+T");
    await page.keyboard.press("Control+Shift+T");
    await expect(tabs(page).filter({ hasText: /Fixture gist 3|Unavailable gist/ })).toHaveCount(0);
  });
});

test.describe("sign-in with GitHub CLI", () => {
  async function welcome(page: Page, query: string) {
    await page.goto(`/${query}`);
    await page.evaluate(() => localStorage.clear());
    await page.goto(`/${query}`);
    await expect(page.getByRole("heading", { name: "Welcome to GistDock" })).toBeVisible();
  }
  const setGh = (page: Page, sc: string) => page.evaluate((s) => ((window as unknown as { __gh: string }).__gh = s), sc);

  test("not installed: helpful setup hint, nothing launched; Check again detects a login and connects", async ({ page }) => {
    await welcome(page, "?auth=signed_out&gh=none");
    await expect(page.getByRole("button", { name: "Sign in with GitHub" })).toBeVisible();
    await expect(page.getByTestId("gh-cli-missing")).toContainText("gh auth login");
    await expect(page.getByRole("button", { name: "Get GitHub CLI" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect with GitHub CLI" })).toHaveCount(0);
    expect(await calls(page)).not.toContain("auth_connect_gh_cli");

    await setGh(page, "single");
    await page.getByRole("button", { name: "Check again" }).click();
    await expect(page.getByTestId("gh-cli-ready")).toContainText("@octo");
    await page.getByRole("button", { name: "Connect with GitHub CLI" }).click();
    await expect(page.getByRole("tablist", { name: "Open tabs" })).toBeVisible();
    const c = await calls(page);
    expect(c).toContain("auth_connect_gh_cli");
    expect(c).not.toContain("auth_start");
  });

  test("multiple accounts: active preselected, choice respected, missing gist scope explained", async ({ page }) => {
    await welcome(page, "?auth=signed_out&gh=multi");
    const group = page.getByRole("radiogroup", { name: "GitHub CLI account" });
    await expect(group.getByRole("radio")).toHaveCount(2);
    await expect(group.getByRole("radio", { name: /@octo/ })).toBeChecked();
    await group.getByRole("radio", { name: /@work-acct/ }).check();
    await expect(page.getByText("missing the gist scope")).toBeVisible();
    await expect(page.getByText("gh auth refresh -h github.com -s gist -u work-acct")).toBeVisible();
    await page.getByRole("button", { name: "Connect with GitHub CLI" }).click();
    await expect(page.getByRole("tablist", { name: "Open tabs" })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __ghConnected: string }).__ghConnected)).toBe("work-acct");
  });

  test("gh present but signed out, no GitHub App configured: both setup paths are offered", async ({ page }) => {
    await welcome(page, "?auth=signed_out&gh=signedout&clientid=none");
    await expect(page.getByPlaceholder(/Client ID/)).toBeVisible();
    await expect(page.getByTestId("gh-cli-signed-out")).toContainText("not signed in");
    await expect(page.getByRole("button", { name: "Copy command gh auth login" })).toBeVisible();
    await setGh(page, "broken");
    await page.getByRole("button", { name: "Check again" }).click();
    await expect(page.getByTestId("gh-cli-signed-out")).toContainText("no longer works");
  });

  test("gh ready, no GitHub App configured: CLI first, App setup on request; accessible", async ({ page }) => {
    await welcome(page, "?auth=signed_out&gh=multi&clientid=none");
    await expect(page.getByRole("button", { name: "Connect with GitHub CLI" })).toBeVisible();
    await expect(page.getByPlaceholder(/Client ID/)).toHaveCount(0);
    const r = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
    const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => v.id)).toEqual([]);
    await page.getByRole("button", { name: "Sign in with a GitHub App instead" }).click();
    await expect(page.getByPlaceholder(/Client ID/)).toBeVisible();
  });

  test("revoked GitHub CLI token: banner explains, reconnect uses the same login, cached data stays", async ({ page }) => {
    await page.goto("/?auth=expired_gh&gh=multi");
    await page.evaluate(() => localStorage.clear());
    await page.goto("/?auth=expired_gh&gh=multi");
    await expect(page.getByText(/rejected the GitHub CLI token for octo/).first()).toBeVisible();
    await expect(row(page, "g00001")).toBeVisible();
    await page.getByRole("button", { name: "Reconnect" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Reconnect to GitHub" });
    await expect(dialog.getByRole("radio", { name: /@octo/ })).toBeChecked();
    await dialog.getByRole("button", { name: "Connect with GitHub CLI" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/rejected the GitHub CLI token/)).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __ghConnected: string }).__ghConnected)).toBe("octo");
  });

  test("settings show the connection source after connecting with GitHub CLI", async ({ page }) => {
    await welcome(page, "?auth=signed_out&gh=single");
    await page.getByRole("button", { name: "Connect with GitHub CLI" }).click();
    await expect(page.getByRole("tablist", { name: "Open tabs" })).toBeVisible();
    await page.keyboard.press("Control+,");
    await expect(page.getByText("via GitHub CLI")).toBeVisible();
    await expect(page.getByText("Your gh login is not changed")).toBeVisible();
  });
});

// ---------------------------------------------------------------- reading view (v1.2, kept in v1.3)

const PLAIN_TXT =
  "Daily standup summary\r\n=====================\r\n\r\nYesterday:\r\n  - Reviewed the release checklist  \r\n  - Fixed the\tCSV export bug\r\n\r\n| Task        | Owner | Status |\r\n|-------------|-------|--------|\r\n| Release     | Ana   | Done   |\r\n| Migration   | Raj   | Doing  |\r\n\r\nBlockers: none.\r\n";

test.describe("reading view, copy, details, search field", () => {
  test("Markdown and plain text open in Reading view; code files open in Code view", async ({ page }) => {
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    await expect(page.getByRole("radio", { name: "Reading" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#tab-panel article.reading h2").first()).toHaveText("What to check");
    await openKeep(page, "g90001");
    await expect(page.getByRole("radio", { name: "Reading" })).toHaveAttribute("aria-checked", "true");
    await openKeep(page, "g00002"); // SQL
    await expect(page.getByRole("radio", { name: "Code" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#tab-panel .cm-content")).toContainText("needle_2");
    // Code view stays one click away, and the choice is remembered per file.
    await (await lib(page, "g90001")).click();
    await page.getByRole("radio", { name: "Code" }).click();
    await expect(page.locator("#tab-panel .cm-content")).toContainText("Daily standup summary");
    await (await lib(page, "g00002")).click();
    await (await lib(page, "g90001")).click();
    await expect(page.getByRole("radio", { name: "Code" })).toHaveAttribute("aria-checked", "true");
  });

  test("plain text keeps line breaks, blank lines and indentation; Monospace toggles and persists", async ({ page }) => {
    await fresh(page, "?extras=1");
    await openKeep(page, "g90001");
    const pre = page.locator("#tab-panel pre");
    // Display normalizes CRLF to LF only; every other character is unchanged.
    expect(await pre.textContent()).toBe(PLAIN_TXT.replace(/\r\n/g, "\n"));
    await expect(pre).toHaveCSS("white-space", "pre-wrap");
    const mono = page.getByRole("button", { name: "Monospace" });
    await expect(mono).toHaveAttribute("aria-pressed", "false");
    await mono.click();
    await expect(mono).toHaveAttribute("aria-pressed", "true");
    await expect(pre).toHaveClass(/font-mono/);
    await expect(pre).toHaveCSS("font-variant-ligatures", "none");
    await page.reload();
    await expect(page.locator("#tab-panel pre")).toHaveClass(/font-mono/);
  });

  test("copy from Reading view is byte-exact (CRLF, tabs, trailing spaces)", async ({ page }) => {
    await fresh(page, "?extras=1");
    await openKeep(page, "g90001");
    await page.locator("#tab-panel").getByRole("button", { name: /Copy/ }).first().click();
    await expect.poll(async () => (await copies(page)).length).toBe(1);
    const [c] = await copies(page);
    expect(c).toMatchObject({ id: "g90001", mode: "file", filename: "standup-summary.txt" });
    expect(c.text).toBe(PLAIN_TXT);
  });

  test("details panel is closed by default and opens on demand from Comments / History", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00004");
    await expect(page.getByRole("complementary", { name: "Gist details" })).toHaveCount(0);
    await page.getByRole("button", { name: /^Comments/ }).click();
    const panel = page.getByRole("complementary", { name: "Gist details" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("tab", { name: /Comments/ })).toHaveAttribute("aria-selected", "true");
    await expect(panel.getByRole("button", { name: "Add comment" })).toBeVisible();
    await expect(panel.getByRole("textbox")).toHaveCount(0); // composer only on demand
    await page.getByRole("button", { name: "History" }).click();
    await expect(panel.getByRole("tab", { name: /History/ })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("button", { name: "History" }).click();
    await expect(page.getByRole("complementary", { name: "Gist details" })).toHaveCount(0);
  });

  test("search stays in the tab row, collapses to an icon when crowded, and Ctrl+K always works", async ({ page }) => {
    await fresh(page);
    const full = page.getByRole("button", { name: "Search or jump to a gist", exact: true });
    await expect(full).toBeVisible();
    for (let i = 1; i <= 12; i++) await openKeep(page, `g${String(i).padStart(5, "0")}`);
    await expect(full).toHaveCount(0);
    const icon = page.getByRole("button", { name: "Search gists (Ctrl+K)" });
    await expect(icon).toBeVisible();
    await icon.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    // From inside the editor, Ctrl+K still opens search.
    await page.getByRole("button", { name: "Edit" }).click();
    await page.locator('[data-editing="true"] .cm-content').click();
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("Library, cards, search and reader have no serious accessibility violations (incl. contrast) in light and dark", async ({ page }) => {
    await fresh(page, "?extras=1");
    const found: string[] = [];
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.classList.toggle("dark", t === "dark"), theme);
      await lib(page);
      await row(page, "g90002").hover();
      await page.waitForTimeout(400); // let color transitions finish before measuring contrast
      found.push(...(await axeSerious(page, `${theme} library`, true)));
      await page.getByLabel("Search the library").fill("wp_postmeta");
      await page.waitForTimeout(400);
      found.push(...(await axeSerious(page, `${theme} search`, true)));
      await page.getByLabel("Search the library").fill("");
      await page.getByRole("button", { name: "View options" }).click();
      await page.getByRole("menuitemradio", { name: "Cards" }).click();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      found.push(...(await axeSerious(page, `${theme} cards`, true)));
      await page.getByRole("button", { name: "View options" }).click();
      await page.getByRole("menuitemradio", { name: "List" }).click();
      await page.keyboard.press("Escape");
      await openKeep(page, "g90001");
      await page.getByRole("button", { name: /^Comments/ }).click();
      await page.waitForTimeout(400);
      found.push(...(await axeSerious(page, `${theme} reader`, true)));
      await page.getByRole("button", { name: /^Comments/ }).click();
      await page.keyboard.press("Control+b");
      await page.waitForTimeout(300);
      found.push(...(await axeSerious(page, `${theme} quick library`, true)));
      await page.keyboard.press("Escape");
    }
    expect(found).toEqual([]);
  });
});
