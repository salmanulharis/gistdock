# Changelog

## 1.2.3 (8 December 2026, GitHub release `v1.2.3`)

Comment titles: a one-line title above each comment, so a long list of prompts and notes can be scanned at a glance. Titles are **local metadata on this PC only**: comments and gists on GitHub are never changed, and the comment's text, Copy, Edit and Reply work exactly as before.

### Titles
- **Built-in titles by default:** instant rules, with no model and no network. They are tuned for instruction-style prompts ("Conduct comprehensive research to identify the best trending topics for my newsletter…" → *Research Trending Topics for Newsletter*), Markdown and ALL-CAPS headings, setext headings, numbered and bulleted steps, links (repository names) and code (language and the call or file it uses). Generic headings such as *Overview* or *Context:* are skipped, and a heading that only appears after the opening prose is treated as a section, not the title.
- **Optional local AI with Ollama:** *Settings → Comments → Generate titles with* lists the text models already installed in Ollama on this PC. GistDock never downloads, bundles or installs a model or service.
  - **Local only:** requests go to `127.0.0.1` (a literal loopback address, never a host name), with no proxy and no redirects followed. Cloud models (`…-cloud`, or any model with a remote host) and embedding models are never listed or used, even if one is typed into the settings file.
  - **Untrusted input:** the comment is sent as a delimited excerpt (first 600 characters) with an instruction to treat it as data. Replies are validated: one line of 2–9 words and at most 70 characters, with no links, markup or code characters, and no refusals. Anything else is discarded and the built-in title stays.
  - **Light on the PC:** one comment at a time, using a quarter of the CPU threads (2–4), at most 24 output tokens, and the model is unloaded by Ollama 2 minutes after the last title.
  - **Graceful fallback:** when Ollama is not running, is too slow (90 s), or the model was removed, the built-in title stays and GistDock waits 2 minutes before trying again. *Regenerate title* retries at once.
- **Only for the open gist:** titles are made when that gist's Comments panel opens. Switching to another gist or closing the panel cancels pending generation, including a request already running.
- **Cached:** each title is stored with a fingerprint of the comment's text and is reused until the comment is edited; deleted comments lose their titles.
- **Your titles win:** *⋯ → Rename title…* (Enter saves, Esc cancels, empty returns to an automatic title). A renamed title is never replaced, even if the comment is edited later or a generated title arrives late. *⋯ → Regenerate title* returns to an automatic title.
- **Quiet UI:** the title is one 14 px semibold line under the author row; its tooltip shows the full title and where it came from. No badges or spinners. *Settings → Comments → Comment titles* turns titles off completely.
- **Search:** GistDock has no comment search (comments are loaded from GitHub when the panel opens and are not indexed), so titles are not searchable yet.

### Database
- Schema **v3** adds one table, `comment_titles` (per account; no existing table or column changes). The database is backed up to `gistdock.db.bak-v2` before the upgrade, and 1.2.2 can still open it ([details](docs/MIGRATION.md)).

## 1.2.2 (8 December 2026, not released)

Synchronization fixes. The approved UI is unchanged; the only visible addition is a **Clear filters** link in the gist sidebar's existing "N of M gists" line.

### Root cause (investigated against the real account)
GitHub, the local database and the sidebar were compared: the database matched GitHub exactly (same ids and `updated_at`) and the sidebar refreshed after every sync, both with the window open and closed to the tray. What made the latest gists look missing:
- **The Library search silently filtered the sidebar.** Both used one shared, persisted text. A Library search (here `aud`) stayed applied to the sidebar, even after a restart, and hid the newest gists.
- **Manual Sync never removed deleted gists.** Every manual Sync (sync footer, account menu, tray, Ctrl+R) was incremental (`/gists?since=`), which cannot report deletions; only the daily full sync removed them.
- **Content matches went stale after a sync.** While a filter or Library search was active, content-search results were not refreshed after a sync, so a synced gist that matched only by its contents stayed hidden.

### Fixed
- **Library search and sidebar filter are independent.** Each has its own text (per section), remembered separately; sort, filters and grouping stay shared preferences. One-time update: a saved shared text moves to the Library search (it almost always came from there); the sidebar starts unfiltered.
- **Active sidebar filters are easy to spot and clear:** whenever the filter hides gists, the "N of M gists" line shows a **Clear filters** link that clears the text and filter chips and keeps sort and grouping.
- **Every manual Sync reconciles the whole listing**, so new, changed and deleted gists all show at once. Unchanged listing pages are conditional `304`s, which don't count against the API rate limit. Shift+click is still the explicit full sync that is always logged.
- **Background syncs reconcile deletions hourly** (was every 24 h); between those they stay incremental.
- **No overlapping syncs:** a manual Sync that arrives while another sync (background or *Cache contents*) runs now waits for it and then runs once, instead of being dropped; a second request from the tray or Ctrl+R while one is pending is ignored.
- **Accurate counts:** a sync reports only gists that are new or changed (by `updated_at`), so re-downloaded but unchanged listing pages no longer show as "100 fetched".
- **Content search** results (sidebar filter, Library search, Search tabs) refresh after every sync.

## 1.2.1 (2 December 2026, GitHub release `v1.2.1`)

A copy-first workspace (approved design B "Fixed header" from [docs/design/gist-workspace-2026-12-02.html](docs/design/gist-workspace-2026-12-02.html)). 1.2.0 reduced the clutter but its centred 680 px column made the reader feel like an article page. The sidebar, tabs, Library, search, comments, history, editing and the responsive details panel are unchanged.

### Workspace
- **Left-aligned, full width.** The title, caption and toolbar span the reader; text starts 28 px from its left edge (20 px in a reader narrower than 700 px). No centred column.
- **Fixed header.** Title (20/28 px, up to two lines), caption and toolbar stay on screen while the text scrolls, in every view. **Copy stays first in the toolbar**, as before.
- **Three views: Raw · Preview · Code.**
  - **Raw** shows the file exactly as stored: Markdown syntax, spacing, indentation, tabs, trailing spaces and line breaks, with no formatting, highlighting or line numbers. Proportional font by default (15/24 px); a **Monospace** toggle on the toolbar. **Word wrap** toggle on the toolbar (on by default). Find (Ctrl+F) and *Copy selected text* now work here too.
  - **Preview** renders Markdown (Markdown files only), left-aligned at **860 px** by default; Narrow 600, Comfortable 680, Wide 860, Full width. 16/26 px; optional serif.
  - **Code** keeps highlighting, line numbers, folding and find, now across the full width.
  - Plain text and Markdown open in **Raw**; programming files in **Code**. *Settings → Reading → Open Markdown files in* switches Markdown to Preview. A view picked for a file is kept per tab.
- **⋯ menu:** the options of the current view are listed directly (no *View options* submenu).
- **Search results** open in the file's own view: Raw (and Code) select the match; Preview highlights it and scrolls to it, or switches that file to Raw when the match isn't visible as text.
- **Comments:** each comment has a visible **Copy** button (exact text, with a check mark for 1.4 s). It used to be in a ⋯ menu.
- **Tabs:** the active tab widens to show its title, up to 320 px; the others keep 132–232 px.

### Fixed
- **Scroll position in Code view (and now Raw) was lost when switching tabs:** the editor saved its position after React had removed it, which read 0. It now keeps the last position seen.
- **Line numbers failed contrast** (a 70% grey mix); they now use the tertiary text colour (4.5:1 or better) in both themes and editor themes.
- A submenu in ⋯ closed itself after choosing an option that re-rendered the view (found while testing; the options are now inline).

### Stabilization (before commit)
- **Native test flake fixed at the root.** The crash-recovery draft test sometimes timed out waiting for the editor: *Edit* reloads the gist from GitHub first, and the isolated e2e build simulates "offline" with an unreachable local port. On Windows a refused localhost connection takes about 2 s, twice with the client's retry, so opening the editor took about 5 s, right at the test's limit. e2e builds now fail those requests at once with the same *offline* error (`GitHubClient::send`, compiled only with the `e2e` feature; release builds are unchanged). Native runs went from about 24 s to 17 s and passed 10 out of 10 in a row.
- **Native tests no longer collide with an installed GistDock.** The test app shared the installed app's WebView2 profile folder, so its debugging port was ignored whenever GistDock was running. The harness now gives the test app its own profile (`WEBVIEW2_USER_DATA_FOLDER`). (1.2.0's notes blamed single-instance handling; that plugin is already off in e2e builds.)
- Removed dead code left by the reader redesign: the unused `isReadableFile` helper and its test, and the unused `.no-ligatures` style.

### Settings and data
- New keys `markdownView` (`raw`) and `rawWrap` (`true`); `readingMono` now means the Raw font. One-time update (`uiLayout: 3`): `readingWidth` moves from `comfortable` (the old default) to `wide`; any other choice is kept. No key removed; no database change.

## 1.2.0 (2 December 2026, not released separately; included in 1.2.1)

A refinement of the familiar layout (design B "Layered"). The sidebar, Chrome-style tabs, reader and every feature are where they were; the change is spacing, typography, hierarchy and less clutter. Approved design: [docs/design/ui-refinement-2026-12-02.html](docs/design/ui-refinement-2026-12-02.html).

### Layout and look
- **Gist sidebar beside the reader by default** (320 px; drag 280–520, double-click the edge to reset; Ctrl+B hides and shows it). It stays docked down to about 900 px windows (it used to disappear below 1000 px).
- **Sidebar:** filter field with one *Sort and filter* button, scope text tabs with counts, 14/20 regular titles (up to two lines) with the date on the right, no TXT badge for plain text, one *Collections* row at the bottom. About 13 rows fit at 1320 × 840 instead of 7. *Compact* density gives one-line rows.
- **Copy in the sidebar** replaces the date on hover, on keyboard focus and on the open gist. Same byte-exact copy path as before.
- **Reader:** title (24/32) → meta caption → one toolbar (Copy · Edit · Star · Bookmark … Reading/Code · Comments · History · ⋯). Monospace and view options moved into ⋯ › View options. Reading text 17/28 px in a **680 px centred column** (about 90 characters). Widths: Narrow 600, Comfortable 680, **Wide 860 (new)**, Full.
- **Tabs:** 40 px strip; tabs 132–232 px that scroll with an edge fade instead of shrinking to a few letters; a file icon instead of TXT/MD badges (language in the tooltip); icon-only Library tab; pinned gists show their title.
- **Comments, History, Info:** segmented switch, compact *Add comment*, 24 px avatars, hairline separators. Side by side with the reader only when the reader keeps 640 px; otherwise **in place of the reader** under *Back to reader* (Esc also returns). The reader keeps its scroll position and text selection; the sidebar never changes. 24 px hysteresis avoids flicker while resizing. Panel 360 px (drag 320–560).
- **Theme:** layered surfaces (base, reading surface with a rounded corner, details panel), fewer 1 px lines, a three-step text ramp (title, secondary, tertiary). Dark and light.

### Fixed
1. Filtering the sidebar with content matches made rows overlap.
2. The keyboard cursor and the open gist could both look selected.
3. The details panel floated over the text whenever the window was under 1200 px.
4. The docked list disappeared without notice below 1000 px, and the tab strip showed a scrollbar.
5. A filtered row's match line repeated the title.
6. Tab titles were cut to a few letters.
7. Accessibility: sidebar Copy is shown on keyboard focus; rows name Ctrl+Enter.
8. Accessibility: the new tertiary grey meets 4.5:1 on its surfaces (axe contrast scans pass).
9. Accessibility: truncated tab and row titles keep the full title in the tooltip and accessible name.
10. Accessibility: in-place details put focus on *Back to reader* and return it to the opening button; Esc from a comment being written asks first.
11. A `createRoot()` warning in the dev log during UI tests.

### Settings and data
- One-time settings update: the sidebar is switched on; sidebar 340 → 320 px and details panel 340 → 360 px **only if they were still the 1.1 defaults**. Other values are kept; no setting is removed. "Keep library docked" is now labelled "Show gist sidebar beside the reader".
- No database, sync, authentication or GitHub changes. Copy semantics are unchanged.

## 1.1.0 (1 December 2026)

Library + Reader, Chrome-style tabs, in-tab editing with crash-safe drafts, GitHub CLI sign-in, database v2. See [docs/FEATURES.md](docs/FEATURES.md).
