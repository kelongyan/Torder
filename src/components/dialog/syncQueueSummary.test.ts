import { describe, expect, it } from "vitest";
import type { SyncChange } from "../../types/sync";
import {
  attachmentSyncLabel,
  pendingQueueLabel,
  syncQueueBreakdown,
} from "./syncQueueSummary";

function change(entity: string, index: number): SyncChange {
  return {
    id: `change-${entity}-${index}`,
    entity,
    objectId: `${entity}-${index}`,
    operation: "upsert",
    baseRevision: 0,
    revision: index + 1,
    payloadJson: "{}",
    createdAt: "2026-12-20T00:00:00.000Z",
    uploadedAt: null,
    remoteSequence: null,
  };
}

describe("pendingQueueLabel", () => {
  it("未加载时显示读取中，空队列显示已全部上传", () => {
    expect(pendingQueueLabel(null)).toBe("读取中…");
    expect(pendingQueueLabel([])).toBe("已全部上传");
  });

  it("有待上传时显示条数", () => {
    expect(pendingQueueLabel([change("task", 1), change("task", 2)])).toBe(
      "2 条待上传",
    );
  });
});

describe("syncQueueBreakdown", () => {
  it("按计数降序聚合已知实体（中文标签）", () => {
    const breakdown = syncQueueBreakdown([
      change("task", 1),
      change("list", 1),
      change("task", 2),
      change("settings", 1),
    ]);
    expect(breakdown).toBe("任务 2 · 清单 1 · 设置 1");
  });

  it("未知实体保留原始名，不丢信息", () => {
    expect(syncQueueBreakdown([change("mystery", 1)])).toBe("mystery 1");
  });
});

describe("attachmentSyncLabel", () => {
  it("未加载 / 全零 / 混合三种状态的文案", () => {
    expect(attachmentSyncLabel(null)).toBe("读取中…");
    expect(
      attachmentSyncLabel({
        pendingUpload: 0,
        pendingDownload: 0,
        failed: 0,
        missing: 0,
      }),
    ).toBe("全部已同步");
    expect(
      attachmentSyncLabel({
        pendingUpload: 1,
        pendingDownload: 0,
        failed: 2,
        missing: 3,
      }),
    ).toBe("待上传 1 · 失败 2 · 缺失 3");
  });
});
