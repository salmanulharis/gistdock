//! Integration tests: sync engine + GitHub client + auth refresh against a
//! local mock GitHub server. No real GitHub account is touched.

use crate::auth::{Account, AuthManager};
use crate::credentials::{MemoryStore, StoredTokens};
use crate::db::Db;
use crate::github::GitHubClient;
use crate::settings::Settings;
use crate::state::AppState;
use crate::sync::{self, SyncManager, SyncStatus};
use mockito::{Matcher, Server};
use std::sync::{Arc, RwLock};

fn gist_json(server: &str, id: &str, updated: &str, files: &[(&str, &str)]) -> serde_json::Value {
    let mut map = serde_json::Map::new();
    for (name, lang) in files {
        map.insert(
            name.to_string(),
            serde_json::json!({
                "filename": name, "language": lang, "size": 20,
                "raw_url": format!("{server}/raw/{id}/{name}")
            }),
        );
    }
    serde_json::json!({
        "id": id, "html_url": format!("https://gist.github.com/octo/{id}"),
        "files": map, "public": false, "created_at": "2024-01-01T00:00:00Z", "updated_at": updated,
        "description": format!("gist {id}"), "comments": 0,
        "owner": {"login": "octo", "id": 1, "avatar_url": "", "html_url": ""}, "truncated": false
    })
}

async fn state_for(server: &Server, token_expires_in: Option<i64>) -> AppState {
    let url = server.url();
    let gh = GitHubClient::with_endpoints(&url, vec![url.clone()]).fast_retries();
    let auth = Arc::new(AuthManager::with_base(Arc::new(MemoryStore::default()), &url));
    let now = chrono::Utc::now().timestamp();
    auth.set_for_test(
        Account { login: "octo".into(), id: 1, name: None, avatar_url: String::new(), html_url: String::new() },
        StoredTokens {
            access_token: "ghu_test".into(),
            access_expires_at: token_expires_in.map(|s| now + s),
            refresh_token: Some("ghr_test".into()),
            refresh_expires_at: Some(now + 100_000),
            client_id: "Iv23liTESTCLIENT01".into(),
        },
    )
    .await;
    AppState {
        db: Arc::new(Db::open_in_memory().unwrap()),
        gh,
        auth,
        settings: Arc::new(RwLock::new(Settings { cache_contents: false, ..Default::default() })),
        sync: Arc::new(SyncManager::default()),
        start_minimized: false,
        quit_ready: Arc::new(tokio::sync::Notify::new()),
        quit_ack: Arc::new(std::sync::Mutex::new(None)),
    }
}

fn no_emit() -> impl Fn(&SyncStatus) + Send + Sync {
    |_s: &SyncStatus| {}
}

async fn mock_user(server: &mut Server) -> mockito::Mock {
    server
        .mock("GET", "/user")
        .with_body(r#"{"login":"octo","id":1,"avatar_url":"","html_url":""}"#)
        .expect_at_least(0)
        .create_async()
        .await
}

#[tokio::test]
async fn full_sync_paginates_uses_etags_and_reconciles_deletions() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let _user = mock_user(&mut server).await;
    let page1 = serde_json::json!([gist_json(&base, "a", "2024-02-01T00:00:00Z", &[("a.py", "Python")])]);
    let page2 = serde_json::json!([gist_json(&base, "b", "2024-01-15T00:00:00Z", &[("b.js", "JavaScript")])]);
    let p1 = server
        .mock("GET", "/gists")
        .match_query(Matcher::UrlEncoded("per_page".into(), "100".into()))
        .match_header("authorization", "Bearer ghu_test")
        .with_header("etag", "\"p1\"")
        .with_header("link", &format!("<{base}/gists?per_page=100&page=2>; rel=\"next\""))
        .with_body(page1.to_string())
        .create_async()
        .await;
    let p2 = server
        .mock("GET", "/gists")
        .match_query(Matcher::AllOf(vec![
            Matcher::UrlEncoded("per_page".into(), "100".into()),
            Matcher::UrlEncoded("page".into(), "2".into()),
        ]))
        .with_header("etag", "\"p2\"")
        .with_body(page2.to_string())
        .create_async()
        .await;
    let starred = server
        .mock("GET", "/gists/starred")
        .match_query(Matcher::Any)
        .with_header("etag", "\"s\"")
        .with_body("[]")
        .create_async()
        .await;

    let state = state_for(&server, Some(28_800)).await;
    assert!(sync::run_sync(&state, true, &no_emit()).await.unwrap());
    let ids: Vec<String> = state.db.list_summaries("octo").unwrap().into_iter().map(|g| g.id).collect();
    assert_eq!(ids, vec!["a".to_string(), "b".to_string()]);
    assert_eq!(state.sync.status().state, "idle");
    assert!(state.sync.status().last_synced_at.is_some());
    p1.assert_async().await;
    p2.assert_async().await;
    starred.assert_async().await;

    // Rows synced in the same second as a sync's start are protected from
    // deletion (they may have been created mid-sync), so let a second pass.
    tokio::time::sleep(std::time::Duration::from_millis(1100)).await;
    // Second full sync: page 1 unchanged (304 via If-None-Match), page 2 now empty => "b" deleted.
    p1.remove_async().await;
    p2.remove_async().await;
    let p1_304 = server
        .mock("GET", "/gists")
        .match_query(Matcher::UrlEncoded("per_page".into(), "100".into()))
        .match_header("if-none-match", "\"p1\"")
        .with_status(304)
        .create_async()
        .await;
    let _p2_new = server
        .mock("GET", "/gists")
        .match_query(Matcher::AllOf(vec![Matcher::UrlEncoded("page".into(), "2".into())]))
        .with_header("etag", "\"p2b\"")
        .with_body("[]")
        .create_async()
        .await;
    assert!(sync::run_sync(&state, true, &no_emit()).await.unwrap());
    p1_304.assert_async().await;
    let ids: Vec<String> = state.db.list_summaries("octo").unwrap().into_iter().map(|g| g.id).collect();
    assert_eq!(ids, vec!["a".to_string()], "unchanged page kept, deleted gist removed");
    assert_eq!(state.sync.status().removed, 1);
}

#[tokio::test]
async fn incremental_sync_uses_since() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let _user = mock_user(&mut server).await;
    let _full = server
        .mock("GET", "/gists")
        .match_query(Matcher::Exact("per_page=100".into()))
        .with_body(serde_json::json!([gist_json(&base, "a", "2024-02-01T00:00:00Z", &[])]).to_string())
        .create_async()
        .await;
    let _starred = server.mock("GET", "/gists/starred").match_query(Matcher::Any).with_body("[]").create_async().await;
    let state = state_for(&server, None).await;
    sync::run_sync(&state, true, &no_emit()).await.unwrap();

    let inc = server
        .mock("GET", "/gists")
        .match_query(Matcher::AllOf(vec![Matcher::Regex("since=".into())]))
        .with_body(serde_json::json!([gist_json(&base, "c", "2024-03-01T00:00:00Z", &[])]).to_string())
        .expect(1)
        .create_async()
        .await;
    sync::run_sync(&state, false, &no_emit()).await.unwrap();
    inc.assert_async().await;
    assert_eq!(state.db.list_summaries("octo").unwrap().len(), 2);
}

/// Regression (1.2.1): a manual Sync was incremental, so gists deleted on
/// GitHub stayed in the sidebar until the next daily full sync. A manual sync
/// reconciles the whole listing: new gists appear and deleted ones go at once.
#[tokio::test]
async fn manual_sync_reconciles_creates_and_deletions_at_once() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let _user = mock_user(&mut server).await;
    let _starred = server.mock("GET", "/gists/starred").match_query(Matcher::Any).with_body("[]").create_async().await;
    let first = server
        .mock("GET", "/gists")
        .match_query(Matcher::Exact("per_page=100".into()))
        .with_header("etag", "\"v1\"")
        .with_body(
            serde_json::json!([
                gist_json(&base, "keep", "2024-02-01T00:00:00Z", &[]),
                gist_json(&base, "gone", "2024-01-01T00:00:00Z", &[])
            ])
            .to_string(),
        )
        .create_async()
        .await;
    let state = state_for(&server, None).await;
    sync::run_sync(&state, true, &no_emit()).await.unwrap();
    first.remove_async().await;
    tokio::time::sleep(std::time::Duration::from_millis(1100)).await;

    // On GitHub: "new" created, "gone" deleted. An incremental (since=) request
    // would only ever report "new"; the manual sync must not use it.
    let since = server
        .mock("GET", "/gists")
        .match_query(Matcher::Regex("since=".into()))
        .with_body(serde_json::json!([gist_json(&base, "new", "2024-03-01T00:00:00Z", &[])]).to_string())
        .expect(0)
        .create_async()
        .await;
    let full = server
        .mock("GET", "/gists")
        .match_query(Matcher::Exact("per_page=100".into()))
        .match_header("if-none-match", "\"v1\"")
        .with_header("etag", "\"v2\"")
        .with_body(
            serde_json::json!([
                gist_json(&base, "new", "2024-03-01T00:00:00Z", &[]),
                gist_json(&base, "keep", "2024-02-01T00:00:00Z", &[])
            ])
            .to_string(),
        )
        .expect(1)
        .create_async()
        .await;
    assert!(sync::run_sync_kind(&state, sync::SyncKind::Manual, &no_emit()).await.unwrap());
    full.assert_async().await;
    since.assert_async().await;
    let ids: Vec<String> = state.db.list_summaries("octo").unwrap().into_iter().map(|g| g.id).collect();
    assert_eq!(ids, vec!["new".to_string(), "keep".to_string()]);
    assert_eq!(state.sync.status().removed, 1);
}

/// A manual sync requested while another sync runs is neither dropped nor run
/// alongside it: it waits, then runs once.
#[tokio::test]
async fn manual_sync_waits_for_a_running_sync_instead_of_overlapping() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let _user = mock_user(&mut server).await;
    let _starred = server.mock("GET", "/gists/starred").match_query(Matcher::Any).with_body("[]").create_async().await;
    let listing = server
        .mock("GET", "/gists")
        .match_query(Matcher::Exact("per_page=100".into()))
        .with_body(serde_json::json!([gist_json(&base, "a", "2024-02-01T00:00:00Z", &[])]).to_string())
        .expect(1)
        .create_async()
        .await;
    let state = state_for(&server, None).await;
    let hold = state.sync.hold_for_test();
    // While "another sync" runs, a plain run is refused (no overlap)...
    assert!(!sync::run_sync_kind(&state, sync::SyncKind::Manual, &no_emit()).await.unwrap());
    // ...and the manual request waits for it, then runs.
    let release = tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        drop(hold);
    });
    let t0 = std::time::Instant::now();
    assert!(sync::run_sync_when_free(&state, sync::SyncKind::Manual, &no_emit()).await.unwrap());
    assert!(t0.elapsed() >= std::time::Duration::from_millis(350), "it waited for the running sync");
    release.await.unwrap();
    listing.assert_async().await;
    assert_eq!(state.db.list_summaries("octo").unwrap().len(), 1);
}

/// Background syncs reconcile deletions hourly (was daily); an unchanged page
/// re-downloaded by a reconciliation counts as zero changes.
#[tokio::test]
async fn background_sync_reconciles_deletions_after_an_hour() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let _user = mock_user(&mut server).await;
    let _starred = server.mock("GET", "/gists/starred").match_query(Matcher::Any).with_body("[]").create_async().await;
    let two = serde_json::json!([gist_json(&base, "keep", "2024-02-01T00:00:00Z", &[]), gist_json(&base, "gone", "2024-01-01T00:00:00Z", &[])]);
    let first = server.mock("GET", "/gists").match_query(Matcher::Exact("per_page=100".into())).with_body(two.to_string()).create_async().await;
    let state = state_for(&server, None).await;
    sync::run_sync(&state, true, &no_emit()).await.unwrap();
    first.remove_async().await;
    tokio::time::sleep(std::time::Duration::from_millis(1100)).await;

    // Within the hour: incremental only, deletions not yet visible to it.
    let inc = server
        .mock("GET", "/gists")
        .match_query(Matcher::Regex("since=".into()))
        .with_body("[]")
        .expect(1)
        .create_async()
        .await;
    sync::run_sync(&state, false, &no_emit()).await.unwrap();
    inc.assert_async().await;
    inc.remove_async().await;
    assert_eq!(state.db.list_summaries("octo").unwrap().len(), 2);

    // Over an hour since the last full sync: the background sync reconciles.
    let old = (chrono::Utc::now() - chrono::Duration::minutes(61)).to_rfc3339();
    state.db.kv_set("sync.octo.last_full", &old).unwrap();
    let full = server
        .mock("GET", "/gists")
        .match_query(Matcher::Exact("per_page=100".into()))
        .with_body(serde_json::json!([gist_json(&base, "keep", "2024-02-01T00:00:00Z", &[])]).to_string())
        .expect(1)
        .create_async()
        .await;
    sync::run_sync(&state, false, &no_emit()).await.unwrap();
    full.assert_async().await;
    let ids: Vec<String> = state.db.list_summaries("octo").unwrap().into_iter().map(|g| g.id).collect();
    assert_eq!(ids, vec!["keep".to_string()]);
    let st = state.sync.status();
    assert_eq!((st.changed, st.removed), (0, 1), "unchanged gist re-downloaded is not a change");
}

#[tokio::test]
async fn truncated_file_is_completed_from_raw_url() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let mut g = gist_json(&base, "t", "2024-02-01T00:00:00Z", &[("big.txt", "Text")]);
    g["files"]["big.txt"]["truncated"] = serde_json::json!(true);
    g["files"]["big.txt"]["content"] = serde_json::json!("partial");
    let _detail = server.mock("GET", "/gists/t").with_body(g.to_string()).create_async().await;
    let full = "full content\r\nwith CRLF\r\n".repeat(10);
    let raw = server
        .mock("GET", "/raw/t/big.txt")
        .match_header("authorization", Matcher::Missing)
        .with_body(&full)
        .create_async()
        .await;
    let state = state_for(&server, None).await;
    let d = sync::fetch_detail(&state, "octo", "t", false).await.unwrap();
    raw.assert_async().await;
    assert_eq!(d.files[0].content.as_deref(), Some(full.as_str()));
    assert!(!d.files[0].truncated);

    // Cached now: a second call is served locally (no extra request needed).
    let d2 = sync::fetch_detail(&state, "octo", "t", false).await.unwrap();
    assert_eq!(d2.files[0].content.as_deref(), Some(full.as_str()));
}

#[tokio::test]
async fn unresolvable_truncation_is_flagged_not_hidden() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let mut g = gist_json(&base, "t", "2024-02-01T00:00:00Z", &[("big.txt", "Text")]);
    g["files"]["big.txt"]["truncated"] = serde_json::json!(true);
    g["files"]["big.txt"]["content"] = serde_json::json!("partial");
    let _detail = server.mock("GET", "/gists/t").with_body(g.to_string()).create_async().await;
    let _raw = server.mock("GET", "/raw/t/big.txt").with_status(404).create_async().await;
    let state = state_for(&server, None).await;
    let d = sync::fetch_detail(&state, "octo", "t", false).await.unwrap();
    assert!(d.files[0].truncated);
    let copy = crate::copy::build_content_text(&d, crate::copy::CopyMode::Auto, None, &Default::default());
    assert!(copy.is_err(), "partial content must never be copied");
}

#[tokio::test]
async fn primary_rate_limit_stops_sync_with_status() {
    let mut server = Server::new_async().await;
    let _user = mock_user(&mut server).await;
    let _m = server
        .mock("GET", "/gists")
        .match_query(Matcher::Any)
        .with_status(403)
        .with_header("x-ratelimit-remaining", "0")
        .with_header("x-ratelimit-reset", "1999999999")
        .with_body(r#"{"message":"API rate limit exceeded"}"#)
        .create_async()
        .await;
    let state = state_for(&server, None).await;
    let err = sync::run_sync(&state, true, &no_emit()).await.unwrap_err();
    assert_eq!(err.kind(), "rate_limited");
    assert_eq!(state.sync.status().state, "rate_limited");
    assert!(!state.sync.is_running());
}

#[tokio::test]
async fn secondary_rate_limit_and_5xx_are_retried() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let limited = server
        .mock("GET", "/gists/x")
        .with_status(403)
        .with_header("retry-after", "1")
        .with_body(r#"{"message":"secondary rate limit"}"#)
        .expect(1)
        .create_async()
        .await;
    let state = state_for(&server, None).await;
    let s2 = state.clone();
    let handle = tokio::spawn(async move { sync::fetch_detail(&s2, "octo", "x", true).await });
    // The first attempt hits the limited mock; swap in success during the 1 s retry-after wait.
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    limited.assert_async().await;
    limited.remove_async().await;
    let _ok = server
        .mock("GET", "/gists/x")
        .with_body(gist_json(&base, "x", "2024-01-01T00:00:00Z", &[]).to_string())
        .create_async()
        .await;
    let r = handle.await.unwrap();
    assert!(r.is_ok(), "{r:?}");

    let _err = server.mock("GET", "/gists/y").with_status(502).expect(4).create_async().await;
    let e = sync::fetch_detail(&state, "octo", "y", true).await.unwrap_err();
    assert_eq!(e.kind(), "api");
}

#[tokio::test]
async fn unauthorized_triggers_refresh_and_retry() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let _old = server
        .mock("GET", "/gists/z")
        .match_header("authorization", "Bearer ghu_test")
        .with_status(401)
        .with_body(r#"{"message":"Bad credentials"}"#)
        .create_async()
        .await;
    let refresh = server
        .mock("POST", "/login/oauth/access_token")
        .match_body(Matcher::UrlEncoded("grant_type".into(), "refresh_token".into()))
        .with_body(r#"{"access_token":"ghu_fresh","expires_in":28800}"#)
        .create_async()
        .await;
    let _new = server
        .mock("GET", "/gists/z")
        .match_header("authorization", "Bearer ghu_fresh")
        .with_body(gist_json(&base, "z", "2024-01-01T00:00:00Z", &[]).to_string())
        .create_async()
        .await;
    let state = state_for(&server, Some(28_800)).await;
    let d = sync::fetch_detail(&state, "octo", "z", true).await.unwrap();
    assert_eq!(d.summary.id, "z");
    refresh.assert_async().await;
    assert_eq!(state.auth.access_token().await.unwrap(), "ghu_fresh");
}

#[tokio::test]
async fn offline_falls_back_to_cache() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let mut g = gist_json(&base, "o", "2024-02-01T00:00:00Z", &[("n.md", "Markdown")]);
    g["files"]["n.md"]["content"] = serde_json::json!("# cached");
    let m = server.mock("GET", "/gists/o").with_body(g.to_string()).create_async().await;
    let state = state_for(&server, None).await;
    sync::fetch_detail(&state, "octo", "o", false).await.unwrap();
    m.remove_async().await;

    // Point the client at a closed port to simulate a network failure.
    let offline = AppState { gh: GitHubClient::with_endpoints("http://127.0.0.1:9", vec![]).fast_retries(), ..state.clone() };
    let d = sync::fetch_detail(&offline, "octo", "o", true).await.unwrap();
    assert!(d.offline);
    assert_eq!(d.files[0].content.as_deref(), Some("# cached"));
    let err = sync::fetch_detail(&offline, "octo", "never-cached", true).await.unwrap_err();
    assert_eq!(err.kind(), "offline");
}

#[tokio::test]
async fn deleted_gist_404_removes_it_from_cache() {
    let mut server = Server::new_async().await;
    let base = server.url();
    let state = state_for(&server, None).await;
    let g: crate::github::models::ApiGist =
        serde_json::from_value(gist_json(&base, "gone", "2024-02-01T00:00:00Z", &[])).unwrap();
    state.db.upsert_gists("octo", &[g], Some(true), None).unwrap();
    let _m = server.mock("GET", "/gists/gone").with_status(404).with_body(r#"{"message":"Not Found"}"#).create_async().await;
    assert_eq!(sync::fetch_detail(&state, "octo", "gone", true).await.unwrap_err().kind(), "not_found");
    assert!(state.db.list_summaries("octo").unwrap().is_empty());
}

#[tokio::test]
async fn raw_fetch_refuses_foreign_origins() {
    let server = Server::new_async().await;
    let state = state_for(&server, None).await;
    let e = state.gh.fetch_raw("https://evil.example.com/raw/x").await.unwrap_err();
    assert_eq!(e.kind(), "unsafe_url");
}

#[tokio::test]
async fn only_github_422s_say_github_rejected_the_request() {
    use crate::error::AppError;
    let mut server = Server::new_async().await;
    let _m = server
        .mock("PATCH", "/gists/v")
        .with_status(422)
        .with_body(r#"{"message":"Validation Failed","errors":[{"code":"missing_field"}]}"#)
        .create_async()
        .await;
    let state = state_for(&server, None).await;
    let body = crate::github::models::UpdateGistBody { description: Some("x".into()), files: Default::default() };
    let e = state.gh.update_gist("ghu_test", "v", &body).await.unwrap_err();
    assert_eq!(e.kind(), "validation");
    assert_eq!(e.to_string(), "GitHub rejected the request: Validation Failed (missing_field)");
    // Local validation (hotkeys, filenames, comments…) must not blame GitHub.
    let local = AppError::Validation("Could not register Ctrl+Alt+Space".into());
    assert_eq!(local.to_string(), "Could not register Ctrl+Alt+Space");
}

// ------------------------------------------------------------ GitHub CLI

mod gh_cli {
    use super::*;
    use crate::credentials::TokenStore;
    use crate::ghcli::{GhCli, GhOutput};
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Mutex;

    const STATUS: &str = r#"{"hosts":{"github.com":[
        {"state":"success","active":true,"login":"octo","tokenSource":"keyring","scopes":"gist, repo"},
        {"state":"success","active":false,"login":"work","tokenSource":"keyring","scopes":"gist"}]}}"#;
    const OCTO_A: &str = "gho_octoTokenAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const OCTO_B: &str = "gho_octoTokenBBBBBBBBBBBBBBBBBBBBBBBBBB";
    const WORK: &str = "gho_workTokenWWWWWWWWWWWWWWWWWWWWWWWWWW";

    /// A fake `gh` whose per-user tokens can be changed by the test.
    struct FakeGh {
        tokens: Arc<Mutex<HashMap<String, String>>>,
        token_calls: Arc<AtomicUsize>,
    }

    fn fake_gh() -> (GhCli, FakeGh) {
        let tokens = Arc::new(Mutex::new(HashMap::from([("octo".to_string(), OCTO_A.to_string()), ("work".to_string(), WORK.to_string())])));
        let calls = Arc::new(AtomicUsize::new(0));
        let (t, c) = (tokens.clone(), calls.clone());
        let gh = GhCli::fake(move |args| {
            let out = |s: &str, code| Some(GhOutput { code, stdout: s.to_string(), stderr: String::new() });
            match args {
                ["--version"] => out("gh version 2.104.0 (2026-11-12)", 0),
                ["auth", "status", ..] => out(STATUS, 0),
                ["auth", "token", "--hostname", "github.com", "--user", user] => {
                    c.fetch_add(1, Ordering::SeqCst);
                    match t.lock().unwrap().get(*user) {
                        Some(tok) => out(&format!("{tok}\n"), 0),
                        None => Some(GhOutput { code: 1, stdout: String::new(), stderr: "no oauth token found for github.com".into() }),
                    }
                }
                _ => None,
            }
        });
        (gh, FakeGh { tokens, token_calls: calls })
    }

    async fn mock_users(server: &mut Server) {
        for (tok, login, id) in [(OCTO_A, "octo", 1), (OCTO_B, "octo", 1), (WORK, "work", 2)] {
            server
                .mock("GET", "/user")
                .match_header("authorization", format!("Bearer {tok}").as_str())
                .with_body(format!(r#"{{"login":"{login}","id":{id},"avatar_url":"","html_url":""}}"#))
                .expect_at_least(0)
                .create_async()
                .await;
        }
    }

    fn app_state(server: &Server, auth: Arc<AuthManager>, db: Arc<Db>) -> AppState {
        let url = server.url();
        AppState {
            db,
            gh: GitHubClient::with_endpoints(&url, vec![url.clone()]).fast_retries(),
            auth,
            settings: Arc::new(RwLock::new(Settings { cache_contents: false, ..Default::default() })),
            sync: Arc::new(SyncManager::default()),
            start_minimized: false,
            quit_ready: Arc::new(tokio::sync::Notify::new()),
            quit_ack: Arc::new(std::sync::Mutex::new(None)),
        }
    }

    fn kv_dump(db: &Db) -> String {
        ["auth.active_account", "auth.active_source", "auth.account.octo", "auth.account.work"]
            .iter()
            .map(|k| db.kv_get(k).unwrap().unwrap_or_default())
            .collect::<Vec<_>>()
            .join("|")
    }

    #[tokio::test]
    async fn connect_keeps_the_token_in_memory_only() {
        let mut server = Server::new_async().await;
        mock_users(&mut server).await;
        let store = Arc::new(MemoryStore::default());
        let (gh, fake) = fake_gh();
        let auth = Arc::new(AuthManager::with_base(store.clone(), &server.url()).with_gh_cli(gh));
        let state = app_state(&server, auth.clone(), Arc::new(Db::open_in_memory().unwrap()));

        let st = auth.gh_cli_status().await;
        assert_eq!(st.accounts.iter().map(|a| a.login.as_str()).collect::<Vec<_>>(), ["octo", "work"]);
        assert!(!serde_json::to_string(&st).unwrap().contains("gho_"));

        let acct = auth.complete_gh_cli_sign_in(&state.db, &state.gh, "octo").await.unwrap();
        assert_eq!(acct.login, "octo");
        let status = auth.status().await;
        assert_eq!((status.state.as_str(), status.source.as_str()), ("signed_in", "gh_cli"));
        assert!(!serde_json::to_string(&status).unwrap().contains("gho_"), "token must not reach the webview");
        assert!(store.load("octo").unwrap().is_none(), "token must not be persisted to the credential store");
        assert!(!kv_dump(&state.db).contains("gho_"), "token must not be persisted to the database");
        assert_eq!(state.db.kv_get("auth.active_source").unwrap().as_deref(), Some("gh_cli"));

        // Cached in memory: API calls do not run gh again.
        let n = fake.token_calls.load(Ordering::SeqCst);
        assert_eq!(auth.access_token().await.unwrap(), OCTO_A);
        assert_eq!(auth.access_token().await.unwrap(), OCTO_A);
        assert_eq!(fake.token_calls.load(Ordering::SeqCst), n);
    }

    #[tokio::test]
    async fn token_for_a_different_user_is_refused() {
        let mut server = Server::new_async().await;
        mock_users(&mut server).await;
        let (gh, fake) = fake_gh();
        fake.tokens.lock().unwrap().insert("octo".into(), WORK.into()); // gh misbehaves
        let auth = Arc::new(AuthManager::with_base(Arc::new(MemoryStore::default()), &server.url()).with_gh_cli(gh));
        let state = app_state(&server, auth.clone(), Arc::new(Db::open_in_memory().unwrap()));
        let e = auth.complete_gh_cli_sign_in(&state.db, &state.gh, "octo").await.unwrap_err();
        assert!(e.to_string().contains("instead of octo"), "{e}");
        assert_eq!(auth.status().await.state, "signed_out");
        assert!(state.db.kv_get("auth.active_account").unwrap().is_none());
    }

    #[tokio::test]
    async fn restart_reads_the_token_from_gh_once() {
        let mut server = Server::new_async().await;
        mock_users(&mut server).await;
        let db = Arc::new(Db::open_in_memory().unwrap());
        let (gh, _) = fake_gh();
        let auth = Arc::new(AuthManager::with_base(Arc::new(MemoryStore::default()), &server.url()).with_gh_cli(gh));
        let state = app_state(&server, auth.clone(), db.clone());
        auth.complete_gh_cli_sign_in(&state.db, &state.gh, "octo").await.unwrap();

        // "Restart": a fresh manager over the same database.
        let (gh2, fake2) = fake_gh();
        let auth2 = AuthManager::with_base(Arc::new(MemoryStore::default()), &server.url()).with_gh_cli(gh2);
        auth2.load(&db).await.unwrap();
        let s = auth2.status().await;
        assert_eq!((s.state.as_str(), s.source.as_str()), ("signed_in", "gh_cli"));
        assert_eq!(fake2.token_calls.load(Ordering::SeqCst), 0, "gh is not run until a token is needed");
        assert_eq!(auth2.access_token().await.unwrap(), OCTO_A);
        assert_eq!(auth2.access_token().await.unwrap(), OCTO_A);
        assert_eq!(fake2.token_calls.load(Ordering::SeqCst), 1);

        // gh logged out of that account meanwhile -> expired with guidance.
        let (gh3, fake3) = fake_gh();
        fake3.tokens.lock().unwrap().remove("octo");
        let auth3 = AuthManager::with_base(Arc::new(MemoryStore::default()), &server.url()).with_gh_cli(gh3);
        auth3.load(&db).await.unwrap();
        assert_eq!(auth3.access_token().await.unwrap_err().kind(), "auth_expired");
        let s = auth3.status().await;
        assert_eq!(s.state, "expired");
        assert!(s.problem.unwrap().contains("gh auth login"));
    }

    #[tokio::test]
    async fn revoked_token_is_reread_from_gh_then_expires() {
        let mut server = Server::new_async().await;
        mock_users(&mut server).await;
        let base = server.url();
        let _revoked = server
            .mock("GET", "/gists/z")
            .match_header("authorization", format!("Bearer {OCTO_A}").as_str())
            .with_status(401)
            .with_body(r#"{"message":"Bad credentials"}"#)
            .create_async()
            .await;
        let _ok = server
            .mock("GET", "/gists/z")
            .match_header("authorization", format!("Bearer {OCTO_B}").as_str())
            .with_body(gist_json(&base, "z", "2024-01-01T00:00:00Z", &[]).to_string())
            .create_async()
            .await;
        let (gh, fake) = fake_gh();
        let auth = Arc::new(AuthManager::with_base(Arc::new(MemoryStore::default()), &base).with_gh_cli(gh));
        let state = app_state(&server, auth.clone(), Arc::new(Db::open_in_memory().unwrap()));
        auth.complete_gh_cli_sign_in(&state.db, &state.gh, "octo").await.unwrap();

        // gh still hands out the revoked token: the session expires with a hint.
        let e = sync::fetch_detail(&state, "octo", "z", true).await.unwrap_err();
        assert_eq!(e.kind(), "auth_expired");
        let s = auth.status().await;
        assert_eq!(s.state, "expired");
        assert!(s.problem.as_deref().unwrap().contains("revoked"));

        // The user ran `gh auth refresh`; a 401 retry picks up the new token.
        fake.tokens.lock().unwrap().insert("octo".into(), OCTO_B.into());
        assert_eq!(auth.handle_unauthorized(OCTO_A).await.unwrap(), OCTO_B);
        assert_eq!(auth.status().await.state, "signed_in");
        let d = sync::fetch_detail(&state, "octo", "z", true).await.unwrap();
        assert_eq!(d.summary.id, "z");
    }

    #[tokio::test]
    async fn accounts_stay_separate_and_logout_keeps_app_tokens() {
        let mut server = Server::new_async().await;
        mock_users(&mut server).await;
        let base = server.url();
        let store = Arc::new(MemoryStore::default());
        let app_tokens = StoredTokens {
            access_token: "ghu_app".into(),
            access_expires_at: None,
            refresh_token: None,
            refresh_expires_at: None,
            client_id: "Iv23li".into(),
        };
        store.save("octo", &app_tokens).unwrap();
        let (gh, fake) = fake_gh();
        let auth = Arc::new(AuthManager::with_base(store.clone(), &base).with_gh_cli(gh));
        let state = app_state(&server, auth.clone(), Arc::new(Db::open_in_memory().unwrap()));

        auth.complete_gh_cli_sign_in(&state.db, &state.gh, "octo").await.unwrap();
        let g: crate::github::models::ApiGist = serde_json::from_value(gist_json(&base, "mine", "2024-02-01T00:00:00Z", &[])).unwrap();
        let login = state.account().await.unwrap();
        state.db.upsert_gists(&login, &[g], Some(true), None).unwrap();

        auth.logout(&state.db).await.unwrap();
        assert_eq!(store.load("octo").unwrap(), Some(app_tokens), "disconnecting gh must not touch other credentials");
        assert!(state.db.kv_get("auth.active_source").unwrap().is_none());

        auth.complete_gh_cli_sign_in(&state.db, &state.gh, "work").await.unwrap();
        assert_eq!(state.account().await.unwrap(), "work");
        assert_eq!(auth.access_token().await.unwrap(), WORK);
        assert!(state.db.list_summaries("work").unwrap().is_empty(), "no gists leak between accounts");
        assert_eq!(state.db.list_summaries("octo").unwrap().len(), 1);
        assert!(fake.token_calls.load(Ordering::SeqCst) >= 2);
    }

    /// LIVE, READ-ONLY check with the real `gh` and api.github.com. Runs only
    /// with GISTDOCK_LIVE_GH=1 (`cargo test --lib live_gh -- --ignored --nocapture`).
    /// Uses an in-memory database; issues only GET requests; prints counts only.
    #[tokio::test]
    #[ignore]
    async fn live_gh_cli_read_only() {
        if std::env::var("GISTDOCK_LIVE_GH").as_deref() != Ok("1") {
            eprintln!("skipped: set GISTDOCK_LIVE_GH=1");
            return;
        }
        let db = Arc::new(Db::open_in_memory().unwrap());
        let store = Arc::new(MemoryStore::default());
        let auth = Arc::new(AuthManager::new(store.clone()));
        let state = AppState {
            db: db.clone(),
            gh: GitHubClient::new(),
            auth: auth.clone(),
            settings: Arc::new(RwLock::new(Settings { cache_contents: false, ..Default::default() })),
            sync: Arc::new(SyncManager::default()),
            start_minimized: false,
            quit_ready: Arc::new(tokio::sync::Notify::new()),
            quit_ack: Arc::new(std::sync::Mutex::new(None)),
        };

        let t0 = std::time::Instant::now();
        let st = auth.gh_cli_status().await;
        println!("gh installed={} version={:?} ({} ms)", st.installed, st.version, t0.elapsed().as_millis());
        for a in &st.accounts {
            println!("  account {} active={} ok={} source={:?} gist_scope={}", a.login, a.active, a.ok, a.token_source, a.has_gist_scope);
        }
        let json = serde_json::to_string(&st).unwrap();
        assert!(!json.contains("gho_") && !json.contains("ghp_") && !json.contains("github_pat_"), "status must not contain a token");
        let login = st.accounts.iter().find(|a| a.ok && a.active).or(st.accounts.iter().find(|a| a.ok)).expect("a usable gh login").login.clone();

        let t1 = std::time::Instant::now();
        let acct = auth.complete_gh_cli_sign_in(&db, &state.gh, &login).await.unwrap();
        println!("connected as {} (GET /user verified, {} ms)", acct.login, t1.elapsed().as_millis());
        assert!(acct.login.eq_ignore_ascii_case(&login));
        let status_json = serde_json::to_string(&auth.status().await).unwrap();
        let token = auth.access_token().await.unwrap();
        assert!(!status_json.contains(&token), "auth status must not contain the token");
        assert!(store.load(&acct.login).unwrap().is_none(), "token must not be written to the credential store");
        for k in ["auth.active_account", "auth.active_source", &format!("auth.account.{}", acct.login)] {
            assert!(!db.kv_get(k).unwrap().unwrap_or_default().contains(&token), "token must not be written to the database");
        }

        let t2 = std::time::Instant::now();
        let changed = sync::run_sync(&state, true, &no_emit()).await.unwrap();
        let list = db.list_summaries(&acct.login).unwrap();
        let mine = list.iter().filter(|g| g.is_mine).count();
        let starred = list.iter().filter(|g| g.is_starred).count();
        println!("full sync ok (changed={changed}): {mine} own gists, {starred} starred ({} ms)", t2.elapsed().as_millis());
        if let Some(g) = list.iter().find(|g| g.is_mine) {
            let d = sync::fetch_detail(&state, &acct.login, &g.id, true).await.unwrap();
            println!("detail fetch ok: {} file(s), offline={}", d.files.len(), d.offline);
        }
        let rl = state.gh.rate_limit();
        println!("rate limit remaining {}/{}", rl.remaining, rl.limit);

        // Restart path: a new manager over the same database reads the token from gh once.
        let auth2 = AuthManager::new(Arc::new(MemoryStore::default()));
        auth2.load(&db).await.unwrap();
        assert_eq!(auth2.status().await.source, "gh_cli");
        let t3 = std::time::Instant::now();
        let tok2 = auth2.access_token().await.unwrap();
        let user = state.gh.get_user(&tok2).await.unwrap();
        println!("restart path ok: token re-read from gh in {} ms, /user = {}", t3.elapsed().as_millis(), user.login == acct.login);
        assert_eq!(user.login, acct.login);
    }

    #[tokio::test]
    async fn app_sign_in_after_gh_switches_the_source_back() {
        let mut server = Server::new_async().await;
        mock_users(&mut server).await;
        let _app_user = server
            .mock("GET", "/user")
            .match_header("authorization", "Bearer ghu_app_token")
            .with_body(r#"{"login":"octo","id":1,"avatar_url":"","html_url":""}"#)
            .create_async()
            .await;
        let store = Arc::new(MemoryStore::default());
        let (gh, _) = fake_gh();
        let auth = Arc::new(AuthManager::with_base(store.clone(), &server.url()).with_gh_cli(gh));
        let state = app_state(&server, auth.clone(), Arc::new(Db::open_in_memory().unwrap()));
        auth.complete_gh_cli_sign_in(&state.db, &state.gh, "octo").await.unwrap();
        let t = StoredTokens {
            access_token: "ghu_app_token".into(),
            access_expires_at: None,
            refresh_token: None,
            refresh_expires_at: None,
            client_id: "Iv23li".into(),
        };
        auth.complete_sign_in(&state.db, &state.gh, t).await.unwrap();
        let s = auth.status().await;
        assert_eq!((s.state.as_str(), s.source.as_str()), ("signed_in", "github_app"));
        assert!(state.db.kv_get("auth.active_source").unwrap().is_none());
        assert_eq!(auth.access_token().await.unwrap(), "ghu_app_token");
    }
}
