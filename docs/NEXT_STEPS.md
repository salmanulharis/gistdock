# Next steps

Status as of 8 December 2026. **Version 1.2.3** (local comment titles: built-in rules by default, optional local Ollama model; see [CHANGELOG.md](../CHANGELOG.md)) is **approved by the owner**, installed on the owner's PC, pushed to the private repository and published at the owner's request as the private GitHub release **`v1.2.3`** (https://github.com/salmanulharis/gistdock/releases/tag/v1.2.3; tag on `ff55ee3`; assets `GistDock_1.2.3_x64-setup.exe`, `GistDock_1.2.3_x64_en-US.msi`, `SHA256SUMS.txt`; checksums in [TESTING.md](TESTING.md#published-release-v123-8-december-2026)). Open items for it are in section 0a below.

Before that, **version 1.2.2** (sync fixes: independent Library search and sidebar filter, *Clear filters*, manual Sync reconciles the whole listing, hourly background reconciliation, no overlapping syncs; see [CHANGELOG.md](../CHANGELOG.md)) was pushed to the private repository; it had no release of its own and is included in `v1.2.3`.

Before that: **Version 1.2.1** (copy-first workspace, design B "Fixed header") is **approved by the owner**, installed on the owner's PC, and committed and pushed to the private repository with 1.2.0. Published at the owner's request as the private GitHub release **`v1.2.1`** (`GistDock_1.2.1_x64.zip`: NSIS and MSI installers and `SHA256SUMS.txt`). The owner asked to keep the approved UI as it is: no further visual or layout changes unless the owner requests them.

This document is the handover for the next session. It holds:
- what 1.2.0 implemented and how it was verified,
- what the owner needs to review,
- the open items and ideas, with their labels,
- the release steps that remain.

| Label | Meaning |
|---|---|
| **Done** | Implemented, tested and in the installed build |
| **Review** | Done, waiting for the owner's review |
| **Not tested** | Needs a manual or live check |
| **Idea** | Not designed yet; needs discussion first |
| **Decided: no** | Discussed and rejected; don't propose it again |

---

## 0a. 1.2.3 comment titles (Done, approved)

| Item | Status |
|---|---|
| Built-in titles tuned for prompts, Markdown headings, numbered steps, links and code | **Review** (checked on the owner's 25 comments; all read sensibly) |
| Optional Ollama provider, installed models only, local loopback only, cloud/embedding models excluded | **Review** |
| Only for the open gist; cancel on gist switch or panel close; cached by text fingerprint | **Done** (Rust integration tests with a fake Ollama, UI tests) |
| Rename (never overwritten) and Regenerate in the comment's ⋯ menu; Copy, Edit and Reply unchanged | **Done** |
| Settings → Comments: on/off, Built-in or a local model, Ollama status line | **Done** |
| Commit and push | **Done** (approved 8 December 2026) |
| Release | **Done**: private GitHub release `v1.2.3` (8 December 2026), installers built fresh from `ff55ee3`, downloads verified against `SHA256SUMS.txt` |
| Comment search including titles | **Idea**: GistDock has no comment search; comments are fetched from GitHub when the panel opens and not stored. It would need a local comment cache first. |
| Titles in the Comments tab count or the sidebar | **Decided: no** for now (keeps the approved UI unchanged) |

**Code map:** rules, Ollama client and worker `src-tauri/src/titles.rs`; table and queries `src-tauri/src/db.rs` (schema v3); commands `src-tauri/src/commands.rs`; tests `src-tauri/src/titles_integration_tests.rs`; UI `src/components/detail/CommentsPanel.tsx` (`useCommentTitles`, `CommentTitle`), `src/features/Settings.tsx` (`CommentTitlesCard`).

**Measured in the installed app with the owner's Ollama** (qwen3 4B instruct, Q4_K_M, CPU only, i5-12400, GistDock's limit of 3 threads): about 30 s for the first title while the model loads (2.7 GB RAM in Ollama), then about 3–4 s per comment; GistDock stayed responsive (main thread never blocked over 3.3 ms). Ollama unloads the model 2 minutes after the last title. Details in [TESTING.md](TESTING.md).

## 0. 1.2.1 copy-first workspace (Done, approved)

After reviewing 1.2.0 the owner found the centred 680 px column made GistDock feel like a blog. Research, diagnosis and the options: [design/gist-workspace-2026-12-02.html](design/gist-workspace-2026-12-02.html) (private copy: <https://claude.ai/artifact/6MuAat2dd75rQSKPZSC2pm>). Approved on 2 December 2026: **B "Fixed header"**, C's density as the existing Compact option, Raw default for plain text and Markdown, full width for Raw and Code, Preview 860 px left-aligned; Copy kept first in the toolbar.

| Decision / refinement | Status |
|---|---|
| Fixed header (title, caption, toolbar) in every view; left-aligned, full width | **Done** |
| Copy stays first in the toolbar | **Done** |
| Raw (exact text, no formatting/highlighting/line numbers; proportional, Monospace toggle; wrap toggle; remembered) | **Done** |
| Preview 860 px left-aligned with Narrow / Comfortable / Wide / Full | **Done** |
| Code full width, unchanged features | **Done** |
| Byte-exact file copy and normal selection copy (Raw now has *Copy selected text*) | **Done** |
| One-click Copy per comment | **Done** |
| Wider active tab (up to 320 px), tab behaviour unchanged | **Done** |
| Search results keep the file's view and select/highlight the match | **Done** |
| Sidebar, Library, search, comments, history, editing, responsive details unchanged | **Done** |
| Fixed on the way: Code/Raw scroll lost on tab switch; line-number contrast; self-closing View options submenu (now inline in ⋯) | **Done** |

**Code map:** views and layout `src/components/workspace/GistViewer.tsx`; header `src/features/GistTab.tsx`; Raw mode without gutter `src/components/CodeMirror.tsx`; styles (`--reader-pad`, `.cm-raw`, Preview type, search highlight, gutter colour) `src/index.css`; settings and migration `src/stores/settings.ts`, `src/lib/types.ts`, `src/features/Settings.tsx`; search jump `src/stores/workspace.ts`; comment copy `src/components/detail/CommentsPanel.tsx`; active tab `src/components/shell/TabStrip.tsx`, `Chrome.tsx`.

**Review:** the installed app with the real library, light and dark; Raw for prompts (proportional vs Monospace, wrap), Preview width, Code; Copy while scrolling a long gist; Comments at 1320 (beside) and 1100 (in place); search a phrase and open the match; copy a comment. Screenshots: `%TEMP%\GistDock-Workspace-Review\`. Results: [TESTING.md](TESTING.md).

**Possible follow-ups (Idea, need approval):** offer the Preview widths for Raw too if full-width lines feel long at 1920 px (about 200 characters per line in long paragraphs); a keyboard shortcut to cycle Raw / Preview / Code.

---

## 1. Design B "Layered" (1.2.0, Done; reader layout superseded by section 0)

The approved design is in [design/ui-refinement-2026-12-02.html](design/ui-refinement-2026-12-02.html) (private online copy: <https://claude.ai/artifact/W9TD848cr5rpWaWLVvyFFk>). What changed for users is in [CHANGELOG.md](../CHANGELOG.md).

### 1.1 The owner's decisions (2 December 2026), as implemented

1. **Design B is the default look; design C is the *Compact* density** (*Settings → Library → Rows*; one-line sidebar rows). **Done**
2. **Sidebar** visible by default, resizable (280–520 px, double-click resets to 320), 320 px; switched on for the owner's installation by a one-time settings update. **Done**
3. **Sidebar Copy** replaces the date on hover, keyboard focus and the open gist. **Done**
4. **Reading column** 680 px centred by default; Narrow 600, Comfortable 680, Wide 860, Full. **Done**
5. **Layout and features preserved.** Tabs, search, editing, drafts, comments, history, collections, shortcuts and copy are unchanged in behaviour. **Done**
6. **Comments, History and Info** follow the responsive rule below. **Done**

### 1.2 Responsive rule (implemented in `src/lib/layout.ts`, unit-tested)

- `space` = the reader area's own width, measured with a ResizeObserver (window minus sidebar). Never the window width alone.
- **Side by side** when `space ≥ panelWidth + 640`; with the defaults (sidebar 320, panel 360) that is windows of 1320 px and wider.
- **In place of the reader** otherwise: a bar with **Back to reader**, the gist title and the Comments / History / Info switch; content in the centred column.
- Back from "in place" to "side by side" only with **24 px** to spare.
- The reader stays mounted under an opaque layer (`inert`, `aria-hidden`). Scroll positions are recorded while it is visible and put back on return, with the text selection and focus (the opening button, else the matching toolbar button).
- Return with Back to reader, **Esc** (capture phase, so an open tooltip does not swallow it; menus, dialogs and the sidebar filter keep their own Esc), or the active section again. Esc from a non-empty comment asks first.
- Dragging the panel or sidebar is limited so a drag never flips the mode or hides the sidebar.
- The sidebar stays docked while the reader keeps 580 px (about 900 px windows); below that Ctrl+B opens it over the reader.

### 1.3 Measured on the installed app (real library, 104 gists)

13 sidebar rows at 1320 × 840 (7 in 1.1), 16 at 1920, 11 at 1100; a 680 px reading line; Comments beside the reader at 1920 and 1320, in place at 1100, at 100%, 125% and 150%. Full table and screenshot list in section 4.1.

### 1.4 Implementation notes for later work

| Area | File |
|---|---|
| Tokens (surfaces, three-step text ramp, row states), reading type 17/28, scrollbar rule in the base layer | `src/index.css` |
| Responsive rules and limits | `src/lib/layout.ts` (+ `layout.test.ts`) |
| Sidebar visibility, width, rounded reading surface | `src/App.tsx`, `src/hooks/useShortcuts.ts` |
| Sidebar header, rows, single selection, Copy states, Collections row, virtualizer keys | `src/components/shell/Explorer.tsx`, `src/components/FilterControls.tsx` (one *Sort and filter* button) |
| Tabs (widths, scroll + fade, file icon, pinned titles) | `src/components/shell/TabStrip.tsx`, `src/components/shell/Chrome.tsx` |
| Reader header, toolbar, ⋯ › View options, details panel and "in place" mode | `src/features/GistTab.tsx`, `src/components/workspace/GistViewer.tsx` |
| Comments styling | `src/components/detail/CommentsPanel.tsx` |
| Settings defaults and one-time migration (`uiLayout: 2`) | `src/stores/settings.ts`, `src/lib/types.ts`, `src/features/Settings.tsx` |

**Pixel note:** the app's root font size is 14 px, so Tailwind's rem-based steps are 87.5% of their nominal size (for example `h-8` is 28 px). Design B dimensions are therefore written in pixels (`h-[32px]`, `px-[40px]`) where the spec gives pixels.

### 1.5 Decided: no

- **Automatic reformatting of plain text** (guessed headings or lists). Plain text is shown exactly as typed.
- **A sidebar that steps aside, shrinks or hides** when a panel opens.
- **Docking a 300 px panel at 1100 px** (reader 480 px).
- **Details floating over the text.**
- **Icon-only rails, card grids in the sidebar, chat-style comment bubbles, extra navigation panels.**
- **Design A "Refined"** and **Concept A's overlay-only library** as the main layout.

---

## 2. The 11 issues from 2 December (all Done)

| # | Issue | Fix | Covered by |
|---|---|---|---|
| 1 | Sidebar rows overlapped after filtering with content matches | Virtualizer keys include height-affecting state, so rows remount and are measured; the `measure()` call that reset sizes to the estimate is gone | UI test (no overlap) |
| 2 | Cursor ring and open-gist fill could both show | One selected state (fill + accent pill); the focus ring only while the list is driven from the keyboard | UI test |
| 3 | Details floated over the text under 1200 px | Space-based rule with "in place" mode | Unit + UI tests |
| 4 | Docked list vanished under 1000 px; tab-strip scrollbar visible | Docked down to ~900 px; the global scrollbar rule moved into the base layer, so `[scrollbar-width:none]` works | UI test |
| 5 | Match line repeated the title | `showHitLine()` in `src/lib/explorer.ts` | Unit + UI tests |
| 6 | Tab titles cut to a few letters | 132–232 px tabs that scroll, with an edge fade and a count on ⌄ | UI test |
| 7 | Copy only on hover; Ctrl+Enter undiscoverable | Copy on keyboard focus; rows carry `aria-keyshortcuts` and a description; tooltips name Ctrl+Enter | UI test |
| 8 | Tertiary grey contrast | #868b95 / #686e77 used only on base and content surfaces (5.3:1 and 4.5:1); secondary grey on selected/chip surfaces | axe contrast scans, both themes |
| 9 | Truncated titles | Full title in tooltips and accessible names (tabs and rows) | UI test |
| 10 | Focus in "in place" mode | Back to reader is focused first; focus returns to the opener; Esc from a non-empty composer asks | UI tests |
| 11 | `createRoot()` warning in the dev log | `src/main.tsx` reuses one root | UI test run log |

---

## 3. Owner review

1.2.0 was reviewed (sidebar, tabs, details panel kept; the centred reading column replaced in 1.2.1). 1.2.1 was approved on 2 December 2026. Stabilization after approval: the native test flake was traced to the e2e build's simulated-offline endpoint and fixed at the root; dead code removed; see [CHANGELOG.md](../CHANGELOG.md) and [TESTING.md](TESTING.md).

---

## 4. Tests

### 4.1 Installed app, real library (2 December 2026)

GistDock 1.2.0 installed over 1.1.0 with the NSIS installer (`/S`, per-user). Data, drafts (0), workspace and settings carried over; the one-time settings update switched the sidebar on. Measured from the installed app's DOM over the WebView2 debugging protocol (read-only: existing tabs were activated, Comments opened with Ctrl+Alt+B and closed again; the theme was toggled on the page only, not in Settings).

| Window (CSS px) | Scale | Sidebar rows | Reading line | Comments |
|---|---|---|---|---|
| 1920 × 1000 | 100% | 16 (10 in 1.1) | 680 px | Side by side |
| 1320 × 840 | 100%, 125%, 150% | 13 (7 in 1.1) | 680 px; 574 px with Comments open | Side by side |
| 1100 × 760 | 100%, 125%, 150% | 11 | 680 px | In place, Back to reader |

- The reading line with Comments open at 1320 px is 574 px rather than the 584 px of the mockup, because the installed WebView2 shows a 10 px classic scrollbar on the reader.
- Tabs: 6 of the 8 restored tabs still truncate their (long, often ALL-CAPS) titles at 232 px. That is within the approved 132–232 px; the full titles are in tooltips and accessible names.
- 125% and 150% were rendered with WebView2's `--force-device-scale-factor` for that launch only (see 4.2).

**Found and fixed during this check:** the 24 px hysteresis was remembered while the details were closed, so after a narrow window, Comments opened at exactly 1320 px went in place instead of beside the reader; at fractional scaling the measured width could also round down to 999 px. Hysteresis now applies only while the details are open and the width is rounded. Regression UI test added; the app was rebuilt, re-tested (unit, UI, native) and reinstalled once.

**Screenshots** (local only, they show real gist titles): `%TEMP%\GistDock-UI-Review\`
- `{dark,light}-{1920,1320,1100}-{reader,comments}.png` (100%)
- `{dark,light}-{1320,1100}-{reader,comments}-scale125.png` and `-scale150.png`
- `dark-1320-sidebar-states.png` (keyboard focus, open gist and hover, each with Copy), `dark-1320-library.png`
- `measurements-scale100.json`, `-scale125.json`, `-scale150.json`
- Files named `01-…` to `0x-…` in the same folder are from an earlier session (1.1.0) and were left in place.

### 4.2 Remaining tests and polish (not part of the redesign)

| Label | Item |
|---|---|
| Not tested | Forking a third-party gist live (see [LIVE_VERIFICATION.md](LIVE_VERIFICATION.md)) |
| Not tested | MSI installer, and uninstall of either installer |
| Not tested | Real Windows display scaling at 125% and 150% (1.2.0 was checked with WebView2's device-scale-factor switch, which renders the same CSS at those ratios, not by changing the Windows setting) |
| Not tested | Native notifications |
| Not tested | Screen reader pass (Narrator) over the sidebar and "in place" details; automated axe scans pass |
| Idea | Restoring the editor cursor after a restart (currently only scroll and view are restored, by design) |
| Idea | Several signed-in accounts at once (data is already scoped per account) |
| Idea | Split view: two files side by side (needs separate approval) |
| Idea | A keyboard shortcut to resize or reset the sidebar (today: drag, double-click) |
| Idea | Preview widths for Raw too, if full-width prompt paragraphs feel long on very wide windows |
| Idea | A keyboard shortcut to switch Raw / Preview / Code |
| Polish | The default global hotkey Ctrl+Alt+Space conflicts with another app on the owner's PC. Consider suggesting a free combination on first run |
| Polish | Code signing: the installers are unsigned, so SmartScreen warns on first run |

---

## 5. Release steps that remain

1. Done: 1.2.0 and 1.2.1 committed and pushed to the private repository `gistdock` (`main`), local and remote match.
2. Done: GitHub release `v1.2.1` (tag on the release commit) with `GistDock_1.2.1_x64.zip`; checksums in [TESTING.md](TESTING.md). Installers stay out of Git. Future releases only when the owner asks.
3. Before any further change: no visual or layout changes unless the owner requests them. For any change: re-run `pnpm test:all` and `pnpm test:native`, build once, back up app data with PowerShell and `VACUUM INTO` (never Store Python), reinstall, and take new screenshots.

---

## 6. Investigation record (2 December 2026, 1.1.0)

Measured on the installed 1.1.0 app in dark mode with the real library and "Keep library docked" on: 104 own gists, 6 starred, 0 favorites, 0 collections, all single-file; median title 37 characters, 90th percentile 57, longest 187; many titles in ALL CAPS. 7 sidebar rows fit at 1320 × 840 and 10 at 1920; the 900 px column gave about 125 characters a line; with Comments open at 1320 px the reading text dropped from 886 to 546 px. Screenshots stayed local because they show real gist content.

Research applied: Windows 11 type ramp (body 14/20, caption 12/16; Microsoft Learn, *Typography in Windows*); Mica base and content layers (*Mica material*); opaque panes for vertical navigation (*Acrylic material*); 45–75 characters a line, about 80 at most (Baymard Institute; Nanavati and Bias 2005; WCAG 1.4.8).
