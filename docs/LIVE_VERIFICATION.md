# Live GitHub verification

## Done: GitHub CLI sign-in, read-only (2026-12-01)

Run with the opt-in live test (see [TESTING.md](TESTING.md#github-cli-sign-in)) on the owner's account. It used the real `gh` 2.104.0, api.github.com and an in-memory database. Only `GET` requests were sent, and nothing was written to GitHub or the real app-data folder.

| Check | Result |
|---|---|
| Detect `gh` and its accounts | Found, 1 github.com account (keyring, `gist` scope), about 0.8 s. No token in the status output |
| Connect: `gh auth token --user`, then `GET /user` | Login matched, about 0.7 s |
| Token storage | Not in Credential Manager, the database or the status JSON |
| Full sync | 104 own gists and 6 starred listed; 7 of 5,000 API requests used |
| Gist detail fetch | OK |
| Restart path (token re-read from `gh` once) | OK, about 0.5 s |

Not yet observed live:
- clicking through the welcome screen of the installed app;
- an actually revoked `gh` token. That case is covered by the integration tests.

Everything else has been verified only against a **local mock GitHub server** (Rust integration tests), an **in-memory mock backend** (browser UI tests), and an **offline fixture mode** of the real app (native tests).

## Stage A — read-only, on your account (needs your authorization)

With GitHub CLI, A2 and part of A5 are done (above). The remaining checks can now run through GitHub CLI without a client ID. A1 needs a GitHub App **client ID**. You complete the sign-in code yourself. Nothing is created, edited, deleted, starred or commented.

| # | Check | Expected |
|---|---|---|
| A1 | Device-flow sign-in | Code shown, browser opens, token stored in Credential Manager (`GistDock / github:<login>`) |
| A2 | First full sync | All gists and starred gists listed; counts match github.com |
| A3 | Second sync (manual) | Mostly `304 Not Modified`; the API counter barely drops |
| A4 | Incremental sync after editing a gist **on github.com** | Only the changed gist is re-fetched |
| A5 | Open gists, multi-file, Markdown, JSON, large (>1 MB) files | Complete content; truncated files completed from the raw URL |
| A6 | Copy from explorer, tab header, file toolbar, palette, quick window | Clipboard bytes equal the raw file (CRLF, tabs, Unicode) |
| A7 | Search with cached contents; "Cache contents now" | Content matches; the coverage counter reaches 100% |
| A8 | Comments, revisions, forks (read) | Listed correctly |
| A9 | Offline (Wi-Fi off) | Cached gists viewable; an "Offline" banner appears; copy refuses stale content |
| A10 | Token refresh (after about 8 h) | Silent refresh, no prompt (or reported as not yet observed) |
| A11 | Restart | Tabs and drafts restored |

## Stage B — writes: done on 2026-12-01 with two temporary test gists, now deleted (see TESTING.md), except B5 fork

### Original checklist

Requires **either** a separate test GitHub account **or** gists you designate as test targets. Stars are writes to your account, so they are included here.

| # | Check |
|---|---|
| B1 | Create a secret gist (default) and a public gist (explicit choice) |
| B2 | Edit in a tab: change content, rename, add and delete files; drafts recovered after a forced kill |
| B3 | Conflict: edit on github.com while a draft is open → save shows the three choices |
| B4 | Deleted remotely while editing → "Save as a new secret gist" |
| B5 | Star / unstar, fork |
| B6 | Comment create / edit / delete, and reply with @mention |
| B7 | Delete gist (with confirmation) |
