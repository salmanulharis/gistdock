//! Persistent application settings, stored as JSON in the local database.
//!
//! The backend types the fields it acts on; any additional (UI-only) keys the
//! frontend stores are preserved verbatim through `extra`.

use serde::{Deserialize, Serialize};

pub const SETTINGS_KEY: &str = "settings";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub launch_on_startup: bool,
    pub minimize_to_tray: bool,
    pub close_to_tray: bool,
    pub background_sync: bool,
    /// Minutes between background syncs (clamped to 5..=720).
    pub sync_interval_minutes: u32,
    /// Prefetch file contents for offline viewing and full-text search.
    pub cache_contents: bool,
    /// "ask" | "all" | "first" — what one-click Copy does for multi-file gists.
    pub copy_multi_file: String,
    /// "comment" | "plain" — separator style for "Copy All".
    pub copy_separator: String,
    pub quick_access_enabled: bool,
    pub quick_access_shortcut: String,
    pub notifications: bool,
    /// Optional runtime override of the GitHub App client ID (public value).
    pub github_client_id: Option<String>,
    /// Show a short local title above each gist comment (1.2.3).
    pub comment_titles: bool,
    /// "builtin" (rules, instant) | "ollama" (a model on this PC's Ollama).
    pub comment_title_provider: String,
    /// Installed Ollama model used when the provider is "ollama".
    pub ollama_model: Option<String>,
    #[serde(flatten)]
    pub extra: serde_json::Map<String, serde_json::Value>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            launch_on_startup: false,
            minimize_to_tray: false,
            close_to_tray: true,
            background_sync: true,
            sync_interval_minutes: 15,
            cache_contents: true,
            copy_multi_file: "ask".into(),
            copy_separator: "comment".into(),
            quick_access_enabled: false,
            quick_access_shortcut: "Ctrl+Alt+Space".into(),
            notifications: true,
            github_client_id: None,
            comment_titles: true,
            comment_title_provider: "builtin".into(),
            ollama_model: None,
            extra: serde_json::Map::new(),
        }
    }
}

impl Settings {
    pub fn from_json(json: Option<&str>) -> Settings {
        json.and_then(|j| serde_json::from_str::<Settings>(j).ok()).unwrap_or_default().normalized()
    }

    /// Applies a JSON patch (shallow merge of top-level keys).
    pub fn merged(&self, patch: &serde_json::Value) -> Result<Settings, serde_json::Error> {
        let mut base = serde_json::to_value(self)?;
        if let (Some(b), Some(p)) = (base.as_object_mut(), patch.as_object()) {
            for (k, v) in p {
                b.insert(k.clone(), v.clone());
            }
        }
        Ok(serde_json::from_value::<Settings>(base)?.normalized())
    }

    fn normalized(mut self) -> Settings {
        self.sync_interval_minutes = self.sync_interval_minutes.clamp(5, 720);
        if !matches!(self.copy_multi_file.as_str(), "ask" | "all" | "first") {
            self.copy_multi_file = "ask".into();
        }
        if !matches!(self.copy_separator.as_str(), "comment" | "plain") {
            self.copy_separator = "comment".into();
        }
        if !matches!(self.comment_title_provider.as_str(), "builtin" | "ollama") {
            self.comment_title_provider = "builtin".into();
        }
        if let Some(m) = &self.ollama_model {
            let t = m.trim().to_string();
            self.ollama_model = if t.is_empty() || t.len() > 200 { None } else { Some(t) };
        }
        if let Some(id) = &self.github_client_id {
            let t = id.trim().to_string();
            self.github_client_id = if t.is_empty() { None } else { Some(t) };
        }
        self
    }
}

/// Client ID baked in at build time (`GISTDOCK_GITHUB_CLIENT_ID`), if any.
pub fn build_client_id() -> Option<&'static str> {
    option_env!("GISTDOCK_GITHUB_CLIENT_ID").filter(|s| !s.trim().is_empty())
}

/// Returns (client_id, source) where source is "settings" or "build".
pub fn resolve_client_id(s: &Settings) -> Option<(String, &'static str)> {
    if let Some(id) = s.github_client_id.as_deref().filter(|i| is_valid_client_id(i)) {
        return Some((id.to_string(), "settings"));
    }
    build_client_id().map(|id| (id.trim().to_string(), "build"))
}

pub fn is_valid_client_id(id: &str) -> bool {
    let id = id.trim();
    (10..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_and_unknown_keys_are_preserved() {
        let s = Settings::from_json(Some(r#"{"closeToTray": false, "theme": "dark", "accent": "violet"}"#));
        assert!(!s.close_to_tray);
        assert!(s.background_sync);
        assert_eq!(s.extra.get("theme").unwrap(), "dark");
        let v = serde_json::to_value(&s).unwrap();
        assert_eq!(v["accent"], "violet");
        assert_eq!(v["syncIntervalMinutes"], 15);
    }

    #[test]
    fn merge_and_normalize() {
        let s = Settings::default();
        let m = s
            .merged(&serde_json::json!({"syncIntervalMinutes": 1, "copySeparator": "bogus", "githubClientId": "  ", "density": "compact"}))
            .unwrap();
        assert_eq!(m.sync_interval_minutes, 5);
        assert_eq!(m.copy_separator, "comment");
        assert_eq!(m.github_client_id, None);
        assert_eq!(m.extra["density"], "compact");
    }

    #[test]
    fn comment_title_settings_default_and_normalize() {
        let s = Settings::default();
        assert!(s.comment_titles);
        assert_eq!(s.comment_title_provider, "builtin");
        let m = s.merged(&serde_json::json!({"commentTitleProvider": "cloud-gpt", "ollamaModel": "  "})).unwrap();
        assert_eq!(m.comment_title_provider, "builtin");
        assert_eq!(m.ollama_model, None);
        let m = s.merged(&serde_json::json!({"commentTitleProvider": "ollama", "ollamaModel": "qwen3:4b"})).unwrap();
        assert_eq!((m.comment_title_provider.as_str(), m.ollama_model.as_deref()), ("ollama", Some("qwen3:4b")));
    }

    #[test]
    fn corrupt_json_falls_back_to_defaults() {
        assert_eq!(Settings::from_json(Some("{not json")), Settings::default());
    }

    #[test]
    fn client_id_validation() {
        assert!(is_valid_client_id("Iv23liABCDEF12345678"));
        assert!(is_valid_client_id("Iv1.0123456789abcdef"));
        assert!(!is_valid_client_id("short"));
        assert!(!is_valid_client_id("has space in it 12345"));
        let s = Settings { github_client_id: Some("Iv23liABCDEF12345678".into()), ..Default::default() };
        assert_eq!(resolve_client_id(&s), Some(("Iv23liABCDEF12345678".to_string(), "settings")));
    }
}
