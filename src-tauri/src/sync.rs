//! GitHub ⇄ local cache synchronization and single-gist detail loading.
//!
//! * **Full sync** paginates every listing page with `If-None-Match`; unchanged
//!   pages cost a free `304`. It reconciles deletions. Runs on every manual
//!   sync (so it always shows exactly what is on GitHub), the first sync, and
//!   at least hourly for background syncs.
//! * **Incremental sync** uses `GET /gists?since=` to fetch only changed gists.
//! * **Content prefetch** loads full contents of changed gists (bounded per run
//!   and stopped early when the rate-limit budget runs low) for offline viewing
//!   and full-text search.

use crate::db::{now, GistDetail, GistFile};
use crate::error::{AppError, AppResult};
use crate::github::client::MAX_RAW_BYTES;
use crate::github::models::ApiGist;
use crate::github::Conditional;
use crate::state::AppState;
use serde::Serialize;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

/// Background syncs reconcile the whole listing (deletions included) at least
/// this often. Cheap: unchanged listing pages are conditional `304`s, which do
/// not count against the API rate limit.
const FULL_SYNC_EVERY_SECS: i64 = 3600;
/// How long a manual sync waits for a running sync before giving up.
const WAIT_FOR_RUNNING_SECS: u64 = 180;
const PREFETCH_PER_RUN: usize = 150;
const MIN_RATE_BUDGET: i64 = 300;
const MAX_PAGES: usize = 300; // 30k gists

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    /// "idle" | "syncing" | "error" | "offline" | "rate_limited" | "auth"
    pub state: String,
    pub phase: Option<String>,
    pub done: u32,
    pub total: u32,
    pub last_synced_at: Option<String>,
    pub last_error: Option<String>,
    pub changed: u32,
    pub removed: u32,
}

#[derive(Default)]
pub struct SyncManager {
    running: AtomicBool,
    status: Mutex<SyncStatus>,
}

struct RunningGuard<'a>(&'a AtomicBool);
impl Drop for RunningGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl SyncManager {
    pub fn status(&self) -> SyncStatus {
        let mut s = self.status.lock().unwrap_or_else(|p| p.into_inner()).clone();
        if s.state.is_empty() {
            s.state = "idle".into();
        }
        s
    }

    fn set(&self, f: impl FnOnce(&mut SyncStatus), emit: &(dyn Fn(&SyncStatus) + Send + Sync)) {
        let snapshot = {
            let mut s = self.status.lock().unwrap_or_else(|p| p.into_inner());
            f(&mut s);
            s.clone()
        };
        emit(&snapshot);
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    /// Tests: marks a sync as running until the guard is dropped.
    #[cfg(test)]
    pub fn hold_for_test(self: &std::sync::Arc<Self>) -> impl Drop {
        struct Hold(std::sync::Arc<SyncManager>);
        impl Drop for Hold {
            fn drop(&mut self) {
                self.0.running.store(false, Ordering::SeqCst);
            }
        }
        assert!(!self.running.swap(true, Ordering::SeqCst), "a sync is already running");
        Hold(self.clone())
    }

    pub fn init_last_synced(&self, at: Option<String>) {
        self.status.lock().unwrap_or_else(|p| p.into_inner()).last_synced_at = at;
    }
}

fn last_key(account: &str, which: &str) -> String {
    format!("sync.{account}.{which}")
}

/// What started a sync.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncKind {
    /// Timer-driven: incremental (`since`), full (deletions included) at least hourly.
    Background,
    /// The user asked to sync: always reconciles the whole listing, so gists
    /// deleted on GitHub disappear at once. Unchanged pages are free `304`s.
    Manual,
    /// Explicit full synchronization (Shift+click): also logged when nothing changed.
    Full,
}

/// Runs a sync. Returns `Ok(false)` if another sync was already running.
pub async fn run_sync(state: &AppState, force_full: bool, emit: &(dyn Fn(&SyncStatus) + Send + Sync)) -> AppResult<bool> {
    run_sync_kind(state, if force_full { SyncKind::Full } else { SyncKind::Background }, emit).await
}

/// Runs a user-requested sync without ever overlapping another one: if a sync
/// (background run or content caching) is in progress, waits for it to finish
/// and then runs, so the request is neither dropped nor run concurrently. If
/// another request starts first meanwhile, that run already covers this one.
pub async fn run_sync_when_free(state: &AppState, kind: SyncKind, emit: &(dyn Fn(&SyncStatus) + Send + Sync)) -> AppResult<bool> {
    if run_sync_kind(state, kind, emit).await? {
        return Ok(true);
    }
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(WAIT_FOR_RUNNING_SECS);
    while state.sync.is_running() && std::time::Instant::now() < deadline {
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
    run_sync_kind(state, kind, emit).await
}

/// Runs a sync of the given kind. Returns `Ok(false)` if another sync was already running.
pub async fn run_sync_kind(state: &AppState, kind: SyncKind, emit: &(dyn Fn(&SyncStatus) + Send + Sync)) -> AppResult<bool> {
    let mgr = state.sync.clone();
    if mgr.running.swap(true, Ordering::SeqCst) {
        return Ok(false);
    }
    let _guard = RunningGuard(&mgr.running);
    mgr.set(
        |s| {
            s.state = "syncing".into();
            s.phase = Some("Connecting to GitHub".into());
            s.done = 0;
            s.total = 0;
            s.last_error = None;
        },
        emit,
    );

    let result = sync_inner(state, kind, emit).await;
    match &result {
        Ok((changed, removed)) => {
            let at = now();
            mgr.set(
                |s| {
                    s.state = "idle".into();
                    s.phase = None;
                    s.last_synced_at = Some(at.clone());
                    s.changed = *changed;
                    s.removed = *removed;
                },
                emit,
            );
        }
        Err(e) => {
            let kind = match e {
                AppError::Offline => "offline",
                AppError::RateLimited { .. } => "rate_limited",
                AppError::AuthExpired | AppError::NotSignedIn => "auth",
                _ => "error",
            };
            let msg = e.to_string();
            let was_same = mgr.status().last_error.as_deref() == Some(msg.as_str());
            mgr.set(
                |s| {
                    s.state = kind.into();
                    s.phase = None;
                    s.last_error = Some(msg.clone());
                },
                emit,
            );
            if !was_same && kind != "offline" {
                state.db.add_activity("sync_error", None, "Synchronization failed", Some(&msg)).ok();
            }
        }
    }
    result.map(|_| true)
}

async fn sync_inner(state: &AppState, kind: SyncKind, emit: &(dyn Fn(&SyncStatus) + Send + Sync)) -> AppResult<(u32, u32)> {
    let force_full = kind == SyncKind::Full;
    let account = state.account().await?;
    let db = &state.db;
    let mgr = &state.sync;
    let started = chrono::Utc::now();
    // Same format as `db::now()` so string comparison against `synced_at` works.
    let started_str = started.to_rfc3339_opts(chrono::SecondsFormat::Secs, true);

    // Refresh profile (cheap, keeps avatar/name current).
    if let Ok(user) = state.api(|t| { let gh = state.gh.clone(); async move { gh.get_user(&t).await } }).await {
        state.auth.update_profile(db, &user).await.ok();
    }

    let last_full = db
        .kv_get(&last_key(&account, "last_full"))?
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(&s).ok());
    let last_sync = db
        .kv_get(&last_key(&account, "last_sync"))?
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(&s).ok());
    let do_full = kind != SyncKind::Background
        || last_full.is_none()
        || last_sync.is_none()
        || last_full.map(|t| (started.timestamp() - t.timestamp()) > FULL_SYNC_EVERY_SECS).unwrap_or(true);

    let mut changed: u32 = 0;
    let mut removed: u32 = 0;

    // ---- my gists
    mgr.set(|s| s.phase = Some("Fetching your gists".into()), emit);
    if do_full {
        let (ids, n) = paginate_listing(state, &account, state.gh.gists_url(None), Some(true), None, emit).await?;
        changed += n;
        let gone = db.reconcile_mine(&account, &ids, &started_str)?;
        removed = gone.len() as u32;
        for (id, desc) in gone.iter().take(20) {
            let title = if desc.is_empty() { format!("Gist {id}") } else { desc.clone() };
            db.add_activity("remote_delete", Some(id), &format!("Removed (no longer on GitHub): {title}"), None)?;
        }
        db.kv_set(&last_key(&account, "last_full"), &started.to_rfc3339())?;
    } else {
        // Small overlap guards against clock skew between us and GitHub.
        let since = last_sync.map(|t| (t - chrono::Duration::seconds(120)).to_utc().to_rfc3339_opts(chrono::SecondsFormat::Secs, true));
        let mut next = Some(state.gh.gists_url(since.as_deref()));
        let mut pages = 0;
        while let Some(url) = next.take() {
            let page = state
                .api(|t| { let gh = state.gh.clone(); let u = url.clone(); async move { gh.list_page(&u, &t, None).await } })
                .await?;
            if let Conditional::Modified { value, next: n, .. } = page {
                changed += db.count_changed(&account, &value)?;
                db.upsert_gists(&account, &value, Some(true), None)?;
                next = n;
            }
            pages += 1;
            if pages >= MAX_PAGES {
                break;
            }
        }
    }

    // ---- starred gists (always full; ETags make unchanged pages free)
    mgr.set(|s| s.phase = Some("Fetching starred gists".into()), emit);
    let (starred, _) = paginate_listing(state, &account, state.gh.starred_url(), None, Some(true), emit).await?;
    db.reconcile_starred(&account, &starred, &started_str)?;

    db.kv_set(&last_key(&account, "last_sync"), &started.to_rfc3339())?;

    // ---- content prefetch
    if state.settings().cache_contents {
        let ids = db.gists_needing_content(&account, PREFETCH_PER_RUN)?;
        let total = ids.len() as u32;
        if total > 0 {
            mgr.set(|s| { s.phase = Some("Caching snippet contents".into()); s.done = 0; s.total = total; }, emit);
        }
        for (i, id) in ids.iter().enumerate() {
            let rl = state.gh.rate_limit();
            if rl.remaining >= 0 && rl.remaining < MIN_RATE_BUDGET {
                break;
            }
            match fetch_detail(state, &account, id, false).await {
                Ok(_) | Err(AppError::NotFound(_)) | Err(AppError::TooLarge(_)) | Err(AppError::Forbidden(_)) => {}
                Err(e @ (AppError::Offline | AppError::RateLimited { .. } | AppError::AuthExpired)) => return Err(e),
                Err(_) => {}
            }
            if i % 5 == 4 || i as u32 + 1 == total {
                mgr.set(|s| s.done = i as u32 + 1, emit);
            }
        }
    }

    if force_full || changed > 0 || removed > 0 {
        let detail = format!("{changed} fetched, {removed} removed");
        db.add_activity("sync", None, if force_full { "Full synchronization" } else { "Synchronized with GitHub" }, Some(&detail))?;
    }
    Ok((changed, removed))
}

/// Caches the contents of every gist that is missing or outdated, in batches,
/// stopping early when the API budget runs low. Returns how many were cached.
pub async fn run_prefetch_all(state: &AppState, emit: &(dyn Fn(&SyncStatus) + Send + Sync)) -> AppResult<u32> {
    let mgr = state.sync.clone();
    if mgr.running.swap(true, Ordering::SeqCst) {
        return Err(AppError::Other("A sync is already running. Try again when it finishes.".into()));
    }
    let _guard = RunningGuard(&mgr.running);
    let account = state.account().await?;
    let total = state.db.index_stats(&account)?.pending.max(0) as u32;
    mgr.set(|s| { s.state = "syncing".into(); s.phase = Some("Caching snippet contents".into()); s.done = 0; s.total = total; s.last_error = None; }, emit);
    let mut done = 0u32;
    let mut skipped: std::collections::HashSet<String> = std::collections::HashSet::new();
    let result: AppResult<()> = async {
        loop {
            let ids: Vec<String> = state.db.gists_needing_content(&account, 50 + skipped.len())?.into_iter().filter(|i| !skipped.contains(i)).collect();
            if ids.is_empty() {
                return Ok(());
            }
            for id in ids {
                let rl = state.gh.rate_limit();
                if rl.remaining >= 0 && rl.remaining < MIN_RATE_BUDGET {
                    return Err(AppError::RateLimited { reset_at: "later (budget reserved for normal use)".into() });
                }
                match fetch_detail(state, &account, &id, false).await {
                    Ok(_) => {}
                    Err(e @ (AppError::Offline | AppError::RateLimited { .. } | AppError::AuthExpired)) => return Err(e),
                    Err(_) => { skipped.insert(id.clone()); }
                }
                done += 1;
                if done % 5 == 0 || done == total {
                    mgr.set(|s| s.done = done.min(s.total.max(done)), emit);
                }
            }
        }
    }
    .await;
    let msg = result.as_ref().err().map(|e| e.to_string());
    mgr.set(|s| { s.state = if msg.is_some() { "error".into() } else { "idle".into() }; s.phase = None; s.last_error = msg.clone(); }, emit);
    result.map(|_| done)
}

/// Paginates a listing with per-page ETags. Returns all ids seen and how many
/// gists were (re)downloaded.
async fn paginate_listing(
    state: &AppState,
    account: &str,
    first: String,
    mine: Option<bool>,
    starred: Option<bool>,
    _emit: &(dyn Fn(&SyncStatus) + Send + Sync),
) -> AppResult<(HashSet<String>, u32)> {
    let db = &state.db;
    let mut ids = HashSet::new();
    let mut fetched = 0u32;
    let mut next = Some(first);
    let mut pages = 0;
    while let Some(url) = next.take() {
        let cached = db.etag_for(&url)?;
        let etag = cached.as_ref().map(|c| c.etag.clone());
        let page = state
            .api(|t| {
                let gh = state.gh.clone();
                let u = url.clone();
                let e = etag.clone();
                async move { gh.list_page(&u, &t, e.as_deref()).await }
            })
            .await?;
        match page {
            Conditional::Modified { value, etag, next: n } => {
                let page_ids: Vec<String> = value.iter().map(|g| g.id.clone()).collect();
                fetched += db.count_changed(account, &value)?;
                db.upsert_gists(account, &value, mine, starred)?;
                if let Some(e) = etag {
                    db.set_etag(&url, &e, &page_ids, n.as_deref())?;
                }
                ids.extend(page_ids);
                next = n;
            }
            Conditional::NotModified => {
                let c = cached.ok_or_else(|| AppError::Other("GitHub returned 304 for an uncached page".into()))?;
                // Unchanged page: the flags must still be applied (e.g. after clear).
                for id in &c.ids {
                    if let Some(s) = starred {
                        db.mark_starred(account, id, s)?;
                    }
                }
                ids.extend(c.ids);
                next = c.next;
            }
        }
        pages += 1;
        if pages >= MAX_PAGES {
            break;
        }
    }
    Ok((ids, fetched))
}

/// Resolves API file entries to complete contents. Truncated files (>1 MB in
/// the API response) are completed from their raw URL; if that is impossible
/// the file is flagged so copy operations refuse instead of copying partial text.
pub async fn resolve_files(state: &AppState, g: &ApiGist) -> Vec<GistFile> {
    let mut out = Vec::with_capacity(g.files.len());
    for (name, f) in &g.files {
        let mut content = f.content.clone();
        let mut truncated = f.truncated.unwrap_or(false);
        let mut too_large = false;
        let mut binary = false;
        // GitHub may return non-UTF-8 files base64-encoded. Decode when the
        // result is text; otherwise flag the file so it is never treated as text.
        if f.encoding.as_deref().is_some_and(|e| e.eq_ignore_ascii_case("base64")) {
            use base64::Engine;
            let decoded = content
                .as_deref()
                .and_then(|c| base64::engine::general_purpose::STANDARD.decode(c.replace(['\n', '\r'], "")).ok())
                .and_then(|b| String::from_utf8(b).ok());
            match decoded {
                Some(text) if !truncated => content = Some(text),
                _ => {
                    content = None;
                    binary = true;
                    truncated = false;
                }
            }
        }
        if truncated {
            if f.size > MAX_RAW_BYTES {
                too_large = true;
            } else if let Some(raw) = &f.raw_url {
                match state.gh.fetch_raw(raw).await {
                    Ok(full) => {
                        content = Some(full);
                        truncated = false;
                    }
                    Err(AppError::TooLarge(_)) => too_large = true,
                    Err(_) => {}
                }
            }
        }
        out.push(GistFile {
            filename: if f.filename.is_empty() { name.clone() } else { f.filename.clone() },
            language: f.language.clone(),
            size: f.size,
            raw_url: f.raw_url.clone(),
            mime_type: f.mime_type.clone(),
            content,
            truncated,
            too_large,
            binary,
        });
    }
    out
}

/// Loads a gist with full contents: from cache when current, otherwise from
/// GitHub with a conditional request. Falls back to cache when offline.
pub async fn fetch_detail(state: &AppState, account: &str, id: &str, force: bool) -> AppResult<GistDetail> {
    let db = &state.db;
    let marker = db.detail_marker(account, id)?;
    let cached_current = marker
        .as_ref()
        .map(|(detail_at, _, updated)| detail_at.as_deref() == Some(updated.as_str()))
        .unwrap_or(false);
    let cached = db.cached_detail(account, id)?;
    // Files that could not be fully downloaded must be retried, so an
    // incomplete cache is never "current" and never sent with an ETag.
    let incomplete = cached
        .as_ref()
        .map(|d| d.files.iter().any(|f| (f.content.is_none() || f.truncated) && !f.too_large && !f.binary))
        .unwrap_or(true);
    if cached_current && !force && !incomplete {
        if let Some(d) = cached {
            return Ok(d);
        }
    }
    let etag = if incomplete { None } else { marker.as_ref().and_then(|(d, e, _)| d.as_ref().and(e.clone())) };
    let resp = state
        .api(|t| {
            let gh = state.gh.clone();
            let i = id.to_string();
            let e = etag.clone();
            async move { gh.get_gist(&t, &i, e.as_deref()).await }
        })
        .await;
    match resp {
        Ok(Conditional::NotModified) => {
            db.touch_detail(account, id)?;
            db.cached_detail(account, id)?.ok_or_else(|| AppError::NotFound("gist".into()))
        }
        Ok(Conditional::Modified { value, etag, .. }) => {
            let files = resolve_files(state, &value).await;
            let is_mine = value.owner.as_ref().map(|o| o.login.eq_ignore_ascii_case(account)).unwrap_or(false);
            let was_mine = db.summary(account, id)?.map(|s| s.is_mine).unwrap_or(false);
            db.store_detail(account, &value, &files, etag.as_deref(), is_mine || was_mine)?;
            db.cached_detail(account, id)?.ok_or_else(|| AppError::NotFound("gist".into()))
        }
        Err(AppError::Offline) => match db.cached_detail(account, id)? {
            Some(mut d) => {
                d.offline = true;
                Ok(d)
            }
            None => Err(AppError::Offline),
        },
        Err(AppError::NotFound(m)) => {
            db.drop_cached_gist(account, id)?;
            Err(AppError::NotFound(m))
        }
        Err(e) => Err(e),
    }
}
