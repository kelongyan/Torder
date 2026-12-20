import type { AttachmentTransferStatus } from "../../types/database";
import type { SyncChange } from "../../types/sync";

/** 同步实体名 → 用户可读标签（与 Rust 侧 entity 取值对齐）。 */
const SYNC_ENTITY_LABELS: Record<string, string> = {
  task: "任务",
  list: "清单",
  settings: "设置",
  recurringRule: "循环规则",
  taskLink: "任务关联",
  attachment: "附件",
  calendarEvent: "日程事件",
};

/** A-03：设备与维护面板的「待上传变更」摘要文案。 */
export function pendingQueueLabel(changes: SyncChange[] | null): string {
  if (changes === null) return "读取中…";
  return changes.length === 0 ? "已全部上传" : `${changes.length} 条待上传`;
}

/** A-03：按实体聚合待上传明细，例如「任务 3 · 清单 1 · 设置 1」。 */
export function syncQueueBreakdown(changes: SyncChange[]): string {
  const counts = new Map<string, number>();
  for (const change of changes) {
    const label = SYNC_ENTITY_LABELS[change.entity] ?? change.entity;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(
      (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
    )
    .map(([label, count]) => `${label} ${count}`)
    .join(" · ");
}

/** A-02：附件同步状态摘要（只列非零项，全零时视为已同步）。 */
export function attachmentSyncLabel(
  status: AttachmentTransferStatus | null,
): string {
  if (!status) return "读取中…";
  const parts = [
    status.pendingUpload > 0 ? `待上传 ${status.pendingUpload}` : null,
    status.pendingDownload > 0 ? `待下载 ${status.pendingDownload}` : null,
    status.failed > 0 ? `失败 ${status.failed}` : null,
    status.missing > 0 ? `缺失 ${status.missing}` : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : "全部已同步";
}
