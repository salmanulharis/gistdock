//! Tauri commands — the only interface between the webview and the trusted
//! backend. No command ever returns or accepts an access token.

use crate::auth::{Account, AuthStatus, DeviceCodeInfo};
use crate::copy::{build_content_text, build_url_text, markdown_block, CopyMode, CopyOptions};
use crate::db::{ActivityEntry, CacheStats, Collection, ContentHit, DraftRecord, DraftSaved, GistDetail, GistFile, GistSummary, IndexStats, Owner, SearchOptions, SmartFilter};
use crate::desktop;
use crate::error::{AppError, AppResult};
use crate::github::models::{CreateGistBody, FileContentBody, FilePatch, UpdateGistBody};
use crate::github::Conditional;
use crate::settings::{self, Settings};
use crate::state::AppState;
use crate::sync::{self, SyncStatus};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;

type Cmd<T> = Result<T, AppError>;

pub fn emit_sync(app: &AppHandle) -> impl Fn(&SyncStatus) + Send + Sync + '_ {
    move |s: &SyncStatus| {
        let _ = app.emit("sync://status", s);
    }
}

fn emit_auth(app: &AppHandle) {
    let _ = app.emit("auth://changed", ());
}

fn emit_data(app: &AppHandle) {
    let _ = app.emit("data://changed", ());
}

/// Emits auth change if the error means the session is gone.
fn watch_auth<T>(app: &AppHandle, r: AppResult<T>) -> AppResult<T> {
    if let Err(AppError::AuthExpired) = &r {
        emit_auth(app);
    }
    r
}

// ------------------------------------------------------------------ app

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub data_dir: String,
    pub client_id_source: Option<String>,
    pub build_client_id: bool,
    pub start_minimized: bool,
    pub schema_version: i64,
    pub e2e: bool,
}

fn app_info_inner(app: &AppHandle, state: &AppState) -> AppInfo {
    use tauri::Manager;
    AppInfo {
        version: app.package_info().version.to_string(),
        data_dir: app.path().app_data_dir().map(|p| p.display().to_string()).unwrap_or_default(),
        client_id_source: settings::resolve_client_id(&state.settings()).map(|(_, s)| s.to_string()),
        build_client_id: settings::build_client_id().is_some(),
        start_minimized: state.start_minimized,
        schema_version: state.db.schema_version().unwrap_or(0),
        e2e: cfg!(feature = "e2e"),
    }
}

#[tauri::command]
pub async fn app_info(app: AppHandle, state: State<'_, AppState>) -> Cmd<AppInfo> {
    Ok(app_info_inner(&app, &state))
}

/// Called by the main window once the UI has rendered (avoids a white flash).
#[tauri::command]
pub async fn app_ready(app: AppHandle, state: State<'_, AppState>) -> Cmd<()> {
    if !state.start_minimized {
        desktop::show_main(&app);
    }
    Ok(())
}

#[tauri::command]
pub async fn show_main_window(app: AppHandle) -> Cmd<()> {
    desktop::show_main(&app);
    Ok(())
}

#[tauri::command]
pub async fn hide_quick_window(app: AppHandle) -> Cmd<()> {
    desktop::hide_quick(&app);
    Ok(())
}

/// Opens an http(s) URL in the default browser. Other schemes are refused.
#[tauri::command]
pub async fn open_external(app: AppHandle, url: String) -> Cmd<()> {
    use tauri_plugin_opener::OpenerExt;
    let parsed = url::Url::parse(&url).map_err(|_| AppError::UnsafeUrl(url.clone()))?;
    if !matches!(parsed.scheme(), "https" | "http") || parsed.host_str().is_none() {
        return Err(AppError::UnsafeUrl(url));
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| AppError::Other(e.to_string()))
}

// ----------------------------------------------------------------- auth

#[tauri::command]
pub async fn auth_status(state: State<'_, AppState>) -> Cmd<AuthStatus> {
    Ok(state.auth.status().await)
}

#[tauri::command]
pub async fn auth_start(state: State<'_, AppState>) -> Cmd<DeviceCodeInfo> {
    let (client_id, _) = settings::resolve_client_id(&state.settings()).ok_or_else(|| {
        AppError::Auth("No GitHub App client ID is configured. Add one below or see docs/GITHUB_APP_SETUP.md.".into())
    })?;
    state.auth.start_device_flow(&client_id).await
}

#[tauri::command]
pub async fn auth_poll(app: AppHandle, state: State<'_, AppState>) -> Cmd<Account> {
    let tokens = state.auth.poll_device_flow().await?;
    let account = state.auth.complete_sign_in(&state.db, &state.gh, tokens).await?;
    state.db.add_activity("auth", None, &format!("Signed in as {}", account.login), None).ok();
    emit_auth(&app);
    // Initial synchronization in the background.
    let st = state.inner().clone();
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let emit = emit_sync(&handle);
        let _ = sync::run_sync(&st, true, &emit).await;
        emit_data(&handle);
    });
    Ok(account)
}

/// GitHub CLI installation and accounts. Never includes a token.
#[tauri::command]
pub async fn gh_cli_status(state: State<'_, AppState>) -> Cmd<crate::ghcli::GhCliStatus> {
    Ok(state.auth.gh_cli_status().await)
}

/// Connects the given GitHub CLI account (token stays in Rust memory).
#[tauri::command]
pub async fn auth_connect_gh_cli(app: AppHandle, state: State<'_, AppState>, login: String) -> Cmd<Account> {
    let account = state.auth.complete_gh_cli_sign_in(&state.db, &state.gh, &login).await?;
    state.db.add_activity("auth", None, &format!("Signed in as {} (GitHub CLI)", account.login), None).ok();
    emit_auth(&app);
    let st = state.inner().clone();
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let emit = emit_sync(&handle);
        let _ = sync::run_sync(&st, true, &emit).await;
        emit_data(&handle);
    });
    Ok(account)
}

#[tauri::command]
pub async fn auth_cancel(state: State<'_, AppState>) -> Cmd<()> {
    state.auth.cancel();
    Ok(())
}

#[tauri::command]
pub async fn auth_logout(app: AppHandle, state: State<'_, AppState>) -> Cmd<()> {
    let login = state.cache_account().await;
    state.auth.logout(&state.db).await?;
    if let Some(l) = login {
        state.db.add_activity("auth", None, &format!("Signed out ({l})"), None).ok();
    }
    emit_auth(&app);
    Ok(())
}

// ---------------------------------------------------------------- gists

#[tauri::command]
pub async fn list_gists(state: State<'_, AppState>) -> Cmd<Vec<GistSummary>> {
    match state.cache_account().await {
        Some(a) => state.db.list_summaries(&a),
        None => Ok(vec![]),
    }
}

async fn load_detail(state: &AppState, id: &str, force: bool) -> AppResult<GistDetail> {
    match state.account().await {
        Ok(account) => sync::fetch_detail(state, &account, id, force).await,
        Err(e) => {
            // Signed out / expired: still allow viewing what is cached.
            let Some(account) = state.cache_account().await else { return Err(e) };
            match state.db.cached_detail(&account, id)? {
                Some(mut d) => {
                    d.offline = true;
                    Ok(d)
                }
                None => Err(e),
            }
        }
    }
}

#[tauri::command]
pub async fn get_gist(app: AppHandle, state: State<'_, AppState>, id: String, force: Option<bool>) -> Cmd<GistDetail> {
    watch_auth(&app, load_detail(&state, &id, force.unwrap_or(false)).await)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionDetail {
    pub version: String,
    pub files: Vec<GistFile>,
}

#[tauri::command]
pub async fn get_revision(state: State<'_, AppState>, id: String, sha: String) -> Cmd<RevisionDetail> {
    let g = state
        .api(|t| {
            let gh = state.gh.clone();
            let (i, s) = (id.clone(), sha.clone());
            async move { gh.get_revision(&t, &i, &s).await }
        })
        .await?;
    let files = sync::resolve_files(&state, &g).await;
    Ok(RevisionDetail { version: sha, files })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewFile {
    pub filename: String,
    pub content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateGistInput {
    pub description: String,
    /// Required and explicit: secret unless the user chose public.
    pub public: bool,
    pub files: Vec<NewFile>,
}

pub fn validate_filename(name: &str) -> AppResult<()> {
    let n = name.trim();
    if n.is_empty() {
        return Err(AppError::Validation("Every file needs a filename.".into()));
    }
    if n.len() > 255 || n.contains('/') || n.contains('\\') || n.chars().any(|c| c.is_control()) {
        return Err(AppError::Validation(format!("\"{n}\" is not a valid gist filename.")));
    }
    Ok(())
}

fn validate_new_files(files: &[(String, &str)]) -> AppResult<()> {
    if files.is_empty() {
        return Err(AppError::Validation("A gist needs at least one file.".into()));
    }
    let mut seen = HashSet::new();
    for (name, content) in files {
        validate_filename(name)?;
        if content.trim().is_empty() {
            return Err(AppError::Validation(format!("\"{name}\" is empty. GitHub does not allow empty files.")));
        }
        if !seen.insert(name.trim().to_string()) {
            return Err(AppError::Validation(format!("The filename \"{name}\" is used twice.")));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn create_gist(app: AppHandle, state: State<'_, AppState>, input: CreateGistInput) -> Cmd<GistDetail> {
    let account = state.account().await?;
    let pairs: Vec<(String, &str)> = input.files.iter().map(|f| (f.filename.trim().to_string(), f.content.as_str())).collect();
    validate_new_files(&pairs)?;
    let body = CreateGistBody {
        description: input.description.trim().to_string(),
        public: input.public,
        files: input
            .files
            .iter()
            .map(|f| (f.filename.trim().to_string(), FileContentBody { content: f.content.clone() }))
            .collect(),
    };
    let created = watch_auth(
        &app,
        state
            .api(|t| {
                let gh = state.gh.clone();
                let b = body.clone();
                async move { gh.create_gist(&t, &b).await }
            })
            .await,
    )?;
    let files = sync::resolve_files(&state, &created).await;
    state.db.store_detail(&account, &created, &files, None, true)?;
    let title = display_title(&created.description, files.first().map(|f| f.filename.as_str()));
    let vis = if created.public { "public" } else { "secret" };
    state.db.add_activity("create", Some(&created.id), &format!("Created {vis} gist: {title}"), None)?;
    emit_data(&app);
    state.db.cached_detail(&account, &created.id)?.ok_or_else(|| AppError::NotFound("gist".into()))
}

fn display_title(desc: &Option<String>, first_file: Option<&str>) -> String {
    match desc.as_deref().map(str::trim) {
        Some(d) if !d.is_empty() => d.to_string(),
        _ => first_file.unwrap_or("Untitled").to_string(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditFile {
    /// Existing filename, or `None` for a new file.
    pub original_filename: Option<String>,
    pub filename: String,
    /// New content, or `None` if unchanged.
    pub content: Option<String>,
    #[serde(default)]
    pub deleted: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGistInput {
    pub description: Option<String>,
    pub files: Vec<EditFile>,
    /// `updated_at` of the version the user started editing from.
    pub base_updated_at: String,
    /// Overwrite even if the gist changed remotely.
    #[serde(default)]
    pub force: bool,
}

pub fn build_update_body(input: &UpdateGistInput) -> AppResult<UpdateGistBody> {
    // GitHub's PATCH keys file operations by the *current* filename, so every
    // key may appear only once. Combinations that would collide on a key are
    // merged (delete X + new X = replace X) or rejected, never silently dropped.
    let two_steps = |name: &str| {
        AppError::Validation(format!(
            "\"{name}\" is both renamed/removed and reused in this edit. Save the rename or removal first, then reuse the name."
        ))
    };
    let mut files: BTreeMap<String, Option<FilePatch>> = BTreeMap::new();
    let mut final_names = HashSet::new();
    let mut deleted: Vec<String> = Vec::new();
    let mut renamed_away = HashSet::new();
    let mut rename_targets = HashSet::new();

    for f in input.files.iter().filter(|f| f.original_filename.is_some()) {
        let orig = f.original_filename.clone().unwrap_or_default();
        if f.deleted {
            deleted.push(orig);
            continue;
        }
        validate_filename(&f.filename)?;
        let new_name = f.filename.trim().to_string();
        if let Some(c) = &f.content {
            if c.trim().is_empty() {
                return Err(AppError::Validation(format!(
                    "\"{new_name}\" is empty. Delete the file instead (GitHub does not allow empty files)."
                )));
            }
        }
        if !final_names.insert(new_name.clone()) {
            return Err(AppError::Validation(format!("The filename \"{new_name}\" is used twice.")));
        }
        let renamed = new_name != orig;
        if renamed {
            renamed_away.insert(orig.clone());
            rename_targets.insert(new_name.clone());
        }
        if renamed || f.content.is_some() {
            files.insert(orig, Some(FilePatch { filename: renamed.then(|| new_name.clone()), content: f.content.clone() }));
        }
    }

    let mut replaced = HashSet::new();
    for f in input.files.iter().filter(|f| f.original_filename.is_none() && !f.deleted) {
        validate_filename(&f.filename)?;
        let name = f.filename.trim().to_string();
        let content = f.content.clone().unwrap_or_default();
        if content.trim().is_empty() {
            return Err(AppError::Validation(format!("\"{name}\" is empty. GitHub does not allow empty files.")));
        }
        if !final_names.insert(name.clone()) {
            return Err(AppError::Validation(format!("The filename \"{name}\" is used twice.")));
        }
        if renamed_away.contains(&name) {
            return Err(two_steps(&name));
        }
        if deleted.contains(&name) {
            // Deleting X and adding a new X is a content replacement of X.
            replaced.insert(name.clone());
        }
        files.insert(name, Some(FilePatch { filename: None, content: Some(content) }));
    }

    for name in deleted {
        if replaced.contains(&name) {
            continue;
        }
        if rename_targets.contains(&name) {
            return Err(two_steps(&name));
        }
        files.insert(name, None);
    }

    if final_names.is_empty() {
        return Err(AppError::Validation("A gist needs at least one file. Delete the gist instead.".into()));
    }
    Ok(UpdateGistBody { description: input.description.clone(), files })
}

#[tauri::command]
pub async fn update_gist(app: AppHandle, state: State<'_, AppState>, id: String, input: UpdateGistInput) -> Cmd<GistDetail> {
    let account = state.account().await?;
    let body = build_update_body(&input)?;

    // Conflict + ownership check against the current remote version.
    let current = watch_auth(
        &app,
        state
            .api(|t| {
                let gh = state.gh.clone();
                let i = id.clone();
                async move { gh.get_gist(&t, &i, None).await }
            })
            .await,
    )?;
    let Conditional::Modified { value: current, .. } = current else {
        return Err(AppError::Other("unexpected 304".into()));
    };
    let owner = current.owner.as_ref().map(|o| o.login.clone()).unwrap_or_default();
    if !owner.eq_ignore_ascii_case(&account) {
        return Err(AppError::Forbidden("You can only edit your own gists. Fork it to make your own copy.".into()));
    }
    if current.updated_at != input.base_updated_at && !input.force {
        // Refresh the cache so the UI can show the remote version.
        let files = sync::resolve_files(&state, &current).await;
        state.db.store_detail(&account, &current, &files, None, true)?;
        return Err(AppError::Conflict);
    }

    let updated = state
        .api(|t| {
            let gh = state.gh.clone();
            let (i, b) = (id.clone(), body.clone());
            async move { gh.update_gist(&t, &i, &b).await }
        })
        .await?;
    let files = sync::resolve_files(&state, &updated).await;
    state.db.store_detail(&account, &updated, &files, None, true)?;
    let title = display_title(&updated.description, files.first().map(|f| f.filename.as_str()));
    state.db.add_activity("edit", Some(&id), &format!("Edited {title}"), None)?;
    emit_data(&app);
    state.db.cached_detail(&account, &id)?.ok_or_else(|| AppError::NotFound("gist".into()))
}

#[tauri::command]
pub async fn delete_gist(app: AppHandle, state: State<'_, AppState>, id: String) -> Cmd<()> {
    let account = state.account().await?;
    let title = state
        .db
        .summary(&account, &id)?
        .map(|s| display_title(&Some(s.description), s.files.first().map(|f| f.filename.as_str())))
        .unwrap_or_else(|| id.clone());
    watch_auth(
        &app,
        state
            .api(|t| {
                let gh = state.gh.clone();
                let i = id.clone();
                async move { gh.delete_gist(&t, &i).await }
            })
            .await,
    )?;
    state.db.remove_gist(&account, &id)?;
    state.db.add_activity("delete", Some(&id), &format!("Deleted {title}"), None)?;
    emit_data(&app);
    Ok(())
}

#[tauri::command]
pub async fn star_gist(app: AppHandle, state: State<'_, AppState>, id: String, starred: bool) -> Cmd<()> {
    let account = state.account().await?;
    watch_auth(
        &app,
        state
            .api(|t| {
                let gh = state.gh.clone();
                let i = id.clone();
                async move { gh.star(&t, &i, starred).await }
            })
            .await,
    )?;
    state.db.mark_starred(&account, &id, starred)?;
    let title = state.db.summary(&account, &id)?.map(|s| s.description).filter(|d| !d.is_empty()).unwrap_or(id.clone());
    state
        .db
        .add_activity(if starred { "star" } else { "unstar" }, Some(&id), &format!("{} {title}", if starred { "Starred" } else { "Unstarred" }), None)?;
    emit_data(&app);
    Ok(())
}

#[tauri::command]
pub async fn fork_gist(app: AppHandle, state: State<'_, AppState>, id: String) -> Cmd<String> {
    let account = state.account().await?;
    let fork = watch_auth(
        &app,
        state
            .api(|t| {
                let gh = state.gh.clone();
                let i = id.clone();
                async move { gh.fork(&t, &i).await }
            })
            .await,
    )?;
    state.db.upsert_gists(&account, std::slice::from_ref(&fork), Some(true), None)?;
    state.db.add_activity("fork", Some(&fork.id), "Forked a gist", Some(&id))?;
    emit_data(&app);
    Ok(fork.id)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForkInfo {
    pub id: String,
    pub html_url: String,
    pub owner: Option<Owner>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}

#[tauri::command]
pub async fn list_forks(state: State<'_, AppState>, id: String) -> Cmd<Vec<ForkInfo>> {
    let forks = state
        .api(|t| {
            let gh = state.gh.clone();
            let i = id.clone();
            async move { gh.list_forks(&t, &i).await }
        })
        .await?;
    Ok(forks
        .into_iter()
        .map(|f| ForkInfo {
            id: f.id,
            html_url: f.html_url,
            owner: f.owner.as_ref().map(Owner::from),
            created_at: f.created_at,
            updated_at: f.updated_at,
        })
        .collect())
}

// ------------------------------------------------------------- comments

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: u64,
    pub body: String,
    pub user: Option<Owner>,
    pub created_at: String,
    pub updated_at: String,
    pub author_association: Option<String>,
}

impl From<crate::github::models::ApiComment> for Comment {
    fn from(c: crate::github::models::ApiComment) -> Self {
        Comment {
            id: c.id,
            body: c.body,
            user: c.user.as_ref().map(Owner::from),
            created_at: c.created_at,
            updated_at: c.updated_at,
            author_association: c.author_association,
        }
    }
}

#[tauri::command]
pub async fn list_comments(state: State<'_, AppState>, id: String) -> Cmd<Vec<Comment>> {
    let list = state
        .api(|t| {
            let gh = state.gh.clone();
            let i = id.clone();
            async move { gh.list_comments(&t, &i).await }
        })
        .await?;
    Ok(list.into_iter().map(Comment::from).collect())
}

fn validate_comment(body: &str) -> AppResult<()> {
    if body.trim().is_empty() {
        return Err(AppError::Validation("Comment cannot be empty.".into()));
    }
    if body.len() > 65_000 {
        return Err(AppError::Validation("Comment is too long.".into()));
    }
    Ok(())
}

#[tauri::command]
pub async fn create_comment(state: State<'_, AppState>, id: String, body: String) -> Cmd<Comment> {
    validate_comment(&body)?;
    let c = state
        .api(|t| {
            let gh = state.gh.clone();
            let (i, b) = (id.clone(), body.clone());
            async move { gh.create_comment(&t, &i, &b).await }
        })
        .await?;
    state.db.add_activity("comment", Some(&id), "Commented on a gist", None).ok();
    Ok(c.into())
}

#[tauri::command]
pub async fn update_comment(state: State<'_, AppState>, id: String, comment_id: u64, body: String) -> Cmd<Comment> {
    validate_comment(&body)?;
    let c = state
        .api(|t| {
            let gh = state.gh.clone();
            let (i, b) = (id.clone(), body.clone());
            async move { gh.update_comment(&t, &i, comment_id, &b).await }
        })
        .await?;
    Ok(c.into())
}

#[tauri::command]
pub async fn delete_comment(state: State<'_, AppState>, id: String, comment_id: u64) -> Cmd<()> {
    state
        .api(|t| {
            let gh = state.gh.clone();
            let i = id.clone();
            async move { gh.delete_comment(&t, &i, comment_id).await }
        })
        .await
}

// ----------------------------------------------------------------- copy

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyResult {
    pub label: String,
    pub chars: usize,
    pub lines: usize,
}

fn write_clipboard(app: &AppHandle, text: &str) -> AppResult<()> {
    app.clipboard()
        .write_text(text.to_string())
        .map_err(|e| AppError::Other(format!("Could not write to the clipboard: {e}")))
}

#[tauri::command]
pub async fn copy_gist(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    mode: CopyMode,
    filename: Option<String>,
) -> Cmd<CopyResult> {
    let account = state.cache_account().await.ok_or(AppError::NotSignedIn)?;
    let s = state.settings();
    let opts = CopyOptions { multi_file: s.copy_multi_file.clone(), separator: s.copy_separator.clone() };
    let text = if mode.needs_content() {
        let detail = watch_auth(&app, load_detail(&state, &id, false).await)?;
        if detail.stale {
            return Err(AppError::Other(
                "This gist changed on GitHub and only an older copy is cached. Reconnect to copy the current version.".into(),
            ));
        }
        build_content_text(&detail, mode, filename.as_deref(), &opts)?
    } else {
        let summary = state.db.summary(&account, &id)?.ok_or_else(|| AppError::NotFound("gist".into()))?;
        build_url_text(&summary, mode, filename.as_deref())?
    };
    write_clipboard(&app, &text)?;
    state.db.record_copy(&id)?;
    let title = state
        .db
        .summary(&account, &id)?
        .map(|s| display_title(&Some(s.description), filename.as_deref().or(s.files.first().map(|f| f.filename.as_str()))))
        .unwrap_or_default();
    state.db.add_activity("copy", Some(&id), &format!("Copied {title}"), Some(mode.label()))?;
    Ok(CopyResult { label: mode.label().into(), chars: text.chars().count(), lines: text.lines().count() })
}

/// Copies arbitrary text (selected lines, comment text...). If `gist_id` is
/// given the copy counts toward that gist's usage statistics.
#[tauri::command]
pub async fn copy_text(app: AppHandle, state: State<'_, AppState>, text: String, gist_id: Option<String>) -> Cmd<()> {
    write_clipboard(&app, &text)?;
    if let Some(id) = gist_id {
        state.db.record_copy(&id)?;
    }
    Ok(())
}

/// Reads text from the native clipboard (used by "Paste from clipboard").
#[tauri::command]
pub async fn read_clipboard(app: AppHandle) -> Cmd<String> {
    app.clipboard()
        .read_text()
        .map_err(|_| AppError::Other("The clipboard does not contain text.".into()))
}

// ------------------------------------------------------- search & local

#[tauri::command]
pub async fn search_content(state: State<'_, AppState>, query: String, options: Option<SearchOptions>) -> Cmd<Vec<ContentHit>> {
    let Some(a) = state.cache_account().await else { return Ok(vec![]) };
    match options {
        Some(o) => state.db.search_content_ex(&a, &query, 1000, SearchOptions { max_per_gist: o.max_per_gist.clamp(1, 50), ..o }, 1500),
        None => state.db.search_content(&a, &query, 500),
    }
}

#[tauri::command]
pub async fn index_stats(state: State<'_, AppState>) -> Cmd<IndexStats> {
    match state.cache_account().await {
        Some(a) => state.db.index_stats(&a),
        None => Ok(IndexStats::default()),
    }
}

#[tauri::command]
pub async fn cache_all_contents(app: AppHandle, state: State<'_, AppState>) -> Cmd<u32> {
    let emit = emit_sync(&app);
    let r = sync::run_prefetch_all(&state, &emit).await;
    emit_data(&app);
    watch_auth(&app, r)
}

// ------------------------------------------------------- workspace & drafts
// Account-scoped. Uses the cached account so drafts stay reachable while the
// session is expired or offline.

async fn draft_account(state: &AppState) -> AppResult<String> {
    state.cache_account().await.ok_or(AppError::NotSignedIn)
}

#[tauri::command]
pub async fn get_workspace(state: State<'_, AppState>) -> Cmd<Option<String>> {
    match state.cache_account().await {
        Some(a) => state.db.get_workspace(&a),
        None => Ok(None),
    }
}

#[tauri::command]
pub async fn save_workspace(state: State<'_, AppState>, json: String) -> Cmd<()> {
    let a = draft_account(&state).await?;
    state.db.save_workspace(&a, &json)
}

/// Persists a draft and returns only after SQLite committed it (synchronous=FULL).
#[tauri::command]
pub async fn save_draft(
    state: State<'_, AppState>,
    id: String,
    gist_id: Option<String>,
    base_updated_at: Option<String>,
    payload: String,
    revision: i64,
) -> Cmd<DraftSaved> {
    let a = draft_account(&state).await?;
    state.db.save_draft(&a, &id, gist_id.as_deref(), base_updated_at.as_deref(), &payload, revision)
}

#[tauri::command]
pub async fn list_drafts(state: State<'_, AppState>) -> Cmd<Vec<DraftRecord>> {
    match state.cache_account().await {
        Some(a) => state.db.list_drafts(&a),
        None => Ok(vec![]),
    }
}

#[tauri::command]
pub async fn delete_draft(state: State<'_, AppState>, id: String, max_revision: Option<i64>) -> Cmd<bool> {
    let a = draft_account(&state).await?;
    state.db.delete_draft(&a, &id, max_revision)
}

#[tauri::command]
pub async fn delete_all_drafts(state: State<'_, AppState>) -> Cmd<usize> {
    let a = draft_account(&state).await?;
    state.db.delete_all_drafts(&a)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftCounts {
    pub mine: i64,
    pub other_accounts: i64,
}

#[tauri::command]
pub async fn draft_counts(state: State<'_, AppState>) -> Cmd<DraftCounts> {
    let a = state.cache_account().await.unwrap_or_default();
    let (mine, other_accounts) = state.db.draft_counts(&a)?;
    Ok(DraftCounts { mine, other_accounts })
}

/// Frontend acknowledgement that pending drafts were flushed before quit.
/// `ok=false`: some draft could not be saved locally — the quit is cancelled.
#[tauri::command]
pub async fn ack_quit(state: State<'_, AppState>, ok: Option<bool>) -> Cmd<()> {
    *state.quit_ack.lock().unwrap_or_else(|p| p.into_inner()) = Some(ok.unwrap_or(true));
    state.quit_ready.notify_one();
    Ok(())
}

/// Quit even though some drafts couldn't be saved (explicit user choice).
#[tauri::command]
pub async fn force_quit(app: AppHandle) -> Cmd<()> {
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn record_view(state: State<'_, AppState>, id: String) -> Cmd<()> {
    state.db.record_view(&id)
}

#[tauri::command]
pub async fn set_favorite(app: AppHandle, state: State<'_, AppState>, id: String, favorite: bool) -> Cmd<()> {
    state.db.set_favorite(&id, favorite)?;
    emit_data(&app);
    Ok(())
}

#[tauri::command]
pub async fn set_tags(app: AppHandle, state: State<'_, AppState>, id: String, tags: Vec<String>) -> Cmd<Vec<String>> {
    let t = state.db.set_tags(&id, &tags)?;
    emit_data(&app);
    Ok(t)
}

#[derive(Serialize)]
pub struct TagCount {
    pub tag: String,
    pub count: i64,
}

#[tauri::command]
pub async fn list_tags(state: State<'_, AppState>) -> Cmd<Vec<TagCount>> {
    Ok(state.db.all_tags()?.into_iter().map(|(tag, count)| TagCount { tag, count }).collect())
}

#[tauri::command]
pub async fn list_collections(state: State<'_, AppState>) -> Cmd<Vec<Collection>> {
    state.db.list_collections()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionInput {
    pub name: String,
    pub color: String,
    pub icon: Option<String>,
    pub smart_filter: Option<SmartFilter>,
}

#[tauri::command]
pub async fn create_collection(app: AppHandle, state: State<'_, AppState>, input: CollectionInput) -> Cmd<i64> {
    let id = state.db.create_collection(&input.name, &input.color, input.icon.as_deref(), input.smart_filter.as_ref())?;
    emit_data(&app);
    Ok(id)
}

#[tauri::command]
pub async fn update_collection(app: AppHandle, state: State<'_, AppState>, id: i64, input: CollectionInput) -> Cmd<()> {
    state.db.update_collection(id, &input.name, &input.color, input.icon.as_deref(), input.smart_filter.as_ref())?;
    emit_data(&app);
    Ok(())
}

#[tauri::command]
pub async fn delete_collection(app: AppHandle, state: State<'_, AppState>, id: i64) -> Cmd<()> {
    state.db.delete_collection(id)?;
    emit_data(&app);
    Ok(())
}

#[tauri::command]
pub async fn set_collection_membership(
    app: AppHandle,
    state: State<'_, AppState>,
    collection_id: i64,
    gist_ids: Vec<String>,
    member: bool,
) -> Cmd<()> {
    state.db.set_collection_membership(collection_id, &gist_ids, member)?;
    emit_data(&app);
    Ok(())
}

#[tauri::command]
pub async fn list_activity(state: State<'_, AppState>, limit: Option<usize>) -> Cmd<Vec<ActivityEntry>> {
    state.db.list_activity(limit.unwrap_or(300).min(2000))
}

#[tauri::command]
pub async fn clear_activity(app: AppHandle, state: State<'_, AppState>) -> Cmd<()> {
    state.db.clear_activity()?;
    emit_data(&app);
    Ok(())
}

// ----------------------------------------------------------------- sync

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncInfo {
    pub status: SyncStatus,
    pub rate_limit: crate::github::client::RateLimitInfo,
}

#[tauri::command]
pub async fn sync_now(app: AppHandle, state: State<'_, AppState>, full: Option<bool>) -> Cmd<SyncInfo> {
    let emit = emit_sync(&app);
    // Only the user starts this command (Sync button, menu, tray, command):
    // always reconcile the whole listing so deletions show up at once too.
    let kind = if full.unwrap_or(false) { sync::SyncKind::Full } else { sync::SyncKind::Manual };
    let r = sync::run_sync_when_free(&state, kind, &emit).await;
    emit_data(&app);
    let r = watch_auth(&app, r);
    // Errors are reported through the status (also returned) — don't fail the call
    // for offline/rate limits so the UI can show the banner instead of a toast.
    match r {
        Ok(_) | Err(AppError::Offline) | Err(AppError::RateLimited { .. }) => {}
        Err(e) => return Err(e),
    }
    Ok(SyncInfo { status: state.sync.status(), rate_limit: state.gh.rate_limit() })
}

#[tauri::command]
pub async fn sync_status(state: State<'_, AppState>) -> Cmd<SyncInfo> {
    Ok(SyncInfo { status: state.sync.status(), rate_limit: state.gh.rate_limit() })
}

// ------------------------------------------------------------- settings

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Cmd<Settings> {
    Ok(state.settings())
}

#[tauri::command]
pub async fn update_settings(app: AppHandle, state: State<'_, AppState>, patch: serde_json::Value) -> Cmd<Settings> {
    let old = state.settings();
    let new = old.merged(&patch)?;
    if let Some(id) = &new.github_client_id {
        if !settings::is_valid_client_id(id) {
            return Err(AppError::Validation("That does not look like a GitHub App client ID.".into()));
        }
    }
    if let Err(e) = desktop::apply_settings(&app, Some(&old), &new) {
        // Restore previous side effects (e.g. the old hotkey) and keep old settings.
        let _ = desktop::apply_settings(&app, Some(&new), &old);
        return Err(e);
    }
    state.set_settings(new.clone())?;
    Ok(new)
}

// -------------------------------------------------------------- storage

#[tauri::command]
pub async fn cache_stats(state: State<'_, AppState>) -> Cmd<CacheStats> {
    let a = state.cache_account().await;
    state.db.cache_stats(a.as_deref())
}

#[tauri::command]
pub async fn clear_cache(app: AppHandle, state: State<'_, AppState>) -> Cmd<()> {
    if state.sync.is_running() {
        return Err(AppError::Other("A sync is running. Try again when it finishes.".into()));
    }
    state.db.clear_cache()?;
    state.sync.init_last_synced(None);
    emit_data(&app);
    Ok(())
}

async fn pick_save(app: &AppHandle, default_name: &str, filter: (&str, &[&str])) -> AppResult<Option<PathBuf>> {
    let app = app.clone();
    let name = default_name.to_string();
    let (label, exts): (String, Vec<String>) = (filter.0.to_string(), filter.1.iter().map(|s| s.to_string()).collect());
    tauri::async_runtime::spawn_blocking(move || {
        let ext_refs: Vec<&str> = exts.iter().map(|s| s.as_str()).collect();
        app.dialog()
            .file()
            .set_file_name(&name)
            .add_filter(&label, &ext_refs)
            .blocking_save_file()
            .and_then(|p| p.into_path().ok())
    })
    .await
    .map_err(|e| AppError::Other(e.to_string()))
}

#[tauri::command]
pub async fn export_metadata(app: AppHandle, state: State<'_, AppState>) -> Cmd<Option<String>> {
    let mut settings = serde_json::to_value(state.settings())?;
    if let Some(o) = settings.as_object_mut() {
        o.remove("githubClientId");
    }
    let backup = state.db.export_metadata(Some(settings))?;
    let name = format!("gistdock-backup-{}.json", chrono::Local::now().format("%Y-%m-%d"));
    let Some(path) = pick_save(&app, &name, ("JSON", &["json"])).await? else { return Ok(None) };
    std::fs::write(&path, serde_json::to_vec_pretty(&backup)?)?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
pub async fn import_metadata(app: AppHandle, state: State<'_, AppState>, restore_settings: bool) -> Cmd<bool> {
    let handle = app.clone();
    let path = tauri::async_runtime::spawn_blocking(move || {
        handle.dialog().file().add_filter("GistDock backup", &["json"]).blocking_pick_file().and_then(|p| p.into_path().ok())
    })
    .await
    .map_err(|e| AppError::Other(e.to_string()))?;
    let Some(path) = path else { return Ok(false) };
    let meta = std::fs::metadata(&path)?;
    if meta.len() > 50 * 1024 * 1024 {
        return Err(AppError::Validation("Backup file is too large.".into()));
    }
    let backup: crate::db::MetadataBackup = serde_json::from_slice(&std::fs::read(&path)?)
        .map_err(|_| AppError::Validation("This file is not a valid GistDock backup.".into()))?;
    state.db.restore_metadata(&backup)?;
    if restore_settings {
        if let Some(s) = &backup.settings {
            let old = state.settings();
            let mut patch = s.clone();
            if let Some(o) = patch.as_object_mut() {
                o.remove("githubClientId");
            }
            let new = old.merged(&patch)?;
            if desktop::apply_settings(&app, Some(&old), &new).is_ok() {
                state.set_settings(new)?;
            }
        }
    }
    state.db.add_activity("restore", None, "Restored local metadata from backup", None)?;
    emit_data(&app);
    Ok(true)
}

// ---------------------------------------------------------------- files

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFile {
    pub filename: String,
    pub content: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub files: Vec<ImportedFile>,
    pub skipped: Vec<String>,
}

/// Opens a native file picker and reads the chosen text files.
#[tauri::command]
pub async fn import_files(app: AppHandle) -> Cmd<ImportResult> {
    let paths = tauri::async_runtime::spawn_blocking(move || app.dialog().file().blocking_pick_files())
        .await
        .map_err(|e| AppError::Other(e.to_string()))?
        .unwrap_or_default();
    let mut files = Vec::new();
    let mut skipped = Vec::new();
    for p in paths {
        let Ok(path) = p.into_path() else { continue };
        let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        match std::fs::metadata(&path) {
            Ok(m) if m.len() > 5 * 1024 * 1024 => {
                skipped.push(format!("{name} (larger than 5 MB)"));
                continue;
            }
            Err(_) => {
                skipped.push(format!("{name} (unreadable)"));
                continue;
            }
            _ => {}
        }
        match std::fs::read(&path).map(String::from_utf8) {
            Ok(Ok(content)) => files.push(ImportedFile { filename: name, content }),
            Ok(Err(_)) => skipped.push(format!("{name} (not UTF-8 text)")),
            Err(_) => skipped.push(format!("{name} (unreadable)")),
        }
    }
    Ok(ImportResult { files, skipped })
}

/// Makes a gist filename safe to write on Windows.
pub fn safe_filename(name: &str) -> String {
    let mut s: String = name
        .chars()
        .map(|c| if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() { '_' } else { c })
        .collect();
    s = s.trim_end_matches(['.', ' ']).to_string();
    if s.is_empty() || s == "." || s == ".." {
        s = "file".into();
    }
    let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    const RESERVED: [&str; 22] = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2",
        "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if RESERVED.contains(&stem.as_str()) {
        s = format!("_{s}");
    }
    s
}

#[tauri::command]
pub async fn download_gist_files(app: AppHandle, state: State<'_, AppState>, id: String) -> Cmd<Option<String>> {
    let detail = load_detail(&state, &id, false).await?;
    let handle = app.clone();
    let dir = tauri::async_runtime::spawn_blocking(move || handle.dialog().file().blocking_pick_folder().and_then(|p| p.into_path().ok()))
        .await
        .map_err(|e| AppError::Other(e.to_string()))?;
    let Some(dir) = dir else { return Ok(None) };
    let mut skipped = Vec::new();
    for f in &detail.files {
        match (&f.content, f.truncated || f.too_large || f.binary) {
            (Some(c), false) => std::fs::write(dir.join(safe_filename(&f.filename)), c.as_bytes())?,
            _ => skipped.push(f.filename.clone()),
        }
    }
    if !skipped.is_empty() {
        return Err(AppError::Other(format!(
            "Saved the other files, but these could not be fully downloaded: {}",
            skipped.join(", ")
        )));
    }
    Ok(Some(dir.display().to_string()))
}

#[tauri::command]
pub async fn export_gist(app: AppHandle, state: State<'_, AppState>, id: String, format: String) -> Cmd<Option<String>> {
    let d = load_detail(&state, &id, false).await?;
    if d.stale || d.files.iter().any(|f| f.truncated || f.too_large || f.binary || f.content.is_none()) {
        return Err(AppError::Other("Some files could not be fully downloaded, so the export was cancelled.".into()));
    }
    let base = safe_filename(if d.summary.description.trim().is_empty() {
        d.files.first().map(|f| f.filename.as_str()).unwrap_or("gist")
    } else {
        d.summary.description.trim()
    });
    let base: String = base.chars().take(60).collect();
    let (bytes, name, filter): (Vec<u8>, String, (&str, &[&str])) = match format.as_str() {
        "markdown" => {
            let mut md = String::new();
            let title = if d.summary.description.trim().is_empty() { "Gist" } else { d.summary.description.trim() };
            md.push_str(&format!("# {title}\n\n<{}>\n\n", d.summary.html_url));
            for f in &d.files {
                md.push_str(&format!("## {}\n\n{}\n\n", f.filename, markdown_block(f, f.content.as_deref().unwrap_or(""))));
            }
            (md.into_bytes(), format!("{base}.md"), ("Markdown", &["md"]))
        }
        _ => {
            let v = serde_json::json!({
                "id": d.summary.id,
                "description": d.summary.description,
                "public": d.summary.public,
                "htmlUrl": d.summary.html_url,
                "createdAt": d.summary.created_at,
                "updatedAt": d.summary.updated_at,
                "owner": d.summary.owner.as_ref().map(|o| o.login.clone()),
                "files": d.files.iter().map(|f| serde_json::json!({
                    "filename": f.filename, "language": f.language, "content": f.content
                })).collect::<Vec<_>>(),
            });
            (serde_json::to_vec_pretty(&v)?, format!("{base}.json"), ("JSON", &["json"]))
        }
    };
    let Some(path) = pick_save(&app, &name, filter).await? else { return Ok(None) };
    std::fs::write(&path, bytes)?;
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edit(orig: Option<&str>, name: &str, content: Option<&str>, deleted: bool) -> EditFile {
        EditFile {
            original_filename: orig.map(String::from),
            filename: name.into(),
            content: content.map(String::from),
            deleted,
        }
    }

    #[test]
    fn update_body_covers_edit_rename_add_delete() {
        let input = UpdateGistInput {
            description: Some("new".into()),
            files: vec![
                edit(Some("a.py"), "a.py", Some("print(1)"), false),
                edit(Some("b.py"), "c.py", None, false),
                edit(Some("d.py"), "d.py", None, true),
                edit(Some("e.py"), "e.py", None, false),
                edit(None, "new.md", Some("# hi"), false),
                edit(None, "discarded.txt", None, true),
            ],
            base_updated_at: String::new(),
            force: false,
        };
        let body = build_update_body(&input).unwrap();
        let v = serde_json::to_value(&body).unwrap();
        assert_eq!(v["description"], "new");
        assert_eq!(v["files"]["a.py"]["content"], "print(1)");
        assert!(v["files"]["a.py"].get("filename").is_none());
        assert_eq!(v["files"]["b.py"]["filename"], "c.py");
        assert!(v["files"]["d.py"].is_null());
        assert!(v["files"].get("e.py").is_none(), "unchanged files are not sent");
        assert_eq!(v["files"]["new.md"]["content"], "# hi");
        assert!(v["files"].get("discarded.txt").is_none());
    }

    #[test]
    fn update_body_merges_or_rejects_key_collisions() {
        // delete a.py + new a.py => replace content of a.py (not a delete)
        let replace = UpdateGistInput {
            description: None,
            files: vec![edit(Some("b.py"), "b.py", None, false), edit(None, "a.py", Some("new"), false), edit(Some("a.py"), "a.py", None, true)],
            base_updated_at: String::new(),
            force: false,
        };
        let v = serde_json::to_value(build_update_body(&replace).unwrap()).unwrap();
        assert_eq!(v["files"]["a.py"]["content"], "new");
        // rename a.py -> b.py + new a.py => rejected (would collide on key a.py)
        let collide = UpdateGistInput {
            description: None,
            files: vec![edit(Some("a.py"), "b.py", None, false), edit(None, "a.py", Some("x"), false)],
            base_updated_at: String::new(),
            force: false,
        };
        assert!(build_update_body(&collide).is_err());
        // delete b.py + rename a.py -> b.py => rejected
        let swap = UpdateGistInput {
            description: None,
            files: vec![edit(Some("a.py"), "b.py", None, false), edit(Some("b.py"), "b.py", None, true)],
            base_updated_at: String::new(),
            force: false,
        };
        assert!(build_update_body(&swap).is_err());
    }

    #[test]
    fn update_body_validation() {
        let dup = UpdateGistInput {
            description: None,
            files: vec![edit(Some("a"), "x", None, false), edit(None, "x", Some("1"), false)],
            base_updated_at: String::new(),
            force: false,
        };
        assert!(build_update_body(&dup).is_err());
        let all_deleted = UpdateGistInput {
            description: None,
            files: vec![edit(Some("a"), "a", None, true)],
            base_updated_at: String::new(),
            force: false,
        };
        assert!(build_update_body(&all_deleted).is_err());
        let empty = UpdateGistInput {
            description: None,
            files: vec![edit(Some("a"), "a", Some("   "), false)],
            base_updated_at: String::new(),
            force: false,
        };
        assert!(build_update_body(&empty).is_err());
        let slash = UpdateGistInput {
            description: None,
            files: vec![edit(Some("a"), "dir/a", None, false)],
            base_updated_at: String::new(),
            force: false,
        };
        assert!(build_update_body(&slash).is_err());
    }

    #[test]
    fn new_file_validation() {
        assert!(validate_new_files(&[]).is_err());
        assert!(validate_new_files(&[("a.txt".into(), "x")]).is_ok());
        assert!(validate_new_files(&[("a.txt".into(), " \n")]).is_err());
        assert!(validate_new_files(&[("a.txt".into(), "x"), ("a.txt".into(), "y")]).is_err());
        assert!(validate_new_files(&[("".into(), "x")]).is_err());
    }

    #[test]
    fn safe_filenames_on_windows() {
        assert_eq!(safe_filename("a:b?.txt"), "a_b_.txt");
        assert_eq!(safe_filename("con.txt"), "_con.txt");
        assert_eq!(safe_filename("..."), "file");
        assert_eq!(safe_filename("..\\..\\evil"), ".._.._evil");
        assert_eq!(safe_filename("normal.py"), "normal.py");
    }
}

// ------------------------------------------------------------ comment titles

use crate::titles::{CommentInput, OllamaModel, TitleInfo, Titles};
use std::sync::Arc;

async fn title_account(state: &AppState) -> AppResult<String> {
    state.cache_account().await.ok_or(AppError::NotSignedIn)
}

/// Titles for the comments of the gist whose Comments panel is open (cached
/// ones at once; with Ollama, better ones follow as `comment-title://ready`).
#[tauri::command]
pub async fn comment_titles(
    state: State<'_, AppState>,
    titles: State<'_, Arc<Titles>>,
    gist_id: String,
    comments: Vec<CommentInput>,
) -> Cmd<Vec<TitleInfo>> {
    if !state.settings().comment_titles {
        return Ok(vec![]);
    }
    let account = title_account(&state).await?;
    titles.request(&account, &gist_id, &comments)
}

/// The Comments panel of this gist closed or another gist opened.
#[tauri::command]
pub async fn cancel_comment_titles(titles: State<'_, Arc<Titles>>, gist_id: String) -> Cmd<()> {
    titles.cancel(&gist_id);
    Ok(())
}

#[tauri::command]
pub async fn regenerate_comment_title(
    state: State<'_, AppState>,
    titles: State<'_, Arc<Titles>>,
    gist_id: String,
    comment_id: u64,
    body: String,
) -> Cmd<TitleInfo> {
    let account = title_account(&state).await?;
    titles.regenerate(&account, &gist_id, comment_id, &body)
}

/// The user's own title; `None` (or empty) returns to an automatic title.
#[tauri::command]
pub async fn set_comment_title(
    state: State<'_, AppState>,
    titles: State<'_, Arc<Titles>>,
    gist_id: String,
    comment_id: u64,
    body: String,
    title: Option<String>,
) -> Cmd<TitleInfo> {
    let account = title_account(&state).await?;
    titles.set_user(&account, &gist_id, comment_id, &body, title.as_deref())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaStatus {
    pub running: bool,
    pub version: Option<String>,
    /// Models stored on this PC that can write text (cloud models excluded).
    pub models: Vec<OllamaModel>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn ollama_status(titles: State<'_, Arc<Titles>>) -> Cmd<OllamaStatus> {
    match titles.ollama.version().await {
        Err(e) => Ok(OllamaStatus { running: false, version: None, models: vec![], error: Some(e.to_string()) }),
        Ok(v) => match titles.models(true).await {
            Ok(models) => Ok(OllamaStatus { running: true, version: Some(v), models, error: None }),
            Err(e) => Ok(OllamaStatus { running: true, version: Some(v), models: vec![], error: Some(e.to_string()) }),
        },
    }
}
