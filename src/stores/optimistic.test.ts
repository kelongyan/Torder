import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyTaskFilter, type Task } from "../types/database";
import { runOptimisticBulk } from "./optimistic";
import type { TaskState } from "./taskStore";

/** 构造最小 TaskState（只覆盖 runOptimisticBulk 触碰的字段）。 */
function makeState(overrides: Partial<TaskState> = {}): TaskState {
  const taskA = makeTask("a", "任务甲");
  const taskB = makeTask("b", "任务乙");
  return {
    allTasks: [taskA, taskB],
    trashTasks: [],
    trashLoaded: true,
    selectedTaskId: null,
    batchMode: true,
    batchSelectedIds: ["a", "b"],
    scope: { kind: "view", view: "all" },
    searchQuery: "",
    filter: { ...emptyTaskFilter },
    showCompleted: false,
    tasks: [taskA, taskB],
    error: null,
    ...overrides,
  } as TaskState;
}

function makeTask(id: string, title: string): Task {
  return {
    id,
    title,
    note: null,
    status: "todo",
    priority: 1,
    listId: "work",
    scheduledDate: null,
    dueAt: null,
    completedAt: null,
    sortOrder: 0,
    remindBefore: null,
    remindAt: null,
    remindedAt: null,
    repeatRule: null,
    recurringRuleId: null,
    occurrenceAt: null,
    subtasks: [],
    tags: [],
    createdAt: "2026-12-25T00:00:00Z",
    updatedAt: "2026-12-25T00:00:00Z",
    deletedAt: null,
  };
}

describe("runOptimisticBulk", () => {
  beforeEach(() => {
    vi.mock("../services/widgetService", () => ({
      notifyTasksChanged: vi.fn(),
    }));
  });

  it("全部成功时按服务端返回行对账", async () => {
    let state = makeState();
    const get = () => state;
    const set = (patch: Partial<TaskState> | ((s: TaskState) => Partial<TaskState>)) => {
      const partial = typeof patch === "function" ? patch(state) : patch;
      state = { ...state, ...partial };
    };

    const doneA = { ...makeTask("a", "任务甲"), status: "done" as const };
    const doneB = { ...makeTask("b", "任务乙"), status: "done" as const };

    await runOptimisticBulk(
      get,
      set,
      () => ({ batchMode: false, batchSelectedIds: [] }),
      () => Promise.resolve({ updated: [doneA, doneB], failedIds: [] }),
      (current, updated) => {
        let allTasks = current.allTasks;
        for (const task of updated) {
          allTasks = allTasks.map((row) => (row.id === task.id ? task : row));
        }
        return { allTasks };
      },
    );

    expect(state.allTasks.find((task) => task.id === "a")?.status).toBe("done");
    expect(state.allTasks.find((task) => task.id === "b")?.status).toBe("done");
    expect(state.batchMode).toBe(false);
    expect(state.error).toBeNull();
  });

  it("部分失败时 failedIds 从快照还原", async () => {
    let state = makeState();
    const get = () => state;
    const set = (patch: Partial<TaskState> | ((s: TaskState) => Partial<TaskState>)) => {
      const partial = typeof patch === "function" ? patch(state) : patch;
      state = { ...state, ...partial };
    };

    const doneB = { ...makeTask("b", "任务乙"), status: "done" as const };

    await runOptimisticBulk(
      get,
      set,
      (current) => {
        // 乐观阶段把 a、b 都标记完成
        const allTasks = current.allTasks.map((task) => ({
          ...task,
          status: "done" as const,
        }));
        return { allTasks, batchMode: false };
      },
      () =>
        Promise.resolve({ updated: [doneB], failedIds: ["a"] }),
      (current, updated) => {
        let rows = current.allTasks;
        for (const task of updated) {
          rows = rows.map((row) => (row.id === task.id ? task : row));
        }
        return { allTasks: rows };
      },
    );

    // a 失败还原为快照原值（todo），b 保持服务端返回的 done
    const restoredA = state.allTasks.find((task) => task.id === "a");
    expect(restoredA?.status).toBe("todo");
    expect(state.allTasks.find((task) => task.id === "b")?.status).toBe("done");
    expect(state.error).toBeNull();
  });

  it("commit 整体抛错时回滚整批快照", async () => {
    let state = makeState();
    const get = () => state;
    const set = (patch: Partial<TaskState> | ((s: TaskState) => Partial<TaskState>)) => {
      const partial = typeof patch === "function" ? patch(state) : patch;
      state = { ...state, ...partial };
    };

    await expect(
      runOptimisticBulk(
        get,
        set,
        (current) => {
          const allTasks = current.allTasks.map((task) => ({
            ...task,
            status: "done" as const,
          }));
          return { allTasks, batchMode: false };
        },
        () => Promise.reject(new Error("IPC failed")),
        () => ({}),
      ),
    ).rejects.toThrow("IPC failed");

    expect(state.allTasks.every((task) => task.status === "todo")).toBe(true);
    expect(state.batchMode).toBe(true);
    expect(state.batchSelectedIds).toEqual(["a", "b"]);
    expect(state.error).toBe("IPC failed");
  });
});
