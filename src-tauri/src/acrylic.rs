//! SWCA（SetWindowCompositionAttribute）Acrylic 自实现——便签磨砂专用。
//!
//! 不用 window-vibrancy 0.6 的 `apply_acrylic`：该实现在 Windows build ≥ 22523
//! （Win11 22H2+）改走 `DWMWA_SYSTEMBACKDROP_TYPE`（DWMSBT_TRANSIENTWINDOW）
//! 路线，完全忽略传入的 tint color——透明度旋钮失效，且系统背板对无边框
//! 透明窗大概率不渲染。SWCA 的 `ACCENT_ENABLE_ACRYLICBLURBEHIND`
//! （Win10 1809+，覆盖全部 Win11）真正尊重 GradientColor 的 alpha 通道，
//! 旋钮全程可调。已知代价：Win10 v1903+ / Win11 拖动/改变窗口大小时会逐帧
//! 重算模糊并掉帧。手动移动与 8 向缩放（WM_MOVING / WM_SIZING）期间切到同色
//! `ACCENT_ENABLE_TRANSPARENTGRADIENT` 轻量态：保留同一 GradientColor 冰蓝/深色 tint
//! 与 alpha（不变色、不切不透明实色纸面），仅暂停逐帧模糊重算，退出系统尺寸/移动
//! 循环（WM_EXITSIZEMOVE）后恢复 Acrylic。
//!
//! 实现范式照搬 window-vibrancy 0.6 `windows.rs`：`SetWindowCompositionAttribute`
//! 是未公开 API（不在公开头文件/导入库中），从 user32.dll 动态解析。

use core::ffi::{c_char, c_void};
use std::cell::Cell;

/// `WINDOWCOMPOSITIONATTRIBDATA.attrib`：WCA_ACCENT_POLICY。
const WCA_ACCENT_POLICY: u32 = 0x13;

/// AccentState：关闭窗口合成特效，恢复默认。
const ACCENT_DISABLED: u32 = 0;
/// AccentState：透明渐变（保留 GradientColor 的 tint，但不逐帧重算 Acrylic 模糊）。
const ACCENT_ENABLE_TRANSPARENTGRADIENT: u32 = 2;
/// AccentState：Acrylic 模糊 + tint 打底。
const ACCENT_ENABLE_ACRYLICBLURBEHIND: u32 = 4;
/// 让 Acrylic 背板沿 SetWindowRgn 设置的窗口区域裁切。
const ACCENT_CLIP_TO_WINDOW_REGION: u32 = 0x10;

thread_local! {
    // 单例便签的同步设置命令和窗口消息都在 WebView 的 UI 线程执行。
    static TINT: Cell<Option<u32>> = const { Cell::new(None) };
    static MOVING: Cell<bool> = const { Cell::new(false) };
}

#[repr(C)]
struct AccentPolicy {
    accent_state: u32,
    accent_flags: u32,
    /// AABBGGRR 内存序打包：R | G<<8 | B<<16 | A<<24。
    gradient_color: u32,
    animation_id: u32,
}

#[repr(C)]
struct WindowCompositionAttribData {
    attrib: u32,
    pv_data: *mut c_void,
    cb_data: usize,
}

type SetWindowCompositionAttributeFn =
    unsafe extern "system" fn(isize, *mut WindowCompositionAttribData) -> i32;

extern "system" {
    #[link_name = "GetModuleHandleA"]
    fn get_module_handle_a(name: *const c_char) -> isize;
    #[link_name = "GetProcAddress"]
    fn get_proc_address(module: isize, name: *const c_char) -> isize;
}

/// 对指定 HWND 启用 SWCA Acrylic 模糊。
///
/// `tint` 为 (r, g, b, a)，alpha 通道直接生效（透明度旋钮 0–1 折算 0–255）。
/// SWCA acrylic 不接受 alpha=0（系统会抬为 1），此处对齐该行为。
pub fn apply_acrylic(hwnd: isize, tint: (u8, u8, u8, u8)) -> Result<(), String> {
    let (r, g, b, alpha) = tint;
    let alpha = if alpha == 0 { 1 } else { alpha };
    let gradient_color =
        u32::from(r) | (u32::from(g) << 8) | (u32::from(b) << 16) | (u32::from(alpha) << 24);
    apply_glass(hwnd, gradient_color, MOVING.get())?;
    TINT.set(Some(gradient_color));
    Ok(())
}

fn apply_glass(hwnd: isize, gradient_color: u32, moving: bool) -> Result<(), String> {
    set_accent(hwnd, accent_policy(gradient_color, moving))
}

fn accent_policy(gradient_color: u32, moving: bool) -> AccentPolicy {
    let accent_state = if moving {
        ACCENT_ENABLE_TRANSPARENTGRADIENT
    } else {
        ACCENT_ENABLE_ACRYLICBLURBEHIND
    };
    AccentPolicy {
        accent_state,
        accent_flags: ACCENT_CLIP_TO_WINDOW_REGION,
        gradient_color,
        animation_id: 0,
    }
}

pub fn set_moving(hwnd: isize, moving: bool) {
    // WM_MOVING 每帧触发，仅在首帧和退出时切换；两种状态共用同一 tint，
    // 避免之前 BLURBEHIND + flag 2 把浅色/深色纸面压成灰色或黑色。
    if MOVING.replace(moving) == moving {
        return;
    }
    if let Some(tint) = TINT.get() {
        if let Err(error) = apply_glass(hwnd, tint, moving) {
            eprintln!("widget glass (moving={moving}): {error}");
        }
    }
}

pub fn reset() {
    TINT.set(None);
    MOVING.set(false);
}

/// 关闭 SWCA 特效（ACCENT_DISABLED），恢复默认窗口合成。
pub fn clear_acrylic(hwnd: isize) -> Result<(), String> {
    set_accent(
        hwnd,
        AccentPolicy {
            accent_state: ACCENT_DISABLED,
            accent_flags: 0,
            gradient_color: 0,
            animation_id: 0,
        },
    )?;
    TINT.set(None);
    Ok(())
}

fn set_accent(hwnd: isize, policy: AccentPolicy) -> Result<(), String> {
    // SAFETY：user32.dll 为常驻系统库；按名解析的 SetWindowCompositionAttribute
    // 自 Win10 1809 起稳定存在；调用仅传入本函数栈上结构体的指针，hwnd 由
    // 调用方（Tauri WebviewWindow）保证有效。
    unsafe {
        let user32 = get_module_handle_a(c"user32.dll".as_ptr());
        if user32 == 0 {
            return Err("GetModuleHandleA(user32.dll) failed".to_string());
        }
        let proc_address = get_proc_address(user32, c"SetWindowCompositionAttribute".as_ptr());
        if proc_address == 0 {
            return Err("SetWindowCompositionAttribute not resolvable".to_string());
        }
        let set_window_composition_attribute: SetWindowCompositionAttributeFn =
            core::mem::transmute(proc_address);
        let mut policy = policy;
        let mut attrib_data = WindowCompositionAttribData {
            attrib: WCA_ACCENT_POLICY,
            pv_data: (&mut policy as *mut AccentPolicy).cast::<c_void>(),
            cb_data: core::mem::size_of::<AccentPolicy>(),
        };
        if set_window_composition_attribute(hwnd, &mut attrib_data) == 0 {
            return Err("SetWindowCompositionAttribute call failed".to_string());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moving_uses_same_tint_without_blurbehind_flag() {
        let tint = 0x55FC_F8F4;
        let still = accent_policy(tint, false);
        let moving = accent_policy(tint, true);

        assert_eq!(still.accent_state, ACCENT_ENABLE_ACRYLICBLURBEHIND);
        assert_eq!(moving.accent_state, ACCENT_ENABLE_TRANSPARENTGRADIENT);
        assert_eq!(moving.accent_flags, ACCENT_CLIP_TO_WINDOW_REGION);
        assert_eq!(moving.gradient_color, tint);
    }
}
