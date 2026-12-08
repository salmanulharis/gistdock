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
const gistDetails = (page: Page) => page.getByRole("complementary", { name: "Gist details" });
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
    // From the gist sidebar beside the reader: background opens keep the reader.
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
    // pin via context menu → moves to the pinned group (after the Library): title up to 150 px with a pin dot, no close button
    await activeTab(page).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Pin tab" }).click();
    await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(tabs(page).nth(1)).toContainText("Fixture gist 3");
    expect((await tabs(page).nth(1).boundingBox())!.width).toBeLessThanOrEqual(150);
    await expect(tabs(page).nth(1)).toHaveAccessibleName(/(pinned)/);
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
    await qrow(page, "g00007").click({ modifiers: ["Control"] });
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
    // gist sidebar row copy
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

  test("narrow window: Ctrl+B opens the gist sidebar over the reader; Esc returns to the same place", async ({ page }) => {
    // 880 px: a docked sidebar would leave the reader under 580 px, so it opens over the reader.
    await page.setViewportSize({ width: 880, height: 640 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90003");
    const scroller = page.locator("#tab-panel .cm-scroller");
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

  test("gist sidebar: beside readers by default (320 px), Ctrl+B hides and shows it, the setting turns it off", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    const docked = page.getByRole("navigation", { name: "Gist explorer" });
    await expect(docked).toBeVisible();
    expect(Math.round((await docked.boundingBox())!.width)).toBe(320);
    await expect(page.getByRole("dialog", { name: "Quick library" })).toHaveCount(0);
    await page.keyboard.press("Control+b");
    await expect(docked).toHaveCount(0);
    await page.keyboard.press("Control+b");
    await expect(docked).toBeVisible();
    await page.keyboard.press("Control+1"); // not on the Library itself
    await expect(docked).toHaveCount(0);
    await page.keyboard.press("Control+,");
    await page.getByRole("switch", { name: "Show gist sidebar beside the reader" }).click();
    await page.keyboard.press("Control+2");
    await expect(docked).toHaveCount(0);
    await page.keyboard.press("Control+b"); // off: over the reader instead
    await expect(page.getByRole("dialog", { name: "Quick library" })).toBeVisible();
  });

  test("gist sidebar: drag resizes within 280-520, double-click resets to 320, stays docked down to ~900 px", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    const nav = page.getByRole("navigation", { name: "Gist explorer" });
    const edge = page.getByRole("separator", { name: "Resize gist sidebar" });
    const box = (await edge.boundingBox())!;
    await page.mouse.move(box.x + 2, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 400, box.y + 200, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => Math.round((await nav.boundingBox())!.width)).toBe(520);
    await edge.dblclick();
    await expect.poll(async () => Math.round((await nav.boundingBox())!.width)).toBe(320);
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(nav).toBeVisible();
    await page.setViewportSize({ width: 899, height: 800 });
    await expect(nav).toHaveCount(0);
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
    await expect(page.locator("#tab-panel h1")).toHaveAttribute("title", "Implementation-fix prompt\nImplementation-fix prompt.txt"); // full title and filename in the tooltip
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

  test("workspace: Raw and Code use the full width, left-aligned; Preview 860 px left-aligned with width options; header independent of text width", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002"); // Markdown: opens in Raw
    await expect(page.getByRole("radio", { name: "Raw" })).toHaveAttribute("aria-checked", "true");
    const area = (await page.locator("#tab-panel [data-reader]").boundingBox())!;
    // Raw: the editor fills the reader; text starts 28 px from its left edge (no centred column).
    const scroller = page.locator("#tab-panel .cm-raw .cm-scroller");
    const sb = (await scroller.boundingBox())!;
    expect(Math.abs(sb.x - area.x)).toBeLessThan(1);
    expect(Math.abs(sb.width - area.width)).toBeLessThan(1);
    const line = (await page.locator("#tab-panel .cm-raw .cm-line").first().boundingBox())!;
    expect(Math.round(line.x - area.x)).toBe(0);
    await expect(page.locator("#tab-panel .cm-raw .cm-line").first()).toHaveCSS("padding-left", "28px");
    await expect(scroller).toHaveCSS("font-size", "15px");
    await expect(scroller).toHaveCSS("line-height", "24px");
    // Header: left-aligned, full width, 20/28 title.
    const h1 = (await page.locator("#tab-panel h1").boundingBox())!;
    expect(Math.round(h1.x - area.x)).toBe(28);
    await expect(page.locator("#tab-panel h1")).toHaveCSS("font-size", "20px");
    const header = (await page.locator("#tab-panel header").first().boundingBox())!;
    expect(Math.abs(header.width - area.width)).toBeLessThan(1);
    // Preview: 860 px text, left-aligned under the header.
    await page.getByRole("radio", { name: "Preview" }).click();
    const art = page.locator("#tab-panel article.reading");
    const box = async () => (await art.boundingBox())!;
    expect(Math.round((await box()).x - area.x)).toBe(0);
    expect(Math.round((await box()).width)).toBe(860 + 56);
    await expect(page.locator("#tab-panel .reading .markdown-body")).toHaveCSS("font-size", "16px");
    await expect(page.locator("#tab-panel .reading .markdown-body")).toHaveCSS("line-height", "26px");
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitemradio", { name: /Narrow/ }).click();
    await expect.poll(async () => Math.round((await box()).width)).toBe(600 + 56);
    await page.getByRole("menuitemradio", { name: /Comfortable/ }).click();
    await expect.poll(async () => Math.round((await box()).width)).toBe(680 + 56);
    await page.getByRole("menuitemradio", { name: /Full width/ }).click();
    await expect.poll(async () => Math.round((await box()).width)).toBe(Math.round(area.width));
    await page.getByRole("menuitemradio", { name: "Serif" }).click();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.locator("#tab-panel .reading .markdown-body")).toHaveCSS("font-family", /Sitka|Georgia/);
    // The header did not change with the Preview width.
    expect(Math.abs((await page.locator("#tab-panel header").first().boundingBox())!.width - area.width)).toBeLessThan(1);
    // Code: full width too.
    await openKeep(page, "g00002");
    const code = (await page.locator("#tab-panel .cm-code .cm-scroller").boundingBox())!;
    expect(Math.abs(code.width - area.width)).toBeLessThan(1);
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
    for (const name of ["Show excerpts", "Show file extensions", "Show gist sidebar beside the reader", "Search preview"]) await expect(page.getByRole("switch", { name })).toBeVisible();
    await expect(page.getByRole("button", { name: "System", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Dark", exact: true }).first().click();
    await expect(page.getByRole("button", { name: "Dark", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "System", exact: true }).first()).toHaveAttribute("aria-pressed", "false");
    expect(await axeSerious(page, "settings")).toEqual([]);
  });

  test("layout works narrow (quick library) and wide", async ({ page }) => {
    await page.setViewportSize({ width: 880, height: 700 });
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
  test("a search match opens in the file's own view and is selected; in Preview it is highlighted", async ({ page }) => {
    await fresh(page);
    await page.keyboard.press("Control+Shift+F");
    await page.getByLabel("Search all gists").fill("needle_4");
    const hit = page.locator('#search-results [role=option][title^="snippet4.md"]').first();
    await hit.click();
    await page.waitForTimeout(800); // past the old 400 ms reset
    // Markdown opens in Raw (the default), with the match selected in the text.
    await expect(page.getByRole("radio", { name: "Raw" })).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => page.evaluate(() => getSelection()?.toString().toLowerCase())).toBe("needle_4");
    // A file switched to Preview stays in Preview; the match is highlighted there.
    await page.getByRole("radio", { name: "Preview" }).click();
    await page.keyboard.press("Control+Shift+F");
    await page.getByLabel("Search all gists").fill("needle_4");
    await page.locator('#search-results [role=option][title^="snippet4.md"]').first().click();
    await expect(page.getByRole("radio", { name: "Preview" })).toHaveAttribute("aria-checked", "true");
    await expect
      .poll(() =>
        page.evaluate(() => {
          const h = (CSS as unknown as { highlights: Map<string, { values(): IterableIterator<Range> }> }).highlights.get("gd-search-hit");
          return h ? [...h.values()][0].toString().toLowerCase() : null;
        }),
      )
      .toBe("needle_4");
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
  test("Markdown and plain text open in Raw; code files in Code; Preview is one click away; the choice is kept per file", async ({ page }) => {
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002"); // Markdown
    await expect(page.getByRole("radio", { name: "Raw" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#tab-panel .cm-raw .cm-content")).toContainText("## What to check"); // syntax shown as typed
    await expect(page.locator("#tab-panel article.reading")).toHaveCount(0);
    await page.getByRole("radio", { name: "Preview" }).click();
    await expect(page.locator("#tab-panel article.reading h2").first()).toHaveText("What to check");
    await openKeep(page, "g90001"); // plain text: Raw · Code, no Preview
    await expect(page.getByRole("radio", { name: "Raw" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("radio", { name: "Preview" })).toHaveCount(0);
    await openKeep(page, "g00002"); // SQL
    await expect(page.getByRole("radio", { name: "Code" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#tab-panel .cm-content")).toContainText("needle_2");
    // Code view stays one click away, and the choice is remembered per file.
    await (await lib(page, "g90001")).click();
    await page.getByRole("radio", { name: "Code" }).click();
    await expect(page.locator("#tab-panel .cm-code .cm-content")).toContainText("Daily standup summary");
    await (await lib(page, "g00002")).click();
    await (await lib(page, "g90001")).click();
    await expect(page.getByRole("radio", { name: "Code" })).toHaveAttribute("aria-checked", "true");
  });

  test("Raw shows the file exactly (line breaks, blank lines, tabs, trailing spaces); no gutter or highlighting; wrap and monospace toggle and persist", async ({ page }) => {
    await fresh(page, "?extras=1");
    await openKeep(page, "g90001");
    const lines = page.locator("#tab-panel .cm-raw .cm-line");
    await expect(lines.first()).toHaveText("Daily standup summary");
    // Every character as stored (CRLF shown as line breaks).
    expect((await lines.allTextContents()).join("\n")).toBe(PLAIN_TXT.replace(/\r\n/g, "\n"));
    await expect(page.locator("#tab-panel .cm-raw .cm-gutters")).toHaveCount(0); // no line numbers
    await expect(page.locator("#tab-panel .cm-raw .cm-line [class*=tok-]")).toHaveCount(0); // no highlighting
    await expect(page.locator("#tab-panel .cm-raw .cm-scroller")).toHaveCSS("font-family", /Segoe UI/);
    await expect(page.locator("#tab-panel .cm-raw .cm-content")).toHaveClass(/cm-lineWrapping/); // wrap on by default
    // Wrap and Monospace are on the toolbar.
    await page.getByRole("button", { name: "Word wrap" }).click();
    await expect(page.locator("#tab-panel .cm-raw .cm-content")).not.toHaveClass(/cm-lineWrapping/);
    await page.getByRole("button", { name: "Monospace font" }).click();
    await expect(page.locator("#tab-panel .cm-raw")).toHaveClass(/cm-raw-mono/);
    await expect(page.locator("#tab-panel .cm-raw .cm-scroller")).toHaveCSS("font-family", /Cascadia|Consolas/);
    await expect(page.locator("#tab-panel .cm-raw .cm-scroller")).toHaveCSS("font-variant-ligatures", "none");
    // ...and in ⋯ › View options.
    await page.getByRole("button", { name: "More actions" }).click();
    await expect(page.getByRole("menuitemcheckbox", { name: "Monospace font" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("menuitemcheckbox", { name: "Wrap long lines" })).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.locator("#tab-panel .cm-raw")).toHaveClass(/cm-raw-mono/);
    await expect(page.locator("#tab-panel .cm-raw .cm-content")).not.toHaveClass(/cm-lineWrapping/);
  });

  test("Copy is byte-exact in every view (CRLF, tabs, trailing spaces); changing the view never changes the content", async ({ page }) => {
    await fresh(page, "?extras=1");
    await openKeep(page, "g90001");
    const copy = page.locator("#tab-panel").getByRole("button", { name: /Copy/ }).first();
    for (const view of ["Raw", "Code", "Raw"]) {
      await page.getByRole("radio", { name: view }).click();
      await copy.click();
    }
    await expect.poll(async () => (await copies(page)).length).toBe(3);
    for (const c of await copies(page)) {
      expect(c).toMatchObject({ id: "g90001", mode: "file", filename: "standup-summary.txt" });
      expect(c.text).toBe(PLAIN_TXT);
    }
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

test.describe("design B layout (1.2)", () => {
  const details = (page: Page) => page.getByRole("complementary", { name: "Gist details" });
  const sidebarBox = async (page: Page) => (await page.getByRole("navigation", { name: "Gist explorer" }).boundingBox())!;

  test("wide windows: details sit beside the reader, which keeps at least 640 px; the sidebar never changes", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    const before = await sidebarBox(page);
    await page.getByRole("button", { name: /^Comments/ }).click();
    for (const width of [1920, 1320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(details(page)).toHaveAttribute("data-mode", "side");
      expect(Math.round((await details(page).boundingBox())!.width)).toBe(360);
      const reader = (await page.locator("#tab-panel [data-reader]").boundingBox())!;
      expect(reader.width).toBeGreaterThanOrEqual(640);
      expect(await sidebarBox(page)).toEqual(before);
    }
  });

  test("narrow windows: details take the reader's place; Back to reader and Esc keep scroll, selection and focus", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90003");
    const before = await sidebarBox(page);
    const scroller = page.locator("#tab-panel .cm-scroller");
    // select the first line of the Raw text with the keyboard, then scroll
    await page.locator("#tab-panel .cm-content").evaluate((el) => (el as HTMLElement).focus());
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("Shift+End");
    const selected = await page.evaluate(() => getSelection()!.toString());
    expect(selected.length).toBeGreaterThan(20);
    await scroller.evaluate((el) => (el.scrollTop = 700));
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(700);
    // Open from the keyboard while reading (a mouse click would first scroll the toolbar into view).
    await page.keyboard.press("Control+Alt+b");
    await expect(details(page)).toHaveAttribute("data-mode", "replace");
    const back = page.getByRole("button", { name: "Back to reader" });
    await expect(back).toBeFocused(); // first focusable element in this mode
    await expect(page.locator("#tab-panel [data-reader]")).toHaveAttribute("inert", "");
    expect(await sidebarBox(page)).toEqual(before); // never hidden, moved or shrunk
    await back.click();
    await expect(details(page)).toHaveCount(0);
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(700);
    // The Raw view kept its selection (the editor holds it; focusing it shows it again).
    await page.locator("#tab-panel .cm-content").evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
    await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe(selected);
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(700);
    // Esc returns too, and focus goes back to the button that opened the details
    await scroller.evaluate((el) => (el.scrollTop = 0));
    await page.getByRole("button", { name: "History" }).click();
    await expect(details(page)).toHaveAttribute("data-mode", "replace");
    await page.keyboard.press("Escape");
    await expect(details(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "History" })).toBeFocused();
    // ...and so does clicking the section that is already showing
    await page.getByRole("button", { name: /^Comments/ }).click();
    await details(page).getByRole("tab", { name: /Comments/ }).click();
    await expect(details(page)).toHaveCount(0);
  });

  test("Esc from a comment being written asks first; an empty composer returns at once", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    await page.getByRole("button", { name: /^Comments/ }).click();
    await details(page).getByRole("button", { name: "Add comment" }).click();
    const box = details(page).getByRole("textbox");
    await box.fill("half a thought");
    await box.press("Escape");
    const ask = page.getByRole("alertdialog").or(page.getByRole("dialog", { name: /Leave your comment/ }));
    await expect(ask).toBeVisible();
    await page.getByRole("button", { name: "Keep writing" }).click();
    await expect(box).toHaveValue("half a thought");
    await box.fill("");
    await box.press("Escape");
    await expect(details(page)).toHaveCount(0);
  });

  test("24 px hysteresis; widening moves the details beside the reader and keeps their state", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    await page.getByRole("button", { name: /^Comments/ }).click();
    await details(page).getByRole("button", { name: "Add comment" }).click();
    await details(page).getByRole("textbox").fill("kept while resizing");
    // threshold: sidebar 320 + panel 360 + reader 640 = 1320; back to side only from 1344
    await page.setViewportSize({ width: 1330, height: 800 });
    await expect(details(page)).toHaveAttribute("data-mode", "replace");
    await page.setViewportSize({ width: 1344, height: 800 });
    await expect(details(page)).toHaveAttribute("data-mode", "side");
    await expect(details(page).getByRole("textbox")).toHaveValue("kept while resizing");
    await page.setViewportSize({ width: 1330, height: 800 });
    await expect(details(page)).toHaveAttribute("data-mode", "side"); // still fits (≥ 1320)
    await page.setViewportSize({ width: 1319, height: 800 });
    await expect(details(page)).toHaveAttribute("data-mode", "replace");
    await expect(details(page).getByRole("textbox")).toHaveValue("kept while resizing");
  });

  test("a narrow window earlier does not stick: with details closed, the next opening decides afresh", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    await page.setViewportSize({ width: 1320, height: 800 }); // exactly the threshold
    await page.getByRole("button", { name: /^Comments/ }).click();
    await expect(details(page)).toHaveAttribute("data-mode", "side");
  });

  test("sidebar: one selected row; keyboard focus shows a ring and Copy; Ctrl+Enter copies byte-exact", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    const list = page.getByRole("navigation", { name: "Gist explorer" });
    await qrow(page, "g00003").click();
    await expect(list.locator("[role=option][aria-selected=true]")).toHaveCount(1);
    await expect(list.locator("[data-focused]")).toHaveCount(0); // a click shows no second highlight
    await page.getByLabel("Filter gists").focus();
    await page.keyboard.press("ArrowDown");
    const focused = list.locator("[role=option][data-focused]");
    await expect(focused).toHaveCount(1);
    await expect(focused.locator("[data-row-copy]")).toBeVisible(); // Copy on keyboard focus
    await expect(focused).toHaveAttribute("aria-keyshortcuts", "Control+Enter");
    const id = await focused.getAttribute("data-gist-id");
    await page.keyboard.press("Control+Enter");
    await expect.poll(async () => (await copies(page)).at(-1)?.id).toBe(id);
    // byte-exact through the sidebar
    await page.getByLabel("Filter gists").fill("Tricky");
    await qrow(page, "g00000").hover();
    await qrow(page, "g00000").locator("[data-row-copy]").click();
    await expect.poll(async () => (await copies(page)).at(-1)?.text).toBe("def f():\r\n\tif x:  \r\n\t\treturn \"ünïcødé ✓ \\n\"\r\n\r\n");
  });

  test("sidebar: Copy replaces the date on hover and on the open gist; rows carry the full title", async ({ page }) => {
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    const open = qrow(page, "g90002");
    await expect(open.locator("[data-row-copy]")).toBeVisible();
    const other = qrow(page, "g90001");
    await expect(other.locator("[data-row-copy]")).toBeHidden();
    await other.hover();
    await expect(other.locator("[data-row-copy]")).toBeVisible();
    await expect(open).toHaveAccessibleName(/^Code review prompt — thorough and constructive/);
    await expect(activeTab(page)).toHaveAttribute("title", /Code review prompt — thorough and constructive · Markdown/);
  });

  test("sidebar filter: rows never overlap with content matches, and a match line never repeats the title", async ({ page }) => {
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    const list = page.getByRole("navigation", { name: "Gist explorer" });
    const filter = page.getByLabel("Filter gists");
    await filter.fill("needle");
    await expect(list.locator("[role=option] .font-mono").first()).toBeVisible();
    const boxes = await list.locator("[role=option]").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.bottom]));
    boxes.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i][0]).toBeGreaterThanOrEqual(boxes[i - 1][1] - 0.5);
    await filter.fill("Fixture gist 13");
    await expect(qrow(page, "g00013")).toBeVisible();
    await expect(qrow(page, "g00013").locator(".font-mono")).toHaveCount(0); // title explains the match
    await filter.fill("needle_13");
    await expect(qrow(page, "g00013").locator(".font-mono")).toContainText("needle_13");
  });

  test("Compact rows are one line; tabs keep readable titles and scroll instead of shrinking", async ({ page }) => {
    await fresh(page);
    for (let i = 1; i <= 9; i++) await openKeep(page, `g${String(i).padStart(5, "0")}`);
    const widths = await tabs(page).evaluateAll((els) => els.slice(1).map((e) => e.getBoundingClientRect().width));
    for (const w of widths) expect(w).toBeGreaterThanOrEqual(131);
    await page.keyboard.press("Control+,");
    await page.getByRole("button", { name: "Compact", exact: true }).first().click();
    await page.keyboard.press("Control+2");
    const h = await qrow(page, "g00002").evaluate((el) => el.getBoundingClientRect().height);
    expect(h).toBeLessThanOrEqual(34);
  });

  test("no serious accessibility violations (incl. contrast): sidebar Comfortable and Compact, details side and in place, both themes", async ({ page }) => {
    await page.setViewportSize({ width: 1320, height: 900 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    const found: string[] = [];
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.classList.toggle("dark", t === "dark"), theme);
      await page.setViewportSize({ width: 1320, height: 900 });
      await qrow(page, "g90001").hover();
      await page.getByLabel("Filter gists").focus();
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(300);
      found.push(...(await axeSerious(page, `${theme} sidebar`, true)));
      await page.getByRole("button", { name: /^Comments/ }).click();
      await page.waitForTimeout(300);
      found.push(...(await axeSerious(page, `${theme} details side`, true)));
      await page.setViewportSize({ width: 1100, height: 760 });
      await page.waitForTimeout(300);
      found.push(...(await axeSerious(page, `${theme} details in place`, true)));
      await page.keyboard.press("Escape");
    }
    await page.keyboard.press("Control+,");
    await page.getByRole("button", { name: "Compact", exact: true }).first().click();
    await page.keyboard.press("Control+2");
    await page.waitForTimeout(300);
    found.push(...(await axeSerious(page, "dark compact", true)));
    expect(found).toEqual([]);
  });
});

// ---------------------------------------------------------------- workspace (1.2.1)

test.describe("copy-first workspace (1.2.1)", () => {
  const LONG_STEP = (n: number) => `Step ${n}. Make one small, reviewable change, run the affected tests, and note what you verified before moving on.`;
  const inView = async (page: Page, name: RegExp | string) => {
    const b = (await page.locator("#tab-panel").getByRole("button", { name }).first().boundingBox())!;
    const vp = page.viewportSize()!;
    return b.y >= 0 && b.y + b.height <= vp.height;
  };

  test("title, metadata and Copy stay on screen while scrolling a long gist, in Raw, Preview and Code", async ({ page }) => {
    await page.setViewportSize({ width: 1320, height: 840 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90003"); // 60 steps, plain text (Raw)
    const h1Top = (await page.locator("#tab-panel h1").boundingBox())!.y;
    await page.locator("#tab-panel .cm-scroller").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect.poll(() => page.locator("#tab-panel .cm-scroller").evaluate((el) => el.scrollTop)).toBeGreaterThan(1000);
    expect((await page.locator("#tab-panel h1").boundingBox())!.y).toBe(h1Top); // fixed, not scrolled away
    expect(await inView(page, /^Copy/)).toBe(true);
    await expect(page.locator("#tab-panel .cm-raw .cm-content")).toContainText(LONG_STEP(60));
    await page.locator("#tab-panel").getByRole("button", { name: /^Copy/ }).first().click();
    await expect.poll(async () => (await copies(page)).at(-1)?.filename).toBe("Implementation-fix prompt.txt");
    // Code view: same header, still fixed
    await page.getByRole("radio", { name: "Code" }).click();
    await page.locator("#tab-panel .cm-scroller").evaluate((el) => (el.scrollTop = el.scrollHeight));
    expect((await page.locator("#tab-panel h1").boundingBox())!.y).toBe(h1Top);
    expect(await inView(page, /^Copy/)).toBe(true);
    // Preview (Markdown)
    await openKeep(page, "g90002");
    await page.getByRole("radio", { name: "Preview" }).click();
    await page.locator("#tab-panel [data-reader-scroll]").evaluate((el) => (el.scrollTop = el.scrollHeight));
    expect((await page.locator("#tab-panel h1").boundingBox())!.y).toBe(h1Top);
    expect(await inView(page, /^Copy/)).toBe(true);
    expect(await inView(page, /^Comments/)).toBe(true);
  });

  test("workspace at 1100, 1320 and 1920 px in light and dark: left-aligned, full width, one toolbar row, no sideways scroll", async ({ page }) => {
    await fresh(page, "?extras=1");
    await openKeep(page, "g90003");
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.classList.toggle("dark", t === "dark"), theme);
      for (const [w, h] of [[1100, 760], [1320, 840], [1920, 1000]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(150);
        const area = (await page.locator("#tab-panel [data-reader]").boundingBox())!;
        expect(Math.round(area.width)).toBe(w - 320); // sidebar docked at every size
        const pad = area.width >= 700 ? 28 : 20;
        expect(Math.round((await page.locator("#tab-panel h1").boundingBox())!.x - area.x)).toBe(pad);
        const line = page.locator("#tab-panel .cm-raw .cm-line").first();
        await expect(line).toHaveCSS("padding-left", `${pad}px`);
        expect(Math.abs((await page.locator("#tab-panel .cm-raw .cm-scroller").boundingBox())!.width - area.width)).toBeLessThan(1);
        // Copy (first) and ⋯ (last) on one row
        const copy = (await page.locator("#tab-panel").getByRole("button", { name: /^Copy/ }).first().boundingBox())!;
        const more = (await page.locator("#tab-panel").getByRole("button", { name: "More actions" }).first().boundingBox())!;
        expect(Math.abs(copy.y + copy.height / 2 - (more.y + more.height / 2))).toBeLessThan(3);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
    }
    // With Comments beside the reader at 1320 the reader keeps 640 px and the toolbar still fits one row.
    await page.setViewportSize({ width: 1320, height: 840 });
    await page.keyboard.press("Control+Alt+b");
    await expect(page.getByRole("complementary", { name: "Gist details" })).toHaveAttribute("data-mode", "side");
    const copy = (await page.locator("#tab-panel").getByRole("button", { name: /^Copy/ }).first().boundingBox())!;
    const more = (await page.locator("#tab-panel [data-reader]").getByRole("button", { name: "More actions" }).first().boundingBox())!;
    expect(Math.abs(copy.y - more.y)).toBeLessThan(4);
  });

  test("Raw keeps Unicode, tabs, trailing spaces and CRLF; long lines scroll sideways with wrap off; selected text copies normally", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await fresh(page);
    await openKeep(page, "g00000"); // Python with CRLF + tabs + Unicode (opens in Code)
    await page.getByRole("radio", { name: "Raw" }).click();
    const lines = page.locator("#tab-panel .cm-raw .cm-line");
    expect((await lines.allTextContents()).join("\n")).toBe("def f():\n\tif x:  \n\t\treturn \"ünïcødé ✓ \\n\"\n\n");
    await page.locator("#tab-panel").getByRole("button", { name: /^Copy/ }).first().click();
    await expect.poll(async () => (await copies(page)).at(-1)?.text).toBe("def f():\r\n\tif x:  \r\n\t\treturn \"ünïcødé ✓ \\n\"\r\n\r\n");
    // selection: the Copy selection button appears and copies the selected text (CRLF kept)
    await page.locator("#tab-panel .cm-content").evaluate((el) => (el as HTMLElement).focus());
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+End");
    await page.getByRole("button", { name: "Copy selected text" }).click();
    await expect.poll(async () => (await copies(page)).at(-1)?.text).toBe("def f():\r\n\tif x:  ");
    // long lines: wrap off scrolls sideways
    await fresh(page, "?extras=1");
    await openKeep(page, "g90003");
    const scroller = page.locator("#tab-panel .cm-raw .cm-scroller");
    expect(await scroller.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.getByRole("button", { name: "Word wrap" }).click();
    await expect.poll(() => scroller.evaluate((el) => el.scrollWidth > el.clientWidth + 50)).toBe(true);
  });

  test("multi-file gists: file tabs in every view; the view is kept per file; Copy copies the open file", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00004"); // snippet4.md + helper4.md
    const files = page.locator("#tab-panel").getByRole("tablist", { name: "Files" });
    await expect(files.getByRole("tab")).toHaveCount(2);
    await expect(page.getByRole("radio", { name: "Raw" })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("radio", { name: "Preview" }).click();
    await expect(files).toBeVisible();
    await files.getByRole("tab", { name: /helper4/ }).click();
    await expect(page.getByRole("radio", { name: "Raw" })).toHaveAttribute("aria-checked", "true"); // its own default
    await page.locator("#tab-panel").getByRole("button", { name: /^Copy/ }).first().click();
    await expect.poll(async () => (await copies(page)).at(-1)?.filename).toBe("helper4.md");
    await files.getByRole("tab", { name: /snippet4/ }).click();
    await expect(page.getByRole("radio", { name: "Preview" })).toHaveAttribute("aria-checked", "true");
  });

  test("Settings: Markdown can open in Preview; Raw font and wrap are remembered", async ({ page }) => {
    await fresh(page, "?extras=1");
    await page.keyboard.press("Control+,");
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await page.getByRole("button", { name: "Monospace", exact: true }).click();
    await page.getByRole("switch", { name: "Wrap long lines in Raw view" }).click();
    await openKeep(page, "g90002");
    await expect(page.getByRole("radio", { name: "Preview" })).toHaveAttribute("aria-checked", "true");
    await openKeep(page, "g90001");
    await expect(page.locator("#tab-panel .cm-raw")).toHaveClass(/cm-raw-mono/);
    await expect(page.locator("#tab-panel .cm-raw .cm-content")).not.toHaveClass(/cm-lineWrapping/);
  });

  test("one-click Copy on a comment copies it exactly, with a check mark", async ({ page }) => {
    await page.setViewportSize({ width: 1320, height: 840 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    await page.getByRole("button", { name: /^Comments/ }).click();
    const btn = page.getByRole("button", { name: "Copy comment by priya-n" });
    await expect(btn).toBeVisible(); // visible without hovering
    await btn.click();
    await expect.poll(async () => (await copies(page)).at(-1)?.text).toBe(
      "Works well with the 2.3 changelog.\r\n\r\n- Tip: ask it to **group fixes by area**  \r\n\t(Editor, Sync, Settings) ✓",
    );
    await expect(btn.locator("svg.lucide-check")).toBeVisible();
  });

  test("comment titles: asked for only when Comments opens, shown above the comment, cancelled on close", async ({ page }) => {
    await page.setViewportSize({ width: 1320, height: 840 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    expect(await calls(page)).not.toContain("comment_titles");
    await page.getByRole("button", { name: /^Comments/ }).click();
    const title = gistDetails(page).getByRole("heading", { level: 3 });
    await expect(title).toHaveText("Works well with the 2.3 changelog");
    await expect(title).toHaveAttribute("title", /Automatic title/);
    // The comment itself is unchanged and Copy still copies only the comment.
    await page.getByRole("button", { name: "Copy comment by priya-n" }).click();
    await expect.poll(async () => (await copies(page)).at(-1)?.text).toMatch(/^Works well with the 2\.3 changelog\.\r\n/);
    // The last title call is the request (dev StrictMode may cancel once before it).
    const titleCalls = async () => (await calls(page)).filter((c) => c.includes("comment_titles"));
    expect((await titleCalls()).at(-1)).toBe("comment_titles");
    await page.getByRole("button", { name: "Close details" }).click();
    await expect.poll(async () => (await titleCalls()).at(-1)).toBe("cancel_comment_titles");
  });

  test("comment titles: rename persists across a restart, empty returns to automatic, Regenerate resets", async ({ page }) => {
    await page.setViewportSize({ width: 1320, height: 840 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    await page.getByRole("button", { name: /^Comments/ }).click();
    const title = gistDetails(page).getByRole("heading", { level: 3 });
    await expect(title).toBeVisible();
    const actions = gistDetails(page).getByRole("button", { name: "Comment actions" });
    await gistDetails(page).locator("article").hover();
    await actions.click();
    await page.getByRole("menuitem", { name: "Rename title…" }).click();
    const input = gistDetails(page).getByRole("textbox", { name: "Comment title" });
    await expect(input).toBeFocused();
    await input.fill("Changelog prompt tip");
    await input.press("Escape"); // cancels
    await expect(title).toHaveText("Works well with the 2.3 changelog");
    await gistDetails(page).locator("article").hover();
    await actions.click();
    await page.getByRole("menuitem", { name: "Rename title…" }).click();
    await input.fill("Changelog prompt tip");
    await input.press("Enter");
    await expect(title).toHaveText("Changelog prompt tip");
    await expect(title).toHaveAttribute("title", /Your title/);

    await page.reload(); // restart: the title is local metadata and stays
    await expect(gistDetails(page).getByRole("heading", { level: 3 })).toHaveText("Changelog prompt tip");

    await gistDetails(page).locator("article").hover();
    await actions.click();
    await page.getByRole("menuitem", { name: "Regenerate title" }).click();
    await expect(title).toHaveText("Works well with the 2.3 changelog");

    await gistDetails(page).locator("article").hover();
    await actions.click();
    await page.getByRole("menuitem", { name: "Rename title…" }).click();
    await input.fill("Temporary");
    await input.press("Enter");
    await expect(title).toHaveText("Temporary");
    await gistDetails(page).locator("article").hover();
    await actions.click();
    await page.getByRole("menuitem", { name: "Rename title…" }).click();
    await input.fill("");
    await input.press("Enter");
    await expect(title).toHaveText("Works well with the 2.3 changelog");
  });

  test("comment titles: Esc while renaming cancels only the rename, also with details in place of the reader", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    await page.getByRole("button", { name: /^Comments/ }).click();
    await expect(page.getByRole("button", { name: "Back to reader" })).toBeVisible();
    await gistDetails(page).locator("article").hover();
    await gistDetails(page).getByRole("button", { name: "Comment actions" }).click();
    await page.getByRole("menuitem", { name: "Rename title…" }).click();
    const input = gistDetails(page).getByRole("textbox", { name: "Comment title" });
    await expect(input).toBeFocused();
    await input.press("Escape");
    await expect(input).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Back to reader" })).toBeVisible(); // still in Comments
    await expect(gistDetails(page).getByRole("heading", { level: 3 })).toHaveText("Works well with the 2.3 changelog");
  });

  test("comment titles: a local Ollama model's title replaces the built-in one", async ({ page }) => {
    await page.setViewportSize({ width: 1320, height: 840 });
    await fresh(page, "?extras=1");
    await page.evaluate(() => localStorage.setItem("gistdock.e2e.settings", JSON.stringify({ commentTitleProvider: "ollama", ollamaModel: "qwen3:4b" })));
    await page.reload();
    await page.evaluate(() => ((window as unknown as { __titleModel: string }).__titleModel = "qwen3:4b"));
    await openKeep(page, "g90002");
    await page.getByRole("button", { name: /^Comments/ }).click();
    const title = gistDetails(page).getByRole("heading", { level: 3 });
    await expect(title).toHaveText("Model: Works well with the 2.3 changelog");
    await expect(title).toHaveAttribute("title", /Generated on this PC by qwen3:4b/);
  });

  test("comment titles: Settings > Comments turns them off and lists only local models", async ({ page }) => {
    await page.setViewportSize({ width: 1320, height: 840 });
    await fresh(page, "?extras=1");
    await page.evaluate(() => ((window as unknown as { __titleModel: string }).__titleModel = "qwen3:4b"));
    await page.keyboard.press("Control+,");
    const card = page.locator("#settings-comments");
    await expect(card).toBeVisible();
    const select = card.getByRole("combobox");
    await expect(select).toContainText("Built-in (instant)");
    await select.click();
    await expect(page.getByRole("option", { name: /qwen3:4b · 4\.0B/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await card.getByRole("switch", { name: "Comment titles" }).click();
    await expect(card.getByRole("combobox")).toHaveCount(0);

    await openKeep(page, "g90002");
    await page.getByRole("button", { name: /^Comments/ }).click();
    await expect(page.getByRole("button", { name: "Copy comment by priya-n" })).toBeVisible();
    await expect(gistDetails(page).getByRole("heading", { level: 3 })).toHaveCount(0);
    await gistDetails(page).locator("article").hover();
    await gistDetails(page).getByRole("button", { name: "Comment actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Open on GitHub" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Rename title…" })).toHaveCount(0);
    expect(await calls(page)).not.toContain("comment_titles");
  });

  test("the active tab widens to show its title (up to 320 px); other tabs keep 132–232 px", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90003");
    await openKeep(page, "g90002"); // "Code review prompt — thorough and constructive"
    const active = activeTab(page);
    const w = (await active.boundingBox())!.width;
    expect(w).toBeGreaterThan(232);
    expect(w).toBeLessThanOrEqual(320);
    // Wider than before; this 46-character title still needs more than 320 px, so it ends in an ellipsis at exactly 320.
    expect(Math.round(w)).toBe(320);
    // A shorter title is shown in full.
    await openKeep(page, "g90001");
    const short = activeTab(page).locator(".truncate").first();
    expect(await short.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const other = tabs(page).filter({ hasText: "Implementation-fix prompt" });
    expect((await other.boundingBox())!.width).toBeLessThanOrEqual(232);
    // behaviour unchanged: switching, closing
    await other.click();
    await expect(other).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Control+w");
    await expect(tabs(page).filter({ hasText: "Implementation-fix prompt" })).toHaveCount(0);
  });

  test("no serious accessibility violations (incl. contrast) in Raw, Preview and Code, light and dark", async ({ page }) => {
    await page.setViewportSize({ width: 1320, height: 840 });
    await fresh(page, "?extras=1");
    await openKeep(page, "g90002");
    const found: unknown[] = [];
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.classList.toggle("dark", t === "dark"), theme);
      for (const view of ["Raw", "Preview", "Code"]) {
        await page.getByRole("radio", { name: view }).click();
        await page.waitForTimeout(200);
        found.push(...(await axeSerious(page, `${theme} ${view}`, true)));
      }
    }
    expect(found).toEqual([]);
  });
});

test.describe("sync refresh", () => {
  test("Sync updates the sidebar at once: new gists appear, deleted go, content filters see synced text", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    const nav = page.getByRole("navigation", { name: "Gist explorer" });
    await expect(qrow(page, "g00002")).toBeVisible();
    // An active content filter that nothing matches yet (results cached by the UI).
    await nav.getByLabel("Filter gists").fill("zebra_synced_token");
    await expect(nav.getByText("No gists match.")).toBeVisible();
    await expect.poll(async () => (await calls(page)).includes("search_content")).toBe(true);
    // Meanwhile on GitHub: a gist is created (matching only by content beyond its
    // preview lines) and one is deleted.
    await page.evaluate(() => {
      const w = window as unknown as { __remote: { add: (g: unknown) => void; remove: (id: string) => void } };
      const now = new Date().toISOString();
      w.__remote.add({ id: "gnew01", description: "Fresh from GitHub", public: false, createdAt: now, updatedAt: now, files: [{ filename: "fresh.md", language: "Markdown", content: `# Fresh\n${"intro line\n".repeat(10)}zebra_synced_token here\n` }], isStarred: false, favorite: false, comments: 0 });
      w.__remote.remove("g00002");
    });
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: /Sync now/ }).click();
    await expect(qrow(page, "gnew01")).toBeVisible();
    await nav.getByRole("button", { name: "Clear filter", exact: true }).click();
    await expect(qrow(page, "gnew01")).toBeVisible();
    await expect(qrow(page, "g00002")).toHaveCount(0);
  });
});

test.describe("search and filter independence (1.2.2)", () => {
  test("a Library search never filters the sidebar, and the sidebar filter never filters the Library", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    const nav = page.getByRole("navigation", { name: "Gist explorer" });
    await lib(page);
    await page.getByLabel("Search the library").fill("needle_13");
    await page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab").nth(1).click();
    // The sidebar is untouched: empty filter, every gist listed, no "N of M" line.
    await expect(nav.getByLabel("Filter gists")).toHaveValue("");
    await expect(qrow(page, "g00002")).toBeVisible();
    await expect(nav.getByRole("button", { name: "Clear filters" })).toHaveCount(0);
    // Filtering the sidebar leaves the Library's search (and its browse list) alone.
    await nav.getByLabel("Filter gists").fill("Fixture gist 3");
    await expect(qrow(page, "g00002")).toHaveCount(0);
    await lib(page);
    await expect(page.getByLabel("Search the library")).toHaveValue("needle_13");
    await page.getByLabel("Search the library").fill("");
    await expect(row(page, "g00002")).toBeVisible();
    // ...and both survive a restart separately.
    await page.waitForTimeout(1500); // debounced workspace save
    await page.reload();
    await expect(page.getByLabel("Search the library")).toHaveValue("");
    await page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab").nth(1).click();
    await expect(page.getByRole("navigation", { name: "Gist explorer" }).getByLabel("Filter gists")).toHaveValue("Fixture gist 3");
  });

  test("active sidebar filters are counted and cleared in one click; sort is kept", async ({ page }) => {
    await fresh(page);
    await openKeep(page, "g00001");
    const nav = page.getByRole("navigation", { name: "Gist explorer" });
    await nav.getByRole("button", { name: /filter/i }).first().click();
    await page.getByRole("combobox", { name: "Sort by" }).click();
    await page.getByRole("option", { name: /created/i }).click();
    await page.keyboard.press("Escape");
    await nav.getByLabel("Filter gists").fill("Fixture gist 3");
    await expect(nav.getByText(/^\d+ of 16 gists$/)).toBeVisible();
    await nav.getByRole("button", { name: "Clear filters" }).click();
    await expect(nav.getByLabel("Filter gists")).toHaveValue("");
    await expect(nav.getByRole("button", { name: "Clear filters" })).toHaveCount(0);
    await expect(qrow(page, "g00002")).toBeVisible();
    await nav.getByRole("button", { name: /filter/i }).first().click();
    await expect(page.getByRole("combobox", { name: "Sort by" })).toContainText(/created/i);
  });
});
