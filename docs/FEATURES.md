# Features (1.2.3: copy-first workspace, sync fixes, comment titles)

This file describes what is implemented in version 1.2.3 (built and installed on 8 December 2026, not released; 1.2.1 is the GitHub release `v1.2.1`). What changed since 1.1.0 is in [CHANGELOG.md](../CHANGELOG.md); open items are in [NEXT_STEPS.md](NEXT_STEPS.md).

## Layout

```
Top row   sidebar toggle (Ctrl+B) · ‹ › │ [Library icon] Chrome-style tabs · ⌄ all tabs · + new search │ Search or jump (Ctrl+K) · account
Readers   gist sidebar (filter · Sort and filter · All/Starred/Favorites/Recent · list · Collections) │ title · caption · toolbar · text │ details (when there is room)
Library   sections and collections │ All gists · search field · Sort · Filters · View │ list (or cards) with excerpts and Copy
```

- **The gist sidebar sits beside readers** (320 px by default; drag its edge between 280 and 520 px, double-click to reset; **Ctrl+B** hides and shows it). It stays docked while the reader keeps at least 580 px (windows of about 900 px and wider). In narrower windows, or with *Settings → Library → Show gist sidebar beside the reader* off, Ctrl+B slides it over the reader and **Esc** returns to the same tab, scroll position and selection.
- **The Library is a tab**, pinned and always first (**Ctrl+1**, **Ctrl+Shift+L**), shown icon-only. It replaces the old Home page and the Browse tab and can't be closed or moved. The sidebar is not shown on the Library tab itself.
- **Layered surfaces:** the tab strip and sidebar sit on the base layer; the reader is one raised surface (rounded corner, hairline edge); the details panel is a third tone. Text uses three greys: titles, secondary, and tertiary for dates and counts.
- **Search** stays in the tab row (Ctrl+K, collapsing to an icon when tabs are crowded). Typing in the Library searches it in place; Search tabs keep separate searches.
- **Overview** (the former Home: stats, languages, recent, favorites, frequently copied) is in the account menu and the palette.
- Windows Blue accent (#005FB8 in light, #60CDFF in dark); other accents remain in Settings. Native Windows title bar that follows the theme.

## Library

- **Sections:** All gists, Starred, Favorites, Recently viewed, Most copied, Unsaved drafts (reopen kept drafts), then Collections (new / manage) and the sync status. While searching, the sections show your recent searches instead of collections.
- **List rows** (64 px; **Compact** 42 px with one line): the title (with `.txt` / `.md` hidden), an **excerpt** (the first real sentence: headings, separators, code blocks and title repeats are skipped; cheat sheets show their section headings), type, collection (once you have one), the date, and **Copy**. Copy is a quiet icon that becomes a filled **Copy** button on the hovered or selected row, then **Copied**. The tooltip has the full filename, type, visibility and date.
- **Cards** (the former Browse view): title (2 lines), excerpt (3 lines), collection, date and a **Copy** button.
- **View menu:** List / Cards; Comfortable / Compact rows; Show excerpts (on); Show file extensions (off); Type and collection columns. The same settings are in *Settings → Library*.
- **Sort** (recently updated or created, title, recently opened, most copied; click Title or Updated to sort and reverse) and **Group by** (none, date, type, visibility, collection). **Filters**: visibility, starred, language, tags, collections, files, dates; active filters are chips.
- **Keyboard:** ↑/↓, Home/End, PgUp/PgDn, Enter (preview tab), Alt+Enter (new tab), **Ctrl+Enter (copy)**, Shift+Enter (Markdown), type to search. Click opens, Ctrl/middle-click opens in the background (the Library stays in front); Alt+click keeps the tab.
- Gists opened from the Library open as tabs at the end of the row, in the order you open them.
- Virtualized: smooth with 5,000+ gists. Filter, sort, section and scroll position are remembered.

## Tabs

- **Open:** a click or Enter opens the gist in the **preview tab** (italic title, announced as "preview"). The next gist you open replaces it.
  - Double-clicking, editing, pinning or pressing Alt+Enter turns it into a normal tab.
  - **A preview tab that holds edits is never replaced.**
  - Preview tabs can be turned off in *Settings → Behavior*.
- **New tab:** **Ctrl+click** or **middle-click** opens a gist in a background tab. **Alt+Enter** opens it in a new tab and focuses it.
- **No duplicates:** opening an already-open gist switches to its tab.
- **Close:** ×, middle-click on the tab, or **Ctrl+W**. Closing a tab with unsaved changes asks: **Save to GitHub / Keep draft and close / Discard… / Cancel**. Discard asks for confirmation again.
- **Tab right-click menu:** Close others, Close to the right, Close saved tabs. Bulk close skips pinned tabs and tabs with unsaved changes.
- **Pin:** pinned tabs show their title (up to 150 px) with a small pin dot, sit at the left, and survive bulk close.
- **Widths:** tabs are 132–232 px. When they don't fit, the strip scrolls (mouse wheel, Ctrl+Tab; a fade marks the cut edge) and ⌄ shows the tab count, instead of shrinking titles to a few letters. Tabs show a file icon; the full title and language are in the tooltip and the accessible name.
- **Reorder:** drag a tab, or press Ctrl+Shift+PgUp/PgDn.
- **Switch:** Ctrl+Tab / Ctrl+Shift+Tab, Ctrl+PgUp/PgDn, Ctrl+1–8, and Ctrl+9 for the last tab.
- **Find a tab:** **Ctrl+Shift+A** opens a searchable switcher. The ⌄ overflow menu lists all tabs. In the palette, type `@` to search open tabs.
- **Reopen:** Ctrl+Shift+T reopens closed tabs (the last 25), with their view state.
- **Back/forward:** Alt+←/→ or the mouse back/forward buttons revisit tabs and files. In edit mode, the editor keeps Alt+arrows.
- **Restore:** tabs, pins, the active tab, the active file per tab, reading and code scroll positions, view mode, details-panel state and every Search tab are restored after a restart.
  - Only the active tab loads at startup.
  - *Settings → On startup* can open the Library instead (pinned tabs and drafts are always kept).

## Reader (gist tab)

- **Layout:** left-aligned and full width. Text starts 28 px from the reader's left edge (20 px when the reader is narrower than 700 px). The **header stays fixed** while the text scrolls, in every view.
- **Header:** the title (20/28 px, up to two lines; the full title and filenames are in its tooltip), a caption (collection · Secret/Public · updated · language for code · filename when it says more than the title · size · copied N times · owner), then **one toolbar**: **Copy** (primary, first; "Copy file" for multi-file gists) with a ▾ menu of every copy option, Edit (your own gists) or Fork, Star, Bookmark … the view's toggles (*Copy selected text* when text is selected, **Word wrap**, **Monospace** in Raw), **Raw | Preview | Code** (plus **Formatted** for JSON), **Comments N**, **History** and ⋯. In a reader under 820 px, Comments and History become icons.
- **File row:** file tabs for multi-file gists (in every view), and in Code view the filename and cursor position.
- **Views** (the choice is remembered per file; nothing is detected from file contents):
  - **Raw** — the default for plain text (`.txt`, GitHub's "Text", unclassified extension-less files) and Markdown. The file exactly as stored: Markdown syntax, every line break, blank line, tab and trailing space; no rendering, highlighting or line numbers. Proportional font (code size + 2 px, 15/24 by default) or **Monospace** (no ligatures, for ASCII tables). Soft wrap on by default. Find (Ctrl+F), selection and *Copy selected text* work.
  - **Preview** — rendered Markdown (Markdown files only), left-aligned under the header. Width: *Narrow* 600, *Comfortable* 680, *Wide* 860 (default), *Full width*; font Segoe UI or serif; 16/26 px by default (code size + 3 px).
  - **Code** — the default for programming files: syntax highlighting, line numbers, folding, find, editor themes; full width.
  - *Settings → Reading → Open Markdown files in* chooses Raw (default) or Preview.
  - No view changes the file: every copy action uses the stored bytes.
- **⋯ menu:** Details & info, Reload, then the options of the current view (Raw: monospace, wrap; Preview: width, font; Code: word wrap, line numbers, fold/unfold all) and text size.
- **Search matches** open in the file's view: Raw and Code select the match and prime Ctrl+F; Preview highlights it and scrolls to it (or switches that file to Raw if the match isn't visible as text).
- **Comments, History and Info** — closed by default; Comments, History or ⋯ → Details & info open them on that section (**Ctrl+Alt+B** toggles). A segmented switch moves between them. Comments: compact *Add comment* (the composer opens on demand), 24 px avatars, hairline separators, a visible **Copy** button on each comment (exact text), "Comments are public on GitHub". **Comment titles (1.2.3):** one line above each comment, kept on this PC only (comments on GitHub are never changed). Built-in rules by default (instant; prompts, headings, steps, links, code); optionally a text model already installed in **Ollama on this PC** (127.0.0.1 only, never cloud models; GistDock downloads nothing). Titles are made only for the open gist's comments, cached until a comment is edited, and pending work is cancelled when the panel closes or another gist opens. ⋯ → *Rename title…* (your title is never replaced) and *Regenerate title*. *Settings → Comments* turns titles off or picks the model. Titles are not searchable: GistDock has no comment search. History (diffs) and Info (sharing URLs, embed, tags, collections, local stats, forks).
  - **Side by side** with the reader when the reader keeps at least 640 px beside a 360 px panel (windows of about 1320 px and wider with the default sidebar). The panel is resizable (320–560 px; double-click resets).
  - **In place of the reader** otherwise, under a bar with **Back to reader**, the gist title and the switch. Back to reader, **Esc**, or the same button again return to the text with its scroll position, text selection and focus. Esc from a comment you are writing asks first.
  - The decision uses the space actually beside the sidebar, never the window width alone, with 24 px of hysteresis while resizing. Opening details never moves, hides or shrinks the sidebar, and details never float over the text. Widening the window moves them beside the reader and keeps their state.
- **Banners** for offline, stale cache, binary, truncated (more than 1 MB) and too-large (more than 10 MB) files.

## Editing and drafts

- **Edit in the tab** (Ctrl+E). The editor has: description, file tabs with a ● for modified files, add / import / paste / rename / remove (with restore), and Ctrl+S to save to GitHub.
- **New gist** (Ctrl+N or +) opens as a draft tab. **Secret** is the default and is explained: secret means unlisted, not private.
- **Drafts are saved locally** 750 ms after typing stops, and immediately on tab switch, window blur or hide, and before quitting.
  - The status reads **"draft saved locally HH:MM:SS"** only after the database confirmed the write.
  - Failed writes show **"Not saved locally: …"** and are retried.
- **Crash recovery:** drafts reopen in tabs marked ● after a crash or restart, with a "Recovered N unsaved drafts" notice. Drafts kept by "Keep draft and close" are listed under **Unsaved drafts** in the Library (and the gist sidebar).
- **A draft is deleted only** after GitHub confirms the save, or on an explicit, confirmed Discard.
- **Conflicts:** if the gist changed on GitHub, saving offers *Apply my changes on top of the latest version*, *Discard my edits and load the latest version*, or *Keep editing*.
- **Deleted on GitHub:** saving offers *Save as a new **secret** gist* or *Discard*.
- **Files that can't be edited** (truncated, too large or binary) are locked and never sent back.

## Copy (unchanged guarantees)

- **Every copy of saved content goes through the backend.** You always get the complete, byte-exact file (CRLF, tabs and Unicode preserved). Copy is refused for incomplete, binary or stale content.
- **Where to copy from:**
  - the gist toolbar's primary **Copy** button (split menu with every option)
  - **Copy** on every Library row and card, Copy in the gist sidebar and search results, and Copy in the search preview
  - Ctrl+Shift+C, Ctrl+Enter in lists, the selected-text copy, the palette, and the quick window
- **Copy options:** file, all files (with separators), Markdown code block(s), gist URL, raw URL, embed.
- **Saved vs draft:** while editing, **Copy saved** copies the GitHub version. A separate amber **Copy draft** copies your unsaved text exactly as typed, and confirms "not on GitHub".

## Gist sidebar

- **Header:** a filter field ("Filter 104 gists", content search included) with **one Sort and filter button** (sort, group, visibility, starred, language, tags, collections, files, dates; active filters show as chips), then scope tabs **All · Starred · Favorites · Recent** with counts. While the filter hides gists, a line shows "N of M gists" with **Clear filters** (clears the text and filter chips, keeps sort and grouping). The sidebar's filter text is its own: a Library search never filters the sidebar, and the sidebar filter never filters the Library.
- **Rows (Comfortable):** the title at 14/20 px regular, up to two lines, with the date on the right; a language label (MD, JS, SQL…) only when it isn't plain text, then star and bookmark markers. A content match shows its line under the title, unless the title already explains the match. **Compact** (*Settings → Library → Rows*): one-line rows; the full title is in the tooltip and the accessible name.
- **Copy:** a 24 px Copy button replaces the date on hover, on keyboard focus and on the open gist. It uses the same byte-exact copy as everywhere; **Ctrl+Enter** copies the focused row (named on the row for screen readers).
- **One selected state:** the open gist has a subtle fill and an accent pill. Keyboard focus is a 2 px accent ring, shown only while the list is driven from the keyboard.
- **Groups:** quiet labels with counts (for example This week, Older), no chevrons; click a label to fold the group.
- **Collections:** one row at the bottom (+ for a new collection); with collections it expands upwards to list them. Unsaved drafts appear above it when there are any.
- Opening a gist from the sidebar over the reader closes it; Ctrl/middle-click opens in the background and keeps it open.

## Search

- **Ctrl+K** (the search field in the tab row): open tabs, gists with the matching line, commands, and recent searches. Prefixes: `>` for commands, `@` for tabs.
- **In the Library:** type in its search field (**Ctrl+F** on the Library). Results replace the list in place: grouped by gist with the matching lines highlighted, **match case** and **whole word**, **All / Titles / Contents**, filters and qualifiers (`lang:` `tag:` `ext:` `file:` `is:`). It searches the current section. **Open in new tab** keeps the search as its own Search tab.
- **Search tabs** (**Ctrl+Shift+F**, or **+** in the tab row): any number can stay open, each with its own query, options, filters, folded groups and scroll position, restored after a restart. They search all gists.
- **Preview** on windows **1280 px and wider**: the file around the selected match, with **Copy** and **Open**. Drag its edge to resize; hide or show it (also *Settings → Library → Search preview*).
- **Opens the exact file and line** with the match selected and pre-filled for F3. ↑/↓, Enter (open at the line), Alt+Enter (new tab), Ctrl+Enter (copy), ←/→ fold.
- **Within the open file:** Ctrl+F in Code view. **Across open tabs:** Ctrl+Shift+A.
- **Local only.** GitHub's API has no full-text gist search, so nothing is sent to GitHub. When contents aren't fully cached, search (and a ⚠ by the sync status) say so ("Contents indexed for X of Y gists"), with **Cache contents now**. Contents beyond 512 KB per file aren't indexed.

## Keyboard

| Keys | Action |
|---|---|
| Ctrl+K, Ctrl+N, Ctrl+R, Ctrl+Shift+C, Ctrl+E, Ctrl+D, Ctrl+, | As in v1.0 (palette, new, sync, copy, edit, bookmark, settings) |
| **Ctrl+B** | Hide or show the gist sidebar; in narrow windows (or with the sidebar setting off) it opens over the reader and Esc returns to reading. |
| **Ctrl+Shift+L** | Open the Library (it used to switch Browse between cards and table; the layout is now in the Library's View menu) |
| **Ctrl+F** | Search the Library (on the Library) or the gist sidebar (elsewhere); Find in file inside Code view |
| **Ctrl+1** | The Library (always the first tab); Ctrl+2…8 and Ctrl+9 for the other tabs |
| **Lists:** Enter / **Ctrl+Enter** / Shift+Enter / Alt+Enter | Open (preview) / **copy** / copy Markdown / open in a new tab |
| Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Shift+T, Ctrl+Shift+A, Ctrl+Shift+F, Alt+←/→, Ctrl+Alt+B | Tabs, new search tab, navigation, details (customizable) |
| Ctrl+PgUp/PgDn, Ctrl+Shift+PgUp/PgDn, Ctrl+S, F11, Esc | Fixed |

Editor-reserved keys (Ctrl+C/V/X/A/Z/Y/F/D/Shift+L/…) are never taken while typing. The quick-access window keeps its v1.0 keys: Enter copies, Shift+Enter copies Markdown, Ctrl+Enter opens the gist in GistDock.

## Sign-in

- **Connect with GitHub CLI**: uses your existing `gh` login with no setup. It detects `gh`, lists its github.com accounts (active one preselected), and warns about a missing `gist` scope. If `gh` is missing or logged out, it shows the command to run and a **Check again** button. It never installs anything or logs in for you. The token stays in memory. See [GITHUB_CLI.md](GITHUB_CLI.md).
- **Sign in with GitHub** (GitHub App device flow): unchanged.
- An expired or revoked session shows the reason in the banner. **Reconnect** offers both methods, and cached data and drafts are kept.
- Settings → Account shows how the account is connected.

## Unchanged from 1.0

- GitHub App device flow; tokens in Credential Manager; refresh without a client secret.
- Sync with ETags, `since`, rate-limit handling and offline cache. Every manual Sync (sync footer, account menu, tray, Ctrl+R) reconciles the whole listing, so new, changed and deleted gists show at once; background syncs reconcile deletions hourly. Syncs never overlap.
- Comments with @mention replies; collections and smart collections, tags, favorites (now with a **bookmark** icon; 📌 means a pinned tab).
- Activity log, settings, metadata backup and restore, tray, autostart, global quick-access window, NSIS and MSI installers.

## Known limitations

See [README](../README.md#limitations).
