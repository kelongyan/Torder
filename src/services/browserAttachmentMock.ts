import type {
  Attachment,
  AttachmentDiagnostics,
  AttachmentPreview,
  AttachmentTransferStatus,
  CreateAttachmentInput,
  CreateWebLinkAttachmentInput,
} from "../types/database";
import { findBrowserTask } from "./browserTaskMock";

let browserAttachments: Attachment[] = [];

export function listBrowserTaskAttachments(taskId: string): Attachment[] {
  return browserAttachments
    .filter(
      (attachment) => attachment.taskId === taskId && !attachment.deletedAt,
    )
    .sort(compareAttachments)
    .map(cloneAttachment);
}

/** F1 · T-15：与 Rust `count_task_attachments` 同口径（未删除附件按任务聚合计数）。 */
export function countBrowserTaskAttachments(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const attachment of browserAttachments) {
    if (attachment.deletedAt) continue;
    counts[attachment.taskId] = (counts[attachment.taskId] ?? 0) + 1;
  }
  return counts;
}

export function addBrowserManagedAttachment(
  input: CreateAttachmentInput,
): Attachment {
  const sourceName = sourcePathName(input.sourcePath);
  const now = new Date().toISOString();
  const attachment: Attachment = {
    ...baseAttachment(input.taskId, now),
    kind: "managed",
    blobId: `browser-blob-${crypto.randomUUID()}`,
    displayName: normalizeDisplayName(input.displayName, sourceName),
    originalName: sourceName,
    contentSha256: "browser-mock",
    sizeBytes: 0,
    mimeType: guessBrowserMimeType(sourceName),
    localRelativePath: null,
    remotePath: null,
    syncState: "uploaded",
    localPath: null,
  };
  browserAttachments = [...browserAttachments, attachment];
  return cloneAttachment(attachment);
}

export function addBrowserLocalAttachmentReference(
  input: CreateAttachmentInput,
): Attachment {
  const sourceName = sourcePathName(input.sourcePath);
  const now = new Date().toISOString();
  const attachment: Attachment = {
    ...baseAttachment(input.taskId, now),
    kind: "localReference",
    displayName: normalizeDisplayName(input.displayName, sourceName),
    originalName: sourceName,
    mimeType: guessBrowserMimeType(sourceName),
    localPath: input.sourcePath,
  };
  browserAttachments = [...browserAttachments, attachment];
  return cloneAttachment(attachment);
}

export function addBrowserWebLinkAttachment(
  input: CreateWebLinkAttachmentInput,
): Attachment {
  const now = new Date().toISOString();
  const attachment: Attachment = {
    ...baseAttachment(input.taskId, now),
    kind: "webLink",
    displayName: normalizeDisplayName(input.displayName, input.url),
    externalUrl: input.url.trim(),
  };
  browserAttachments = [...browserAttachments, attachment];
  return cloneAttachment(attachment);
}

export function deleteBrowserAttachment(id: string): void {
  const index = browserAttachments.findIndex(
    (attachment) => attachment.id === id && !attachment.deletedAt,
  );
  if (index < 0) throw new Error("附件不存在");
  const deletedAt = new Date().toISOString();
  browserAttachments = browserAttachments.map((attachment, attachmentIndex) =>
    attachmentIndex === index
      ? { ...attachment, updatedAt: deletedAt, deletedAt }
      : attachment,
  );
}

export function getBrowserAttachmentTransferStatus(): AttachmentTransferStatus {
  return browserAttachments.reduce<AttachmentTransferStatus>(
    (status, attachment) => {
      if (attachment.deletedAt) return status;
      if (attachment.syncState === "pendingUpload") status.pendingUpload += 1;
      if (attachment.syncState === "pendingDownload")
        status.pendingDownload += 1;
      if (attachment.syncState === "failed") status.failed += 1;
      if (attachment.syncState === "missing") status.missing += 1;
      return status;
    },
    { pendingUpload: 0, pendingDownload: 0, failed: 0, missing: 0 },
  );
}

/** C-03：浏览器 mock 无真实 blob 文件，孤儿恒为 0，计数按内存数据推。 */
export function getBrowserAttachmentDiagnostics(): AttachmentDiagnostics {
  const live = browserAttachments.filter((attachment) => !attachment.deletedAt);
  const managed = live.filter((attachment) => attachment.kind === "managed");
  return {
    managedCount: managed.length,
    managedBytes: managed.reduce((sum, attachment) => sum + (attachment.sizeBytes ?? 0), 0),
    orphanCount: 0,
    orphanBytes: 0,
    ...getBrowserAttachmentTransferStatus(),
  };
}

function baseAttachment(taskId: string, timestamp: string): Attachment {
  if (!findBrowserTask(taskId)) throw new Error("任务不存在");
  return {
    id: `browser-attachment-${crypto.randomUUID()}`,
    taskId,
    kind: "managed",
    blobId: null,
    displayName: "attachment",
    originalName: null,
    externalUrl: null,
    contentSha256: null,
    sizeBytes: null,
    mimeType: null,
    localRelativePath: null,
    remotePath: null,
    encryptionKeyId: null,
    syncState: null,
    lastError: null,
    localPath: null,
    sortOrder: nextSortOrder(taskId),
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
  };
}

function nextSortOrder(taskId: string): number {
  const current = browserAttachments
    .filter(
      (attachment) => attachment.taskId === taskId && !attachment.deletedAt,
    )
    .map((attachment) => attachment.sortOrder);
  return current.length ? Math.max(...current) + 1000 : 0;
}

function normalizeDisplayName(
  value: string | null | undefined,
  fallback: string,
): string {
  const displayName = (value?.trim() || fallback.trim() || "attachment").slice(
    0,
    512,
  );
  return displayName || "attachment";
}

function sourcePathName(sourcePath: string): string {
  const normalized = sourcePath.replace(/\\/g, "/");
  return normalized.split("/").filter(Boolean).pop() ?? "attachment";
}

function compareAttachments(left: Attachment, right: Attachment): number {
  if (left.sortOrder !== right.sortOrder)
    return left.sortOrder - right.sortOrder;
  return left.createdAt.localeCompare(right.createdAt);
}

function cloneAttachment(attachment: Attachment): Attachment {
  return { ...attachment };
}

/**
 * B-07：与 Rust `attachment_repository::guess_mime_type` 同源的简化版，
 * 浏览器 mock 没有真实文件字节，按文件名后缀推断 mime。
 */
function guessBrowserMimeType(fileName: string): string | null {
  const extension = fileName.split(".").pop()?.toLowerCase();
  if (!extension || extension === fileName.toLowerCase()) return null;
  switch (extension) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    case "svg":
      return "image/svg+xml";
    case "pdf":
      return "application/pdf";
    case "txt":
    case "md":
    case "log":
      return "text/plain";
    case "json":
      return "application/json";
    default:
      return null;
  }
}

/**
 * B-07：开发预览用的假图片。真实实现读磁盘字节（Rust `read_attachment_preview`），
 * mock 用同名 SVG 占位证明「预览浮层」链路可用。
 */
export function getBrowserAttachmentPreview(id: string): AttachmentPreview {
  const attachment = browserAttachments.find(
    (item) => item.id === id && !item.deletedAt,
  );
  if (!attachment) throw new Error("附件不存在");
  if (attachment.kind === "webLink") throw new Error("链接附件请直接打开");
  const mime = attachment.mimeType;
  if (!mime || !mime.startsWith("image/")) {
    throw new Error("该文件类型暂不支持应用内预览");
  }
  const label = attachment.displayName
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320">` +
    `<rect width="100%" height="100%" fill="#e6eaf2"/>` +
    `<text x="50%" y="48%" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#5b6474">${label}</text>` +
    `<text x="50%" y="60%" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#8a93a3">浏览器预览占位图</text>` +
    `</svg>`;
  return {
    id: attachment.id,
    name: attachment.displayName,
    mime,
    dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
  };
}
