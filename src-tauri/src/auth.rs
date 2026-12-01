//! GitHub authentication using the OAuth 2.0 **device authorization flow**
//! (RFC 8628) as supported by GitHub Apps (and OAuth Apps as a fallback).
//!
//! * No client secret is embedded or required: device-flow tokens of GitHub
//!   Apps can be refreshed with only `client_id` + `refresh_token`.
//! * Expiring user tokens (8h) are refreshed proactively and on `401`.
//! * Tokens are persisted only in the OS credential store.
//! * Alternatively the account can be connected through an existing GitHub
//!   CLI login (`gh`). That token is kept in memory only and re-read from
//!   `gh` after a restart or when GitHub rejects it (see `ghcli.rs`).

use crate::credentials::{StoredTokens, TokenStore};
use crate::db::Db;
use crate::error::{AppError, AppResult};
use crate::ghcli::{GhCli, GhCliStatus};
use crate::github::models::ApiUser;
use crate::github::GitHubClient;
use reqwest::header::{ACCEPT, USER_AGENT};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

pub const OAUTH_BASE: &str = "https://github.com";
const ACTIVE_ACCOUNT_KEY: &str = "auth.active_account";
const ACTIVE_SOURCE_KEY: &str = "auth.active_source";
const GH_CLI_SOURCE: &str = "gh_cli";
const DEVICE_GRANT: &str = "urn:ietf:params:oauth:grant-type:device_code";
/// Refresh this many seconds before the access token expires.
const REFRESH_SKEW: i64 = 300;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub login: String,
    pub id: u64,
    pub name: Option<String>,
    pub avatar_url: String,
    pub html_url: String,
}

impl From<&ApiUser> for Account {
    fn from(u: &ApiUser) -> Self {
        Account {
            login: u.login.clone(),
            id: u.id,
            name: u.name.clone(),
            avatar_url: u.avatar_url.clone(),
            html_url: u.html_url.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    /// "signed_in" | "signed_out" | "expired"
    pub state: String,
    pub account: Option<Account>,
    pub token_expires_at: Option<i64>,
    pub can_refresh: bool,
    /// "github_app" | "gh_cli"
    pub source: String,
    /// Why the session is not usable (expired state only), if known.
    pub problem: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
enum Source {
    #[default]
    App,
    GhCli,
}

/// Device code info shown to the user. The `device_code` itself stays in Rust.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCodeInfo {
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Deserialize)]
struct DeviceCodeResponse {
    device_code: String,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    #[serde(default = "default_interval")]
    interval: u64,
}

fn default_interval() -> u64 {
    5
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    #[serde(default)]
    access_token: Option<String>,
    #[serde(default)]
    expires_in: Option<i64>,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    refresh_token_expires_in: Option<i64>,
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    error_description: Option<String>,
    #[serde(default)]
    interval: Option<u64>,
}

struct Pending {
    device_code: String,
    client_id: String,
    interval: u64,
    expires_at: i64,
}

#[derive(Default)]
struct State {
    account: Option<Account>,
    /// For the GitHub CLI source this is memory-only and filled lazily.
    tokens: Option<StoredTokens>,
    expired: bool,
    source: Source,
    problem: Option<String>,
}

pub struct AuthManager {
    http: reqwest::Client,
    oauth_base: String,
    store: Arc<dyn TokenStore>,
    /// Serializes token use/refresh. Held across the refresh request.
    state: tokio::sync::Mutex<State>,
    /// Lock-free copy for status queries so they never wait on a slow refresh.
    snapshot: std::sync::RwLock<AuthStatus>,
    pending: std::sync::Mutex<Option<Pending>>,
    /// Incremented to cancel an in-flight poll loop.
    generation: AtomicU64,
    gh_cli: GhCli,
}

fn now_secs() -> i64 {
    chrono::Utc::now().timestamp()
}

impl AuthManager {
    pub fn new(store: Arc<dyn TokenStore>) -> Self {
        Self::with_base(store, OAUTH_BASE)
    }

    pub fn with_base(store: Arc<dyn TokenStore>, oauth_base: &str) -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(30))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("failed to build HTTP client");
        AuthManager {
            http,
            oauth_base: oauth_base.trim_end_matches('/').to_string(),
            store,
            state: tokio::sync::Mutex::new(State::default()),
            snapshot: std::sync::RwLock::new(Self::status_of(&State::default())),
            pending: std::sync::Mutex::new(None),
            generation: AtomicU64::new(0),
            gh_cli: GhCli::system(),
        }
    }

    /// Replaces the GitHub CLI integration (disabled in e2e builds, fake in tests).
    pub fn with_gh_cli(mut self, gh_cli: GhCli) -> Self {
        self.gh_cli = gh_cli;
        self
    }

    /// Restores the active account from the database + credential store.
    pub async fn load(&self, db: &Db) -> AppResult<()> {
        let Some(login) = db.kv_get(ACTIVE_ACCOUNT_KEY)? else { return Ok(()) };
        let account: Option<Account> = db
            .kv_get(&format!("auth.account.{login}"))?
            .and_then(|j| serde_json::from_str(&j).ok());
        let mut st = self.state.lock().await;
        if db.kv_get(ACTIVE_SOURCE_KEY)?.as_deref() == Some(GH_CLI_SOURCE) {
            // The token is read from gh on first use; nothing is stored here.
            *st = State { account, source: Source::GhCli, ..State::default() };
            self.publish(&st);
            return Ok(());
        }
        let tokens = self.store.load(&login)?;
        st.expired = tokens.is_none() && account.is_some();
        st.account = account;
        st.tokens = tokens;
        if let Some(t) = &st.tokens {
            // A refresh token that itself expired means the user must sign in again.
            let refresh_dead = t.refresh_expires_at.map(|e| e <= now_secs()).unwrap_or(false);
            let access_dead = t.access_expires_at.map(|e| e <= now_secs()).unwrap_or(false);
            if access_dead && (t.refresh_token.is_none() || refresh_dead) {
                st.expired = true;
            }
        }
        self.publish(&st);
        Ok(())
    }

    fn status_of(st: &State) -> AuthStatus {
        let has_token = st.tokens.is_some() || st.source == Source::GhCli;
        let state = match (&st.account, has_token, st.expired) {
            (Some(_), true, false) => "signed_in",
            (Some(_), _, _) => "expired",
            _ => "signed_out",
        };
        AuthStatus {
            state: state.into(),
            account: st.account.clone(),
            token_expires_at: st.tokens.as_ref().and_then(|t| t.access_expires_at),
            can_refresh: st.source == Source::GhCli || st.tokens.as_ref().map(|t| t.refresh_token.is_some()).unwrap_or(false),
            source: match st.source {
                Source::App => "github_app",
                Source::GhCli => "gh_cli",
            }
            .into(),
            problem: if state == "expired" { st.problem.clone() } else { None },
        }
    }

    fn publish(&self, st: &State) {
        *self.snapshot.write().unwrap_or_else(|p| p.into_inner()) = Self::status_of(st);
    }

    pub async fn status(&self) -> AuthStatus {
        self.snapshot.read().unwrap_or_else(|p| p.into_inner()).clone()
    }

    pub async fn account_login(&self) -> Option<String> {
        let s = self.status().await;
        if s.state == "signed_in" {
            s.account.map(|a| a.login)
        } else {
            None
        }
    }

    // ----------------------------------------------------------- device flow

    pub async fn start_device_flow(&self, client_id: &str) -> AppResult<DeviceCodeInfo> {
        self.generation.fetch_add(1, Ordering::SeqCst);
        let mut form = vec![("client_id", client_id.to_string())];
        // GitHub Apps use their configured permissions and ignore scopes;
        // OAuth Apps (client IDs not starting with "Iv") need the gist scope.
        if !client_id.starts_with("Iv") {
            form.push(("scope", "gist".to_string()));
        }
        let resp = self
            .http
            .post(format!("{}/login/device/code", self.oauth_base))
            .header(ACCEPT, "application/json")
            .header(USER_AGENT, "GistDock")
            .form(&form)
            .send()
            .await?;
        let status = resp.status();
        let text = resp.text().await?;
        if !status.is_success() {
            return Err(AppError::Auth(Self::describe_oauth_error(&text, status.as_u16())));
        }
        let parsed: DeviceCodeResponse = match serde_json::from_str(&text) {
            Ok(p) => p,
            Err(_) => return Err(AppError::Auth(Self::describe_oauth_error(&text, status.as_u16()))),
        };
        let info = DeviceCodeInfo {
            user_code: parsed.user_code,
            verification_uri: parsed.verification_uri,
            expires_in: parsed.expires_in,
            interval: parsed.interval.max(1),
        };
        *self.pending.lock().unwrap() = Some(Pending {
            device_code: parsed.device_code,
            client_id: client_id.to_string(),
            interval: info.interval,
            expires_at: now_secs() + parsed.expires_in as i64,
        });
        Ok(info)
    }

    fn describe_oauth_error(body: &str, status: u16) -> String {
        let v: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
        match v.get("error").and_then(|e| e.as_str()) {
            Some("device_flow_disabled") => {
                "Device flow is not enabled for this GitHub App. Enable \"Device Flow\" in the app's settings on GitHub.".into()
            }
            Some("incorrect_client_credentials") | Some("unauthorized_client") => {
                "GitHub does not recognize this client ID. Check the GitHub App client ID in Settings.".into()
            }
            Some(e) => v
                .get("error_description")
                .and_then(|d| d.as_str())
                .map(String::from)
                .unwrap_or_else(|| e.to_string()),
            None if status == 404 => "GitHub does not recognize this client ID.".into(),
            None => format!("GitHub returned HTTP {status} while starting sign-in."),
        }
    }

    /// Polls until the user authorizes (or denies / the code expires / the
    /// flow is cancelled). Returns the issued tokens.
    pub async fn poll_device_flow(&self) -> AppResult<StoredTokens> {
        let my_gen = self.generation.load(Ordering::SeqCst);
        let (device_code, client_id, mut interval, expires_at) = {
            let p = self.pending.lock().unwrap();
            let p = p.as_ref().ok_or_else(|| AppError::Auth("Sign-in was not started.".into()))?;
            (p.device_code.clone(), p.client_id.clone(), p.interval, p.expires_at)
        };
        loop {
            tokio::time::sleep(Duration::from_secs(interval)).await;
            if self.generation.load(Ordering::SeqCst) != my_gen {
                return Err(AppError::Cancelled);
            }
            if now_secs() >= expires_at {
                return Err(AppError::Auth("The sign-in code expired. Please start again.".into()));
            }
            let resp = self
                .http
                .post(format!("{}/login/oauth/access_token", self.oauth_base))
                .header(ACCEPT, "application/json")
                .header(USER_AGENT, "GistDock")
                .form(&[
                    ("client_id", client_id.as_str()),
                    ("device_code", device_code.as_str()),
                    ("grant_type", DEVICE_GRANT),
                ])
                .send()
                .await;
            let resp = match resp {
                Ok(r) => r,
                // Transient network errors while the user is in the browser: keep polling.
                Err(_) => continue,
            };
            let tr: TokenResponse = match resp.json().await {
                Ok(t) => t,
                Err(_) => continue,
            };
            match tr.error.as_deref() {
                None => {
                    *self.pending.lock().unwrap() = None;
                    return Self::tokens_from(tr, &client_id);
                }
                Some("authorization_pending") => continue,
                Some("slow_down") => {
                    interval = tr.interval.unwrap_or(interval + 5).max(interval + 5);
                    continue;
                }
                Some("expired_token") => {
                    return Err(AppError::Auth("The sign-in code expired. Please start again.".into()))
                }
                Some("access_denied") => return Err(AppError::Auth("Authorization was cancelled on GitHub.".into())),
                Some("device_flow_disabled") => {
                    return Err(AppError::Auth("Device flow is not enabled for this GitHub App.".into()))
                }
                Some(other) => {
                    return Err(AppError::Auth(tr.error_description.unwrap_or_else(|| other.to_string())))
                }
            }
        }
    }

    pub fn cancel(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
        *self.pending.lock().unwrap() = None;
    }

    fn tokens_from(tr: TokenResponse, client_id: &str) -> AppResult<StoredTokens> {
        let access = tr
            .access_token
            .filter(|t| !t.is_empty())
            .ok_or_else(|| AppError::Auth("GitHub did not return an access token.".into()))?;
        let now = now_secs();
        Ok(StoredTokens {
            access_token: access,
            access_expires_at: tr.expires_in.map(|s| now + s),
            refresh_token: tr.refresh_token.filter(|t| !t.is_empty()),
            refresh_expires_at: tr.refresh_token_expires_in.map(|s| now + s),
            client_id: client_id.to_string(),
        })
    }

    /// Validates new tokens by fetching the profile, then persists them.
    pub async fn complete_sign_in(&self, db: &Db, gh: &GitHubClient, tokens: StoredTokens) -> AppResult<Account> {
        let user = gh.get_user(&tokens.access_token).await?;
        let account = Account::from(&user);
        self.store.save(&account.login, &tokens)?;
        db.kv_set(&format!("auth.account.{}", account.login), &serde_json::to_string(&account)?)?;
        db.kv_set(ACTIVE_ACCOUNT_KEY, &account.login)?;
        db.kv_delete(ACTIVE_SOURCE_KEY)?;
        let mut st = self.state.lock().await;
        *st = State { account: Some(account.clone()), tokens: Some(tokens), ..State::default() };
        self.publish(&st);
        Ok(account)
    }

    // ------------------------------------------------------------ GitHub CLI

    /// Installation and account status of GitHub CLI (no tokens).
    pub async fn gh_cli_status(&self) -> GhCliStatus {
        self.gh_cli.status().await
    }

    /// Connects the given GitHub CLI account. The token is verified against
    /// `GET /user` (it must belong to `login`) and kept in memory only.
    pub async fn complete_gh_cli_sign_in(&self, db: &Db, gh: &GitHubClient, login: &str) -> AppResult<Account> {
        self.cancel();
        let token = self.gh_cli.token(login).await?;
        let user = gh.get_user(&token).await.map_err(|e| match e {
            AppError::AuthExpired => {
                AppError::Auth(format!("GitHub rejected the GitHub CLI token for {login}. Run `gh auth login` in a terminal, then try again."))
            }
            other => other,
        })?;
        if !user.login.eq_ignore_ascii_case(login) {
            return Err(AppError::Auth(format!("GitHub CLI returned a token for {} instead of {login}.", user.login)));
        }
        let account = Account::from(&user);
        db.kv_set(&format!("auth.account.{}", account.login), &serde_json::to_string(&account)?)?;
        db.kv_set(ACTIVE_ACCOUNT_KEY, &account.login)?;
        db.kv_set(ACTIVE_SOURCE_KEY, GH_CLI_SOURCE)?;
        let mut st = self.state.lock().await;
        *st = State { account: Some(account.clone()), tokens: Some(Self::gh_tokens(token)), source: Source::GhCli, ..State::default() };
        self.publish(&st);
        Ok(account)
    }

    fn gh_tokens(token: String) -> StoredTokens {
        StoredTokens { access_token: token, access_expires_at: None, refresh_token: None, refresh_expires_at: None, client_id: "gh-cli".into() }
    }

    /// (Re)reads the token from gh. On failure the session becomes expired
    /// with a helpful message. `rejected` is the token GitHub just refused.
    async fn gh_token_locked(&self, st: &mut State, rejected: Option<&str>) -> AppResult<String> {
        let Some(login) = st.account.as_ref().map(|a| a.login.clone()) else { return Err(AppError::NotSignedIn) };
        let result = self.gh_cli.token(&login).await;
        match result {
            Ok(t) if Some(t.as_str()) != rejected => {
                st.tokens = Some(Self::gh_tokens(t.clone()));
                st.expired = false;
                st.problem = None;
                self.publish(st);
                Ok(t)
            }
            other => {
                st.tokens = None;
                st.expired = true;
                st.problem = Some(match other {
                    Ok(_) => format!(
                        "GitHub rejected the GitHub CLI token for {login} (expired or revoked). Run `gh auth login` in a terminal, then reconnect."
                    ),
                    Err(AppError::Auth(m)) => m,
                    Err(e) => e.to_string(),
                });
                self.publish(st);
                Err(AppError::AuthExpired)
            }
        }
    }

    /// Refreshes the cached profile (avatar/name changes).
    pub async fn update_profile(&self, db: &Db, user: &ApiUser) -> AppResult<()> {
        let account = Account::from(user);
        db.kv_set(&format!("auth.account.{}", account.login), &serde_json::to_string(&account)?)?;
        let mut st = self.state.lock().await;
        if st.account.as_ref().map(|a| a.login == account.login).unwrap_or(false) {
            st.account = Some(account);
        }
        self.publish(&st);
        Ok(())
    }

    /// Signs out: removes the stored tokens. Local preferences, collections,
    /// tags and cached data are intentionally kept.
    pub async fn logout(&self, db: &Db) -> AppResult<()> {
        self.cancel();
        let mut st = self.state.lock().await;
        // GitHub CLI logins belong to gh: they are only disconnected here.
        if let (Some(a), Source::App) = (&st.account, st.source) {
            self.store.delete(&a.login)?;
        }
        db.kv_delete(ACTIVE_ACCOUNT_KEY)?;
        db.kv_delete(ACTIVE_SOURCE_KEY)?;
        *st = State::default();
        self.publish(&st);
        Ok(())
    }

    // ------------------------------------------------------------- tokens

    /// Returns a valid access token, refreshing it first if it is about to expire.
    pub async fn access_token(&self) -> AppResult<String> {
        let mut st = self.state.lock().await;
        if st.expired {
            return Err(AppError::AuthExpired);
        }
        if st.source == Source::GhCli && st.tokens.is_none() {
            return self.gh_token_locked(&mut st, None).await;
        }
        let Some(t) = st.tokens.clone() else { return Err(AppError::NotSignedIn) };
        let needs_refresh = t.access_expires_at.map(|e| e - REFRESH_SKEW <= now_secs()).unwrap_or(false);
        if !needs_refresh {
            return Ok(t.access_token);
        }
        self.refresh_locked(&mut st).await
    }

    /// Called after GitHub answered 401: try one refresh, else mark expired.
    pub async fn handle_unauthorized(&self, failed_token: &str) -> AppResult<String> {
        let mut st = self.state.lock().await;
        // Another task may already have refreshed.
        if let Some(t) = &st.tokens {
            if t.access_token != failed_token && !st.expired {
                return Ok(t.access_token.clone());
            }
        }
        if st.source == Source::GhCli {
            // The user may have run `gh auth refresh` or `gh auth login` meanwhile.
            return self.gh_token_locked(&mut st, Some(failed_token)).await;
        }
        self.refresh_locked(&mut st).await
    }

    async fn refresh_locked(&self, st: &mut State) -> AppResult<String> {
        let Some(t) = st.tokens.clone() else { return Err(AppError::NotSignedIn) };
        let refresh_ok = t.refresh_token.is_some() && t.refresh_expires_at.map(|e| e > now_secs()).unwrap_or(true);
        if !refresh_ok {
            st.expired = true;
            self.publish(st);
            return Err(AppError::AuthExpired);
        }
        let resp = self
            .http
            .post(format!("{}/login/oauth/access_token", self.oauth_base))
            .header(ACCEPT, "application/json")
            .header(USER_AGENT, "GistDock")
            .form(&[
                ("client_id", t.client_id.as_str()),
                ("grant_type", "refresh_token"),
                ("refresh_token", t.refresh_token.as_deref().unwrap_or_default()),
            ])
            .send()
            .await
            .map_err(AppError::from)?;
        let tr: TokenResponse = resp.json().await.map_err(|_| AppError::Other("Unexpected token refresh response".into()))?;
        if tr.error.is_some() {
            // bad_refresh_token, unauthorized, etc.: the grant is gone.
            st.expired = true;
            self.publish(st);
            return Err(AppError::AuthExpired);
        }
        let mut new_tokens = Self::tokens_from(tr, &t.client_id)?;
        if new_tokens.refresh_token.is_none() {
            new_tokens.refresh_token = t.refresh_token.clone();
            new_tokens.refresh_expires_at = t.refresh_expires_at;
        }
        if let Some(a) = &st.account {
            self.store.save(&a.login, &new_tokens)?;
        }
        let token = new_tokens.access_token.clone();
        st.tokens = Some(new_tokens);
        st.expired = false;
        self.publish(st);
        Ok(token)
    }

    #[cfg(any(test, feature = "e2e"))]
    pub async fn set_for_test(&self, account: Account, tokens: StoredTokens) {
        let mut st = self.state.lock().await;
        *st = State { account: Some(account), tokens: Some(tokens), ..State::default() };
        self.publish(&st);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::credentials::MemoryStore;

    fn acct() -> Account {
        Account { login: "octo".into(), id: 1, name: None, avatar_url: String::new(), html_url: String::new() }
    }

    #[tokio::test]
    async fn device_flow_pending_then_success() {
        let mut server = mockito::Server::new_async().await;
        let _code = server
            .mock("POST", "/login/device/code")
            .with_header("content-type", "application/json")
            .with_body(r#"{"device_code":"dc","user_code":"ABCD-1234","verification_uri":"https://github.com/login/device","expires_in":900,"interval":1}"#)
            .create_async()
            .await;
        let pending = server
            .mock("POST", "/login/oauth/access_token")
            .with_body(r#"{"error":"authorization_pending"}"#)
            .expect(1)
            .create_async()
            .await;
        let auth = AuthManager::with_base(Arc::new(MemoryStore::default()), &server.url());
        let info = auth.start_device_flow("Iv23liTESTCLIENT01").await.unwrap();
        assert_eq!(info.user_code, "ABCD-1234");

        let auth = Arc::new(auth);
        let a2 = auth.clone();
        let handle = tokio::spawn(async move { a2.poll_device_flow().await });
        tokio::time::sleep(Duration::from_millis(1300)).await;
        pending.assert_async().await;
        pending.remove_async().await;
        let _ok = server
            .mock("POST", "/login/oauth/access_token")
            .with_body(r#"{"access_token":"ghu_x","expires_in":28800,"refresh_token":"ghr_y","refresh_token_expires_in":15897600,"token_type":"bearer"}"#)
            .create_async()
            .await;
        let tokens = handle.await.unwrap().unwrap();
        assert_eq!(tokens.access_token, "ghu_x");
        assert_eq!(tokens.refresh_token.as_deref(), Some("ghr_y"));
        assert!(tokens.access_expires_at.unwrap() > now_secs());
    }

    #[tokio::test]
    async fn device_flow_denied_and_cancel() {
        let mut server = mockito::Server::new_async().await;
        let _code = server
            .mock("POST", "/login/device/code")
            .with_body(r#"{"device_code":"dc","user_code":"X","verification_uri":"https://github.com/login/device","expires_in":900,"interval":1}"#)
            .create_async()
            .await;
        let _deny = server
            .mock("POST", "/login/oauth/access_token")
            .with_body(r#"{"error":"access_denied"}"#)
            .create_async()
            .await;
        let auth = Arc::new(AuthManager::with_base(Arc::new(MemoryStore::default()), &server.url()));
        auth.start_device_flow("Iv23liTESTCLIENT01").await.unwrap();
        let err = auth.poll_device_flow().await.unwrap_err();
        assert_eq!(err.kind(), "auth");

        auth.start_device_flow("Iv23liTESTCLIENT01").await.unwrap();
        let a2 = auth.clone();
        let h = tokio::spawn(async move { a2.poll_device_flow().await });
        tokio::time::sleep(Duration::from_millis(100)).await;
        auth.cancel();
        assert_eq!(h.await.unwrap().unwrap_err().kind(), "cancelled");
    }

    #[tokio::test]
    async fn device_flow_disabled_is_explained() {
        let mut server = mockito::Server::new_async().await;
        let _m = server
            .mock("POST", "/login/device/code")
            .with_status(400)
            .with_body(r#"{"error":"device_flow_disabled"}"#)
            .create_async()
            .await;
        let auth = AuthManager::with_base(Arc::new(MemoryStore::default()), &server.url());
        let err = auth.start_device_flow("Iv23liTESTCLIENT01").await.unwrap_err();
        assert!(err.to_string().contains("Device Flow"));
    }

    #[tokio::test]
    async fn refresh_without_client_secret() {
        let mut server = mockito::Server::new_async().await;
        let m = server
            .mock("POST", "/login/oauth/access_token")
            // Exact body: proves no client_secret is sent.
            .match_body("client_id=Iv23liTESTCLIENT01&grant_type=refresh_token&refresh_token=ghr_old")
            .with_body(r#"{"access_token":"ghu_new","expires_in":28800,"refresh_token":"ghr_new","refresh_token_expires_in":15897600}"#)
            .create_async()
            .await;
        let store = Arc::new(MemoryStore::default());
        let auth = AuthManager::with_base(store.clone(), &server.url());
        auth.set_for_test(
            acct(),
            StoredTokens {
                access_token: "ghu_old".into(),
                access_expires_at: Some(now_secs() + 10), // within skew => refresh
                refresh_token: Some("ghr_old".into()),
                refresh_expires_at: Some(now_secs() + 1000),
                client_id: "Iv23liTESTCLIENT01".into(),
            },
        )
        .await;
        assert_eq!(auth.access_token().await.unwrap(), "ghu_new");
        m.assert_async().await;
        assert_eq!(store.load("octo").unwrap().unwrap().refresh_token.as_deref(), Some("ghr_new"));
        // Fresh token now: no further refresh.
        assert_eq!(auth.access_token().await.unwrap(), "ghu_new");
    }

    #[tokio::test]
    async fn failed_refresh_marks_expired() {
        let mut server = mockito::Server::new_async().await;
        let _m = server
            .mock("POST", "/login/oauth/access_token")
            .with_body(r#"{"error":"bad_refresh_token"}"#)
            .create_async()
            .await;
        let auth = AuthManager::with_base(Arc::new(MemoryStore::default()), &server.url());
        auth.set_for_test(
            acct(),
            StoredTokens {
                access_token: "ghu_old".into(),
                access_expires_at: Some(now_secs() + 3600),
                refresh_token: Some("ghr_old".into()),
                refresh_expires_at: None,
                client_id: "Iv23liTESTCLIENT01".into(),
            },
        )
        .await;
        assert_eq!(auth.handle_unauthorized("ghu_old").await.unwrap_err().kind(), "auth_expired");
        assert_eq!(auth.status().await.state, "expired");
        assert_eq!(auth.access_token().await.unwrap_err().kind(), "auth_expired");
    }

    #[tokio::test]
    async fn non_expiring_token_without_refresh_is_expired_on_401() {
        let auth = AuthManager::with_base(Arc::new(MemoryStore::default()), "http://127.0.0.1:1");
        auth.set_for_test(
            acct(),
            StoredTokens {
                access_token: "gho_x".into(),
                access_expires_at: None,
                refresh_token: None,
                refresh_expires_at: None,
                client_id: "Ov23liTESTCLIENT01".into(),
            },
        )
        .await;
        assert_eq!(auth.access_token().await.unwrap(), "gho_x");
        assert_eq!(auth.handle_unauthorized("gho_x").await.unwrap_err().kind(), "auth_expired");
    }
}
