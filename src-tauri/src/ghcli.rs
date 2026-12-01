//! Optional sign-in through an existing **GitHub CLI** (`gh`) login.
//!
//! * `gh` is located by absolute path (PATH directories that are absolute,
//!   then the standard install locations); the current directory is never
//!   searched.
//! * It runs without a console window, without prompts, with stdin closed and
//!   a timeout. GistDock never runs `gh auth login`, `gh auth logout`,
//!   `gh auth refresh` or installs anything.
//! * Detection uses `gh auth status --json hosts` (no token in the output).
//! * The token is read with `gh auth token --user <login>` and kept **in
//!   memory only** by the auth manager — never written to the credential
//!   store, the database, settings, logs, or sent to the webview. `gh` is run
//!   again only after a restart or when GitHub rejects the token.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
#[cfg(any(test, feature = "e2e"))]
use std::sync::Arc;
use std::time::Duration;

pub const HOST: &str = "github.com";
const TIMEOUT: Duration = Duration::from_secs(20);
/// `gh auth token --user` exists since 2.40.0.
const MIN_USER_FLAG: (u32, u32) = (2, 40);

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GhAccount {
    pub login: String,
    pub active: bool,
    /// The token works (as tested by `gh auth status`).
    pub ok: bool,
    /// `keyring`, `oauth_token` (config file), `GH_TOKEN`, …
    pub token_source: Option<String>,
    /// Classic OAuth scopes; empty when unknown (e.g. fine-grained tokens).
    pub scopes: Vec<String>,
    /// `false` only when scopes are known and `gist` is missing.
    pub has_gist_scope: bool,
    /// Problem reported by `gh` (sanitized), if any.
    pub problem: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GhCliStatus {
    pub installed: bool,
    pub version: Option<String>,
    /// Accounts for github.com, the active one first.
    pub accounts: Vec<GhAccount>,
    /// Something went wrong while asking `gh` (sanitized).
    pub error: Option<String>,
}

#[derive(Debug, Clone)]
pub struct GhOutput {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[cfg(any(test, feature = "e2e"))]
type FakeFn = dyn Fn(&[&str]) -> Option<GhOutput> + Send + Sync;

enum Runner {
    System,
    /// Behaves as "not installed" (e2e builds).
    Disabled,
    /// Test double: `None` means "not installed".
    #[cfg(any(test, feature = "e2e"))]
    Fake(Arc<FakeFn>),
}

pub struct GhCli {
    runner: Runner,
}

impl GhCli {
    pub fn system() -> Self {
        GhCli { runner: Runner::System }
    }

    pub fn disabled() -> Self {
        GhCli { runner: Runner::Disabled }
    }

    #[cfg(any(test, feature = "e2e"))]
    pub fn fake(f: impl Fn(&[&str]) -> Option<GhOutput> + Send + Sync + 'static) -> Self {
        GhCli { runner: Runner::Fake(Arc::new(f)) }
    }

    /// Runs `gh` with `args`. `Ok(None)` means gh is not installed.
    async fn run(&self, args: &[&str]) -> AppResult<Option<GhOutput>> {
        match &self.runner {
            Runner::Disabled => Ok(None),
            #[cfg(any(test, feature = "e2e"))]
            Runner::Fake(f) => Ok(f(args)),
            Runner::System => {
                let Some(exe) = locate() else { return Ok(None) };
                run_exe(&exe, args).await.map(Some)
            }
        }
    }

    /// Installation and account status. Never returns a token.
    pub async fn status(&self) -> GhCliStatus {
        let mut st = GhCliStatus { installed: false, version: None, accounts: vec![], error: None };
        let ver = match self.run(&["--version"]).await {
            Ok(None) => return st,
            Ok(Some(o)) => o,
            Err(e) => {
                st.installed = true;
                st.error = Some(e.to_string());
                return st;
            }
        };
        st.installed = true;
        st.version = parse_version(&ver.stdout).map(|(a, b, c)| format!("{a}.{b}.{c}"));

        match self.run(&["auth", "status", "--hostname", HOST, "--json", "hosts"]).await {
            Ok(Some(o)) if o.code == 0 && o.stdout.trim_start().starts_with('{') => match parse_status_json(&o.stdout) {
                Some(a) => st.accounts = a,
                None => st.error = Some("Unexpected output from `gh auth status`.".into()),
            },
            Ok(Some(_)) => {
                // Older gh without `--json`: fall back to the text report.
                match self.run(&["auth", "status", "--hostname", HOST]).await {
                    Ok(Some(o)) => st.accounts = parse_status_text(&format!("{}\n{}", o.stdout, o.stderr)),
                    Ok(None) => st.installed = false,
                    Err(e) => st.error = Some(e.to_string()),
                }
            }
            Ok(None) => st.installed = false,
            Err(e) => st.error = Some(e.to_string()),
        }
        st.accounts.sort_by_key(|a| !a.active);
        st
    }

    /// Reads the token of `login` on github.com. The returned value must stay
    /// in Rust memory.
    pub async fn token(&self, login: &str) -> AppResult<String> {
        if !valid_login(login) {
            return Err(AppError::Auth("Invalid GitHub CLI account name.".into()));
        }
        let ver = self.run(&["--version"]).await?.ok_or_else(not_installed)?;
        let supports_user = parse_version(&ver.stdout).map(|(a, b, _)| (a, b) >= MIN_USER_FLAG).unwrap_or(true);
        let out = if supports_user {
            self.run(&["auth", "token", "--hostname", HOST, "--user", login]).await?
        } else {
            // Old gh can only return the active account's token: use it only
            // when that account is the one requested.
            let status = self.status().await;
            let active = status.accounts.iter().find(|a| a.active).map(|a| a.login.to_ascii_lowercase());
            if active.as_deref() != Some(&login.to_ascii_lowercase()) {
                return Err(AppError::Auth(format!(
                    "This GitHub CLI version can only share its active account. Run `gh auth switch --user {login}` or update GitHub CLI."
                )));
            }
            self.run(&["auth", "token", "--hostname", HOST]).await?
        }
        .ok_or_else(not_installed)?;
        if out.code != 0 {
            return Err(AppError::Auth(format!(
                "GitHub CLI has no usable login for {login}. Run `gh auth login` in a terminal, then try again.{}",
                detail(&out.stderr)
            )));
        }
        let token = out.stdout.trim().to_string();
        if !plausible_token(&token) {
            return Err(AppError::Auth("GitHub CLI did not return a usable token.".into()));
        }
        Ok(token)
    }
}

fn not_installed() -> AppError {
    AppError::Auth("GitHub CLI (gh) was not found. Install it from cli.github.com or use the GitHub App sign-in.".into())
}

fn detail(stderr: &str) -> String {
    let s = sanitize(stderr);
    if s.is_empty() {
        String::new()
    } else {
        format!(" (gh: {s})")
    }
}

fn valid_login(login: &str) -> bool {
    !login.is_empty() && login.len() <= 39 && login.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn plausible_token(t: &str) -> bool {
    (20..=512).contains(&t.len()) && t.chars().all(|c| c.is_ascii_graphic())
}

/// Removes anything token-like and keeps messages short and single-line.
pub fn sanitize(s: &str) -> String {
    const PREFIXES: [&str; 6] = ["gho_", "ghp_", "ghu_", "ghs_", "ghr_", "github_pat_"];
    let words: Vec<String> = s
        .split_whitespace()
        .map(|w| {
            let bare = w.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '_');
            if PREFIXES.iter().any(|p| bare.starts_with(p)) || (bare.len() >= 32 && bare.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')) {
                "[redacted]".to_string()
            } else {
                w.to_string()
            }
        })
        .collect();
    let mut out = words.join(" ");
    if out.len() > 240 {
        let mut cut = 240;
        while !out.is_char_boundary(cut) {
            cut -= 1;
        }
        out.truncate(cut);
        out.push('…');
    }
    out
}

pub fn parse_version(s: &str) -> Option<(u32, u32, u32)> {
    let rest = s.split("gh version ").nth(1)?;
    let v = rest.split_whitespace().next()?;
    let mut it = v.split('.').map(|p| p.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse::<u32>().ok());
    Some((it.next()??, it.next()??, it.next().flatten().unwrap_or(0)))
}

#[derive(Deserialize)]
struct JsonStatus {
    hosts: std::collections::HashMap<String, Vec<JsonAccount>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JsonAccount {
    #[serde(default)]
    state: String,
    #[serde(default)]
    active: bool,
    #[serde(default)]
    login: String,
    #[serde(default)]
    token_source: Option<String>,
    #[serde(default)]
    scopes: Option<String>,
    #[serde(default)]
    error: Option<String>,
}

fn scopes_of(s: &str) -> Vec<String> {
    s.split(',').map(|x| x.trim().trim_matches('\'').to_string()).filter(|x| !x.is_empty()).collect()
}

fn account(login: String, active: bool, ok: bool, source: Option<String>, scopes: Vec<String>, problem: Option<String>) -> GhAccount {
    let has_gist_scope = scopes.is_empty() || scopes.iter().any(|s| s == "gist");
    GhAccount { login, active, ok, token_source: source, scopes, has_gist_scope, problem }
}

pub fn parse_status_json(s: &str) -> Option<Vec<GhAccount>> {
    let mut st: JsonStatus = serde_json::from_str(s).ok()?;
    let list = st.hosts.remove(HOST).unwrap_or_default();
    Some(
        list.into_iter()
            .filter(|a| valid_login(&a.login))
            .map(|a| {
                let ok = a.state == "success";
                let problem = if ok { None } else { Some(sanitize(a.error.as_deref().unwrap_or(&a.state))) };
                account(a.login, a.active, ok, a.token_source, scopes_of(a.scopes.as_deref().unwrap_or("")), problem)
            })
            .collect(),
    )
}

/// Parses the human-readable `gh auth status` report (gh versions without `--json`).
pub fn parse_status_text(s: &str) -> Vec<GhAccount> {
    let mut out: Vec<GhAccount> = vec![];
    for line in s.lines() {
        let l = line.trim();
        let ok = l.contains("Logged in to ");
        let failed = l.contains("Failed to log in to ");
        if ok || failed {
            // "... account LOGIN (source)" or older "... as LOGIN (source)"
            let after = l.split(" account ").nth(1).or_else(|| l.split(" as ").nth(1)).unwrap_or("");
            let mut parts = after.split_whitespace();
            let login = parts.next().unwrap_or("").to_string();
            let source = parts.next().map(|p| p.trim_matches(|c| c == '(' || c == ')').to_string());
            if valid_login(&login) {
                let problem = if failed { Some("The token in GitHub CLI is invalid or revoked.".into()) } else { None };
                // Old gh versions list a single account and no "Active account" line.
                out.push(account(login, out.is_empty(), ok, source, vec![], problem));
            }
        } else if let Some(v) = l.strip_prefix("- Active account:") {
            if let Some(last) = out.last_mut() {
                last.active = v.trim() == "true";
            }
        } else if let Some(v) = l.strip_prefix("- Token scopes:") {
            if let Some(last) = out.last_mut() {
                last.scopes = scopes_of(v);
                last.has_gist_scope = last.scopes.is_empty() || last.scopes.iter().any(|s| s == "gist");
            }
        }
    }
    // If any line said "Active account: true", trust it over the default.
    if out.iter().filter(|a| a.active).count() > 1 {
        if let Some(first) = out.first_mut() {
            first.active = false;
        }
    }
    out
}

// ---------------------------------------------------------------- process

/// Finds `gh.exe` by absolute path only.
pub fn locate() -> Option<PathBuf> {
    let exe = if cfg!(windows) { "gh.exe" } else { "gh" };
    let mut candidates: Vec<PathBuf> = vec![];
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            if dir.is_absolute() {
                candidates.push(dir.join(exe));
            }
        }
    }
    // GUI apps can start with a stale PATH (e.g. installed after login).
    for (var, sub) in [
        ("ProgramFiles", r"GitHub CLI"),
        ("ProgramFiles(x86)", r"GitHub CLI"),
        ("LOCALAPPDATA", r"Programs\GitHub CLI"),
        ("LOCALAPPDATA", r"Microsoft\WinGet\Links"),
        ("USERPROFILE", r"scoop\shims"),
        ("ProgramData", r"chocolatey\bin"),
    ] {
        if let Some(base) = std::env::var_os(var) {
            let p = PathBuf::from(base).join(sub);
            if p.is_absolute() {
                candidates.push(p.join(exe));
            }
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

async fn run_exe(exe: &std::path::Path, args: &[&str]) -> AppResult<GhOutput> {
    let mut cmd = tokio::process::Command::new(exe);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("GH_NO_EXTENSION_UPDATE_NOTIFIER", "1")
        .env("GH_SPINNER_DISABLED", "1")
        .env("NO_COLOR", "1")
        .env("GH_PAGER", "")
        .env_remove("GH_DEBUG")
        .env_remove("DEBUG")
        .env_remove("GH_HOST");
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let child = cmd.spawn().map_err(|e| AppError::Auth(format!("Could not run GitHub CLI: {}", sanitize(&e.to_string()))))?;
    let out = tokio::time::timeout(TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| AppError::Auth("GitHub CLI did not respond in time.".into()))?
        .map_err(|e| AppError::Auth(format!("GitHub CLI failed: {}", sanitize(&e.to_string()))))?;
    Ok(GhOutput {
        code: out.status.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn ok(stdout: &str) -> Option<GhOutput> {
        Some(GhOutput { code: 0, stdout: stdout.into(), stderr: String::new() })
    }

    const MULTI: &str = r#"{"hosts":{"github.com":[
        {"state":"success","active":false,"host":"github.com","login":"work-acct","tokenSource":"keyring","scopes":"read:org, repo","gitProtocol":"https"},
        {"state":"success","active":true,"host":"github.com","login":"octo","tokenSource":"keyring","scopes":"gist, read:org, repo","gitProtocol":"https"},
        {"state":"error","active":false,"host":"github.com","login":"old","tokenSource":"keyring","error":"HTTP 401: Bad credentials gho_abcdefghijklmnopqrstuvwxyz0123456789"}
    ]}}"#;

    #[test]
    fn parses_multiple_accounts_json() {
        let a = parse_status_json(MULTI).unwrap();
        assert_eq!(a.len(), 3);
        let octo = a.iter().find(|x| x.login == "octo").unwrap();
        assert!(octo.active && octo.ok && octo.has_gist_scope);
        let work = a.iter().find(|x| x.login == "work-acct").unwrap();
        assert!(!work.has_gist_scope);
        let old = a.iter().find(|x| x.login == "old").unwrap();
        assert!(!old.ok);
        let p = old.problem.as_deref().unwrap();
        assert!(p.contains("Bad credentials") && !p.contains("gho_"), "{p}");
    }

    #[test]
    fn parses_text_report_and_versions() {
        let text = "github.com\n  ✓ Logged in to github.com account octo (keyring)\n  - Active account: true\n  - Git operations protocol: https\n  - Token: gho_************************************\n  - Token scopes: 'gist', 'read:org'\n\n  ✓ Logged in to github.com account other (keyring)\n  - Active account: false\n  - Token scopes: 'repo'\n  X Failed to log in to github.com account gone (keyring)\n  - Active account: false\n";
        let a = parse_status_text(text);
        assert_eq!(a.iter().map(|x| x.login.as_str()).collect::<Vec<_>>(), ["octo", "other", "gone"]);
        assert!(a[0].active && !a[1].active && !a[2].ok);
        assert!(a[0].has_gist_scope && !a[1].has_gist_scope);
        let old = parse_status_text("github.com\n  ✓ Logged in to github.com as octo (C:\\Users\\x\\hosts.yml)\n");
        assert_eq!(old[0].login, "octo");
        assert!(old[0].active);
        assert_eq!(parse_version("gh version 2.104.0 (2026-11-12)\nhttps://..."), Some((2, 104, 0)));
        assert_eq!(parse_version("gh version 2.39.1-rc (x)"), Some((2, 39, 1)));
        assert_eq!(parse_version("nope"), None);
    }

    #[test]
    fn sanitize_redacts_tokens_and_truncates() {
        let s = sanitize("error: token ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345 and 'github_pat_11AAA_bbb' rejected");
        assert!(!s.contains("ghp_") && !s.contains("github_pat_"), "{s}");
        assert!(sanitize(&"x ".repeat(400)).chars().count() <= 241);
    }

    #[tokio::test]
    async fn status_and_token_use_the_requested_user() {
        let gh = GhCli::fake(|args| match args {
            ["--version"] => ok("gh version 2.104.0 (2026-11-12)\n"),
            ["auth", "status", ..] => ok(MULTI),
            ["auth", "token", "--hostname", "github.com", "--user", "octo"] => ok("gho_octo_token_000000000000000000000\n"),
            ["auth", "token", ..] => Some(GhOutput { code: 1, stdout: String::new(), stderr: "no oauth token found".into() }),
            _ => None,
        });
        let st = gh.status().await;
        assert!(st.installed);
        assert_eq!(st.version.as_deref(), Some("2.104.0"));
        assert_eq!(st.accounts[0].login, "octo", "active account first");
        assert_eq!(gh.token("octo").await.unwrap(), "gho_octo_token_000000000000000000000");
        let e = gh.token("work-acct").await.unwrap_err().to_string();
        assert!(e.contains("gh auth login"), "{e}");
        assert!(gh.token("bad name; rm").await.is_err());
    }

    #[tokio::test]
    async fn old_gh_only_shares_the_active_account() {
        let gh = GhCli::fake(|args| match args {
            ["--version"] => ok("gh version 2.30.0 (2023-05-01)\n"),
            ["auth", "status", "--hostname", "github.com", "--json", "hosts"] => {
                Some(GhOutput { code: 1, stdout: String::new(), stderr: "unknown flag: --json".into() })
            }
            ["auth", "status", "--hostname", "github.com"] => {
                Some(GhOutput { code: 0, stdout: String::new(), stderr: "github.com\n  ✓ Logged in to github.com as octo (keyring)\n".into() })
            }
            ["auth", "token", "--hostname", "github.com"] => ok("gho_active_token_00000000000000000000"),
            _ => None,
        });
        assert_eq!(gh.status().await.accounts.len(), 1);
        assert!(gh.token("octo").await.is_ok());
        assert!(gh.token("someone-else").await.is_err());
    }

    #[tokio::test]
    async fn not_installed_and_disabled() {
        let st = GhCli::disabled().status().await;
        assert!(!st.installed && st.accounts.is_empty());
        let e = GhCli::fake(|_| None).token("octo").await.unwrap_err().to_string();
        assert!(e.contains("not found"));
    }
}
