#[cfg(target_os = "windows")]
use std::cell::Cell;

use serde::Deserialize;
use tauri::{
    App, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

use crate::db::settings_repository::SettingsRepository;
use crate::db::Database;

pub const WIDGET_LABEL: &str = "widget";
// 竖版便签尺寸区间：宽 240–560（默认 360）/ 高 320–560（默认 480）。
// 与 `src/services/widgetLayout.ts` 的常量保持口径一致，改这里要同步改那边。
// MIN 320 用于保证任何内容量下都是竖版矩形。
//
// 尺寸有两种模式，由 `widget` 设置键里是否存在 `h` 派生（仅前端消费）：
// - "auto"（默认）：高度由前端实测内容自然高度决定，w/h 不落盘；
// - "manual"：用户拖过 resize 手柄，尺寸由落盘的 w/h 决定，前端不再自动改高。
//
// min/max 交给窗口自身声明（而不是只在前端夹取）：拖拽过程中前端没有介入机会，
// 必须让 OS 在拖动时就把尺寸限在区间内；这同时也约束了 Aero Snap 能吸成多大。
const WIDGET_DEFAULT_WIDTH: f64 = 360.0;
const WIDGET_MIN_WIDTH: f64 = 240.0;
const WIDGET_MAX_WIDTH: f64 = 560.0;
/// 初始高度占位。auto 模式下前端 `WidgetApp` 会按实测内容高度重设到
/// `[WIDGET_MIN_HEIGHT, MAX]` 之间；这里只给一个中等默认值。
const WIDGET_DEFAULT_HEIGHT: f64 = 480.0;
const WIDGET_MIN_HEIGHT: f64 = 320.0;
const WIDGET_MAX_HEIGHT: f64 = 560.0;
// 整窗圆角（逻辑像素）：默认 20，用户可在设置调整 noteRadius 到 0–28（0=直角）。
// 与 widget.css 的 --note-radius 兜底值保持一致——CSS 侧同样由该设置驱动
// （前端 applyWidgetAppearance 写 CSS 变量并调用 set_widget_corner_radius，双端同源）。
const WIDGET_DEFAULT_CORNER_RADIUS: f64 = 20.0;
const WIDGET_MIN_CORNER_RADIUS: f64 = 0.0;
const WIDGET_MAX_CORNER_RADIUS: f64 = 28.0;
const EDGE_MARGIN: f64 = 24.0;
const TASKBAR_MARGIN: f64 = 64.0;

/// `widget` 设置键的 JSON 形状（前端 `widgetService.ts` 写入，两端字段须一致；
/// `anchorDate` / `note*` 外观字段（noteTheme/noteOpacity/noteFont/
/// noteFontSize/noteTexture/noteRules/notePin/noteDots/noteHideDone）仅前端消费，
/// serde 忽略未知字段，故此处不声明）。
///
/// manual 模式写入 `w`/`h`；auto 模式只可能由设置页单独写 `w`，`h` 保持 null。
/// 切回 auto 时两者一起清空。所以这里"有值就用"是安全的：不会按陈旧高度建窗，
/// 前端再跳一下。
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct WidgetSettings {
    pub enabled: bool,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub w: Option<f64>,
    pub h: Option<f64>,
    /// 整窗圆角（逻辑像素 0–28，前端字段名 `noteRadius`）。与其余 note* 不同，
    /// 这个字段 Rust 也消费：建窗时定初始裁切，运行期由
    /// `set_widget_corner_radius` 命令重裁（GDI region 必须与 CSS 圆角同步）。
    pub note_radius: Option<f64>,
}

pub fn read_widget_settings(app: &AppHandle) -> WidgetSettings {
    let database = app.state::<Database>();
    SettingsRepository::new(&database)
        .get("widget")
        .ok()
        .flatten()
        .and_then(|setting| serde_json::from_str(&setting.value).ok())
        .unwrap_or_default()
}

/// 圆角解析：缺失/非法 → 默认 20；越界 → 夹到 0–28（0=直角）。
/// 与前端 `normalizeAppearance` 的 noteRadius 夹取口径一致。
pub fn resolve_corner_radius(raw: Option<f64>) -> f64 {
    match raw {
        Some(value) if value.is_finite() => {
            value.clamp(WIDGET_MIN_CORNER_RADIUS, WIDGET_MAX_CORNER_RADIUS)
        }
        _ => WIDGET_DEFAULT_CORNER_RADIUS,
    }
}

/// `widget` 设置键的读-改-写单点：在一条 IMMEDIATE 事务内完成
/// 「读当前 JSON → 按字段合并 patch → 写回」。主窗设置开关与 widget 窗几何
/// 防抖写分属两个窗口，此前各自 get→merge→upsert 并发执行、互相吞字段；
/// 现在两侧都经由此函数串行化。`WidgetSettings` 未声明、仅前端消费的字段
/// （如 `anchorDate`）原样保留，patch 中显式给出的字段（含 null）覆盖。
///
/// upsert SQL 须与 `settings_repository::upsert` 保持一致，改一处要同步另一处。
pub fn patch_widget_settings(
    app: &AppHandle,
    patch: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let database = app.state::<Database>();
    let mut connection = database
        .connect()
        .map_err(|error| error.to_string())?;
    patch_widget_settings_on_connection(&mut connection, patch)
}

fn patch_widget_settings_on_connection(
    connection: &mut rusqlite::Connection,
    patch: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    use rusqlite::{params, OptionalExtension, TransactionBehavior};

    let patch_map = patch
        .as_object()
        .ok_or_else(|| "widget settings patch must be a JSON object".to_string())?;

    // IMMEDIATE：先拿写锁再读取，保证并发 patch 在这里完全串行
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;

    let current = transaction
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params!["widget"],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;

    let mut value = current
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .filter(serde_json::Value::is_object)
        .unwrap_or_else(|| serde_json::json!({}));
    // 仅当同步白名单投影真正变化时才记录 settings 同步变更：否则每次拖动/缩放写
    // x/y/w/h（或私有字段）都会把未变化的外观 JSON 以新 revision 推入同步队列。
    let before_sync =
        crate::sync::settings_policy::project_for_sync("widget", &value);
    let merged = value
        .as_object_mut()
        .expect("value is checked to be an object above");
    for (key, field) in patch_map {
        merged.insert(key.clone(), field.clone());
    }

    transaction
        .execute(
            r#"
            INSERT INTO settings (key, value) VALUES (?1, ?2)
            ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
            "#,
            params!["widget", value.to_string()],
        )
        .map_err(|error| error.to_string())?;
    // 便签设置走自己的事务（不经 SettingsRepository::upsert），同步变更记录
    // 要在这里单独补——漏了它便签外观改动永远同步不到别的设备。记录的是
    // 裁剪后的值（只含外观字段），几何与开关不会上云。
    let after_sync =
        crate::sync::settings_policy::project_for_sync("widget", &value);
    if after_sync != before_sync {
        crate::db::settings_repository::record_settings_change(
            &transaction,
            "widget",
            &value,
        )
        .map_err(|error| error.to_string())?;
    }
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(value)
}

/// 只改 `enabled` 字段，保留 x/y/anchorDate（托盘开关与启动自愈共用）。
/// 走 `patch_widget_settings` 共享同一个原子合并点。
pub fn persist_widget_enabled(app: &AppHandle, enabled: bool) {
    if let Err(error) = patch_widget_settings(app, &serde_json::json!({ "enabled": enabled })) {
        eprintln!("widget enabled persistence failed: {error}");
    }
}

pub fn setup(app: &mut App) -> tauri::Result<()> {
    if read_widget_settings(app.handle()).enabled {
        if let Err(error) = create_widget_window(app.handle()) {
            eprintln!("widget window creation failed: {error}");
        }
    }
    Ok(())
}

pub fn create_widget_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(WIDGET_LABEL) {
        normalize_existing_widget_size(&window)?;
        window.show()?;
        return window.set_focus();
    }

    let settings = read_widget_settings(app);
    let size = resolve_size(settings.w, settings.h);
    let position = resolve_position(app, settings.x, settings.y, size);
    let window = WebviewWindowBuilder::new(
        app,
        WIDGET_LABEL,
        WebviewUrl::App("index.html#widget".into()),
    )
    .title("Torder 桌面小窗")
    .inner_size(size.width, size.height)
    .min_inner_size(WIDGET_MIN_WIDTH, WIDGET_MIN_HEIGHT)
    .max_inner_size(WIDGET_MAX_WIDTH, WIDGET_MAX_HEIGHT)
    .position(position.x, position.y)
    .resizable(true)
    // 必须显式禁用最大化。Tauri 注入的 drag.js 在拖拽区上双击时发
    // `internal_toggle_maximize`，而该命令的实现是
    // `if is_resizable() { if is_maximizable() { maximize() } }`——
    // 换句话说，此前保护便签不被双击铺满全屏的正是 resizable(false)。
    // 现在为了鼠标拉伸打开了 resizable，就必须由 maximizable(false) 接管这道防线，
    // 否则在纸面（整张纸都是 data-tauri-drag-region="deep"）上双击就会最大化。
    .maximizable(false)
    .decorations(false)
    // 必须显式关闭阴影（时钟窗 clock.rs 同款坑）。tao 在 Windows 上以
    // MARKER_UNDECORATED_SHADOW 表示「无边框但要阴影」，默认 true；该标志为真
    // 时 tao 会在 WM_NCCALCSIZE 里按 get_frame_thickness(dpi) 把客户区四周内缩
    // （util.rs::calculate_insets_for_dpi：left/right/bottom = 框厚，top = 1 逻辑
    // 像素），窗口因此留出一圈非客户区——因为 transparent(true)，这圈区域表现为
    // 包裹在纸面外面的透明/黑边容器。实测（2026-09-29，100% DPI）便签窗口外框
    // 335x493 而客户区/wry webview 只有 319x484，即左右各 8px、上 1px、下 8px
    // 的黑边——正是用户报告的「两边似乎多出一点区域」。此前它被 SWCA 磨砂背板
    // 盖住看不见，2026-09-29 引入固定功能清掉 acrylic 后显形。
    // `.shadow(false)` 之后客户区铺满整窗；残余的 Win11 1px DWM 描边由下方
    // apply_widget_region 摘除。系统标题栏由 install_widget_frame_handler 单独处理。
    .shadow(false)
    .transparent(true)
    .skip_taskbar(true)
    // 便签输入框不需要 WebView2 的「保存的信息」下拉（表单历史 + 个人信息建议）。
    // 权威开关在这里：Tauri 文档指出 WebView2 的 Suggestions 在某些情况下不遵守
    // DOM 上的 autocomplete="off"（前端那行只当字段级提示）。
    .general_autofill_enabled(false)
    .visible(false)
    .build()?;

    #[cfg(target_os = "windows")]
    install_widget_frame_handler(&window)?;

    // 首帧窗口层状态对账：wry 的 webview bounds 定格在**建窗时**的客户区口径。
    // 建窗时 NC 内缩尚未被 NCCALCSIZE 收编，wry 已按「当时的客户区」测算过一遍；
    // 我们随后用 FFI 改的样式/宿主关系都不会让它自动重算。做一次 1px resize
    // 往返强制它按当前客户区重算，保证纸面覆盖窗口每一个像素。
    #[cfg(target_os = "windows")]
    force_webview_bounds_resync(&window);

    // 初始圆角来自设置（noteRadius，缺省 20）；运行期变更由前端
    // applyWidgetAppearance → set_widget_corner_radius 广播驱动重裁。
    #[cfg(target_os = "windows")]
    {
        ACTIVE_CORNER_RADIUS.with(|cell| cell.set(resolve_corner_radius(settings.note_radius)));
        reapply_widget_region(&window);
    }

    let widget = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = widget.hide();
        }
        #[cfg(target_os = "windows")]
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
            reapply_widget_region(&widget);
        }
        _ => {}
    });
    Ok(())
}

/// 首次建窗时由前端在初始化完成后调用。仍检查 enabled，防止用户在前端
/// 加载期间已经关闭便签；这里不抢焦点，避免启动恢复便签时打断主窗操作。
pub fn show_widget_if_enabled(app: &AppHandle) -> tauri::Result<()> {
    if !read_widget_settings(app).enabled {
        return Ok(());
    }
    let Some(window) = app.get_webview_window(WIDGET_LABEL) else {
        return Ok(());
    };
    normalize_existing_widget_size(&window)?;
    window.show()?;
    let _ = app.emit_to(WIDGET_LABEL, "widget-shown", ());
    Ok(())
}

#[cfg(target_os = "windows")]
thread_local! {
    // WebView 子窗口按下 → Tauri 确认可拖动 → Windows 移动循环。只在便签的 UI 线程使用。
    static PRESS: Cell<Option<(i32, i32, std::time::Instant)>> = const { Cell::new(None) };
    static DRAG_ANCHOR: Cell<Option<(i32, i32)>> = const { Cell::new(None) };
}

/// Tao 的无装饰顶层窗仍带 WS_CAPTION。点击拖动区时系统能绕过 WM_NCPAINT，
/// 直接在磨砂背板上画标题栏按钮。只移除标题栏，保留 WS_THICKFRAME 供缩放使用。
#[cfg(target_os = "windows")]
fn install_widget_frame_handler(window: &WebviewWindow) -> tauri::Result<()> {
    let hwnd = window.hwnd()?.0 as isize;
    window.run_on_main_thread(move || unsafe {
        use widget_lock_ffi::*;
        if SetWindowSubclass(hwnd, widget_frame_proc, 0, 0) == 0 {
            eprintln!("widget: SetWindowSubclass failed");
        }
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        if style & WS_CAPTION as isize != 0 {
            SetWindowLongPtrW(hwnd, GWL_STYLE, style & !(WS_CAPTION as isize));
            refresh_frame(hwnd);
        }
    })
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn widget_frame_proc(
    hwnd: isize,
    message: u32,
    wparam: usize,
    mut lparam: isize,
    subclass_id: usize,
    _: usize,
) -> isize {
    use widget_lock_ffi::*;

    const WM_NCDESTROY: u32 = 0x0082;
    const WM_NCPAINT: u32 = 0x0085;
    const WM_NCACTIVATE: u32 = 0x0086;
    const WM_NCUAHDRAWCAPTION: u32 = 0x00AE;
    const WM_NCUAHDRAWFRAME: u32 = 0x00AF;
    const WM_STYLECHANGING: u32 = 0x007C;
    const WM_PARENTNOTIFY: u32 = 0x0210;
    const WM_LBUTTONDOWN: u16 = 0x0201;
    const WM_NCLBUTTONDOWN: u32 = 0x00A1;
    const WM_NCLBUTTONUP: u32 = 0x00A2;
    const HTCAPTION: usize = 2;
    const WM_MOVING: u32 = 0x0216;
    const WM_SIZING: u32 = 0x0214;
    const WM_EXITSIZEMOVE: u32 = 0x0232;
    const WM_DPICHANGED: u32 = 0x02E0;
    match message {
        // Tao 在显示/隐藏等操作中会重新生成整套样式。直接修改待应用的 STYLESTRUCT，
        // 避免在样式消息里再次调用 SetWindowLongPtrW 引起重入。
        WM_STYLECHANGING if wparam as i32 == GWL_STYLE && lparam != 0 => {
            let styles = &mut *(lparam as *mut StyleStruct);
            styles.new_style &= !WS_CAPTION;
        }
        WM_PARENTNOTIFY if wparam as u16 == WM_LBUTTONDOWN => {
            // 此时坐标仍是按下点。等 WebView 发来 start_dragging 再读光标会丢失起步位移。
            let x = lparam as i16 as i32;
            let y = (lparam >> 16) as i16 as i32;
            PRESS.set(Some((x, y, std::time::Instant::now())));
        }
        WM_NCLBUTTONDOWN => {
            // 交互控件也会触发 PARENTNOTIFY，只有 Tauri 认定的拖动才消费最近一次按下。
            let anchor = PRESS.take().and_then(|(x, y, time)| {
                (time.elapsed() < std::time::Duration::from_secs(1)).then_some((x, y))
            });
            DRAG_ANCHOR.set(if wparam == HTCAPTION { anchor } else { None });
            let result = DefSubclassProc(hwnd, message, wparam, lparam);
            // DefSubclassProc 同步跑完系统移动循环。鼠标抖动、Esc 取消或未收到
            // WM_EXITSIZEMOVE 时也必须退出轻量材质，避免透明窗停在拖动用的透明渐变。
            // 非 HTCAPTION（8 向边框缩放）走系统 sizing 循环，同样在此兜底恢复。
            crate::acrylic::set_moving(hwnd, false);
            DRAG_ANCHOR.set(None);
            return result;
        }
        WM_NCLBUTTONUP => {
            crate::acrylic::set_moving(hwnd, false);
        }
        WM_MOVING => {
            crate::acrylic::set_moving(hwnd, true);
            if let Some((x, y)) = DRAG_ANCHOR.get() {
                let mut cursor = Point::default();
                if lparam != 0 && GetCursorPos(&mut cursor) != 0 {
                    // WM_MOVING 提供可写的屏幕物理像素矩形，便签客户区铺满整窗。
                    let rect = &mut *(lparam as *mut Rect);
                    let dx = cursor.x - x - rect.left;
                    let dy = cursor.y - y - rect.top;
                    rect.left += dx;
                    rect.right += dx;
                    rect.top += dy;
                    rect.bottom += dy;
                    return 1;
                }
            }
        }
        // 跨 DPI 时由系统接管新尺寸和抓取位置，旧物理像素偏移已失效。
        WM_DPICHANGED => DRAG_ANCHOR.set(None),
        WM_SIZING => {
            // 8 向缩放进入同色 tint 轻量态，避免 Acrylic 逐帧重算掉帧。
            crate::acrylic::set_moving(hwnd, true);
        }
        WM_EXITSIZEMOVE => {
            DRAG_ANCHOR.set(None);
            crate::acrylic::set_moving(hwnd, false);
        }
        // 透明纸面会让 DWM/DefWindowProc 绘制的原生非客户区透出来。即便已摘除
        // WS_CAPTION，系统仍可能沿用建窗时的标题栏缓存；这里显式拦截非客户区
        // 绘制，同时保留 WM_NCACTIVATE 的激活语义（-1 只跳过非客户区重绘）。
        WM_NCPAINT | WM_NCUAHDRAWCAPTION | WM_NCUAHDRAWFRAME => return 0,
        WM_NCACTIVATE => lparam = -1,
        WM_NCDESTROY => {
            PRESS.set(None);
            DRAG_ANCHOR.set(None);
            crate::acrylic::reset();
            RemoveWindowSubclass(hwnd, widget_frame_proc, subclass_id);
        }
        _ => {}
    }
    DefSubclassProc(hwnd, message, wparam, lparam)
}

/// 便签「固定」的窗口层副作用（2026-09-29）。
///
/// 「显示桌面」（任务栏右下角按钮 / Win+D，shell 的 ToggleDesktop）有两层效果：
///
/// 1. **最小化**：shell 只最小化「带系统菜单」的窗口。tao 在 `to_window_styles`
///    里给所有窗口无条件加 `WS_SYSMENU`（`skip_taskbar` 只调
///    `ITaskbarList::DeleteTab`，管不到这件事）——清掉
///    `WS_SYSMENU / WS_MINIMIZEBOX / WS_MAXIMIZEBOX` 即可豁免最小化
///    （实测：不清理时 Win+D 后 `IsIconic=true`、窗口被搬到 -32000,-32000；
///    清理后同样触发，`IsIconic` 恒 false、rect 不变）。
/// 2. **全局飞出动画**：DWM 合成层的 sweep 动画会扫过所有**顶层**窗口——窗口
///    状态不变但像素被带走一帧再弹回（用户描述的「隐藏又自动弹出来」）。这条
///    与样式无关：实测（`.tmp/probe-toplevel-exempt.ps1`，品红测试窗 + 像素级
///    变化统计 + 对照窗必须被最小化才算一轮有效）清 SYSMENU、`DeleteTab`、
///    `WS_EX_TOOLWINDOW`、`WS_EX_NOACTIVATE`、`DWMWA_TRANSITIONS_FORCEDISABLED`、
///    `DWMWA_DISALLOW_PEEK`、`DWMWA_EXCLUDED_FROM_PEEK` 及其任意组合，sweep 一律
///    照扫（像素签名 1 → 0）。
///    **唯一豁免**：把 Progman 设为窗口的 **owner**（`SetWindowLongPtr(GWLP_HWNDPARENT,
///    progman)`，注意不是 `SetParent`）——窗口仍是顶层 popup，但 shell 的 sweep
///    不再收它（同轮对照窗被最小化、测试窗逐帧像素零变化，`.tmp` 探针实测）。
///    这不改变 Z 序层级：锁定后的便签依然是「可被应用窗口盖住」的普通窗口。
///
/// - `locked=false`：清 owner + 恢复 tao 默认样式位 + `set_skip_taskbar(false)`
///   （AddTab 重新注册任务栏），显示桌面时便签跟其他窗口一起被最小化
///   （「正常状态全部隐藏」），任务栏出现按钮可供找回。
/// - `locked=true`：`set_skip_taskbar(true)`（DeleteTab）+ 清可最小化样式 +
///   owner=Progman。Acrylic 不需要动：窗口始终是顶层，SWCA 照常可用
///   （2026-09-29 之前那套「挂成 Progman 子窗口」的做法才会黑死玻璃纸面）。
///
/// 幂等可重复调用；窗口不存在（便签未开启）时 no-op。
pub fn set_widget_locked(app: &AppHandle, locked: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let Some(window) = app.get_webview_window(WIDGET_LABEL) else {
            return Ok(());
        };
        // 任务栏注册决定 ToggleDesktop 是否收这个窗：skip_taskbar(true) 走
        // ITaskbarList::DeleteTab，被删 tab 的窗口会被「显示桌面」跳过
        // （实测：未固定的便签 Win+D 从不被最小化，同进程主窗每轮都收）。
        // 未固定要「跟其他窗口一起隐藏」就必须 AddTab 开回来（skip=false，
        // 任务栏会出现便签按钮，语义是普通窗口）；固定态保持 skip=true。
        window.set_skip_taskbar(locked).map_err(|error| error.to_string())?;
        let hwnd = window.hwnd().map_err(|error| error.to_string())?.0 as isize;
        unsafe { apply_widget_locked(hwnd, locked) }?;
        // 样式位/owner 变过之后强制 wry 按当前客户区重算 webview bounds。
        force_webview_bounds_resync(&window);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, locked);
        Ok(())
    }
}

#[cfg(target_os = "windows")]
thread_local! {
    // 最近一次裁切的几何 (w, h, diameter)；diameter=0 为直角哨兵。
    // 同步命令与窗口消息都在 WebView 的 UI 线程执行（同 acrylic.rs 的前提），
    // thread_local 安全；建窗、Resized/ScaleFactorChanged 与圆角命令共用。
    static APPLIED_REGION: Cell<Option<(i32, i32, i32)>> = const { Cell::new(None) };
    /// 当前生效的圆角（逻辑像素）：建窗/命令写入，窗口事件按其重裁。
    static ACTIVE_CORNER_RADIUS: Cell<f64> =
        const { Cell::new(WIDGET_DEFAULT_CORNER_RADIUS) };
}

/// 按当前激活圆角重裁窗口区域（UI 线程调用）。
#[cfg(target_os = "windows")]
fn reapply_widget_region(window: &WebviewWindow) {
    let radius = ACTIVE_CORNER_RADIUS.with(Cell::get);
    APPLIED_REGION.with(|cache| apply_widget_region(window, cache, radius));
}

/// 便签的 Acrylic 背板独立于 WebView。裁切整扇窗口才能让背板和纸面共用圆角。
/// `radius` 为逻辑像素；0 表示直角——显式清除窗口区域（直径 clamp 至少留
/// 1px 圆度，表达不了真直角）。
#[cfg(target_os = "windows")]
fn apply_widget_region(
    window: &WebviewWindow,
    applied: &Cell<Option<(i32, i32, i32)>>,
    radius: f64,
) {
    let (Ok(hwnd), Ok(size), Ok(scale)) =
        (window.hwnd(), window.outer_size(), window.scale_factor())
    else {
        return;
    };
    let (width, height) = (size.width as i32, size.height as i32);
    if width < 2 || height < 2 {
        return;
    }
    let diameter = if radius <= 0.0 {
        0
    } else {
        ((2.0 * radius * scale).round() as i32).clamp(1, width.min(height))
    };
    let geometry = (width, height, diameter);
    if applied.get() == Some(geometry) {
        return;
    }

    use widget_lock_ffi::*;
    let hwnd = hwnd.0 as isize;
    unsafe {
        if diameter == 0 {
            // 直角：SetWindowRgn 传 NULL 整体移除裁切区域。
            applied.set(Some(geometry));
            if SetWindowRgn(hwnd, 0, 1) == 0 {
                applied.set(None);
                eprintln!("widget: SetWindowRgn(NULL) failed");
            }
        } else {
            // 裁切弧相对纸面 CSS 圆弧同心外扩 1 物理像素（矩形四边各 ±1、直径 +2，
            // 圆心不变）：GDI region 无抗锯齿，硬切线必须落在纸面 AA 渐变边缘
            // 外侧的全透明区，否则会逐像素切进半透明弧线，四角留下锯齿并露出
            // 原生背板。外扩后纸面抗锯齿边完整保留、与 Acrylic 背板自然衔接，
            // 硬切线穿过 alpha=0 像素不可见。宽高两端各多留 1 幻影列/行，与旧
            // 「+1 保留末行末列」口径一致（窗外区域无像素，无副作用）。
            let region =
                CreateRoundRectRgn(-1, -1, width + 2, height + 2, diameter + 2, diameter + 2);
            if region == 0 {
                eprintln!("widget: CreateRoundRectRgn failed");
            } else {
                // SetWindowRgn 会同步发送窗口消息，先记下尺寸，避免重入时重复裁切。
                applied.set(Some(geometry));
                if SetWindowRgn(hwnd, region, 1) == 0 {
                    // 成功时，区域的所有权由 Windows 接管。
                    DeleteObject(region);
                    applied.set(None);
                    eprintln!("widget: SetWindowRgn failed");
                }
            }
        }
        // SetWindowRgn 会重置 DWM 边框颜色，裁切后重新隐藏描边。
        crate::clock::remove_dwm_border(hwnd);
    }
}

/// 运行期调整整窗圆角（逻辑像素 0–28，0=直角）：只重裁窗口区域，不写库——
/// 落库唯一入口仍是前端 `patchWidgetSettings`（与 `set_widget_glass` 同款
/// 「只应用、不持久」范式；前端 applyWidgetAppearance 按值去重后调用）。
pub fn set_widget_corner_radius(app: &AppHandle, radius: f64) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let Some(window) = app.get_webview_window(WIDGET_LABEL) else {
            return Ok(());
        };
        ACTIVE_CORNER_RADIUS.with(|cell| cell.set(resolve_corner_radius(Some(radius))));
        reapply_widget_region(&window);
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (app, radius);
    Ok(())
}

/// 强制 wry 重算 webview bounds（纸面必须覆盖每一个像素）。
///
/// wry 的 webview bounds 定格在**上一次窗口 resize 时**的客户区口径；我们通过
/// FFI 改窗口样式（清 NC 面样式）或宿主关系时不会触发 wry 的 resize 回调，它
/// 就永远按旧口径把 webview 摆小一圈——之前被 SWCA 磨砂背板盖住看不见，清掉
/// acrylic 后以黑框显形（2026-09-29 用户报告「两边多出区域」）。做一次 1px
/// `SetWindowPos` resize 往返逼它重算。
///
/// 必须用 FFI 的物理尺寸：tauri `set_size` 的 Size 语义要过 DPI 上下文换算，
/// 会把窗口越改越大（踩过）。flags = SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE。
#[cfg(target_os = "windows")]
fn force_webview_bounds_resync(window: &WebviewWindow) {
    let Ok(size) = window.outer_size() else {
        return;
    };
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let (width, height) = (size.width as i32, size.height as i32);
    if width < 4 || height < 4 {
        return;
    }
    use widget_lock_ffi::*;
    unsafe {
        SetWindowPos(hwnd.0 as isize, 0, 0, 0, width - 1, height - 1, 0x16);
        SetWindowPos(hwnd.0 as isize, 0, 0, 0, width, height, 0x16);
    }
}

#[cfg(target_os = "windows")]
mod widget_lock_ffi {
    pub const GWL_STYLE: i32 = -16;
    pub const WS_CAPTION: u32 = 0x00C0_0000;

    #[repr(C)]
    pub struct StyleStruct {
        pub old_style: u32,
        pub new_style: u32,
    }

    pub unsafe fn refresh_frame(hwnd: isize) {
        const SWP_NOSIZE: u32 = 0x0001;
        const SWP_NOMOVE: u32 = 0x0002;
        const SWP_NOZORDER: u32 = 0x0004;
        const SWP_NOACTIVATE: u32 = 0x0010;
        const SWP_FRAMECHANGED: u32 = 0x0020;
        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED;
        SetWindowPos(hwnd, 0, 0, 0, 0, 0, flags);
    }

    #[derive(Default)]
    #[repr(C)]
    pub struct Point {
        pub x: i32,
        pub y: i32,
    }

    #[repr(C)]
    pub struct Rect {
        pub left: i32,
        pub top: i32,
        pub right: i32,
        pub bottom: i32,
    }

    /// EnumWindows 回调签名（`WNDENUMPROC`）：返回 0 停止枚举。
    pub type EnumWindowsProc = unsafe extern "system" fn(isize, isize) -> i32;
    pub type SubclassProc =
        unsafe extern "system" fn(isize, u32, usize, isize, usize, usize) -> isize;

    #[link(name = "user32")]
    extern "system" {
        pub fn GetCursorPos(point: *mut Point) -> i32;
        pub fn GetWindowLongPtrW(hwnd: isize, index: i32) -> isize;
        pub fn SetWindowLongPtrW(hwnd: isize, index: i32, value: isize) -> isize;
        pub fn EnumWindows(callback: EnumWindowsProc, param: isize) -> i32;
        pub fn GetClassNameW(hwnd: isize, buffer: *mut u16, max_count: i32) -> i32;
        pub fn SetWindowPos(
            hwnd: isize,
            after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
        pub fn SetWindowRgn(hwnd: isize, region: isize, redraw: i32) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        pub fn CreateRoundRectRgn(
            left: i32,
            top: i32,
            right: i32,
            bottom: i32,
            ellipse_width: i32,
            ellipse_height: i32,
        ) -> isize;
        pub fn DeleteObject(object: isize) -> i32;
    }

    #[link(name = "comctl32")]
    extern "system" {
        pub fn SetWindowSubclass(hwnd: isize, proc: SubclassProc, id: usize, data: usize) -> i32;
        pub fn RemoveWindowSubclass(hwnd: isize, proc: SubclassProc, id: usize) -> i32;
        pub fn DefSubclassProc(hwnd: isize, message: u32, wparam: usize, lparam: isize) -> isize;
    }
}

/// 找桌面宿主 Progman 的窗口句柄。
///
/// 不用 `FindWindowW("Progman", ..)`：本机实测该调用恒返回 0（原因未明，
/// 2026-09-29 探针实锤），必须走 `EnumWindows` + 类名比对。
#[cfg(target_os = "windows")]
fn find_progman() -> isize {
    use widget_lock_ffi::*;

    // EnumWindows 回调是 extern "system" fn；用栈上变量传结果，不引入全局状态。
    struct Probe {
        found: isize,
    }
    unsafe extern "system" fn callback(hwnd: isize, param: isize) -> i32 {
        let probe = &mut *(param as *mut Probe);
        let mut buffer = [0u16; 64];
        let len = GetClassNameW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32);
        // "Progman" 的 UTF-16 编码（长度 7）
        const EXPECTED: [u16; 7] = [80, 114, 111, 103, 109, 97, 110];
        if len == 7 && buffer[..7] == EXPECTED {
            probe.found = hwnd;
            return 0; // 找到即停
        }
        1
    }

    let mut probe = Probe { found: 0 };
    unsafe {
        EnumWindows(callback, &mut probe as *mut Probe as isize);
    }
    probe.found
}

#[cfg(target_os = "windows")]
unsafe fn apply_widget_locked(hwnd: isize, locked: bool) -> Result<(), String> {
    use widget_lock_ffi::*;

    const GWLP_HWNDPARENT: i32 = -8;
    const WS_MAXIMIZEBOX: isize = 0x0001_0000;
    const WS_MINIMIZEBOX: isize = 0x0002_0000;
    const WS_SYSMENU: isize = 0x0008_0000;
    const WS_THICKFRAME: isize = 0x0004_0000;

    // ToggleDesktop 按系统菜单筛选。锁定只调整这三位，保留窗口的缩放样式。
    // 注意：不能改调 tao set_resizable（前端也不再调 setResizable），tao 会重写整组
    // GWL_STYLE 把 WS_SYSMENU 加回来；这里用 FFI 精准只维护 WS_THICKFRAME。
    const MINIMIZE_MASK: isize = WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;
    let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
    let mut next_style = style & !MINIMIZE_MASK;
    if !locked {
        next_style |= WS_SYSMENU | WS_MINIMIZEBOX | WS_THICKFRAME;
    } else {
        next_style &= !WS_THICKFRAME;
    }
    if next_style != style {
        SetWindowLongPtrW(hwnd, GWL_STYLE, next_style);
        refresh_frame(hwnd);
    }

    // ---- owner：固定 → Progman（免 sweep 动画）；解锁 → 清 owner ----
    // GWLP_HWNDPARENT 对顶层窗口即「owner」语义（不是 SetParent 的父子关系），
    // 窗口不会变成子窗口，Z 序与合成行为保持顶层窗口语义。
    let progman = find_progman();
    if locked {
        if progman != 0 && GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT) != progman {
            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, progman);
        }
    } else if GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT) != 0 {
        SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
    }
    Ok(())
}

/// 存档尺寸 → 合法窗口尺寸。缺字段走默认值，有值则夹进区间。
fn resolve_size(saved_w: Option<f64>, saved_h: Option<f64>) -> LogicalSize<f64> {
    LogicalSize::new(
        saved_w
            .filter(|value| value.is_finite())
            .unwrap_or(WIDGET_DEFAULT_WIDTH)
            .clamp(WIDGET_MIN_WIDTH, WIDGET_MAX_WIDTH),
        saved_h
            .filter(|value| value.is_finite())
            .unwrap_or(WIDGET_DEFAULT_HEIGHT)
            .clamp(WIDGET_MIN_HEIGHT, WIDGET_MAX_HEIGHT),
    )
}

/// 版本升级后，小窗可能仍保留旧布局时代的尺寸（例如横版时代的 360 宽，
/// 或早于尺寸区间收窄前的存档）。重新显示前把两维各自夹进当前合法区间，
/// 并固定右下角，避免尺寸变化后跑出屏幕。
///
/// 注意：宽度现在归用户管（manual 模式），所以这里只做"夹取"，
/// 不再像早期那样把宽度强行拉回某个固定值。
fn normalize_existing_widget_size(window: &WebviewWindow) -> tauri::Result<()> {
    let scale = window.scale_factor()?;
    let size = window.outer_size()?.to_logical::<f64>(scale);
    let position = window.outer_position()?.to_logical::<f64>(scale);
    let width = size.width.clamp(WIDGET_MIN_WIDTH, WIDGET_MAX_WIDTH);
    let height = size.height.clamp(WIDGET_MIN_HEIGHT, WIDGET_MAX_HEIGHT);
    if (width - size.width).abs() < 1.0 && (height - size.height).abs() < 1.0 {
        return Ok(());
    }

    window.set_size(LogicalSize::new(width, height))?;
    window.set_position(LogicalPosition::new(
        position.x + size.width - width,
        position.y + size.height - height,
    ))?;
    Ok(())
}

/// 触发便签「淡出隐藏」流程（方案书 widget-ux-polish-plan-2026-09-08.md W2-2）：
/// 1. emit `widget-hide-request` 到 widget 窗，前端复用 `.is-closing` 播 360ms 淡出；
/// 2. 前端播完后 invoke `hide_widget_window`（commands/widget.rs）执行真正 hide；
/// 3. 这里同时起 500ms 兜底线程——WebView 卡死 / 事件丢失时直接 hide，
///    宁可硬切不可失灵。
///
/// 返回是否找到了窗口（调用方据此决定是否需要建窗）。
pub fn request_widget_hide(app: &AppHandle) -> bool {
    let Some(window) = app.get_webview_window(WIDGET_LABEL) else {
        return false;
    };
    if !window.is_visible().unwrap_or(false) {
        return true; // 已隐藏，视为成功
    }
    if let Err(error) = app.emit_to(WIDGET_LABEL, "widget-hide-request", ()) {
        eprintln!("widget hide-request emit failed: {error}");
        let _ = window.hide();
        return true;
    }
    let fallback = window;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(500));
        if fallback.is_visible().unwrap_or(false) {
            let _ = fallback.hide();
        }
    });
    true
}

/// 切换小窗可见性；窗口不存在时按需创建。返回切换后是否可见。
/// 托盘菜单路径：同时持久化 enabled，重启后按此恢复。
/// 显隐均走事件驱动的前端动效（W2-2）：show 后 emit `widget-shown`
/// 让前端重播 drop-in；hide 走 `request_widget_hide` 淡出。
pub fn toggle_widget_window(app: &AppHandle) -> tauri::Result<bool> {
    if let Some(window) = app.get_webview_window(WIDGET_LABEL) {
        let visible = window.is_visible().unwrap_or(false);
        if visible {
            persist_widget_enabled(app, false);
            request_widget_hide(app);
        } else {
            normalize_existing_widget_size(&window)?;
            window.show()?;
            window.set_focus()?;
            let _ = app.emit_to(WIDGET_LABEL, "widget-shown", ());
            persist_widget_enabled(app, true);
        }
        return Ok(!visible);
    }
    persist_widget_enabled(app, true);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = create_widget_window(&app) {
            eprintln!("widget window creation failed: {error}");
        }
    });
    Ok(true)
}

pub fn is_widget_visible(app: &AppHandle) -> bool {
    app.get_webview_window(WIDGET_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false)
}

/// 保存坐标落在任一显示器逻辑矩形内则恢复，否则兜底主屏右下角。
/// monitor.size 含任务栏，无 work-area API，底部留边距近似。
///
/// `size` 必须是本次实际建窗尺寸（而不是默认值常量）：恢复一个被拉到 480×560
/// 的便签时，用默认尺寸算收敛边界会把它推出屏幕右下角。
fn resolve_position(
    app: &AppHandle,
    saved_x: Option<f64>,
    saved_y: Option<f64>,
    size: LogicalSize<f64>,
) -> LogicalPosition<f64> {
    let monitors = app.available_monitors().unwrap_or_default();

    if let (Some(x), Some(y)) = (saved_x, saved_y) {
        for monitor in &monitors {
            let scale = monitor.scale_factor();
            let left = monitor.position().x as f64 / scale;
            let top = monitor.position().y as f64 / scale;
            let right = left + monitor.size().width as f64 / scale;
            let bottom = top + monitor.size().height as f64 / scale;
            if x >= left && y >= top && x < right && y < bottom {
                // 存档可能是旧版更宽 / 更矮窗口下的坐标，按当前尺寸收敛进边界
                return LogicalPosition::new(
                    x.min(right - size.width - EDGE_MARGIN),
                    y.min(bottom - size.height - TASKBAR_MARGIN),
                );
            }
        }
    }

    let fallback = monitors
        .iter()
        .find(|monitor| monitor.position().x == 0 && monitor.position().y == 0)
        .or(monitors.first());
    let Some(monitor) = fallback else {
        return LogicalPosition::new(EDGE_MARGIN, EDGE_MARGIN);
    };
    let scale = monitor.scale_factor();
    let left = monitor.position().x as f64 / scale;
    let top = monitor.position().y as f64 / scale;
    let width = monitor.size().width as f64 / scale;
    let height = monitor.size().height as f64 / scale;
    LogicalPosition::new(
        left + width - size.width - EDGE_MARGIN,
        top + height - size.height - TASKBAR_MARGIN,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    static SEQ: AtomicU32 = AtomicU32::new(0);

    fn temp_db() -> (std::path::PathBuf, Database) {
        let seq = SEQ.fetch_add(1, Ordering::Relaxed);
        let path: PathBuf = std::env::temp_dir().join(format!(
            "torder-widget-settings-{}-{}.db",
            std::process::id(),
            seq
        ));
        let db = Database::initialize(path.clone()).expect("init temp db");
        (path, db)
    }

    fn cleanup(path: &PathBuf) {
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(PathBuf::from(format!(
                "{}{}",
                path.display(),
                suffix
            )));
        }
    }

    fn settings_change_count(db: &Database) -> i64 {
        db.connect()
            .expect("connect")
            .query_row(
                "SELECT COUNT(*) FROM sync_changes WHERE entity = 'settings' AND object_id = 'widget'",
                [],
                |row| row.get(0),
            )
            .expect("count sync_changes")
    }

    #[test]
    fn private_geometry_patch_does_not_create_sync_changes() {
        let (path, db) = temp_db();
        let mut conn = db.connect().expect("connect");

        patch_widget_settings_on_connection(&mut conn, &json!({ "noteTheme": "frost" }))
            .expect("patch appearance");
        assert_eq!(settings_change_count(&db), 1);

        // 写几何与私有字段：本地 settings 落库，但不同步上云、不新增 revision。
        patch_widget_settings_on_connection(
            &mut conn,
            &json!({ "x": 100, "y": 200, "w": 360, "anchorDate": "2026-12-26", "locked": true }),
        )
        .expect("patch private fields");
        assert_eq!(settings_change_count(&db), 1);

        let stored: String = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'widget'",
                [],
                |row| row.get(0),
            )
            .expect("read stored widget json");
        let value: serde_json::Value =
            serde_json::from_str(&stored).expect("valid json");
        assert_eq!(value["x"], json!(100));
        assert_eq!(value["anchorDate"], json!("2026-12-26"));

        // 再次改外观：正常记录一条新的同步变更。
        patch_widget_settings_on_connection(
            &mut conn,
            &json!({ "noteGlassOpacity": 0.65 }),
        )
        .expect("patch opacity");
        assert_eq!(settings_change_count(&db), 2);

        // 圆角是外观偏好（同步白名单内）：改动同样记录同步变更。
        patch_widget_settings_on_connection(&mut conn, &json!({ "noteRadius": 12 }))
            .expect("patch radius");
        assert_eq!(settings_change_count(&db), 3);
        drop(conn);
        cleanup(&path);
    }

    #[test]
    fn default_widget_size_matches_frontend_contract() {
        let size = resolve_size(None, None);
        assert_eq!(size.width, 360.0);
        assert_eq!(size.height, 480.0);
        let clamped = resolve_size(Some(9999.0), Some(9999.0));
        assert_eq!(clamped.width, WIDGET_MAX_WIDTH);
        assert_eq!(clamped.height, WIDGET_MAX_HEIGHT);
        assert_eq!(WIDGET_DEFAULT_CORNER_RADIUS, 20.0);
    }

    #[test]
    fn corner_radius_defaults_and_clamps() {
        // 缺失/非法 → 默认 20；越界夹到 0–28；0 是合法的直角值。
        assert_eq!(resolve_corner_radius(None), 20.0);
        assert_eq!(resolve_corner_radius(Some(f64::NAN)), 20.0);
        assert_eq!(resolve_corner_radius(Some(0.0)), 0.0);
        assert_eq!(resolve_corner_radius(Some(-5.0)), 0.0);
        assert_eq!(resolve_corner_radius(Some(28.0)), 28.0);
        assert_eq!(resolve_corner_radius(Some(40.0)), 28.0);
    }
}
