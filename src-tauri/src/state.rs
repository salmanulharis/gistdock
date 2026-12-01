use crate::auth::AuthManager;
use crate::db::Db;
use crate::error::{AppError, AppResult};
use crate::github::GitHubClient;
use crate::settings::Settings;
use crate::sync::SyncManager;
use std::future::Future;
use std::sync::{Arc, RwLock};

/// Shared application state. Cheap to clone (all fields are `Arc`s).
#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Db>,
    pub gh: GitHubClient,
    pub auth: Arc<AuthManager>,
    pub settings: Arc<RwLock<Settings>>,
    pub sync: Arc<SyncManager>,
    pub start_minimized: bool,
    /// Signalled by the frontend once unsaved drafts are flushed before quit.
    pub quit_ready: Arc<tokio::sync::Notify>,
    /// Result of that flush: Some(false) means some draft could NOT be saved
    /// locally, so the quit is cancelled and the user is asked.
    pub quit_ack: Arc<std::sync::Mutex<Option<bool>>>,
}

impl AppState {
    pub fn settings(&self) -> Settings {
        self.settings.read().unwrap_or_else(|p| p.into_inner()).clone()
    }

    pub fn set_settings(&self, s: Settings) -> AppResult<()> {
        self.db.kv_set(crate::settings::SETTINGS_KEY, &serde_json::to_string(&s)?)?;
        *self.settings.write().unwrap_or_else(|p| p.into_inner()) = s;
        Ok(())
    }

    /// Login of the signed-in account, or the appropriate auth error.
    pub async fn account(&self) -> AppResult<String> {
        match self.auth.account_login().await {
            Some(a) => Ok(a),
            None => match self.auth.status().await.state.as_str() {
                "expired" => Err(AppError::AuthExpired),
                _ => Err(AppError::NotSignedIn),
            },
        }
    }

    /// Login of the active account even when signed out/expired (for showing
    /// cached data offline or after expiry).
    pub async fn cache_account(&self) -> Option<String> {
        self.auth.status().await.account.map(|a| a.login)
    }

    /// Runs an authenticated API call. On `401` it refreshes the token once
    /// and retries; if that fails the session is marked expired.
    pub async fn api<T, F, Fut>(&self, f: F) -> AppResult<T>
    where
        F: Fn(String) -> Fut,
        Fut: Future<Output = AppResult<T>>,
    {
        let token = self.auth.access_token().await?;
        match f(token.clone()).await {
            Err(AppError::AuthExpired) => {
                let fresh = self.auth.handle_unauthorized(&token).await?;
                f(fresh).await
            }
            other => other,
        }
    }
}
