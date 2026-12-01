# Next steps

Status as of 2 December 2026. The installed version is **1.1.0** with the Library + Reader layout.

This document is the handover for the next session. It holds:
- the approved design and its decisions,
- the confirmed UI and accessibility issues,
- the implementation requirements, with the code locations to change,
- the tests to update or run.

The investigation does not need to be repeated.

Every item has one of these labels:

| Label | Meaning |
|---|---|
| **Done** | Implemented, tested and in the installed build |
| **Approved** | Design approved by the owner on 2 December 2026; implementation still needs the owner's go-ahead |
| **Bug** | Confirmed in the installed app; not fixed yet |
| **Accessibility** | Accessibility issue or requirement |
| **Idea** | Not designed yet; needs discussion first |
| **Decided: no** | Discussed and rejected; don't propose it again |

> **Implementation has not started.** The owner approved design B as the preferred direction. The owner will give explicit approval before any code change, build, install or release.

---

## 1. UI/UX refinement: design B "Layered" (Approved, waiting for go-ahead)

### 1.1 Direction

- **Keep the familiar layout:**
  - a proper, resizable gist sidebar beside the reader;
  - Chrome-style tabs;
  - a comfortable reader;
  - one-click Copy;
  - all existing search, collections, favorites, drafts, comments, history and shortcuts.
- **The goal is breathing room:** spacing, typography, visual hierarchy and less clutter. The interface should feel calm, readable and professional on Windows 11, especially in dark mode.
- **Not the goal:**
  - removing, shrinking or auto-hiding the sidebar;
  - adding panels;
  - chat-style layouts;
  - oversized cards or heavy rounding;
  - IDE-like density.
- Breathing room does not mean empty space. Simplicity does not mean hiding features.

### 1.2 Owner's decisions (2 December 2026)

1. **Design B "Layered"** is the default look. **Design C** becomes the *Compact* density option: same look, one-line rows.
2. **Sidebar:**
   - visible by default;
   - resizable;
   - about **320 px** wide;
   - switched on for the owner's installation too.
3. **Sidebar Copy** appears on **hover**, on **keyboard focus** and on the **selected (open) gist**.
4. **Reading column:**
   - **680 px** is the comfortable default;
   - the width stays adjustable: Narrow 600, Comfortable 680, Wide 860, Full.
5. **Preserve the existing layout and functionality.** The work is about breathing room, typography, spacing and visual hierarchy.
6. **Comments, History and Info** follow the responsive rule in 1.3: docked beside the reader when there is room, otherwise in place of the reader with **Back to reader**.

### 1.3 Responsive rule for Comments, History and Info

The previous proposal docked a 300 px panel at 1100 px, which left the reader 480 px. The owner rejected it as congested.

**The rule**

- **Base it on the actual available space:** `space = window width − sidebar width` (the sidebar width is 0 when it is hidden). Never use the window width alone.
- **Side by side** (sidebar + reader + details) when `space ≥ panelWidth + 640`. With the defaults (sidebar 320, panel 360) this means windows of **1320 px and wider**. A reader of 640 px gives about a 584 px line (roughly 80 characters).
- **In place of the reader** otherwise:
  - The details take the reader's area, under a bar containing **Back to reader**, the gist title and the Comments / History / Info switch.
  - The details content uses the same centred 680 px column as the reader.
- **The sidebar is never hidden, moved or shrunk** because a details panel opens.
- **Details never float over the text.** This replaces the current overlay below 1200 px.
- **Hysteresis:** switch from "in place" back to "side by side" only when the space exceeds the threshold by **24 px**. This avoids flicker while the window or sidebar is resized.

**Returning to the reader**

- **Back to reader**, **Esc**, or pressing the same Comments or History button again.
- **Preserve the reader's scroll position and text selection.** Keep the reader mounted but hidden (for example with `hidden` or `display:none` on its container), never unmounted, while the details replace it.
- Widening the window while details are open moves them to the side and keeps their state: section, scroll and the open comment composer.

| Window | Sidebar | Space | Details | Reading line |
|---|---|---|---|---|
| 1920 | 320 | 1600 | Side by side, panel 360, reader 1240 | 680 px |
| 1320 | 320 | 1000 | Side by side, panel 360, reader 640 | 584 px |
| 1100 | 320 | 780 | In place of the reader, Back to reader | 680 px after Back |
| 1320, sidebar dragged to 420 | 420 | 900 | In place of the reader | 680 px after Back |
| under about 900 | hidden | full | As today: Ctrl+B shows the sidebar over the reader | — |

The sidebar stays docked down to about 900 px windows (320 px sidebar plus a 580 px reader). Today it disappears below 1000 px.

### 1.4 Visual spec

**Sidebar**

| Element | 1.1.0 today | Design B |
|---|---|---|
| Visibility | "Keep library docked", off by default | Visible by default (setting stays; label "Show gist sidebar beside the reader") |
| Width | 340 px, drag 260–520 | **320 px**, drag 280–520; double-click the edge resets to 320; Ctrl+B hides and shows it and keeps the width |
| Header | "Library / Open Library" row, segmented scopes, search with filter and sort icons | Filter field ("Filter 104 gists") plus **one** sort/filter button; scope text tabs: All 104 · Starred 6 · Favorites · Recent (counts in tertiary grey). The pinned Library tab replaces "Open Library" |
| Collections | 85 px box with help text, even when empty | One 40 px "Collections +" row at the bottom; it expands or opens a menu with collections and drafts |
| Group headers | Chevron, 12 px label, count | 12/16 px semibold tertiary label with the count on the right; no chevron |
| Rows (Comfortable) | TXT badge, 13.5 px semibold title (2 lines), date on its own line | **No badge for plain text.** 14/20 px **regular** title, up to 2 lines, with the date at the right (12 px tertiary). Language label (MD, JS…) beside the date only when it isn't plain text, then the star. About 13 rows visible at 1320 × 840 (7 today) |
| Rows (Compact = C) | 26 px single line | One-line title, date at the right; about 17 rows at 1320 × 840. The full title is in the tooltip and the accessible name |
| Copy | 28 px icon on hover or selection | A 24 px Copy button **replaces the date** on hover, keyboard focus and the selected gist. It reuses the existing copy component (byte-exact path). The tooltip names Ctrl+Enter |
| Selection | Cursor ring and active-gist fill can both show | **One** selected state: subtle fill plus a 3 × 16 px accent pill at the left. Keyboard focus is a 2 px accent ring |

**Tabs**

| Element | 1.1.0 today | Design B |
|---|---|---|
| Height | about 36 px | 40 px |
| Widths | Gist tabs `min-w-[96px] flex-[0_1_196px]` | 132–232 px; extra tabs scroll horizontally (fade at the edge, ⌄ list of all tabs) instead of shrinking to 4 letters |
| Icons | TXT/MD badges | A file icon (language shown in the tooltip) |
| Active tab | One shade lighter | Same colour as the reading surface, joined to it (Chrome style) |
| Library and pinned tabs | Library icon + label; pinned gist as a bare badge | Library is icon-only. A pinned gist shows its title (up to 150 px) with a small pin dot |

**Reader**

| Element | 1.1.0 today | Design B |
|---|---|---|
| Header order | Meta line, title (26/34 bold), toolbar, monospace file bar | Title (24/32 semibold), then a meta caption (Secret · Updated · size · Copied N times), then **one** toolbar |
| Toolbar | Copy ▾ · Edit · ☆ · bookmark ··· Comments · History · ⋯, plus a file bar (filename, size, Monospace, view options, Reading/Code) | Copy (primary) · Edit · ☆ · bookmark ··· Reading/Code · Comments N · History · ⋯. The filename moves to the meta caption and its tooltip. Monospace and the view options move into the ⋯ / view menu. Multi-file gists keep their file tabs |
| Reading text | 16/28 px, column 900 (about 125 characters), left-aligned | **17/28 px**, column **680 px, centred** (about 90 characters) |
| Plain text | Shown exactly as typed | Unchanged: never reformatted; copy stays byte-exact |
| Code view | Syntax highlighting | Unchanged |

**Comments, History and Info**

| Element | 1.1.0 today | Design B |
|---|---|---|
| Header | Underlined tabs | Segmented switch (Comments N · History · Info) and close × |
| Comments | Full-width "Add comment" button, then the list | Compact "Add comment" button, then comments with a 24 px avatar, name, time, 14/21 px text and hairline separators; "Comments are public on GitHub" caption |
| Width | 340 px, drag 280–760 | 360 px default, drag 320–560 |

**Theme tokens**

| Token | Dark today | Dark, design B | Light, design B |
|---|---|---|---|
| Base (tab strip, sidebar) | #161719 | #141517 | #eef0f3 |
| Reading surface | #1e1f23 | #1e1f23, with a 10 px rounded top-left corner and a hairline edge | #ffffff |
| Details panel | #1e1f23 | #222327 | #fafbfc |
| Hairline | #2c2e34 | #2a2c32 | #e3e5e9 |
| Title text | #e7e8ec | #e8e9ec | #1a1c20 |
| Reading text | #e7e8ec | #d9dbe0 | #25282d |
| Secondary | #a3a9b3 | #a9aeb7 | #575d66 |
| Tertiary (dates, counts) | — | #868b95 | #686e77 |
| Selected row | #1d3448 | rgba(255,255,255,.08) + accent pill | rgba(0,0,0,.06) + accent pill |
| Hover row | — | rgba(255,255,255,.045) | rgba(0,0,0,.035) |
| Accent | #60cdff (dark) / #005fb8 (light) | Unchanged | Unchanged |

Most 1 px region borders go away; surfaces separate regions instead.

### 1.5 Mockups

- **In the repository:** [design/ui-refinement-2026-12-02.html](design/ui-refinement-2026-12-02.html). It is self-contained; open it in a browser.
  - Before/after at 1920, 1320 and 1100 px.
  - Dark and light themes.
  - No panel, Comments, or Info.
  - Comfortable (B) and Compact (C).
  - Figures above each frame are measured live from the mockup.
- **Private online copy:** <https://claude.ai/artifact/W9TD848cr5rpWaWLVvyFFk> (version 2).
- **Privacy:** all titles and text in the mockups are invented. Only the title lengths and capitalisation match the real library.

### 1.6 Decided: no

- **Automatic reformatting of plain text.** No guessed headings or lists: plain text is shown exactly as typed.
- **A sidebar that steps aside, shrinks or hides** when a panel opens. It is an unexpected layout change.
- **Docking a 300 px panel at 1100 px** (reader 480 px). Too congested.
- **Details floating over the text.**
- **Icon-only rails, card grids in the sidebar, chat-style comment bubbles, and extra navigation panels.**
- **Design A "Refined"** (lines kept, faint Copy on every row). It showed only 8 rows.
- **Concept A's overlay-only library as the main layout.** The Ctrl+B quick library stays for narrow windows and the Library tab.

---

## 2. Implementation requirements (when approved)

Front end only. Do not change GitHub integration, authentication, the database schema, sync or copy semantics. Chrome-style tabs, search, editing, drafts, comments, history, collections, shortcuts and copy must keep working.

### 2.1 Code map

| Area | File | What is there today | Change |
|---|---|---|---|
| Tokens and type | `src/index.css` | `:root` / `.dark` tokens; `.reading-text` at `calc(var(--code-size) + 3px)` with `line-height: 1.75` | New surface and text tokens from 1.4; reading text 17/28 (`+4px`, line-height 28 px); tertiary grey token |
| Reading widths | `src/components/workspace/GistViewer.tsx` (`READING_WIDTHS`, about line 167; `reader-col … px-6 lg:px-12`), `src/features/GistTab.tsx` (`readingMax`, about line 121), `src/lib/types.ts` (`readingWidth`, about line 322), `src/features/Settings.tsx` | narrow 720 / comfortable 900 / full, left-aligned | narrow 600 / comfortable 680 / **wide 860** / full, centred; add `"wide"` to the type |
| Reader header | `src/features/GistTab.tsx`, `GistViewer.tsx`, `src/components/GistActions.tsx` | Meta line, title, toolbar, file row | Title → meta caption → one toolbar; filename into the caption and tooltip; Monospace and view options into the menu; Reading/Code in the toolbar |
| Details rule | `src/features/GistTab.tsx` (`DetailsPanel`, about lines 53–110; `const overlay = width < 1200`, about line 197; splitter clamp 280–760, about line 65) | Overlay decided by window width | Measure the reader container's own width (ResizeObserver). Use the 1.3 rule with 24 px hysteresis. "In place" mode with a Back to reader bar. Keep the reader mounted and hidden. Esc and a second click on the button return. Panel default 360, clamp 320–560 |
| Sidebar visibility and width | `src/App.tsx` (about lines 95–130: `narrow = width < 1000`, `docked = dockedSetting && !collapsed && !narrow && !onLibrary`, splitter clamp 260–520) | Off by default; hidden below 1000 px | Visible by default; hide only when `window − sidebar < 580` (about 900 px); clamp 280–520; double-click the edge resets to 320 |
| Sidebar list | `src/components/shell/Explorer.tsx` (`ExplorerItem` about lines 97–165; `LangBadge`; `CompactCopyButton`; `estimateSize` 32/58 about line 274; Collections footer `max-h-[34%]`; `cursorId`) | See 1.4 | New header, rows, single selection, Copy on hover / focus / selected, Collections row, Compact (C) rows; fix bugs 1–2 and 5 |
| Tabs | `src/components/shell/TabStrip.tsx` (gist tab `min-w-[96px] flex-[0_1_196px]`, about line 200; `crowded`) | See 1.4 | Spec from 1.4; scroll with fade instead of squeezing; hide the strip's scrollbar |
| Shortcuts | `src/hooks/useShortcuts.ts` (Ctrl+B toggles `explorerCollapsed`, about line 38; about line 148) | — | Keep Ctrl+B; add Esc to return from "in place" details before other Esc handling |
| Settings and migration | `src/stores/settings.ts` (`libraryDocked: false`, `libraryDockedWidth: 340`, `detailsPanelWidth: 340`, `readingWidth: "comfortable"`), `src/lib/types.ts`, `src/features/Settings.tsx` | — | Defaults: `libraryDocked: true`, width 320, panel 360. One-time migration: switch the sidebar on, and change 340 → 320 and panel 340 → 360 **only if they are still the old defaults**. Keep other user values. Rename the setting label |

### 2.2 Acceptance checks

- **Layout and density**
  - At 1920, 1320 and 1100 px, in dark and light, the real app matches the mockups within a few pixels.
  - About 13 sidebar rows are visible at 1320 × 840 (Comfortable) and about 17 (Compact).
- **Comments, History and Info**
  - At 1320 the reader keeps at least 640 px with Comments open.
  - At 1100 Comments takes the reader's place.
  - Back to reader and Esc restore the exact scroll position and text selection.
  - The sidebar never changes when a panel opens.
- **Copy**
  - Copy from a sidebar row (mouse, keyboard focus and Ctrl+Enter) is byte-exact. Verify with SHA-256 against `gh api`, as in TESTING.md.
- **No regressions**
  - Tab behaviour (preview, pin, reorder, reopen, restore) and drafts are unchanged.
  - Search, collections and shortcuts are unchanged.
- **Accessibility**
  - axe accessibility scans pass in both themes.

---

## 3. Known UI bugs and accessibility issues

All of these were confirmed on 2 December 2026 in the installed 1.1.0 app with the real library. Fix them as part of section 1.

| # | Label | Issue | Where |
|---|---|---|---|
| 1 | **Bug** | Docked/quick list: filtering with content matches makes rows overlap. The virtualizer keeps stale heights (estimate 58) when a hit line is added. Re-measure on content change, or key rows by height-affecting state. | `Explorer.tsx` |
| 2 | **Bug** | Two rows can look selected: the keyboard cursor ring and the open gist's fill. | `Explorer.tsx` (`cursor` and `active`) |
| 3 | **Bug** | The details panel floats over the text whenever the window is under 1200 px, even with room to spare. At 1100 px it covers the text and cuts the gist title. | `GistTab.tsx` (`overlay = width < 1200`) |
| 4 | **Bug** | The docked list disappears without notice below 1000 px, and the tab-strip scrollbar becomes visible there. | `App.tsx`, `TabStrip.tsx` |
| 5 | **Bug** | A filtered row's hit line repeats the title when only the title matched. | `Explorer.tsx` |
| 6 | **Bug** | Tab titles are cut even at 1920 px (5 of 9 in the real workspace). At 1100 px most show 4–6 letters. | `TabStrip.tsx` |
| 7 | **Accessibility** | Sidebar Copy is only visible on hover or selection; keyboard users must know Ctrl+Enter. Fix: show it on keyboard focus, and name the shortcut in its tooltip and accessible name. | `Explorer.tsx` |
| 8 | **Accessibility** | The new tertiary grey (#868b95 dark, #686e77 light) is designed for at least 4.5:1 on its surfaces. Confirm with the axe contrast scan. | `index.css` |
| 9 | **Accessibility** | Truncated tab and Compact row titles must keep the full title in the tooltip and accessible name. | `TabStrip.tsx`, `Explorer.tsx` |
| 10 | **Accessibility** | In "in place" mode, Back to reader must be the first focusable element. Focus returns to the button that opened the details. Esc works from inside the comment composer only when it is empty or after confirmation. | `GistTab.tsx` |
| 11 | Minor | A React warning appears once in the Vite dev log during the "several Search tabs" UI test: `createRoot() on a container that has already been passed to createRoot()`. Tests pass; find the double mount. | `src/main.tsx` or the test reload path |

---

## 4. Tests

### 4.1 Tests to update with the redesign (`e2e/ui.spec.ts`)

| Test | Line (approx.) | Change |
|---|---|---|
| Reading-width test | about 561 | Expects a 996 px box (900 + 2 × 48). Update to the 680 px centred column and the four widths |
| "Keep library docked: a list stays beside readers; Ctrl+B hides and shows it" | about 486 | The sidebar is now on by default; the setting is renamed |
| Details overlay tests | — | Replace "overlay below 1200 px" with the space-based rule, "in place" mode, Back to reader, Esc and preserved scroll |
| Row-height tests | — | Update the 32/26 px and 64/42 px row expectations where they cover the docked or quick list |
| axe scans | — | Add scans for the sidebar (Comfortable and Compact), "in place" details, and both themes |

Add new tests for:
- the 24 px hysteresis;
- the sidebar staying unchanged when panels open;
- Copy on keyboard focus;
- the single selection highlight;
- the filter-overlap fix;
- the hit line not repeating the title.

### 4.2 Remaining functional tests and polish (not part of the redesign)

| Label | Item |
|---|---|
| Not tested | Forking a third-party gist live (see [LIVE_VERIFICATION.md](LIVE_VERIFICATION.md)) |
| Not tested | MSI installer, and uninstall of either installer |
| Not tested | Windows display scaling other than 100% (test the new layout at 125% and 150% too) |
| Not tested | Native notifications |
| Idea | Restoring the editor cursor after a restart (currently only scroll and view are restored, by design) |
| Idea | Several signed-in accounts at once (data is already scoped per account) |
| Idea | Split view: two files side by side (needs separate approval) |
| Polish | The default global hotkey Ctrl+Alt+Space conflicts with another app on the owner's PC. Consider suggesting a free combination on first run |

---

## 5. Version bump and release preparation (after the redesign is verified)

1. **Back up first.** Back up app data with PowerShell before touching it (never Store Python; see TESTING.md). Use `VACUUM INTO` for a consistent database copy, check its integrity, and keep it under `baseline/`, which is local only.
2. **Version 1.2.0** in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
3. **Changelog.** Add a `CHANGELOG.md` entry covering the UI refinement and bugs 1–11.
4. **Test suites.** Run `pnpm test:all` and `pnpm test:native`.
5. **Live check on the real library:**
   - 1920, 1320 and 1100 px, both themes;
   - Comments, History and Info in both modes;
   - byte-exact copy from the sidebar;
   - tabs and workspace restored after a restart.
6. **One build and install.** Run `pnpm tauri build` once and install over 1.1.0. If bundling times out, pre-populate `%LOCALAPPDATA%\tauri` (see README). Confirm the data, workspace and settings migration.
7. **Checksums.** Record SHA-256 sums for the exe, the NSIS installer and the MSI in [TESTING.md](TESTING.md).
8. **Code signing (Idea).** The installers are unsigned, so Windows SmartScreen warns on first run.
9. **GitHub release.** Do not publish one until the owner asks. The repository is private.

---

## 6. Investigation record (2 December 2026)

Measured on the installed 1.1.0 app in dark mode with the real library and "Keep library docked" turned on (restored afterwards):
- 104 own gists, 6 starred, 0 favorites, 0 collections, all single-file;
- median title 37 characters, 90th percentile 57, longest 187;
- many titles in ALL CAPS.

Screenshots stayed local because they show real gist content.

**Sidebar**
- A TXT badge repeats on all 104 rows and on every tab.
- "Library / Open Library" duplicates the pinned Library tab. The empty Collections box takes 85 px.
- 13.5 px semibold ALL-CAPS titles read as solid blocks.
- 7 rows fit at 1320 × 840, and 10 at 1920.

**Reader**
- The 900 px column gives about 125 characters a line. Four rows of controls sit before the text, and the cyan Copy fill is the loudest element on screen.
- With Comments open at 1320 px, the reading text drops from 886 to 546 px.

**Dark theme**
- The surfaces are nearly identical (#161719 and #1e1f23), so 1 px lines do all the separating. This reads as IDE-like.
- A single grey is used for all secondary text.

**Research applied**
- Windows 11 type ramp (body 14/20, caption 12/16): Microsoft Learn, *Typography in Windows*.
- Mica base layer and content layer: *Mica material*.
- Opaque panes for vertical navigation: *Acrylic material*.
- Line length of 45–75 characters, about 80 as an upper limit: Baymard Institute; Nanavati and Bias (2005); WCAG 1.4.8.
