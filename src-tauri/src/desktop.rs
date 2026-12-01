//! Windows desktop integration: system tray, main-window helpers, the optional
//! global quick-access window + hotkey, and launch-on-startup.

use crate::error::{AppError, AppResult};
use crate::settings::Settings;
use crate::state::AppState;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub const MAIN: &str = "main";
pub const QUICK: &str = "quick";

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Open GistDock", true, None::<&str>)?;
    let quick = MenuItem::with_id(app, "quick", "Quick search…", true, None::<&str>)?;
    let new = MenuItem::with_id(app, "new", "New gist", true, None::<&str>)?;
    let sync = MenuItem::with_id(app, "sync", "Sync now", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit GistDock", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quick, &new, &sync, &sep, &quit])?;

    let mut builder = TrayIconBuilder::with_id("gistdock-tray")
        .tooltip("GistDock")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "quick" => {
                let _ = toggle_quick(app);
            }
            "new" => {
                show_main(app);
                let _ = app.emit_to(MAIN, "app://command", "new-gist");
            }
            "sync" => {
                let _ = app.emit_to(MAIN, "app://command", "sync");
            }
            "quit" => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Creates the quick-access window lazily (keeps idle memory low when the
/// feature is unused) and toggles its visibility.
pub fn toggle_quick(app: &AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window(QUICK) {
        if w.is_visible().unwrap_or(false) {
            w.hide()?;
        } else {
            let _ = w.center();
            w.show()?;
            w.set_focus()?;
            let _ = app.emit_to(QUICK, "quick://shown", ());
        }
        return Ok(());
    }
    let w = WebviewWindowBuilder::new(app, QUICK, WebviewUrl::App("index.html".into()))
        .title("GistDock Quick Search")
        .inner_size(680.0, 460.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(true)
        .center()
        .focused(true)
        .visible(true)
        .build()?;
    let handle = w.clone();
    w.on_window_event(move |e| {
        if let tauri::WindowEvent::Focused(false) = e {
            let _ = handle.hide();
        }
    });
    Ok(())
}

/// Quits after giving the main window up to 1.5 s to flush unsaved drafts
/// (it calls `ack_quit(ok)`). If the frontend reports that a draft could NOT be
/// saved locally, the quit is cancelled and the user is asked instead.
pub fn request_quit(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Some(state) = app.try_state::<AppState>() {
            *state.quit_ack.lock().unwrap_or_else(|p| p.into_inner()) = None;
            let notify = state.quit_ready.clone();
            if app.emit_to(MAIN, "app://before-quit", ()).is_ok() {
                let _ = tokio::time::timeout(std::time::Duration::from_millis(1500), notify.notified()).await;
            }
            let ack = state.quit_ack.lock().unwrap_or_else(|p| p.into_inner()).take();
            if ack == Some(false) {
                show_main(&app);
                let _ = app.emit_to(MAIN, "app://quit-blocked", ());
                return;
            }
        }
        app.exit(0);
    });
}

pub fn hide_quick(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(QUICK) {
        let _ = w.hide();
    }
}

pub fn global_shortcut_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let _ = toggle_quick(app);
            }
        })
        .build()
}

/// Validates a shortcut string such as "Ctrl+Alt+Space".
pub fn parse_shortcut(s: &str) -> AppResult<Shortcut> {
    s.parse::<Shortcut>()
        .map_err(|e| AppError::Validation(format!("Invalid shortcut \"{s}\": {e}")))
}

/// (Re)registers the global quick-access hotkey according to settings.
pub fn apply_global_shortcut(app: &AppHandle, s: &Settings) -> AppResult<()> {
    let gs = app.global_shortcut();
    gs.unregister_all().map_err(|e| AppError::Other(e.to_string()))?;
    if s.quick_access_enabled {
        let shortcut = parse_shortcut(&s.quick_access_shortcut)?;
        gs.register(shortcut).map_err(|e| {
            AppError::Validation(format!(
                "Could not register {} — it may already be used by another application. ({e})",
                s.quick_access_shortcut
            ))
        })?;
    }
    Ok(())
}

pub fn apply_autostart(app: &AppHandle, enabled: bool) -> AppResult<()> {
    let al = app.autolaunch();
    let current = al.is_enabled().unwrap_or(false);
    if enabled && !current {
        al.enable().map_err(|e| AppError::Other(format!("Could not enable launch on startup: {e}")))?;
    } else if !enabled && current {
        al.disable().map_err(|e| AppError::Other(format!("Could not disable launch on startup: {e}")))?;
    }
    Ok(())
}

/// Applies settings with side effects after they change.
pub fn apply_settings(app: &AppHandle, old: Option<&Settings>, new: &Settings) -> AppResult<()> {
    if old.map(|o| o.launch_on_startup != new.launch_on_startup).unwrap_or(true) {
        apply_autostart(app, new.launch_on_startup)?;
    }
    let shortcut_changed = old
        .map(|o| o.quick_access_enabled != new.quick_access_enabled || o.quick_access_shortcut != new.quick_access_shortcut)
        .unwrap_or(true);
    if shortcut_changed {
        apply_global_shortcut(app, new)?;
        if !new.quick_access_enabled {
            if let Some(w) = app.get_webview_window(QUICK) {
                let _ = w.destroy();
            }
        }
    }
    Ok(())
}

pub fn notify(app: &AppHandle, state: &AppState, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    if !state.settings().notifications {
        return;
    }
    let _ = app.notification().builder().title(title).body(body).show();
}
