use tauri::{AppHandle, State};

use crate::db::focus_session_repository::FocusSessionRepository;
use crate::db::Database;
use crate::models::{CreateFocusSessionInput, FocusSession};
use crate::runtime::notifier;

/// 专注结束系统通知（阶段 A / T-02 一期）。
///
/// 前端计时到期后调用；发送权威在 Rust notifier（P0-02 红线），
/// 且受设置「系统通知」开关门控（关闭时静默成功）。
#[tauri::command]
pub fn notify_focus_finished(app: AppHandle, database: State<'_, Database>) -> Result<(), String> {
    let connection = database
        .connect()
        .map_err(|error| format!("db open: {error}"))?;
    notifier::send_focus_finished_notification(&app, &connection)
}

/// C-05：记录一轮完成的专注会话。设备私有，不进同步。
/// 同 started_at 重复写入（双窗口竞态）返回 null，前端静默跳过。
#[tauri::command]
pub fn create_focus_session(
    database: State<'_, Database>,
    input: CreateFocusSessionInput,
) -> Result<Option<FocusSession>, String> {
    FocusSessionRepository::new(&database)
        .create(input)
        .map_err(|error| error.to_string())
}

/// C-05：最近 `days` 天的专注会话，按结束时间倒序。
#[tauri::command]
pub fn list_focus_sessions(
    database: State<'_, Database>,
    days: i64,
) -> Result<Vec<FocusSession>, String> {
    FocusSessionRepository::new(&database)
        .list(days)
        .map_err(|error| error.to_string())
}
