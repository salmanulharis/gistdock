//! Isolated end-to-end test mode (cargo feature `e2e`, never in release builds
//! shipped to users). It uses its own data directory, an in-memory token store,
//! an unreachable GitHub endpoint (so the app behaves as offline), and seeds
//! fixture gists so native UI, clipboard, draft and crash-recovery checks can
//! run without touching a real account, Credential Manager or the registry.

use crate::auth::Account;
use crate::credentials::StoredTokens;
use crate::db::{Db, GistFile};
use crate::github::models::ApiGist;
use crate::state::AppState;
use std::path::PathBuf;

pub const ACCOUNT: &str = "octo-e2e";

/// GitHub endpoint of e2e builds. Nothing listens there, so the app behaves as
/// offline; the HTTP client fails requests to it at once (see `GitHubClient::send`).
pub const OFFLINE_ENDPOINT: &str = "http://127.0.0.1:9";

pub fn data_dir() -> Option<PathBuf> {
    std::env::var_os("GISTDOCK_DATA_DIR").map(PathBuf::from)
}

/// Exact bytes used by the native clipboard integrity test.
pub const TRICKY_CONTENT: &str = "def f():\r\n\tif x:  \r\n\t\treturn \"ünïcødé ✓ \\n\"\r\n\r\n";

fn fixture(i: usize) -> (ApiGist, Vec<GistFile>) {
    let langs = [("py", "Python"), ("js", "JavaScript"), ("sql", "SQL"), ("php", "PHP"), ("md", "Markdown")];
    let (ext, lang) = langs[i % langs.len()];
    let id = format!("e2e{i:05}");
    let mut names = vec![format!("snippet{i}.{ext}")];
    if i % 4 == 0 && i != 0 {
        names.push(format!("helper{i}.{ext}"));
    }
    let contents: Vec<String> = names
        .iter()
        .map(|n| {
            if i == 0 && n.starts_with("snippet") {
                TRICKY_CONTENT.to_string()
            } else {
                format!("// {n}\nfunction needle_{i}() {{\n  return \"wp_postmeta {i}\";\n}}\n")
            }
        })
        .collect();
    let files: serde_json::Map<String, serde_json::Value> = names
        .iter()
        .zip(&contents)
        .map(|(n, c)| {
            (
                n.clone(),
                serde_json::json!({"filename": n, "language": lang, "size": c.len(),
                    "raw_url": format!("https://gist.githubusercontent.com/{ACCOUNT}/{id}/raw/x/{n}"), "content": c}),
            )
        })
        .collect();
    let day = 1 + (i % 28);
    let g: ApiGist = serde_json::from_value(serde_json::json!({
        "id": id, "html_url": format!("https://gist.github.com/{ACCOUNT}/{id}"), "files": files,
        "public": i % 3 == 0, "created_at": format!("2024-01-{day:02}T10:00:00Z"),
        "updated_at": format!("2025-0{}-{day:02}T10:00:00Z", 1 + (i % 9)),
        "description": if i == 0 { "Tricky bytes (CRLF + Unicode)".to_string() } else { format!("Fixture gist {i} {lang} helper") },
        "comments": i % 5, "owner": {"login": ACCOUNT, "id": 1, "avatar_url": "", "html_url": ""},
        "truncated": false, "history": [{"version": format!("{id}v1"), "committed_at": "2025-01-01T00:00:00Z"}]
    }))
    .expect("fixture");
    let gf = names
        .iter()
        .zip(contents)
        .map(|(n, c)| GistFile {
            filename: n.clone(),
            language: Some(lang.into()),
            size: c.len() as u64,
            raw_url: None,
            mime_type: None,
            content: Some(c),
            truncated: false,
            too_large: false,
            binary: false,
        })
        .collect();
    (g, gf)
}

/// Seeds fixtures once (when the database has no gists for the e2e account).
pub fn seed(db: &Db) -> crate::error::AppResult<()> {
    if !db.list_summaries(ACCOUNT)?.is_empty() {
        return Ok(());
    }
    let n: usize = std::env::var("GISTDOCK_E2E_GISTS").ok().and_then(|v| v.parse().ok()).unwrap_or(40);
    for i in 0..n {
        let (g, files) = fixture(i);
        db.store_detail(ACCOUNT, &g, &files, None, true)?;
    }
    let account = Account { login: ACCOUNT.into(), id: 1, name: Some("E2E Tester".into()), avatar_url: String::new(), html_url: String::new() };
    db.kv_set(&format!("auth.account.{ACCOUNT}"), &serde_json::to_string(&account)?)?;
    db.kv_set("auth.active_account", ACCOUNT)?;
    Ok(())
}

pub async fn sign_in(state: &AppState) {
    let account = Account { login: ACCOUNT.into(), id: 1, name: Some("E2E Tester".into()), avatar_url: String::new(), html_url: String::new() };
    state
        .auth
        .set_for_test(
            account,
            StoredTokens { access_token: "e2e".into(), access_expires_at: None, refresh_token: None, refresh_expires_at: None, client_id: "Iv23liE2ETESTONLY01".into() },
        )
        .await;
}
