# Architecture

```
┌──────────────────────── WebView2 (React + TypeScript) ────────────────────────┐
│ features/   Overview · GistBrowser · Collections · Activity · Settings ·      │
│             Login · QuickWindow                                               │
│ components/ GistCard · GistViews (virtualized grid/list) · DetailPanel ·      │
│             CodeMirror · CopyButton · CommandPalette · GistEditorDialog · ui/ │
│ hooks/      TanStack Query (cache) · backend events · copy · shortcuts        │
│ stores/     Zustand: settings (persisted via backend), ui (navigation)        │
│ lib/        ipc (typed commands) · gist filters/sort · shortcuts · languages  │
└───────────────────────────────▲───────────────────────────────────────────────┘
                                │ Tauri IPC: typed commands + events
                                │ (tokens never cross this line)
┌───────────────────────────────┴──────────── Rust (trusted) ───────────────────┐
│ commands.rs   the whole IPC surface (validation, ownership checks)            │
│ auth.rs       device flow, refresh without a client secret, 401 recovery      │
│ credentials.rs Windows Credential Manager (keyring)                           │
│ github/       REST client: ETags, pagination, rate limits/backoff, raw-URL    │
│               allowlist, typed models                                         │
│ sync.rs       full / incremental / content prefetch, detail loader            │
│ db.rs         SQLite: cache, FTS5 trigram index, collections, tags,           │
│               favorites, usage, activity, settings, ETag cache                │
│ copy.rs       exact clipboard text (raw / all / markdown / URLs / embed)      │
│ desktop.rs    tray, quick window, global hotkey, autostart, notifications     │
│ titles.rs     comment titles: built-in rules, optional local Ollama worker    │
└───────────────────────────────────────────────────────────────────────────────┘
```

## Key decisions

- **Trusted backend.** All GitHub requests, credential access, file I/O and clipboard writes happen in Rust. The webview gets only data: no plugin APIs, no `fs`, no network (CSP `connect-src ipc:`). The capability file grants only window theme/show/hide/fullscreen permissions.
- **Local-first.** `list_gists` reads SQLite only, so the UI is instant and works offline. A gist's detail comes from the cache when its `updated_at` matches the listing. Otherwise GistDock makes a conditional `GET` with `If-None-Match`, and a `304` doesn't count against the rate limit.
- **Sync strategy.**
  - *Full sync:* paginates `/gists` with an ETag per page. An unchanged page returns `304`, and its ids and next link come from the cache. It reconciles deletions. It runs on the first sync, on **every manual sync** (the `sync_now` command, which only user actions call), and for background syncs when the last full sync is older than **1 h**. Unchanged pages cost a `304`, which doesn't count against the rate limit; the reported change count includes only gists that are new or whose `updated_at` changed.
  - *Incremental sync:* `/gists?since=<last sync − 2 min>` (background syncs between hourly reconciliations). It can't see deletions. The 2-minute overlap covers GitHub's 60 s listing cache.
  - *One sync at a time:* `SyncManager` refuses a second concurrent run. A manual sync that meets a running one waits (up to 3 min) and then runs (`run_sync_when_free`), so it is neither dropped nor overlapping. After every sync the backend emits `data://changed`; the UI then refetches the gist list, collections, tags, index stats and content-search results.
  - *Starred gists:* always paginated with ETags.
  - *Content prefetch:* at most 150 gists per run, and it stops when fewer than 300 API calls remain. This powers offline viewing and full-text search.
- **Copy correctness.** `copy_gist` runs in Rust and copies from complete content only. A truncated API file (over 1 MB) is completed from its `raw_url`, and only when that URL is `https://gist.githubusercontent.com`. Files over 10 MB, or files that can't be downloaded completely, are refused rather than partially copied. Single-file copies are byte-exact, including CRLF. The editor keeps CRLF files CRLF.
- **Local metadata is keyed by gist id.** Collections, tags, favorites and usage never modify gists. The gist cache is scoped per account (`gists.account`), which prepares for multi-account support. Tokens are stored per login (`github:<login>`).
- **Two sign-in sources.** *GitHub App* (device flow; tokens in Credential Manager, refreshed without a secret) or *GitHub CLI* (`ghcli.rs`): `gh` is run by absolute path, with no window and with a timeout. The token is read with `gh auth token --user <login>`, verified with `GET /user`, and held **in memory only**. It is re-read from `gh` after a restart (lazily, on first use) and after a `401`. The kv key `auth.active_source` records the source, never the token. Both sources feed the same `AuthManager::access_token()`, so the GitHub client, sync and per-account data scoping are unchanged.
- **Comments are flat.** "Reply" posts a normal comment with an `@mention` and a quote. The UI says so explicitly.
- **Comment titles (1.2.3) are local metadata.** `titles.rs` stores one row per comment in `comment_titles` (account, comment id, gist id, text fingerprint, title, source `builtin`/`ai`/`user`, model). The Comments panel calls `comment_titles` when it mounts (only the active gist's Comments tab is ever mounted) and `cancel_comment_titles` when it unmounts.
  - *Built-in:* `builtin_title` is pure Rust, rule-based and instant (links, one-line comments, headings, code, steps, compressed first sentence). The answer is returned at once and cached by fingerprint (FNV-1a of the normalized text + length).
  - *Ollama (opt-in):* `Titles::run_worker` is one background task that handles one queued comment at a time. A `watch` generation counter is bumped by every new request and by cancel; an in-flight HTTP request is dropped through `tokio::select!` as soon as the generation changes. Results arrive as `comment-title://ready` events (main window only). The worker never blocks a command and is idle (awaiting a `Notify`) when nothing is queued.
  - *Local only:* `Ollama::new` accepts only an `http` loopback IP literal; the client has no proxy, follows no redirects and connects within 2 s. `/api/tags` entries with `remote_host`/`remote_model`, cloud names, unknown formats or no `completion` capability are filtered out, and the selected model is re-checked against that list before every request.
  - *Untrusted text:* the comment goes in a `<comment>` block (600 characters) under a system prompt that says it is data; `sanitize_generated` accepts one line of 2–9 words (≤ 70 characters) without links, markup or refusals. Failures mark that comment (for this text, this session) and keep the built-in title; connection errors and timeouts back off for 2 minutes.
  - *Never overwritten:* generated titles are written with `set_generated_title_if_current` (same fingerprint and not a user title), so an edit or a rename that happened meanwhile always wins.
- **Performance.**
  - Card and list views are virtualized.
  - Card previews use a lightweight Lezer highlighter instead of an editor instance, with an LRU segment cache.
  - CodeMirror language support is lazy-loaded per file type.
  - The background loop wakes every 30 s and does work only at the configured interval.
  - The quick window is created on first use.

## Data locations

| What | Where |
|---|---|
| Database | `%APPDATA%\app.gistdock.desktop\gistdock.db` |
| Tokens | GitHub App: Windows Credential Manager → `GistDock` / `github:<login>`. GitHub CLI: GistDock memory only (the token stays in gh's own store). |
| Window position | Window-state plugin file in the same app-data folder |

## IPC error model

Every command error is serialized as `{ kind, message }`. The frontend switches on `kind` (`auth_expired`, `offline`, `rate_limited`, `conflict`, `forbidden`, …) and never matches strings. Error messages never include URLs that could carry credentials.

## v1.1 workspace architecture

```
           ┌─────────────── frontend state (Zustand) ───────────────┐
 Explorer ─┤ explorer: scope, per-scope filters/sort/group/scroll    │
 TabStrip ─┤ workspace: tabs (pure reducer lib/tabs.ts), history     │──► save_workspace (debounced, per account)
 GistTab  ─┤ drafts: unsaved edits, revision / savedRevision         │──► save_draft (debounced 750 ms, commit-confirmed)
           └────────────────────────────────────────────────────────┘
 Data:  TanStack Query cache shared by every tab (one fetch per gist, none when switching)
```

- **Tabs.** `lib/tabs.ts` is a pure, unit-tested reducer: open, preview reuse, close, pin, move, reopen, history, (de)serialize. `stores/workspace.ts` wraps it with persistence and the unsaved-work checks. A tab stores only identifiers and view state (active file, scroll and selection per file, mode, details panel); data comes from the shared query cache. Only the active tab is mounted; CodeMirror `EditorState`s for the 12 most recent editors are cached, so undo history survives tab switches.
- **Drafts.** `stores/drafts.ts` keeps each draft's `revision` (bumped on every change) and `savedRevision`. The latter advances only when `save_draft` resolves, which happens after the SQLite commit (`synchronous=FULL`). The backend ignores out-of-order writes (`WHERE excluded.revision >= drafts.revision`). Publishing locks the draft, flushes it, sends exactly that content, and deletes the draft only if no newer revision exists (`delete_draft(id, maxRevision)`).
- **Quit / crash.** Drafts flush on tab switch, window blur or hide, and on `app://before-quit` (the tray Quit, or closing when close-to-tray is off). Rust waits up to 1.5 s for `ack_quit`. A hard kill loses at most the last ≤ 750 ms of typing; the UI never claimed that text was saved.
- **Keyboard.** One dispatcher (`hooks/useShortcuts.ts`) resolves customizable bindings from settings plus fixed tab keys, with context rules (text fields, the editor, open dialogs). List keys are handled by each list and are identical everywhere.
- **Test seams.** `src/e2e/mockBackend.ts` (browser UI tests, only when `VITE_E2E=1`) and the `e2e` cargo feature (isolated native app: own data dir, fixtures, in-memory tokens, offline). Neither is part of release builds.
