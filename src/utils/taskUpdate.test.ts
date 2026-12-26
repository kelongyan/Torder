import { describe, expect, it } from "vitest";
import type { Task } from "../types/database";
import { buildUpdateTaskInput } from "./taskUpdate";

describe("buildUpdateTaskInput", () => {
  it("局部改名时完整保留 note / subtasks / tags / repeatRule 等未改字段", () => {
    const task: Task = {
      id: "t-1",
      title: "旧标题",
      note: "重要备注",
      status: "todo",
      priority: 2,
      listId: "work",
      scheduledDate: "2026-12-26",
      dueAt: "2026-12-26T12:00:00.000Z",
      completedAt: null,
      sortOrder: 3,
      remindBefore: 30,
      remindAt: "2026-12-26T11:30:00.000Z",
      remindedAt: null,
      repeatRule: "FREQ=DAILY",
      subtasks: [
        {
          id: "s1",
          title: "子项",
          completed: false,
          createdAt: "2026-12-25T00:00:00Z",
          completedAt: null,
          sortOrder: 0,
        },
      ],
      tags: ["a", "b"],
      recurringRuleId: null,
      occurrenceAt: null,
      createdAt: "2026-12-20T00:00:00Z",
      updatedAt: "2026-12-25T00:00:00Z",
      deletedAt: null,
    };
    const next = buildUpdateTaskInput(task, { title: "新标题" });
    expect(next.title).toBe("新标题");
    expect(next.note).toBe("重要备注");
    expect(next.subtasks).toEqual(task.subtasks);
    expect(next.tags).toEqual(["a", "b"]);
    expect(next.repeatRule).toBe("FREQ=DAILY");
    expect(next.remindBefore).toBe(30);
    expect(next.scheduledDate).toBe("2026-12-26");
  });
});
