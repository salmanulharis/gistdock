pub mod auth;
pub mod ghcli;
pub mod commands;
pub mod copy;
pub mod credentials;
pub mod db;
pub mod desktop;
#[cfg(feature = "e2e")]
pub mod e2e;
pub mod error;
pub mod github;
pub mod settings;
pub mod state;
pub mod sync;
pub mod titles;

#[cfg(test)]
mod integration_tests;
#[cfg(test)]
mod titles_integration_tests;

use crate::auth::AuthManager;
#[cfg(not(feature = "e2e"))]
use crate::credentials::KeyringStore;
use crate::db::Db;
use crate::github::GitHubClient;
use crate::settings::{Settings, SETTINGS_KEY};
use crate::state::AppState;
use crate::sync::SyncManager;
use std::sync::{Arc, RwLock};
use std::time::Duration;
use tauri::{Emitter, Manager, WindowEvent};

/// Background sync loop. Wakes every 30 s (negligible CPU) and runs an
/// incremental sync when the configured interval has elapsed.
fn spawn_background_sync(app: tauri::AppHandle, state: AppState) {
    tauri::async_runtime::spawn(async move {
        // Startup sync shortly after launch so the UI is responsive first.
        tokio::time::sleep(Duration::from_secs(3)).await;
        let mut last_run = std::time::Instant::now() - Duration::from_secs(24 * 3600);
        loop {
            let s = state.settings();
            let interval = Duration::from_secs(s.sync_interval_minutes as u64 * 60);
            let first = last_run.elapsed() > Duration::from_secs(23 * 3600);
            if (s.background_sync || first) && last_run.elapsed() >= interval && state.auth.account_login().await.is_some() {
                last_run = std::time::Instant::now();
                let emit = commands::emit_sync(&app);
                let result = sync::run_sync(&state, false, &emit).await;
                let _ = app.emit("data://changed", ());
                if let Err(error::AppError::AuthExpired) = result {
                    let _ = app.emit("auth://changed", ());
                    let visible = app
                        .get_webview_window(desktop::MAIN)
                        .and_then(|w| w.is_visible().ok())
                        .unwrap_or(false);
                    if !visible {
                        desktop::notify(&app, &state, "GistDock", "Your GitHub session expired. Open GistDock to sign in again.");
                    }
                }
            }
            tokio::time::sleep(Duration::from_secs(30)).await;
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let start_minimized = std::env::args().any(|a| a == "--minimized");
    let e2e = cfg!(feature = "e2e");

    let mut builder = tauri::Builder::default();
    if !e2e {
        // Must be first: focuses the existing window instead of starting twice.
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                desktop::show_main(app);
            }))
            .plugin(
                tauri_plugin_window_state::Builder::new()
                    .with_state_flags(
                        tauri_plugin_window_state::StateFlags::all() & !tauri_plugin_window_state::StateFlags::VISIBLE,
                    )
                    .with_denylist(&[desktop::QUICK])
                    .build(),
            );
    }
    builder
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(desktop::global_shortcut_plugin())
        .setup(move |app| {
            #[cfg(not(feature = "e2e"))]
            let data_dir = app.path().app_data_dir()?;
            #[cfg(feature = "e2e")]
            let data_dir = e2e::data_dir().ok_or("e2e builds require GISTDOCK_DATA_DIR")?;
            let db = Arc::new(Db::open(&data_dir.join("gistdock.db")).map_err(|e| e.to_string())?);
            #[cfg(feature = "e2e")]
            e2e::seed(&db).map_err(|e| e.to_string())?;
            let settings = Settings::from_json(db.kv_get(SETTINGS_KEY).ok().flatten().as_deref());
            #[cfg(not(feature = "e2e"))]
            let auth = Arc::new(AuthManager::new(Arc::new(KeyringStore)));
            #[cfg(feature = "e2e")]
            let auth = Arc::new(
                AuthManager::with_base(Arc::new(crate::credentials::MemoryStore::default()), e2e::OFFLINE_ENDPOINT)
                    .with_gh_cli(crate::ghcli::GhCli::disabled()),
            );
            tauri::async_runtime::block_on(auth.load(&db)).map_err(|e| e.to_string())?;

            let sync_mgr = Arc::new(SyncManager::default());
            #[cfg(not(feature = "e2e"))]
            let gh = GitHubClient::new();
            #[cfg(feature = "e2e")]
            let gh = GitHubClient::with_endpoints(e2e::OFFLINE_ENDPOINT, vec![]);
            let state = AppState {
                db,
                gh,
                auth,
                settings: Arc::new(RwLock::new(settings.clone())),
                sync: sync_mgr,
                start_minimized,
                quit_ready: Arc::new(tokio::sync::Notify::new()),
                quit_ack: Arc::new(std::sync::Mutex::new(None)),
            };
            #[cfg(feature = "e2e")]
            tauri::async_runtime::block_on(e2e::sign_in(&state));
            if let Some(login) = tauri::async_runtime::block_on(state.cache_account()) {
                let last = state.db.kv_get(&format!("sync.{login}.last_sync")).ok().flatten();
                state.sync.init_last_synced(last);
            }
            app.manage(state.clone());

            // Comment titles: built-in by default; Ollama only on this PC.
            #[cfg(not(feature = "e2e"))]
            let ollama_base = titles::OLLAMA_BASE;
            #[cfg(feature = "e2e")]
            let ollama_base = e2e::OFFLINE_ENDPOINT; // never the real Ollama in tests
            let ollama = titles::Ollama::new(ollama_base).expect("loopback Ollama address");
            let handle = app.handle().clone();
            let emit: titles::Emit = Arc::new(move |r: &titles::TitleReady| {
                let _ = handle.emit_to(desktop::MAIN, "comment-title://ready", r);
            });
            let title_service = titles::Titles::new(state.db.clone(), state.settings.clone(), ollama, emit);
            tauri::async_runtime::spawn(title_service.clone().run_worker());
            app.manage(title_service);

            desktop::setup_tray(app.handle())?;
            // Side effects of persisted settings (hotkey, autostart). Failures
            // here must not prevent startup. Skipped in isolated e2e mode so
            // tests never write the Run registry key or grab global hotkeys.
            if !e2e {
                if let Err(e) = desktop::apply_settings(app.handle(), None, &settings) {
                    eprintln!("settings side effects: {e}");
                }
            }
            spawn_background_sync(app.handle().clone(), state);
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != desktop::MAIN {
                return;
            }
            let app = window.app_handle();
            let Some(state) = app.try_state::<AppState>() else { return };
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    if state.settings().close_to_tray {
                        let _ = window.hide();
                    } else {
                        desktop::request_quit(app);
                    }
                }
                WindowEvent::Resized(_) => {
                    if state.settings().minimize_to_tray && window.is_minimized().unwrap_or(false) {
                        let _ = window.hide();
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::app_ready,
            commands::show_main_window,
            commands::hide_quick_window,
            commands::open_external,
            commands::auth_status,
            commands::auth_start,
            commands::auth_poll,
            commands::auth_cancel,
            commands::gh_cli_status,
            commands::auth_connect_gh_cli,
            commands::auth_logout,
            commands::list_gists,
            commands::get_gist,
            commands::get_revision,
            commands::create_gist,
            commands::update_gist,
            commands::delete_gist,
            commands::star_gist,
            commands::fork_gist,
            commands::list_forks,
            commands::list_comments,
            commands::create_comment,
            commands::update_comment,
            commands::delete_comment,
            commands::copy_gist,
            commands::copy_text,
            commands::read_clipboard,
            commands::search_content,
            commands::index_stats,
            commands::cache_all_contents,
            commands::get_workspace,
            commands::save_workspace,
            commands::save_draft,
            commands::list_drafts,
            commands::delete_draft,
            commands::delete_all_drafts,
            commands::draft_counts,
            commands::ack_quit,
            commands::force_quit,
            commands::record_view,
            commands::set_favorite,
            commands::set_tags,
            commands::list_tags,
            commands::list_collections,
            commands::create_collection,
            commands::update_collection,
            commands::delete_collection,
            commands::set_collection_membership,
            commands::list_activity,
            commands::clear_activity,
            commands::sync_now,
            commands::sync_status,
            commands::get_settings,
            commands::update_settings,
            commands::cache_stats,
            commands::clear_cache,
            commands::export_metadata,
            commands::import_metadata,
            commands::import_files,
            commands::download_gist_files,
            commands::export_gist,
            commands::comment_titles,
            commands::cancel_comment_titles,
            commands::regenerate_comment_title,
            commands::set_comment_title,
            commands::ollama_status,
        ])
        .run(tauri::generate_context!())
        .expect("error while running GistDock");
}
