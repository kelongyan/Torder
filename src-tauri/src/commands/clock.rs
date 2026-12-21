use tauri::{AppHandle, Manager};
use crate::clock;

/// 设置/托盘共用。必须异步：首次建窗会启动新 WebView，同步命令会占住
/// 命令线程并让新窗口的初始 IPC 排队，表现为开关卡死。
#[tauri::command]
pub async fn toggle_clock(app: AppHandle) -> Result<bool, String> {
    let visible = clock::toggle_clock_window(&app).map_err(|error| error.to_string())?;
    crate::tray::set_clock_menu_checked(&app, visible);
    Ok(visible)
}

#[tauri::command]
pub async fn set_clock_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    if enabled {
        clock::create_clock_window(&app).map_err(|error| error.to_string())?;
        clock::persist_clock_enabled(&app, true);
    } else {
        if let Some(window) = app.get_webview_window(clock::CLOCK_LABEL) {
            window.hide().map_err(|error| error.to_string())?;
        }
        clock::persist_clock_enabled(&app, false);
    }
    crate::tray::set_clock_menu_checked(&app, enabled);
    Ok(())
}

#[tauri::command]
pub fn patch_clock_settings(
    app: AppHandle,
    patch: serde_json::Value,
) -> Result<serde_json::Value, String> {
    clock::patch_clock_settings(&app, &patch)
}

#[tauri::command]
pub fn get_clock_settings(app: AppHandle) -> Result<clock::ClockSettings, String> {
    Ok(clock::read_clock_settings(&app))
}

