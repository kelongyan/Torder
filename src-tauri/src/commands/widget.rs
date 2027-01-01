use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;

use crate::db::settings_repository::SettingsRepository;
use crate::db::Database;
use crate::models::UpsertSettingInput;
use crate::tray;
use crate::widget;

/// 开关机自启动：先写系统注册表，成功后再持久化设置键（系统失败则不写，前端回滚开关）。
/// 每次启动时 `lib.rs` 会用当前 exe 路径对账自愈，修复安装目录变化后的路径漂移。
#[tauri::command]
pub fn set_launch_at_startup(app: AppHandle, enabled: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|error| error.to_string())?;
    } else {
        manager.disable().map_err(|error| error.to_string())?;
    }
    let database = app.state::<Database>();
    SettingsRepository::new(&database)
        .upsert(UpsertSettingInput {
            key: "launchAtStartup".to_string(),
            value: enabled.to_string(),
        })
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    tray::show_main_window(&app);
}

/// 设置面板开关用：显示/隐藏小窗。`enabled` 设置键由前端经 `patch_widget_settings` 写入。
/// 隐藏走淡出流程（W2-2），与托盘开关行为一致。
#[tauri::command]
pub async fn set_widget_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    if enabled {
        widget::create_widget_window(&app).map_err(|error| error.to_string())?;
    } else {
        widget::request_widget_hide(&app);
    }
    Ok(())
}

/// 便签前端完成首批设置与任务加载后调用。新建窗口在此之前保持隐藏，
/// 避免用户先看到一张尚未绑定交互数据的“死窗口”。
#[tauri::command]
pub fn widget_frontend_ready(app: AppHandle) -> Result<(), String> {
    widget::show_widget_if_enabled(&app).map_err(|error| error.to_string())
}

/// 便签淡出动效播完后的落点：真正隐藏窗口（window 仍存活，下次 show 复用）。
/// 关窗按钮与托盘/设置开关的 `widget-hide-request` 流程共用。
#[tauri::command]
pub fn hide_widget_window(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(widget::WIDGET_LABEL) {
        window.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// 便签磨砂玻璃（Acrylic）。enabled=true 在 widget 窗口后面开启 SWCA Acrylic
/// 模糊；`light=true`（frost 冰蓝磨砂）用冰蓝 tint (168, 221, 252)，否则用深色
/// 磨砂暗调 (18, 22, 28)。`native_alpha` 由前端 `computeFrostGlassParams` 等纯函数
/// 预先按双层透过率曲线算好传入，这里只做 0..1 夹取与字节换算，避免前后端双公式漂移；
/// false 清除材质恢复纸面。走自实现 SWCA（`crate::acrylic`）而非 window-vibrancy：
/// 后者在 Win11 22H2+ 走 SYSTEMBACKDROP 路线忽略 tint color（2026-09-09 实锤）。
/// 原生移动/缩放期间由窗口消息切到同色 tint 的轻量态，不变成实色纸面。
#[tauri::command]
pub fn set_widget_glass(
    app: AppHandle,
    enabled: bool,
    native_alpha: f64,
    light: bool,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let Some(window) = app.get_webview_window(widget::WIDGET_LABEL) else {
            return Ok(());
        };
        let hwnd = window.hwnd().map_err(|error| error.to_string())?.0 as isize;
        if enabled {
            let n = native_alpha.clamp(0.0, 1.0);
            // SWCA 不接受 alpha=0（系统抬为 1），统一保底 1。
            let tint_alpha = ((n * 255.0).round() as u8).max(1);
            let tint = if light {
                (168, 221, 252, tint_alpha)
            } else {
                (18, 22, 28, tint_alpha)
            };
            crate::acrylic::apply_acrylic(hwnd, tint)?;
        } else {
            crate::acrylic::clear_acrylic(hwnd)?;
        }
    }

    #[cfg(not(target_os = "windows"))]
    let _ = (app, enabled, native_alpha, light);

    Ok(())
}

/// 便签「固定」按钮的窗口层副作用（2026-09-29）：锁定 → 清可最小化样式位 +
/// 把窗口 owner 设为桌面宿主 Progman（显示桌面的最小化与全局 sweep 动画完全
/// 免疫，便签保持顶层、应用窗口可盖住它、Acrylic 磨砂不受影响）；解锁 →
/// 恢复样式位 + 清 owner（显示桌面时随其他窗口一起最小化）。
/// 幂等；窗口不存在 / 非 Windows 均 no-op。详见 `widget::set_widget_locked`。
#[tauri::command]
pub fn set_widget_locked(app: AppHandle, locked: bool) -> Result<(), String> {
    widget::set_widget_locked(&app, locked)
}

/// 便签整窗圆角（逻辑像素 0–28，0=直角）。前端 `applyWidgetAppearance` 按值去重
/// 后调用：CSS `--note-radius` 与这里的 SetWindowRgn 裁切同源，避免 GDI 硬切线
/// 与纸面圆角错位。只重裁不写库（落库唯一入口是 patch_widget_settings）。
/// 窗口不存在 / 非 Windows 均 no-op。详见 `widget::set_widget_corner_radius`。
#[tauri::command]
pub fn set_widget_corner_radius(app: AppHandle, radius: f64) -> Result<(), String> {
    widget::set_widget_corner_radius(&app, radius)
}

/// 原子 patch `widget` 设置键：读-改-写在 Rust 侧单条 IMMEDIATE 事务内完成，
/// 修复跨窗口（主窗设置开关 ↔ widget 窗几何防抖写）各自 get→merge→upsert
/// 互相吞字段的竞态；Rust `WidgetSettings` 未声明的前端字段（`anchorDate`）
/// 原样保留。返回合并后的完整 JSON 供前端归一化。
#[tauri::command]
pub fn patch_widget_settings(
    app: AppHandle,
    patch: serde_json::Value,
) -> Result<serde_json::Value, String> {
    widget::patch_widget_settings(&app, &patch)
}
