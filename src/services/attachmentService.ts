import { invoke, isTauri } from "@tauri-apps/api/core";
import type {
  Attachment,
  AttachmentDiagnostics,
  AttachmentOrphanCleanupResult,
  AttachmentPreview,
  AttachmentTransferStatus,
  CreateAttachmentInput,
  CreateWebLinkAttachmentInput,
} from "../types/database";
import {
  addBrowserLocalAttachmentReference,
  addBrowserManagedAttachment,
  addBrowserWebLinkAttachment,
  countBrowserTaskAttachments,
  deleteBrowserAttachment,
  getBrowserAttachmentDiagnostics,
  getBrowserAttachmentTransferStatus,
  getBrowserAttachmentPreview,
  listBrowserTaskAttachments,
} from "./browserAttachmentMock";

export function listTaskAttachments(taskId: string): Promise<Attachment[]> {
  if (!isTauri()) {
    return Promise.resolve(listBrowserTaskAttachments(taskId));
  }
  return invoke<Attachment[]>("list_task_attachments", { taskId });
}

/** F1 · T-15：一次取回 `task_id -> 附件数` 映射，列表页各行查表用（避免 N+1）。 */
export function countTaskAttachments(): Promise<Record<string, number>> {
  if (!isTauri()) {
    return Promise.resolve(countBrowserTaskAttachments());
  }
  return invoke<Record<string, number>>("count_task_attachments");
}

export async function addManagedAttachment(
  input: CreateAttachmentInput,
): Promise<Attachment> {
  if (!isTauri()) {
    return Promise.resolve(addBrowserManagedAttachment(input));
  }
  return invoke<Attachment>("add_managed_attachment", { input });
}

export async function addLocalAttachmentReference(
  input: CreateAttachmentInput,
): Promise<Attachment> {
  if (!isTauri()) {
    return Promise.resolve(addBrowserLocalAttachmentReference(input));
  }
  return invoke<Attachment>("add_local_attachment_reference", { input });
}

export async function addWebLinkAttachment(
  input: CreateWebLinkAttachmentInput,
): Promise<Attachment> {
  if (!isTauri()) {
    return Promise.resolve(addBrowserWebLinkAttachment(input));
  }
  return invoke<Attachment>("add_web_link_attachment", { input });
}

export async function deleteAttachment(id: string): Promise<void> {
  if (!isTauri()) {
    deleteBrowserAttachment(id);
    return Promise.resolve();
  }
  return invoke<void>("delete_attachment", { id });
}

export function openAttachment(id: string): Promise<void> {
  if (!isTauri()) {
    return Promise.reject(new Error("浏览器预览模式不支持打开附件"));
  }
  return invoke<void>("open_attachment", { id });
}

export function revealAttachment(id: string): Promise<void> {
  if (!isTauri()) {
    return Promise.reject(new Error("浏览器预览模式不支持定位附件"));
  }
  return invoke<void>("reveal_attachment", { id });
}

export function getAttachmentTransferStatus(): Promise<AttachmentTransferStatus> {
  if (!isTauri()) {
    return Promise.resolve(getBrowserAttachmentTransferStatus());
  }
  return invoke<AttachmentTransferStatus>("get_attachment_transfer_status");
}

/** B-07：图片附件预览（Rust 读字节转 data URL；mock 返回占位图）。 */
export function readAttachmentPreview(id: string): Promise<AttachmentPreview> {
  if (!isTauri()) {
    try {
      return Promise.resolve(getBrowserAttachmentPreview(id));
    } catch (error) {
      return Promise.reject(error);
    }
  }
  return invoke<AttachmentPreview>("read_attachment_preview", { id });
}

/** C-03：附件诊断计数（数据页维护行展示）。 */
export function getAttachmentDiagnostics(): Promise<AttachmentDiagnostics> {
  if (!isTauri()) {
    return Promise.resolve(getBrowserAttachmentDiagnostics());
  }
  return invoke<AttachmentDiagnostics>("get_attachment_diagnostics");
}

/** C-03：手动清理孤儿附件 blob（不可逆，调用方需先经确认框）。 */
export function cleanupOrphanAttachmentBlobs(): Promise<AttachmentOrphanCleanupResult> {
  if (!isTauri()) {
    return Promise.resolve({ blobsRemoved: 0, bytesRemoved: 0 });
  }
  return invoke<AttachmentOrphanCleanupResult>(
    "cleanup_orphan_attachment_blobs",
  );
}
