# GitHub App setup

> Already use GitHub CLI? You can skip this guide and click **Connect with GitHub CLI** instead ([details](GITHUB_CLI.md)).

GistDock signs in with a **GitHub App** using GitHub's **device authorization flow**. You register the app once (free, takes about 3 minutes), then give GistDock its **client ID**. A client ID is a public identifier. It is not a secret.

- No client secret is needed, and GistDock never embeds one.
- No personal access token is needed.
- Tokens are stored only in **Windows Credential Manager**.

## 1. Register the app

1. Open **https://github.com/settings/apps/new**. For an organization-owned app, use *Organization settings → Developer settings → GitHub Apps → New GitHub App* instead.
2. Fill in:
   | Field | Value |
   |---|---|
   | **GitHub App name** | Anything unique, e.g. `GistDock (yourname)` |
   | **Homepage URL** | Any URL, e.g. `https://github.com/yourname` |
   | **Callback URL** | Leave empty (the device flow doesn't use it) |
   | **Expire user authorization tokens** | ✅ Keep enabled (recommended). Tokens last 8 h and GistDock refreshes them automatically. |
   | **Request user authorization (OAuth) during installation** | Leave unchecked |
   | **Enable Device Flow** | ✅ **Required** |
   | **Webhook → Active** | ❌ Uncheck (GistDock doesn't use webhooks) |
3. **Permissions → Account permissions → Gists: Read and write.** This is the only permission GistDock needs. Leave all *Repository* and *Organization* permissions at **No access**.
4. **Where can this GitHub App be installed?**
   - *Only on this account* is enough for personal use.
   - Choose *Any account* if other people will sign in with your build.
5. Click **Create GitHub App**.
6. On the app page, copy the **Client ID**. It looks like `Iv23liAbCdEf12345678`. You do **not** need to generate a client secret or a private key.

## 2. Give the client ID to GistDock

Use either of these:

**A. At runtime (no rebuild).** Start GistDock and paste the client ID on the welcome screen. You can change it later in *Settings → Account → GitHub App client ID*. It is stored in the local settings database. That's fine because a client ID is public.

**B. Built into the app.** Set the environment variable when building:

```powershell
$env:GISTDOCK_GITHUB_CLIENT_ID = "Iv23liAbCdEf12345678"
pnpm tauri build
```

Everyone who installs that build can sign in without any setup. A client ID entered in Settings still overrides the built-in one.

## 3. Sign in

1. Click **Sign in with GitHub**. GistDock copies a one-time code (e.g. `WDJB-MJHT`) to the clipboard and opens `https://github.com/login/device`.
2. Paste the code, review the requested permission (*Gists: read and write*), and click **Authorize**.
3. GistDock detects the authorization, stores the tokens in Windows Credential Manager, and starts the first sync.

You can see the stored credential under *Control Panel → Credential Manager → Windows Credentials → `GistDock` / `github:<login>`*.

## Token lifecycle

| Event | What GistDock does |
|---|---|
| Access token is less than 5 min from expiry (8 h lifetime) | Refreshes it with `client_id` + `refresh_token`. No client secret is needed for device-flow tokens. |
| GitHub answers `401` | Tries one refresh, then retries the request once. |
| Refresh token expired (6 months) or revoked | Marks the session **expired**. Cached gists stay browsable and a **Reconnect** banner appears. Collections, tags and settings are kept. |
| Sign out | Deletes the credential from Credential Manager. Local data is kept. |
| You revoke the app on GitHub (*Settings → Applications → Authorized GitHub Apps*) | Handled like an expired session. |

## Troubleshooting

| Message | Fix |
|---|---|
| *Device flow is not enabled for this GitHub App* | Edit the app → check **Enable Device Flow** → Save. |
| *GitHub does not recognize this client ID* | Copy the **Client ID** (not the *App ID*) from the app page. |
| Sign-in works but gists fail with *permission* errors | Edit the app → *Permissions* → **Gists: Read and write**. Then accept the updated permissions on GitHub, or use *Settings → Account → Reauthorize*. |
| *The sign-in code expired* | Codes are valid for 15 minutes. Click Sign in again. |

## Using an OAuth App instead (fallback)

The device flow also works with a classic **OAuth App** (*Settings → Developer settings → OAuth Apps*, with **Enable Device Flow** checked). For client IDs that don't start with `Iv`, GistDock requests the `gist` scope. OAuth App tokens don't expire, and there is no refresh. A GitHub App is recommended because its permissions are narrower and its tokens expire.
