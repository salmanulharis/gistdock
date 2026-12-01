//! Application error type. Every error that crosses the IPC boundary is
//! serialized as `{ kind, message, ... }` so the frontend can react to the
//! category (auth, rate limit, offline, ...) without string matching.
//!
//! Errors never include access tokens: request URLs and bodies that could
//! carry credentials are never embedded into messages.

use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("You are not signed in.")]
    NotSignedIn,
    #[error("Your GitHub authorization has expired or was revoked. Please sign in again.")]
    AuthExpired,
    #[error("{0}")]
    Auth(String),
    #[error("GitHub API rate limit reached. Try again after {reset_at}.")]
    RateLimited { reset_at: String },
    #[error("Could not reach GitHub. Check your internet connection.")]
    Offline,
    #[error("Not found: {0}")]
    NotFound(String),
    #[error("You don't have permission to do that: {0}")]
    Forbidden(String),
    /// Local validation, or a 422 from GitHub (whose message carries its own prefix).
    #[error("{0}")]
    Validation(String),
    #[error("This gist was changed on GitHub since you started editing.")]
    Conflict,
    #[error("GitHub returned an error ({status}): {message}")]
    Api { status: u16, message: String },
    #[error("{0}")]
    TooLarge(String),
    #[error("Blocked an unsafe URL: {0}")]
    UnsafeUrl(String),
    #[error("Local database error: {0}")]
    Db(String),
    #[error("Secure credential storage error: {0}")]
    Credential(String),
    #[error("{0}")]
    Io(String),
    #[error("Cancelled")]
    Cancelled,
    #[error("{0}")]
    Other(String),
}

impl AppError {
    pub fn kind(&self) -> &'static str {
        match self {
            AppError::NotSignedIn => "not_signed_in",
            AppError::AuthExpired => "auth_expired",
            AppError::Auth(_) => "auth",
            AppError::RateLimited { .. } => "rate_limited",
            AppError::Offline => "offline",
            AppError::NotFound(_) => "not_found",
            AppError::Forbidden(_) => "forbidden",
            AppError::Validation(_) => "validation",
            AppError::Conflict => "conflict",
            AppError::Api { .. } => "api",
            AppError::TooLarge(_) => "too_large",
            AppError::UnsafeUrl(_) => "unsafe_url",
            AppError::Db(_) => "db",
            AppError::Credential(_) => "credential",
            AppError::Io(_) => "io",
            AppError::Cancelled => "cancelled",
            AppError::Other(_) => "other",
        }
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("AppError", 2)?;
        s.serialize_field("kind", self.kind())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(e: rusqlite::Error) -> Self {
        AppError::Db(e.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        AppError::Other(format!("Invalid data: {e}"))
    }
}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::Io(e.to_string())
    }
}

impl From<keyring::Error> for AppError {
    fn from(e: keyring::Error) -> Self {
        AppError::Credential(e.to_string())
    }
}

impl From<reqwest::Error> for AppError {
    fn from(e: reqwest::Error) -> Self {
        if e.is_connect() || e.is_timeout() || e.is_request() {
            AppError::Offline
        } else if e.is_decode() {
            AppError::Other("GitHub returned an unexpected response.".into())
        } else {
            // Strip the URL so that query strings can never leak into messages.
            AppError::Other(e.without_url().to_string())
        }
    }
}

pub type AppResult<T> = Result<T, AppError>;
