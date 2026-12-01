# Sign in with GitHub CLI

If you already use [GitHub CLI](https://cli.github.com/) (`gh`), GistDock can use that login. You don't need to register a GitHub App or enter a client ID.

## How to connect

1. In a terminal, check that `gh auth status` shows you logged in to **github.com**. If not, run `gh auth login`.
2. Start GistDock. The welcome screen finds GitHub CLI and lists its github.com accounts.
3. If there is more than one account, choose one; the account that is active in `gh` is preselected. Then click **Connect with GitHub CLI**.

GistDock never installs software, and never runs `gh auth login`, `gh auth logout`, `gh auth refresh` or `gh auth switch` for you. When something is missing, it shows the command to run yourself, with a copy button, and a **Check again** button.

The GitHub App sign-in still works exactly as before. You can switch between the two methods at any time: Settings → Account → Reauthorize, or Sign out.

## Scopes

Logins from `gh auth login` include the `gist` scope by default. If yours doesn't, GistDock says so: you can browse and copy, but saving, creating, starring and commenting will fail. To add the scope, run:

```
gh auth refresh -h github.com -s gist -u <login>
```

## Security

| | |
|---|---|
| Finding `gh` | Absolute paths only: the absolute directories on `PATH`, then the standard install folders (Program Files, WinGet links, Scoop, Chocolatey). The current directory is never searched. |
| Running it | No console window, prompts disabled, stdin closed, 20-second timeout. Debug and pager environment variables are cleared. |
| Detection | `gh --version` and `gh auth status --hostname github.com --json hosts`. Neither prints a token. Older `gh` versions fall back to the text report. |
| Token | `gh auth token --hostname github.com --user <login>`, read in Rust. It is verified with `GET /user`: if the token belongs to a different account, the connection is refused. |
| Storage | **Memory only.** The token is never written to Windows Credential Manager, the database, settings or logs, and never sent to the interface. GistDock stores only the login and the fact that it is connected through GitHub CLI. |
| Error messages | Output from `gh` is scrubbed of anything token-like and shortened before it is shown. |

## When `gh` runs

`gh` is **not** run for each API request. It runs only:

- when the welcome screen or the reconnect dialog checks the status (on open and on **Check again**);
- once when you connect;
- once after each app start, on the first request that needs the token;
- after GitHub rejects the token (`401`), to pick up a token that `gh` may have refreshed.

## Expired or revoked logins

If GitHub rejects the token and `gh` still returns the same one, or `gh` no longer has a login for that account, GistDock shows the reason in the banner, for example "Run `gh auth login` in a terminal, then reconnect". Cached gists and drafts stay available. After fixing the login in a terminal, click **Reconnect**. If you ran `gh auth refresh`, the next request picks up the new token automatically.

## Multiple accounts

Each account's cached gists, tabs, drafts and workspace are stored under its login and never shared. Connecting a different `gh` account switches GistDock to that account's data. Signing out of a GitHub CLI connection only disconnects GistDock: your `gh` login and any GitHub App token saved for the same account are left untouched.

## Troubleshooting

| Message | Fix |
|---|---|
| "GitHub CLI wasn't found" | Install it from cli.github.com, restart GistDock if it was already open, then click **Check again**. |
| "installed but not signed in to github.com" | `gh auth login` |
| "…no longer works" / "rejected the GitHub CLI token" | `gh auth login` (or `gh auth refresh`), then **Reconnect** |
| "This GitHub CLI version can only share its active account" | Update GitHub CLI (2.40 or newer), or run `gh auth switch --user <login>` |
| "missing the gist scope" | `gh auth refresh -h github.com -s gist -u <login>` |
