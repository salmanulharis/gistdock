# Features (v1.1 with the Library + Reader layout)

This file describes what is implemented in version 1.1.0, as installed and verified on 1 December 2026. For planned changes, see [NEXT_STEPS.md](NEXT_STEPS.md). Nothing described there is implemented yet.

## Layout

```
Top row   Library panel (Ctrl+B) · ‹ › │ [Library] Chrome-style tabs · ⌄ all tabs · + new search │ Search or jump (Ctrl+K) · account
Library   sections and collections │ All gists · search field · Sort · Filters · View │ list (or cards) with excerpts and Copy
Reader    meta line · title · Copy ▾ · Edit · ☆ · bookmark · Comments · History · ⋯ │ file · View options · Reading | Code │ text
```

- **The Library is a tab**, pinned and always first (**Ctrl+1**, **Ctrl+Shift+L**). It replaces the permanent sidebar, the old Home page and the Browse tab. It can't be closed or moved.
- **Readers have no sidebar.** **Ctrl+B** slides a *quick library* over the reader; **Esc** returns to the same tab, scroll position and selection (the reader stays loaded underneath). *Settings → Library → Keep library docked* (off by default) keeps a list beside readers instead; Ctrl+B then shows or hides it.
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
- **Pin:** pinned tabs show as an icon, sit at the left, and survive bulk close.
- **Reorder:** drag a tab, or press Ctrl+Shift+PgUp/PgDn.
- **Switch:** Ctrl+Tab / Ctrl+Shift+Tab, Ctrl+PgUp/PgDn, Ctrl+1–8, and Ctrl+9 for the last tab.
- **Find a tab:** **Ctrl+Shift+A** opens a searchable switcher. The ⌄ overflow menu lists all tabs. In the palette, type `@` to search open tabs.
- **Reopen:** Ctrl+Shift+T reopens closed tabs (the last 25), with their view state.
- **Back/forward:** Alt+←/→ or the mouse back/forward buttons revisit tabs and files. In edit mode, the editor keeps Alt+arrows.
- **Restore:** tabs, pins, the active tab, the active file per tab, reading and code scroll positions, view mode, details-panel state and every Search tab are restored after a restart.
  - Only the active tab loads at startup.
  - *Settings → On startup* can open the Library instead (pinned tabs and drafts are always kept).

## Reader (gist tab)

- **Layout:** a left-aligned reading column, about **900 px** wide by default (*Narrow* ~720 px, *Full width*), never a narrow centered column. In Reading view the title, toolbar and text scroll together as one document.
- **Header:** a meta line (collection · type · Secret/Public · files · updated · copied N times), the title (27 px, extension hidden; the full filename is in the file row), then one toolbar: **Copy** (primary; "Copy file" for multi-file gists) with a ▾ menu of every copy option, Edit (your own gists) or Fork, Star, Bookmark, **Comments**, **History** and ⋯.
- **Reading font:** Segoe UI (default) or an optional **serif** (*View options* or *Settings → Reading*). Reading text is 16 px by default and follows *Text size*.
- **File row:** the full filename and size (file tabs for multi-file gists) and a **Reading | Code** switch (plus **Formatted** for JSON).
  - **Reading view** is the default for Markdown (rendered) and plain text (`.txt`, GitHub's "Text", unclassified extension-less files). Plain text keeps every line break, blank line, tab and space, and wraps to the window. **Monospace** (next to the switch, or *Settings → Reading*) shows it in the code font without ligatures, for ASCII tables and aligned columns.
  - **Code view** is the default for programming files: syntax highlighting, line numbers, find (Ctrl+F). The choice is remembered per file.
  - Nothing is detected from file contents; the defaults follow the language and file extension only.
  - Reading view never changes the file: every copy action uses the stored bytes.
- **View options** (sliders icon): reading width, reading font, find in file, word wrap, line numbers, fold/unfold all, monospace for plain text, text size. Word wrap is also a button in Code view. **Copy selected text** appears when text is selected.
- **Details panel** — closed by default; Comments, History or ⋯ → Details & info open it on that section (Ctrl+Alt+B toggles it). Resizable; an overlay below 1200 px. Comments (Add comment opens the composer on demand), History (diffs), Info (sharing URLs, embed, tags, collections, local stats, forks).
- **Banners** for offline, stale cache, binary, truncated (more than 1 MB) and too-large (more than 10 MB) files.

## Editing and drafts

- **Edit in the tab** (Ctrl+E). The editor has: description, file tabs with a ● for modified files, add / import / paste / rename / remove (with restore), and Ctrl+S to save to GitHub.
- **New gist** (Ctrl+N or +) opens as a draft tab. **Secret** is the default and is explained: secret means unlisted, not private.
- **Drafts are saved locally** 750 ms after typing stops, and immediately on tab switch, window blur or hide, and before quitting.
  - The status reads **"draft saved locally HH:MM:SS"** only after the database confirmed the write.
  - Failed writes show **"Not saved locally: …"** and are retried.
- **Crash recovery:** drafts reopen in tabs marked ● after a crash or restart, with a "Recovered N unsaved drafts" notice. Drafts kept by "Keep draft and close" are listed under **Unsaved drafts** in the Library (and the quick library).
- **A draft is deleted only** after GitHub confirms the save, or on an explicit, confirmed Discard.
- **Conflicts:** if the gist changed on GitHub, saving offers *Apply my changes on top of the latest version*, *Discard my edits and load the latest version*, or *Keep editing*.
- **Deleted on GitHub:** saving offers *Save as a new **secret** gist* or *Discard*.
- **Files that can't be edited** (truncated, too large or binary) are locked and never sent back.

## Copy (unchanged guarantees)

- **Every copy of saved content goes through the backend.** You always get the complete, byte-exact file (CRLF, tabs and Unicode preserved). Copy is refused for incomplete, binary or stale content.
- **Where to copy from:**
  - the gist toolbar's primary **Copy** button (split menu with every option)
  - **Copy** on every Library row and card, ⧉ in the quick library and search results, and Copy in the search preview
  - Ctrl+Shift+C, Ctrl+Enter in lists, the selected-text copy, the palette, and the quick window
- **Copy options:** file, all files (with separators), Markdown code block(s), gist URL, raw URL, embed.
- **Saved vs draft:** while editing, **Copy saved** copies the GitHub version. A separate amber **Copy draft** copies your unsaved text exactly as typed, and confirms "not on GitHub".

## Quick library (Ctrl+B) and docked list

- Two-line rows: titles wrap instead of being cut off, with the date, collection and star/bookmark/public markers below. Copy on hover. Section switcher (All / Starred / Favorites / Recent), search with filters, sort and grouping, collections, unsaved drafts, and **Open Library**.
- Opening a gist from it closes it; Ctrl/middle-click opens in the background and keeps it open.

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
| **Ctrl+B** | Quick library over the reader (with *Keep library docked*: show/hide the docked list). Esc returns to reading. |
| **Ctrl+Shift+L** | Open the Library (it used to switch Browse between cards and table; the layout is now in the Library's View menu) |
| **Ctrl+F** | Search the Library (on the Library) or the quick library (elsewhere); Find in file inside Code view |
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
- Sync with ETags, `since`, rate-limit handling and offline cache.
- Comments with @mention replies; collections and smart collections, tags, favorites (now with a **bookmark** icon; 📌 means a pinned tab).
- Activity log, settings, metadata backup and restore, tray, autostart, global quick-access window, NSIS and MSI installers.

## Known limitations

See [README](../README.md#limitations).
