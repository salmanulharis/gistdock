# Testing

```powershell
pnpm typecheck        # TypeScript
pnpm test             # frontend unit tests (Vitest)            — 80 tests
pnpm test:rust        # backend unit + integration tests        — 91 tests (+2 opt-in: live test, title evaluation)
pnpm test:ui          # browser UI tests (Playwright + Edge)    — 79 tests
pnpm test:native      # real WebView2 app, isolated e2e build   — 5 checks
pnpm test:all         # typecheck + unit + rust + ui
```

## Latest verified results (8 December 2026, version 1.2.3, comment titles)

| Suite | Result |
|---|---|
| `pnpm typecheck` | Pass |
| `pnpm test` (Vitest) | 80 / 80 passed |
| `pnpm test:rust` | 91 passed, 0 failed, 2 ignored (the opt-in live test and the opt-in title evaluation). 22 new, see below |
| `pnpm test:ui` (Playwright + Edge) | Full run: 77 passed, 1 failed: the 5,000-gist timing check (177 ms against a 150 ms limit) while source files were being edited and the dev server reloaded. Rerun on a quiet machine together with every comment and comment-title test (8 tests, including the Esc test added after the full run): 8 / 8 passed. |
| `pnpm test:native` (real WebView2, isolated e2e build) | 5 / 5 passed (a fresh database now migrates to schema v3) |

**New tests (1.2.3):**
- Rust, rules (`titles::tests`): instruction prompts, Markdown/ALL-CAPS/setext headings (generic ones skipped, a heading after the opening prose ignored), numbered steps, links, code, short and empty comments; the validation of generated titles (refusals, links, markup, multi-line, `<think>` blocks); user-title clean-up; loopback-only addresses; the local-text-model filter with real `/api/tags` shapes (cloud and embedding models rejected).
- Rust, service against a fake Ollama on 127.0.0.1 (`titles_integration_tests`): built-in titles stored, reused and refreshed when a comment changes, pruned when it is deleted, scoped per account; user titles kept across edits and reset by an empty title; AI titles replace built-in ones once and are then served from the cache with no further model call, and only an edited comment is titled again; the request shape (excerpt in a `<comment>` block, few threads, short output, `think: false` only for thinking models); injected or unusable replies keep the built-in title, are not retried automatically, and *Regenerate* retries; unreachable Ollama and a timeout fall back and back off; cancel drops the running request and the queue for that gist only, and a newer gist supersedes an older one; a late AI title never overwrites a user title; a cloud model in the settings is never called; switching back to Built-in stops pending work.
- Rust, database: a v2 file migrates to v3 with `bak-v2`, data intact, and the conditional write that protects user titles.
- UI: titles are requested only when Comments opens and cancelled when it closes; the title shows above the comment and Copy still copies only the comment; rename (Esc cancels, Enter saves) survives a restart, empty returns to automatic, *Regenerate title* resets; Esc while renaming with details in place of the reader cancels only the rename (failed before the fix in `GistTab.tsx`); a local-model title arrives by event; *Settings → Comments* lists only local models, and turning titles off removes the title line and the menu items and makes no title requests.

### Installed 1.2.3 on the real library (8 December 2026)

Backup first: `baseline/pre-1.2.3-20261208-1855/` (local only): the raw files of the data folder (PowerShell copy) and a `VACUUM INTO` copy, `integrity_check` = ok, schema v2, 109 gist rows, 0 drafts. Installed over 1.2.2 (NSIS `/S`, per-user); the uninstall entry shows 1.2.3. On the first start the database migrated to schema 3 and `gistdock.db.bak-v2` was written; `quick_check` = ok, 109 gist rows.

Checked through the debugging port (then restarted normally without it; GitHub was only read):
- **Built-in titles** for all 25 comments of the owner's 16 gists with comments, 4–193 ms per gist (first request includes the database writes). All read sensibly; the owner's comment text and titles are not reproduced here (the rule tests use generic examples of the same shapes).
- **Ollama** (0.40.21, `qwen3:4b-instruct-2507-q4_K_M`, CPU only, i5-12400, 3 threads): `ollama_status` listed only that model (the embedding model is hidden). For a gist with 5 comments: first title after 29.6 s (model load), then about 4 s each; with the model already loaded, 5 titles in 15.9 s. GistDock itself stayed at 58 MB and 1 s of CPU.
- **Responsiveness while generating** (in-page probes every 250 ms): `setTimeout(0)` lateness max 3.3 ms (idle max 1.2 ms); command round trip p50 12 ms, p95 35 ms, max 47 ms (idle p95 14 ms).
- Afterwards the provider was set back to **Built-in** and those 5 comments were reset to built-in titles: 0 AI titles stored, 25 built-in.

**Earlier local build (not published).** Built from the 1.2.3 working tree before the commit and installed on the owner's PC (this is the build that is installed). These are **not** the release files:

```
1924664ac295aedeece5684eefe90d81d3733d242334145a44369bc277fde35b  GistDock_1.2.3_x64-setup.exe
04aaa2ed56a16efb226f1658ad5626c8bb84dfa62ea52e9009b775b87225c1aa  GistDock_1.2.3_x64_en-US.msi
```

### Published release v1.2.3 (8 December 2026)

Private GitHub release [`v1.2.3`](https://github.com/salmanulharis/gistdock/releases/tag/v1.2.3), marked Latest; the tag points to `ff55ee3`. The installers were built fresh with `pnpm tauri build` from that commit on a clean working tree (product and file version 1.2.3) and uploaded separately with `SHA256SUMS.txt`. All three assets were downloaded again from the release into an empty folder: `sha256sum -c SHA256SUMS.txt` passed for both installers, and both are byte-identical to the fresh build.

Published release checksums (these match `SHA256SUMS.txt` in the release):

```
79109dfa422b9efa2b6d891a7de77879e17ac700f6d4d37d2b6d30d12a667699  GistDock_1.2.3_x64-setup.exe
a8f28c6b253fadd93cbdb252275d79a5cab51c0f88dc117200c6d4223ea12ff4  GistDock_1.2.3_x64_en-US.msi
```

The two builds differ only in embedded build timestamps: they come from the same application source (only tests and docs changed between them). The installed app is the earlier local build, still version 1.2.3.

## Previous: version 1.2.2 (8 December 2026, sync fixes)

| Suite | Result |
|---|---|
| `pnpm typecheck` | Pass |
| `pnpm test` (Vitest) | 80 / 80 passed, 5 files (2 new: the one-time explorer-state migration) |
| `pnpm test:rust` | 69 passed, 0 failed, 1 ignored (the opt-in live test). 3 new sync tests, see below |
| `pnpm test:ui` (Playwright + Edge) | 74 / 74 passed in 3.7 min (71 existing plus 3 new). One earlier full run failed only the 5,000-gist timing check (< 150 ms per tab switch) while a native build was compiling in parallel; it passed alone and in every later full run. |
| `pnpm test:native` (real WebView2, isolated e2e build) | 5 / 5 passed |

**Root-cause investigation (read-only):** the owner's GitHub listing (`gh api /gists`, GET only) was compared with a copy of the local database: the same 108 owned gists, ids and `updated_at`. In the real WebView2 app (isolated e2e build), a gist written into its database followed by `sync_now` appeared in the sidebar at once, both with the window open and closed to the tray. The saved workspace held the shared filter text `aud` (from a Library search), which hid the two newest gists in the sidebar.

**New tests (1.2.2):**
- Rust: a manual sync reconciles the whole listing, so a new gist appears and a deleted one goes at once (failed on the old code, which made only the incremental request); a manual sync that meets a running sync waits and then runs once, with no overlap; background syncs reconcile deletions once the last full sync is over an hour old, and an unchanged gist on a re-downloaded page counts as no change.
- UI: after *Sync now*, the sidebar shows a new gist, drops a deleted one, and an active content filter finds text that arrived with the sync (failed without the content-search refresh); a Library search never filters the sidebar and the sidebar filter never filters the Library, separately across a restart; *Clear filters* appears only while gists are hidden, clears the text and chips, and keeps the sort.
- Vitest: the saved shared text moves to the Library search and the preferences are kept; already-migrated state is left alone.

### Installed 1.2.2 on the real library (8 December 2026)

Backup first: `baseline/pre-1.2.2-20261208-1753/` (local only): the raw files of the data folder (PowerShell copy) and a `VACUUM INTO` copy, `integrity_check` = ok, 109 gist rows, 0 drafts. Installed over 1.2.1 (NSIS `/S`, per-user); the uninstall entry shows 1.2.2. On the first start (checked through the debugging port, then restarted normally without it): version 1.2.2, the sidebar filter empty with both gists created that day listed, the Library search holding the migrated `aud`. Afterwards `quick_check` = ok, 109 gist rows.

Installers built from the 1.2.2 working tree (not released):

```
b721acdadedbe063b9b7ccfbc6f7f3b2a3281e1421e1f84b0ac4ac2fe09a2cf7  GistDock_1.2.2_x64-setup.exe
5828b8607302b30b62640da803b7db31f4596fc3322c46b6883522140cfccdd1  GistDock_1.2.2_x64_en-US.msi
```

## Previous: version 1.2.1 (2 December 2026, copy-first workspace)

| Suite | Result |
|---|---|
| `pnpm typecheck` | Pass |
| `pnpm test` (Vitest) | 78 / 78 passed, 5 files (the layout migration covers 1.2 → 1.2.1; one test of a removed dead helper went with it) |
| `pnpm test:rust` | 66 passed, 0 failed, 1 ignored (the opt-in live test). No backend code changed. |
| `pnpm test:ui` (Playwright + Edge) | 71 / 71 passed in 3.1 min (63 existing, 7 of them rewritten for Raw · Preview · Code and the left-aligned layout, plus 8 new) |
| `pnpm test:native` (real WebView2, isolated e2e build) | 5 / 5 passed, 10 out of 10 consecutive runs, with the installed GistDock running at the same time (about 17 s a run). Root cause of the earlier intermittent failure and the fix: see below. |

**Native draft-recovery flake (root cause, fixed):** reproduced 2 times in 10 runs before the fix. The failing step was `Edit` → *Description* field visible within 5 s; the page snapshot showed the Edit button still disabled, i.e. `api.getGist(id, force)` had not returned. The e2e build points GitHub at `http://127.0.0.1:9` to simulate "offline"; on Windows a refused localhost connect takes about 2.1 s (measured), and the client retries a connect failure once after 800 ms, so the forced refresh took about 5 s before falling back to the cache. That is a test-harness artifact, not an application bug (a real offline PC fails at DNS at once, and the app falls back to the cached gist either way). Fix: requests to that endpoint fail immediately in e2e builds (`#[cfg(feature = "e2e")]` in `GitHubClient::send`), returning the same `Offline` error. No waits or retries were added to the tests. A second harness issue: when an installed GistDock is running, the test app shared its WebView2 profile, so the debugging port was ignored and the test could not attach (wrongly attributed to single-instance handling in the 1.2.0 notes); the harness now sets its own `WEBVIEW2_USER_DATA_FOLDER`.

**New and rewritten UI tests (1.2.1):** Raw shows the file character for character (CRLF, tabs, trailing spaces, Unicode, Markdown syntax), with no gutter and no highlighting; wrap and monospace toggles persist across a restart; long lines scroll sideways with wrap off; Copy is byte-exact in Raw and Code and after switching views; *Copy selected text* in Raw keeps CRLF; the title and Copy stay on screen after scrolling to the end in Raw, Code and Preview; the header is left-aligned and full width and does not change with the Preview width; Preview is 860 px left-aligned with Narrow / Comfortable / Full; Code uses the full width; layout at 1100, 1320 and 1920 px in light and dark (padding 28 or 20 px, toolbar on one row, no sideways scroll, also with Comments beside a 640 px reader); multi-file gists keep file tabs in every view and the view per file; Markdown can open in Preview from Settings; a search match is selected in Raw and highlighted in Preview; one-click comment copy is exact; the active tab widens to 320 px; axe scans (with contrast) of Raw, Preview and Code in both themes. The scroll position of the Raw view survives a tab switch (regression test for the fixed editor bug).

### Previous: version 1.2.0, design B

| Suite | Result |
|---|---|
| `pnpm typecheck` | Pass |
| `pnpm test` (Vitest) | 78 / 78 passed, 5 files (8 new: responsive rules, hysteresis, sidebar fit, drag limits, the 1.2 settings migration, the filter match line) |
| `pnpm test:rust` | 66 passed, 0 failed, 1 ignored (the opt-in live test). No backend code changed. |
| `pnpm test:ui` (Playwright + Edge) | 63 / 63 passed in 3.0 min (52 existing, updated where the design changed, plus 11 new) |
| `pnpm test:native` (real WebView2, isolated e2e build) | 5 / 5 passed on the final build (first try). Earlier the same day: one run could not attach while 1.1.0 was running (shared WebView2 profile; fixed in 1.2.1), and one run failed once in the draft test (the slow simulated-offline refresh; fixed in 1.2.1). |

**New UI tests (design B):** details side by side at 1920 and 1320 with a reader of at least 640 px and an unchanged sidebar; in place of the reader at 1100 with Back to reader focused, the reader `inert`, and scroll position, text selection and focus restored on Back or Esc; Esc from a non-empty comment asks first; 24 px hysteresis and composer state kept across modes; one selected sidebar row, Copy and a ring on keyboard focus, Ctrl+Enter copy, byte-exact row copy; Copy replacing the date on hover and on the open gist, full titles in accessible names and tab tooltips; no row overlap with content matches and no match line repeating the title; tabs at least 132 px and one-line Compact rows; sidebar resize limits, double-click reset and docking down to 900 px; axe scans (including contrast) of the sidebar (Comfortable and Compact), details side by side and in place, in light and dark.

**Fixed test-run note:** the `createRoot()` warning seen during the "several Search tabs" test in 1.1 no longer appears (`src/main.tsx` reuses one root).

**Local-only records:** some sections below cite paths under `baseline/`. They hold real account data and are kept only on the owner's machine; they are not in Git.

No test touches a real GitHub account, Windows Credential Manager, the autostart registry key, or your real data folder. The one exception is the opt-in live test below, which is read-only.

## GitHub CLI sign-in

- **Rust unit tests** (`ghcli.rs`), run against a fake `gh`. They cover:
  - JSON and text `gh auth status` reports, including multiple accounts, broken logins and missing scopes;
  - version parsing;
  - token redaction in messages;
  - `--user` selection;
  - old `gh` versions sharing only the active account;
  - "not installed".
- **Rust integration tests** (`integration_tests::gh_cli`), run against a fake `gh` and a mock GitHub server. They check that:
  - the token is kept in memory only: absent from Credential Manager, the database and the status JSON;
  - `gh` is not re-run per request;
  - a token belonging to a different user is refused;
  - after a restart, the token is read from `gh` exactly once;
  - a revoked token triggers one re-read from `gh` and then expires with guidance, and a later `gh auth refresh` recovers;
  - accounts stay separate, and signing out leaves GitHub App tokens alone;
  - switching back to the GitHub App works.
- **UI tests**: CLI not installed (with hint and **Check again**); multiple accounts (preselection, choice, scope warning); logged out or broken logins; GitHub CLI first with the App available on request; accessibility; the expired banner and reconnect; the source shown in Settings.
- **Live, read-only** (opt-in):

  ```powershell
  $env:GISTDOCK_LIVE_GH = "1"; cargo test --manifest-path src-tauri/Cargo.toml --lib live_gh -- --ignored --nocapture
  ```

  It uses the real `gh` and api.github.com with an in-memory database, sends only `GET` requests, and prints counts only.

## Layers

| Layer | What it covers | How it's isolated |
|---|---|---|
| **Rust** (`src-tauri`) | DB migration v1 → v2 with a verified `VACUUM INTO` backup; v1-column compatibility; draft revision ordering (a stale write never overwrites a newer one), conditional delete, size cap, account scoping; workspace storage; multi-match content search (match case / whole word / per-gist caps); index coverage; copy byte-exactness; sync, ETags, rate limits, auth refresh, offline (mock GitHub server) | In-memory or temp-dir SQLite; `mockito` HTTP server |
| **Vitest** (`src/lib/*.test.ts`) | **Library migration** (a real v1.2 workspace: Home/Browse → one pinned Library tab first; every Search tab, gist tab, pin, draft and reader position kept; idempotent; closed Home/Browse dropped); the Library can't be closed, unpinned or moved; tabs opened from the Library append in order; Search tabs reopen independently; **titles without .txt/.md** (display only); **excerpts** (headings, separators, fences, labels and title repeats skipped; heading fallback). Tab state: preview reuse that never replaces dirty or editing tabs, no duplicate tabs, Chrome-like close activation, pinned groups, bulk-close rules, reopen, history, persistence sanitizing. Draft dirty detection and the edit request (locked files never sent; new gists Secret by default). Explorer grouping. Every v1.0 shortcut unchanged, with no conflicts. Settings migration keeps old keys. | Pure functions |
| **Playwright UI** (`e2e/ui.spec.ts`) | Real React UI with an in-memory mock backend (`src/e2e/mockBackend.ts`, loaded only when `VITE_E2E=1`). **v1.3 Library + Reader:** migration from a seeded v1.2 workspace; Library sections, sorting, 64/42 px rows, excerpts on/off, extensions hidden with the filename in the tooltip and reader, Cards layout (copy, persistence); Library search in place (highlights, content matches, Escape), Open in new tab, recent searches, preview resize/hide/show and hidden below 1280 px; several Search tabs with independent state surviving a restart; Ctrl+B quick library and Esc keeping the reader's tab and scroll position; Keep library docked; Ctrl+1 / Ctrl+Shift+L; reading width (996/816 px/full, left-aligned) and serif; hover Copy → Copied; axe incl. contrast on Library, search, cards, reader and quick library in light and dark. Also covers: preview tabs; Ctrl+click and middle-click; close, reopen, cycle, pin, move; restore after reload; tab switcher; back/forward; copy from every surface with the correct mode and filename; drafts "saved locally" shown only after a confirmed write (and an error shown on simulated disk failure); restart recovery; dirty-close dialog; Copy saved vs Copy draft; conflict choices; Secret default; search highlighting, jump-to-line, state kept per tab; v1.0 list keys; axe accessibility (light and dark); narrow and wide layouts; redesign: Reading view for Markdown/plain text and Code view for code files, whitespace-preserving plain text with Monospace, byte-exact copy from Reading view (CRLF, tabs, trailing spaces), details closed by default and opened from Comments/History, search collapsing to an icon with crowded tabs and Ctrl+K from inside the editor, 32/26 px rows, axe incl. contrast in both themes (extra fixtures via `?extras=1`); 5,000-gist performance (virtualized list, no requests when switching between cached tabs) | Microsoft Edge (installed), Vite dev server |
| **Native** (`e2e/native/native.spec.ts`) | The real WebView2 window of an isolated `e2e` build, driven over CDP. Covers: schema v3 on a fresh DB; one-click copy and Ctrl+Shift+C put **byte-identical** content on the **Windows clipboard** (SHA-256 compared); an unsaved draft survives `taskkill /F` and is recovered; tabs and pins restored after a restart; close-to-tray keeps the process alive | The `e2e` cargo feature: own data dir (`GISTDOCK_DATA_DIR`), fixture gists, in-memory tokens, unreachable GitHub endpoint, no registry or hotkey side effects. Never shipped. |

## Migration and rollback

Verified with the **real v1.0.0 executable** (`baseline/v1.0.0/gistdock.exe`) and the **1.1.0 release build**. All file operations ran in PowerShell. The app-data folder was moved aside first and restored afterwards, byte-identical.

| Step | Result |
|---|---|
| Seed a v1 database (1.0.0 schema) with 2 collections, 2 tags, 1 favorite and settings | — |
| 1.0.0 on the v1 database | Runs; data unchanged; `user_version` 1 |
| 1.1.0 upgrade | Runs; `user_version` 2; integrity ok; collections, tags, favorites and settings (including old keys) preserved; `drafts` and `workspace` tables added; **`gistdock.db.bak-v1` written and verified** (v1, intact) |
| **1.0.0 on the v2 database (rollback)** | Runs; all data and the v2 tables intact |
| 1.1.0 again | Stable; no second migration or backup |
| Second 1.1.0 launch | Exits immediately; exactly one process (single instance) |

> **Harness pitfall found:** the Microsoft Store build of Python runs in an MSIX container that silently redirects writes under `%APPDATA%`. File operations for app-data tests must not use Store Python. Use PowerShell (as here), or the `e2e` build's `GISTDOCK_DATA_DIR`.

See [MIGRATION.md](MIGRATION.md) for the user-facing procedure.

## Not covered by automation

- **Live GitHub API**: see [LIVE_VERIFICATION.md](LIVE_VERIFICATION.md).
- **Installer uninstall and the MSI**: the NSIS installer was installed and reinstalled on the owner's machine; uninstall and the MSI were not run.
- **Native notifications and Windows DPI scaling other than 100%**: manual checks.

## Live walkthrough on the real Windows app (2026-12-01)

The installed NSIS build was run on the owner's machine with the owner's GitHub CLI login. GitHub was used read-only. The app was driven inside its window over WebView2 DevTools, with real Windows input only for the tray, the global hotkey and window resizing.

| Area | Result |
|---|---|
| Install (NSIS `/S`, per-user) and reinstall over the top | OK; uninstall entry and Start-menu shortcut created; data kept |
| First launch on the real v1 database | Upgraded to v2; `gistdock.db.bak-v1` written |
| GitHub CLI connection | Signed in as the owner; 104 own gists and 6 starred (matches github.com); full contents indexed (105/105) |
| Explorer | Scopes, sorting and grouping menu, filters panel, text and content filter ("18 of 104") |
| Tabs | Preview, double-click to keep, Ctrl+click and middle-click, Alt+Enter, Ctrl+Tab, Ctrl+1/9, pin, Ctrl+Shift+PageUp, Ctrl+W and Ctrl+Shift+T, switcher, back/forward |
| Search | Palette (Ctrl+K), content search with highlights, match case, jump to Ln 13 with the match selected |
| Copy (SHA-256 vs `gh api` content) | Explorer row, gist tab, search result (Ctrl+Enter) and quick window: all byte-exact, including non-ASCII text and tabs |
| Comments, history, forks, info | All load (5 comments, 1 revision, no forks) |
| Restart via tray **Quit**, and after updating the app | Tabs, order, pin, active tab, scope, details panel, window size and position all restored. The editor cursor is not restored (by design: scroll and view are). |
| Tray | Menu (Open, Quick search, New gist, Sync now, Quit) works; minimize-to-tray hides the window |
| Launch on startup | HKCU Run entry added (`--minimized`) and removed |
| Global hotkey | The quick window opens over another app (Character Map); Enter copies. Ctrl+Alt+Space is owned by another application on this PC, so Ctrl+Alt+G was used temporarily. |
| Light and dark themes | Consistent; restored to System |
| Resize | Explorer overlay at 900 px, wide layout at 1,700 px; no page scrollbars |

Fixed during the walkthrough, each with a regression test:
- The status-bar index count stayed at "0/0" after the first sync.
- Alt+← did nothing right after jumping to a search match, because CodeMirror took the key.
- Pinned gist tabs were a bare grey dot.
- Settings switches and selects had no accessible names, and the theme buttons exposed no selected state.
- Local validation errors (for example, a hotkey already in use) were prefixed "GitHub rejected the request".

## Live write test (2026-12-01, owner's account, two temporary secret gists)

Records: `baseline/live-write-test-20261201/operations.md`. Pre-test backup: `baseline/pre-write-20261201/`.

| Area | Result |
|---|---|
| Create, single file and multi-file | One gist each (no duplicates); Secret by default; bytes identical on GitHub, including Unicode, tabs and trailing spaces |
| Edit in one save: description, change, rename, remove, add | Correct on GitHub; exactly one revision per save |
| Conflict (remote edit while a draft is open) | Detected; three choices; nothing overwritten before a choice; "apply mine" correct; 3 revisions shown in History |
| Star and unstar (test gist only) | 6 → 7 → the original 6 |
| Comments: create, edit, delete | Exact text, no duplicates, delete confirmed, comment count back to 0 |
| After every change | Sync lists the gist once; local copy == GitHub; UI copy byte-exact; search finds new text and drops text of deleted files; tab navigation |
| Draft after a forced kill | Recovered in edit mode, GitHub untouched; discard is local only; "saved locally" only after the write |
| Delete with GistDock (approved) | Both return 404; account back to 104 (25 public, 79 secret); all original gists and the 6 starred unchanged; explorer, search index, palette and database clean; no duplicate rows |
| Fork | Not testable on your own gists: GitHub doesn't allow forking your own gist, and GistDock only offers Fork for others' gists |

Bug found and fixed: after deleting a gist, Ctrl+Shift+T reopened it as an "Unavailable gist" tab. Deleted gists are now removed from the reopen history, and reopen skips gists that no longer exist. Covered by a unit test and a UI test, and verified in the installed app.

## Installed 1.2.0 on the real library (2 December 2026)

Installed over 1.1.0 after a PowerShell + `VACUUM INTO` backup (`baseline/pre-1.2.0-20261202/`, and `baseline/pre-1.2.0-reinstall-20261202/` before the reinstall; both `integrity_check` = ok, 105 gist rows, 0 drafts). Checked read-only over the WebView2 debugging protocol at 1920, 1320 and 1100 px, in light and dark, at 100%, 125% and 150% device scale (WebView2 `--force-device-scale-factor`, not the Windows setting). Results and screenshot list: [NEXT_STEPS.md §4.1](NEXT_STEPS.md). The app was relaunched normally afterwards, without the debugging port.

## Installed 1.2.1 on the real library (2 December 2026)

Installed over 1.2.0 (NSIS `/S`, per-user) after a PowerShell copy of the data folder and a `VACUUM INTO` copy: `baseline/pre-1.2.1-20261202/` (local only; `integrity_check` = ok, schema v2, 105 gist rows, 0 drafts). After installing and the screenshot session the live database was checked again: integrity ok, 105 gist rows, 0 drafts, the same open tabs (Library + 1 gist; the owner had closed the others during the 1.2.0 review, before this install). Settings: `uiLayout` 2 → 3 and `readingWidth` comfortable → wide; nothing else changed.

Measured read-only over the WebView2 debugging protocol (existing tab, Comments opened with Ctrl+Alt+B and closed, theme toggled on the page only, Code view shown and switched back):

| Window | Sidebar rows | Reader | Text area | Text / title left edge | Comments |
|---|---|---|---|---|---|
| 1920 × 1000 | 16 | 1600 px | 1544 px | 28 / 28 px | Side by side (text 1184 px) |
| 1320 × 840 | 13 | 1000 px | 944 px | 28 / 28 px | Side by side (reader 640 px, text 600 px, padding 20 px) |
| 1100 × 760 | 11 | 780 px | 724 px | 28 / 28 px | In place, Back to reader |

The open gist is short, so scrolling it moves nothing; Copy staying visible while scrolling is covered by the UI test on a 60-step gist. Screenshots (local only, real titles): `%TEMP%\GistDock-Workspace-Review\` — `{dark,light}-{1920,1320,1100}-{reader,comments}.png`, `dark-1320-code.png`, `dark-1320-scrolled.png`, `light-1920-reader-again.png`, `measurements-scale100.json`.

## v1.2.1 release artifacts (SHA-256), GitHub release `v1.2.1`

Final build from commit `7f30d0e` (clean working tree), published in the private repository's release `v1.2.1` as `GistDock_1.2.1_x64.zip` (both installers and `SHA256SUMS.txt`):

```
2f892715ebf6ed954f7441d8bce432028cbe9aa72af893dcd86f53cf8d95b513  GistDock_1.2.1_x64-setup.exe
af686ae938435845a83b0a32939d370574e800a67f8b7f5d15f5f93dbccda11a  GistDock_1.2.1_x64_en-US.msi
bf726a641e2c978b2722236af94feb17e9315db49115411aadcdb182e61dc51b  gistdock.exe (as installed by the NSIS installer)
```

The owner's PC runs this build after a full reset: data backed up to `baseline/pre-reset-1.2.1-20261202/` (local only; `integrity_check` ok, 105 gist rows, 0 drafts), uninstalled with the NSIS uninstaller (`/S`; program folder, uninstall entry and shortcuts removed), app data and WebView2 profile deleted, then installed fresh. Sign-in comes from the GitHub CLI, so the new install connected and re-synced (read-only) on first start.

Earlier 1.2.1 build (installed before the reset, superseded): setup `46a1c7fa…9c2f`, MSI `d4a34bed…d608`.

The `gistdock.exe` in `target/release` hashes differently because the bundler patches it per installer type (MSI last). No mock or test code in `dist`.

## v1.2.0 build artifacts (SHA-256), not released

```
472dba024f223e6af223136440838ecbabcbf998304d722ac2489d41e33e4e28  gistdock.exe                  (MSI-stamped copy in target/release)
762f8c921b430dc3991b660be6fd358a5c96dbc25aaf1b846101114523e9f42a  GistDock_1.2.0_x64-setup.exe
a1642e990d764b409b2dd835b51cdc8080751d9b9fee00fd57d21f68d34a8b4c  GistDock_1.2.0_x64_en-US.msi
```

The bundle was checked: no mock backend or `e2e` code in `dist/`. The installers are unsigned.

## v1.1.0 release artifacts (SHA-256), final build after the write test

```
bb678e37295d7df408797935b7af24eb7806dca45c78f4c9234743b066cd379d  gistdock.exe                  (MSI-stamped copy in target/release)
dbb5dee8e99eb40c1266bc37bd694d668b71eeef5bcd57dd94c65f3f6b0ec000  GistDock_1.1.0_x64-setup.exe
cb17bf91aa3b5c784d700f810efe9aea02ce35c1c68c4621e05a651badc5412f  GistDock_1.1.0_x64_en-US.msi
```

The release bundle was checked: it contains no mock backend, no `e2e` code and no fake `gh` runner.
