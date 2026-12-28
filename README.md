# GistDock

A modern, lightweight GitHub Gist manager for Windows 10 and 11. GistDock turns your gists into a fast, searchable personal code library:

- **A gist sidebar beside a comfortable reader**: a resizable sidebar with one-click Copy, a 680 px reading column, Chrome-style tabs, a pinned Library tab with excerpts, and full-text local search
- **one-click, byte-exact copy**
- in-tab editing with **crash-safe drafts**
- a command palette and a global quick-access hotkey

**Stack:** Tauri 2 (Rust) · React 19 + TypeScript · Vite · Tailwind CSS v4 · Radix (shadcn-style) · CodeMirror 6 · TanStack Query/Virtual · Zustand · SQLite (FTS5).

**Sign-in:** either your existing **GitHub CLI** login (no setup) or a **GitHub App** device flow (no client secret, no personal access tokens).

**Security:** GitHub App tokens live in **Windows Credential Manager**. GitHub CLI tokens stay in memory only. Neither ever reaches the UI. The app is local-first, with no backend and no telemetry.

**Status:** released. Version 1.2.3 (local comment titles, on top of the 1.2.2 sync fixes and the 1.2.1 copy-first workspace) is in daily use on Windows 11 and published as GitHub release [`v1.2.3`](https://github.com/salmanulharis/gistdock/releases/tag/v1.2.3) with NSIS and MSI installers and `SHA256SUMS.txt`. The installers are unsigned. Earlier release: `v1.2.1`; see [CHANGELOG.md](CHANGELOG.md) and [docs/NEXT_STEPS.md](docs/NEXT_STEPS.md).

**Docs:**
- [CHANGELOG.md](CHANGELOG.md): what changed in 1.2.3, 1.2.2, 1.2.1 and 1.2.0
- [docs/NEXT_STEPS.md](docs/NEXT_STEPS.md): roadmap, open items, release steps
- [docs/design/ui-refinement-2026-12-02.html](docs/design/ui-refinement-2026-12-02.html): the approved design B mockups (open in a browser)
- [docs/FEATURES.md](docs/FEATURES.md): features
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/GITHUB_CLI.md](docs/GITHUB_CLI.md): sign in with GitHub CLI
- [docs/GITHUB_APP_SETUP.md](docs/GITHUB_APP_SETUP.md)
- [docs/MIGRATION.md](docs/MIGRATION.md): upgrade, backup and rollback
- [docs/TESTING.md](docs/TESTING.md)
- [docs/LIVE_VERIFICATION.md](docs/LIVE_VERIFICATION.md): what still needs a real GitHub account

## Install

Installers are not committed to this repository. Download them from [Releases](https://github.com/salmanulharis/gistdock/releases) (check them against `SHA256SUMS.txt`) or build them yourself (see [Development](#development)).

1. Run `GistDock_1.2.3_x64-setup.exe`. It's a per-user install and needs no admin rights. The MSI works too.
2. Sign in, either way:
   - **GitHub CLI:** if `gh auth status` shows you logged in, click **Connect with GitHub CLI** ([details](docs/GITHUB_CLI.md)).
   - **GitHub App:** paste a client ID ([setup guide](docs/GITHUB_APP_SETUP.md)), unless the build has one built in, then click **Sign in with GitHub** and enter the code on github.com.

Upgrading from 1.1.0 keeps your data, drafts and workspace; the gist sidebar is switched on once (see [CHANGELOG.md](CHANGELOG.md)). Upgrading from 1.0.0 is automatic too. The database is backed up before the one-time schema upgrade, and 1.0.0 can still open the upgraded database ([details](docs/MIGRATION.md)).

**Optional: comment titles with a local model.** Comment titles work without anything extra. To have a local model write them, install [Ollama](https://ollama.com) yourself, pull a small text model (for example a 4B instruct model), and pick it in *Settings → Comments*. GistDock only talks to Ollama on `127.0.0.1`, never lists cloud models, and never downloads models.

## Development

**Prerequisites:**
- Windows 10 or 11 with WebView2
- Rust (MSVC toolchain) with Visual Studio Build Tools ("Desktop development with C++")
- Node.js 20+ and pnpm
- Microsoft Edge, for the browser UI tests
- Optional: GitHub CLI (`gh`), to sign in without registering a GitHub App

```powershell
git clone <repository-url> gistdock
cd gistdock
pnpm install
pnpm tauri dev            # run with hot reload
pnpm test:all             # typecheck + unit + Rust + browser UI tests
pnpm test:native          # real WebView2 app in an isolated e2e build
pnpm tauri build          # release build + installers
```

To build a client ID into the app: `$env:GISTDOCK_GITHUB_CLIENT_ID = "Iv23li..."; pnpm tauri build`

| Artifact | Path |
|---|---|
| Executable | `src-tauri/target/release/gistdock.exe` |
| NSIS installer (per-user) | `src-tauri/target/release/bundle/nsis/GistDock_1.2.3_x64-setup.exe` |
| MSI installer | `src-tauri/target/release/bundle/msi/GistDock_1.2.3_x64_en-US.msi` |
| v1.0.0 baseline (for rollback) | `baseline/v1.0.0/` (local only, not in Git: installers, exe, SHA-256 sums, data backups) |

**What isn't in the repository:**
- build output (`dist/`, `src-tauri/target/`)
- installers
- `baseline/` backups and test records
- local databases
- test results and screenshots

All of these are listed in `.gitignore`. Nothing in the repository contains tokens or gist content. The tests use fake tokens and fixture gists.

**Installer tooling:** the first bundle downloads NSIS, `nsis_tauri_utils` and WiX into `%LOCALAPPDATA%\tauri` (`NSIS-3.13`, `NSIS-plugins\nsis_tauri_utils-0.6.1`, `WixTools-3.14.1`). On slow connections the bundler can fail with `timeout: global`. Pre-download into those folders and run `pnpm tauri bundle`.

### Project layout

```
src/
  components/shell/      Top bar (tabs, search, account), gist sidebar (docked or over the reader), sync footer, tab switcher
  components/search/     Shared search core (Library search and Search tabs)
  components/workspace/  GistViewer, GistEditor (in-tab editing, drafts)
  components/detail/     Comments, History, Info/Forks panels
  features/              Library, GistTab (Reader), SearchTab, Overview, Settings, Activity, Collections, Login, QuickWindow
  stores/                workspace (tabs), drafts, explorer, publish, settings, ui, status
  lib/                   tabs, draft, explorer, gist, shortcuts, layout (responsive rules) (pure, unit-tested)
  e2e/mockBackend.ts     in-memory backend for UI tests (VITE_E2E only)
src-tauri/src/           auth, ghcli (GitHub CLI sign-in), credentials, github/, sync, db (v2), copy, desktop, commands, e2e (test feature)
e2e/                     Playwright UI tests; e2e/native/ real-app tests
```

## Limitations

- **Forking not verified live.** Everything else (sign-in, sync, search, copy, create, edit, conflict, star, comments, delete) has been verified against api.github.com with temporary test gists. Forking needs a third-party gist ([checklist](docs/LIVE_VERIFICATION.md)).
- **Uninstall and the MSI installer not tested.** The NSIS installer has been installed and reinstalled.
- **Visibility can't be changed after creation** (GitHub API limitation).
- **Files over 10 MB** are only available through `git clone`.
- **Gists with more than 300 files** are only partially listed by the API.
- **Content search** covers cached contents only, up to 512 KB per file.
- **Drafts are not encrypted.** They're stored like the content cache, under your Windows profile.
- **One signed-in account at a time.** Data is already scoped per account.
- **Split view** (two files side by side) is reserved for a later, separately approved phase.
- **Raw uses the full width.** On very wide windows a long paragraph in a prompt can run to about 200 characters per line (wrap can be turned off; Preview has width options).
- **Installers are unsigned**, so Windows SmartScreen warns on first run.
- **Not tested by hand:** real Windows display scaling at 125% and 150% (checked with WebView2's device scale factor), a Narrator screen-reader pass (automated axe scans pass), native notifications.

## Licence

MIT. See [LICENSE](LICENSE). Third-party dependencies keep their own licences (mostly MIT or Apache-2.0, with a few MPL-2.0 packages used unmodified).
