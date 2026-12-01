# Testing

```powershell
pnpm typecheck        # TypeScript
pnpm test             # frontend unit tests (Vitest)            — 70 tests
pnpm test:rust        # backend unit + integration tests        — 66 tests (+1 opt-in live test)
pnpm test:ui          # browser UI tests (Playwright + Edge)    — 52 tests
pnpm test:native      # real WebView2 app, isolated e2e build   — 5 checks
pnpm test:all         # typecheck + unit + rust + ui
```

## Latest verified results (2 December 2026, source as committed)

| Suite | Result |
|---|---|
| `pnpm typecheck` | Pass |
| `pnpm test` (Vitest) | 70 / 70 passed, 4 files |
| `pnpm test:rust` | 66 passed, 0 failed, 1 ignored (the opt-in live test) |
| `pnpm test:ui` (Playwright + Edge) | 52 / 52 passed in 2.1 min |
| `pnpm test:native` | Not re-run on 2 December, because no application code changed. Last run on 1 December: 5 / 5 passed. |

**Known test-run note:** during the "several Search tabs" UI test, the Vite dev server logs one React warning: `createRoot() on a container that has already been passed to createRoot()`. All tests pass. The warning probably comes from a test-only reload path, but it should be investigated (see [NEXT_STEPS.md](NEXT_STEPS.md)).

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
| **Native** (`e2e/native/native.spec.ts`) | The real WebView2 window of an isolated `e2e` build, driven over CDP. Covers: schema v2 on a fresh DB; one-click copy and Ctrl+Shift+C put **byte-identical** content on the **Windows clipboard** (SHA-256 compared); an unsaved draft survives `taskkill /F` and is recovered; tabs and pins restored after a restart; close-to-tray keeps the process alive | The `e2e` cargo feature: own data dir (`GISTDOCK_DATA_DIR`), fixture gists, in-memory tokens, unreachable GitHub endpoint, no registry or hotkey side effects. Never shipped. |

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

## v1.1.0 release artifacts (SHA-256), final build after the write test

```
bb678e37295d7df408797935b7af24eb7806dca45c78f4c9234743b066cd379d  gistdock.exe                  (MSI-stamped copy in target/release)
dbb5dee8e99eb40c1266bc37bd694d668b71eeef5bcd57dd94c65f3f6b0ec000  GistDock_1.1.0_x64-setup.exe
cb17bf91aa3b5c784d700f810efe9aea02ce35c1c68c4621e05a651badc5412f  GistDock_1.1.0_x64_en-US.msi
```

The release bundle was checked: it contains no mock backend, no `e2e` code and no fake `gh` runner.
