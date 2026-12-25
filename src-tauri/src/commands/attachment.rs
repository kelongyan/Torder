use std::collections::HashMap;

use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::db::attachment_repository::AttachmentRepository;
use crate::db::Database;
use crate::models::{
    Attachment, AttachmentDiagnostics, AttachmentOrphanCleanupResult, AttachmentPreview,
    AttachmentTransferStatus, CreateAttachmentInput, CreateWebLinkAttachmentInput,
};
use crate::attachment_preview;

#[tauri::command]
pub fn list_task_attachments(
    app: AppHandle,
    database: State<'_, Database>,
    task_id: String,
) -> Result<Vec<Attachment>, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    AttachmentRepository::new(&database)
        .list_by_task(&data_dir, &task_id)
        .map_err(|error| error.to_string())
}

/// F1 · T-15：一次取回 `task_id -> 附件数` 映射，供列表页各行查表（避免 N+1）。
#[tauri::command]
pub fn count_task_attachments(
    database: State<'_, Database>,
) -> Result<HashMap<String, i64>, String> {
    AttachmentRepository::new(&database)
        .count_by_tasks()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn add_managed_attachment(
    app: AppHandle,
    database: State<'_, Database>,
    input: CreateAttachmentInput,
) -> Result<Attachment, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    AttachmentRepository::new(&database)
        .create_managed(&data_dir, input)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn add_local_attachment_reference(
    database: State<'_, Database>,
    input: CreateAttachmentInput,
) -> Result<Attachment, String> {
    AttachmentRepository::new(&database)
        .create_local_reference(input)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn add_web_link_attachment(
    database: State<'_, Database>,
    input: CreateWebLinkAttachmentInput,
) -> Result<Attachment, String> {
    AttachmentRepository::new(&database)
        .create_web_link(input)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_attachment(database: State<'_, Database>, id: String) -> Result<(), String> {
    AttachmentRepository::new(&database)
        .soft_delete(&id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn open_attachment(
    app: AppHandle,
    database: State<'_, Database>,
    id: String,
) -> Result<(), String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    let path = AttachmentRepository::new(&database)
        .resolve_local_path(&data_dir, &id)
        .map_err(|error| error.to_string())?;
    app.opener()
        .open_path(path.display().to_string(), None::<String>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn reveal_attachment(
    app: AppHandle,
    database: State<'_, Database>,
    id: String,
) -> Result<(), String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    let path = AttachmentRepository::new(&database)
        .resolve_local_path(&data_dir, &id)
        .map_err(|error| error.to_string())?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn get_attachment_transfer_status(
    database: State<'_, Database>,
) -> Result<AttachmentTransferStatus, String> {
    AttachmentRepository::new(&database)
        .transfer_status()
        .map_err(|error| error.to_string())
}

/// C-03：附件诊断计数（托管体积 / 孤儿 / 待同步四态），数据页维护行展示。
#[tauri::command]
pub fn get_attachment_diagnostics(
    database: State<'_, Database>,
) -> Result<AttachmentDiagnostics, String> {
    AttachmentRepository::new(&database)
        .diagnostics()
        .map_err(|error| error.to_string())
}

/// C-03：手动清理孤儿附件 blob（与同步清理同口径：无引用且超过 30 天）。
/// 返回清理的 blob 数与字节数；删除文件不可逆，前端需先经确认框。
#[tauri::command]
pub fn cleanup_orphan_attachment_blobs(
    app: AppHandle,
    database: State<'_, Database>,
) -> Result<AttachmentOrphanCleanupResult, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    let (blobs_removed, bytes_removed) = AttachmentRepository::new(&database)
        .cleanup_orphan_blobs(&data_dir, 30)
        .map_err(|error| error.to_string())?;
    Ok(AttachmentOrphanCleanupResult {
        blobs_removed,
        bytes_removed,
    })
}

/// B-07：图片附件应用内预览。只返回 `data:` URL，不暴露本机路径；
/// 非图片、超大或缺失文件的失败原因直接给用户看（前端 toast/内联提示）。
#[tauri::command]
pub fn read_attachment_preview(
    app: AppHandle,
    database: State<'_, Database>,
    id: String,
) -> Result<AttachmentPreview, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    let repository = AttachmentRepository::new(&database);
    let attachment = repository
        .get(&data_dir, &id)
        .map_err(|error| error.to_string())?;
    if attachment.kind == "webLink" {
        return Err("链接附件请直接打开".to_owned());
    }
    let mime = attachment
        .mime_type
        .clone()
        .ok_or_else(|| "该文件类型暂不支持应用内预览".to_owned())?;
    let path = repository
        .resolve_local_path(&data_dir, &id)
        .map_err(|error| error.to_string())?;
    let data_url =
        attachment_preview::build_data_url(&path, &mime, attachment_preview::MAX_PREVIEW_BYTES)?;
    Ok(AttachmentPreview {
        id: attachment.id,
        name: attachment.display_name,
        mime,
        data_url,
    })
}
