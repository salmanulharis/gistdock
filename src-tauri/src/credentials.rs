//! Secure token storage. Production uses Windows Credential Manager through
//! the `keyring` crate; tests use an in-memory store. Tokens never touch the
//! database, settings, logs or the webview.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;

pub const SERVICE: &str = "GistDock";

#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct StoredTokens {
    pub access_token: String,
    /// Unix seconds; `None` for non-expiring tokens.
    #[serde(default)]
    pub access_expires_at: Option<i64>,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub refresh_expires_at: Option<i64>,
    /// Client ID the tokens were issued to (needed for refresh).
    pub client_id: String,
}

impl std::fmt::Debug for StoredTokens {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("StoredTokens")
            .field("access_token", &"<redacted>")
            .field("access_expires_at", &self.access_expires_at)
            .field("refresh_token", &self.refresh_token.as_ref().map(|_| "<redacted>"))
            .field("refresh_expires_at", &self.refresh_expires_at)
            .finish()
    }
}

pub trait TokenStore: Send + Sync {
    fn save(&self, account: &str, tokens: &StoredTokens) -> AppResult<()>;
    fn load(&self, account: &str) -> AppResult<Option<StoredTokens>>;
    fn delete(&self, account: &str) -> AppResult<()>;
}

fn entry_user(account: &str) -> String {
    format!("github:{account}")
}

/// Windows Credential Manager (generic credential "GistDock / github:<login>").
pub struct KeyringStore;

impl TokenStore for KeyringStore {
    fn save(&self, account: &str, tokens: &StoredTokens) -> AppResult<()> {
        let entry = keyring::Entry::new(SERVICE, &entry_user(account))?;
        entry.set_password(&serde_json::to_string(tokens)?)?;
        Ok(())
    }

    fn load(&self, account: &str) -> AppResult<Option<StoredTokens>> {
        let entry = keyring::Entry::new(SERVICE, &entry_user(account))?;
        match entry.get_password() {
            Ok(s) => Ok(serde_json::from_str(&s).ok()),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(AppError::from(e)),
        }
    }

    fn delete(&self, account: &str) -> AppResult<()> {
        let entry = keyring::Entry::new(SERVICE, &entry_user(account))?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(AppError::from(e)),
        }
    }
}

/// In-memory store for tests.
#[derive(Default)]
pub struct MemoryStore(Mutex<HashMap<String, StoredTokens>>);

impl TokenStore for MemoryStore {
    fn save(&self, account: &str, tokens: &StoredTokens) -> AppResult<()> {
        self.0.lock().unwrap().insert(account.to_string(), tokens.clone());
        Ok(())
    }
    fn load(&self, account: &str) -> AppResult<Option<StoredTokens>> {
        Ok(self.0.lock().unwrap().get(account).cloned())
    }
    fn delete(&self, account: &str) -> AppResult<()> {
        self.0.lock().unwrap().remove(account);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_output_redacts_tokens() {
        let t = StoredTokens {
            access_token: "ghu_secret".into(),
            access_expires_at: Some(1),
            refresh_token: Some("ghr_secret".into()),
            refresh_expires_at: None,
            client_id: "Iv23li".into(),
        };
        let s = format!("{t:?}");
        assert!(!s.contains("ghu_secret"));
        assert!(!s.contains("ghr_secret"));
    }

    #[test]
    fn memory_store_roundtrip() {
        let s = MemoryStore::default();
        assert!(s.load("a").unwrap().is_none());
        let t = StoredTokens {
            access_token: "x".into(),
            access_expires_at: None,
            refresh_token: None,
            refresh_expires_at: None,
            client_id: "c".into(),
        };
        s.save("a", &t).unwrap();
        assert_eq!(s.load("a").unwrap(), Some(t));
        s.delete("a").unwrap();
        s.delete("a").unwrap();
        assert!(s.load("a").unwrap().is_none());
    }
}
