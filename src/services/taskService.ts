import { invoke, isTauri } from "@tauri-apps/api/core";
import type {
  BulkTaskResult,
  CreateTaskInput,
  Task,
  UpdateTaskInput,
} from "../types/database";
import {
  addBrowserTask,
  findBrowserTask,
  findBrowserTaskIncludingDeleted,
  getBrowserTasksSnapshot,
  removeBrowserTaskIncludingDeleted,
  removeDeletedBrowserTasksBefore,
  updateBrowserTask,
  updateBrowserTaskIncludingDeleted,
} from "./browserTaskMock";
import {
  filterAndSortTasks,
  type QueryTasksInput,
  localDateKey,
  taskPlanDateKey,
} from "./taskQuery";
import {
  queryWidgetTasksFromList,
  type WidgetTabId,
} from "../utils/widgetView";
import {
  predictCompletedTask,
  predictCreatedTask,
  predictDeletedTask,
  predictUpdatedTask,
} from "../utils/taskPrediction";
import { completeBrowserTaskAndEndRecurringSeries } from "./recurringService";

export function createTask(input: CreateTaskInput): Promise<Task> {
  if (!isTauri()) {
    const task = predictCreatedTask(
      input,
      `browser-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    );
    addBrowserTask(task);
    return Promise.resolve({ ...task });
  }

  return invoke<Task>("create_task", { input });
}

export function queryTasks(input: QueryTasksInput): Promise<Task[]> {
  if (!isTauri()) {
    return Promise.resolve(
      filterAndSortTasks(getBrowserTasksSnapshot(), input),
    );
  }

  return invoke<Task[]>("query_tasks", {
    input: {
      scopeKind: input.scope.kind,
      scopeValue:
        input.scope.kind === "view" ? input.scope.view : input.scope.listId,
      query: input.query.trim() || null,
      showCompleted: input.showCompleted,
      includeArchived: input.includeArchived ?? false,
    },
  });
}

export function updateTask(input: UpdateTaskInput): Promise<Task> {
  if (!isTauri()) {
    const existing = findBrowserTask(input.id);
    if (!existing) return Promise.reject(new Error("任务不存在"));

    const next = predictUpdatedTask(existing, input);
    updateBrowserTask(input.id, () => next);
    return Promise.resolve({ ...next });
  }

  return invoke<Task>("update_task", { input });
}

export function deleteTask(id: string): Promise<void> {
  if (!isTauri()) {
    const task = findBrowserTask(id);
    if (!task) return Promise.reject(new Error("任务不存在"));
    const next = predictDeletedTask(task, new Date().toISOString());
    updateBrowserTask(id, () => next);
    return Promise.resolve();
  }

  return invoke<void>("delete_task", { id });
}

export function restoreTask(id: string): Promise<Task> {
  if (!isTauri()) {
    const task = findBrowserTaskIncludingDeleted(id);
    if (!task) return Promise.reject(new Error("任务不存在"));
    const next: Task = {
      ...task,
      deletedAt: null,
      updatedAt: new Date().toISOString(),
    };
    updateBrowserTaskIncludingDeleted(id, () => next);
    return Promise.resolve({ ...next });
  }

  return invoke<Task>("restore_task", { id });
}

export function permanentDeleteTask(id: string): Promise<void> {
  if (!isTauri()) {
    const task = findBrowserTaskIncludingDeleted(id);
    if (!task || !task.deletedAt)
      return Promise.reject(new Error("任务不存在"));
    removeBrowserTaskIncludingDeleted(id);
    return Promise.resolve();
  }

  return invoke<void>("permanent_delete_task", { id });
}

export function emptyTrash(): Promise<number> {
  if (!isTauri()) {
    return Promise.resolve(removeDeletedBrowserTasksBefore());
  }

  return invoke<number>("empty_trash");
}

export function cleanupTrash(retentionDays: number): Promise<number> {
  if (retentionDays < 0) {
    return Promise.reject(new Error("回收站保留天数不能为负数"));
  }

  if (!isTauri()) {
    const threshold = new Date();
    threshold.setDate(threshold.getDate() - retentionDays);
    return Promise.resolve(
      removeDeletedBrowserTasksBefore(threshold.toISOString()),
    );
  }

  return invoke<number>("cleanup_trash", { retentionDays });
}

export function setTaskCompleted(
  id: string,
  completed: boolean,
): Promise<Task> {
  if (!isTauri()) {
    // 独立实现 set_completed 语义（完成时总是刷新 completedAt），
    // 不能走 updateTask：update 语义会保留旧的 completedAt。
    const task = findBrowserTask(id);
    if (!task) return Promise.reject(new Error("任务不存在"));
    const next = predictCompletedTask(task, completed);
    updateBrowserTask(id, () => next);
    return Promise.resolve({ ...next });
  }

  return invoke<Task>("set_task_completed", { id, completed });
}

// ===== C-04 批量命令：浏览器 mock 逐条复用单任务语义，Tauri 走单事务批量命令 =====

export function bulkSetTasksCompleted(
  ids: string[],
  completed: boolean,
): Promise<BulkTaskResult> {
  if (!isTauri()) {
    return Promise.allSettled(
      ids.map((id) => setTaskCompleted(id, completed)),
    ).then((settled) => {
      const updated = settled
        .filter(
          (result): result is PromiseFulfilledResult<Task> =>
            result.status === "fulfilled",
        )
        .map((result) => result.value);
      const failedIds = ids.filter(
        (_, index) => settled[index].status === "rejected",
      );
      return { updated, failedIds };
    });
  }

  return invoke<BulkTaskResult>("bulk_set_tasks_completed", { ids, completed });
}

export function bulkSoftDeleteTasks(ids: string[]): Promise<BulkTaskResult> {
  if (!isTauri()) {
    return Promise.allSettled(ids.map((id) => deleteTask(id))).then(
      (settled) => ({
        updated: [],
        failedIds: settled
          .map((result, index) =>
            result.status === "rejected" ? ids[index] : null,
          )
          .filter((id): id is string => id !== null),
      }),
    );
  }

  return invoke<BulkTaskResult>("bulk_soft_delete_tasks", { ids });
}

export function bulkRestoreTasks(ids: string[]): Promise<BulkTaskResult> {
  if (!isTauri()) {
    return Promise.allSettled(ids.map((id) => restoreTask(id))).then(
      (settled) => ({
        updated: settled
          .filter(
            (result): result is PromiseFulfilledResult<Task> =>
              result.status === "fulfilled",
          )
          .map((result) => result.value),
        failedIds: ids.filter(
          (_, index) => settled[index].status === "rejected",
        ),
      }),
    );
  }

  return invoke<BulkTaskResult>("bulk_restore_tasks", { ids });
}

export function bulkPermanentDeleteTasks(ids: string[]): Promise<number> {
  if (!isTauri()) {
    return Promise.allSettled(
      ids.map((id) => permanentDeleteTask(id)),
    ).then((settled) => settled.filter((r) => r.status === "fulfilled").length);
  }

  return invoke<number>("bulk_permanent_delete_tasks", { ids });
}

export function bulkUpdateTasks(
  inputs: UpdateTaskInput[],
): Promise<BulkTaskResult> {
  if (!isTauri()) {
    return Promise.allSettled(
      inputs.map((input) => updateTask(input)),
    ).then((settled) => ({
      updated: settled
        .filter(
          (result): result is PromiseFulfilledResult<Task> =>
            result.status === "fulfilled",
        )
        .map((result) => result.value),
      failedIds: inputs
        .filter(
          (_, index) => settled[index].status === "rejected",
        )
        .map((input) => input.id),
    }));
  }

  return invoke<BulkTaskResult>("bulk_update_tasks", { inputs });
}

export function completeTaskAndEndRecurringSeries(id: string): Promise<Task> {
  if (!isTauri()) return completeBrowserTaskAndEndRecurringSeries(id);
  return invoke<Task>("complete_task_and_end_recurring_series", { id });
}

export function snoozeTaskReminder(
  id: string,
  remindAt: string,
): Promise<Task> {
  if (!isTauri()) {
    const task = findBrowserTask(id);
    if (!task) return Promise.reject(new Error("任务不存在"));
    const next: Task = {
      ...task,
      remindAt,
      remindedAt: null,
      updatedAt: new Date().toISOString(),
    };
    updateBrowserTask(id, () => next);
    return Promise.resolve({ ...next });
  }

  return invoke<Task>("snooze_task_reminder", { id, remindAt });
}

/**
 * 桌面小窗专用按日期查询。
 * 走 Rust `query_tasks_for_date`，命中口径（见 `matchesWidgetDate`）：
 * 计划日期/截止时间精确命中查询日，或「计划日期 + 截止日期」齐全的
 * 未完成任务在区间内的每一天命中（跨天任务持续可见），
 * 远小于通用 `query_tasks` 的全表返回。
 * 排序语义两侧统一（见 Rust `query_for_widget` 的 ORDER BY）：
 * 有日期（scheduledDate 或 dueAt 的本地日期）的任务在前、按日期升序，
 * 无日期的在后；同组内 priority DESC，最后 created_at DESC。
 * 浏览器模式（`pnpm dev`）下用 `compareWidgetTasks` 实现同一排序。
 */
export function queryTasksForDate(
  dateKey: string,
  includeCompleted = true,
): Promise<Task[]> {
  if (!isTauri()) {
    return Promise.resolve(
      getBrowserTasksSnapshot()
        .filter((task) => matchesWidgetDate(task, dateKey, includeCompleted))
        .sort(compareWidgetTasks),
    );
  }

  return invoke<Task[]>("query_tasks_for_date", {
    dateKey,
    includeCompleted,
  });
}

export type { WidgetTabId } from "../utils/widgetView";

export interface WidgetTaskBatch {
  tasks: Task[];
  hasMore: boolean;
}

/**
 * 桌面便签四段查询（todo / today / done / important）双模式入口。
 * Tauri 走 `query_widget_tasks`（Rust `query_for_widget_tab`），浏览器 mock 走
 * `queryWidgetTasksFromList`，两端由共享 `widget-task-vectors.json` 锁定。
 */
export function queryWidgetTasks(
  tab: WidgetTabId,
  dateKey: string,
  limit = 200,
): Promise<WidgetTaskBatch> {
  if (!isTauri()) {
    return Promise.resolve(
      queryWidgetTasksFromList(
        getBrowserTasksSnapshot(),
        tab,
        dateKey,
        limit,
        new Date(),
      ),
    );
  }
  return invoke<WidgetTaskBatch>("query_widget_tasks", {
    tab,
    dateKey,
    limit,
  });
}

/** 与 Rust `query_for_widget` 的 WHERE 保持同一语义（见 `queryTasksForDate` 注释）。 */
function matchesWidgetDate(
  task: Task,
  dateKey: string,
  includeCompleted: boolean,
): boolean {
  if (task.deletedAt || task.status === "archived") return false;
  if (!includeCompleted && task.status === "done") return false;
  if (taskPlanDateKey(task) === dateKey) return true;
  // 跨天区间：仅未完成且计划日期/截止日期齐全时按区间命中
  if (task.status !== "todo" || !task.scheduledDate || !task.dueAt) {
    return false;
  }
  return (
    task.scheduledDate <= dateKey &&
    localDateKey(new Date(task.dueAt)) >= dateKey
  );
}

/** 与 Rust `query_for_widget` 的 ORDER BY 保持同一语义（见上方注释）。 */
function compareWidgetTasks(left: Task, right: Task): number {
  const leftKey = taskPlanDateKey(left);
  const rightKey = taskPlanDateKey(right);
  const leftMissing = leftKey === null ? 1 : 0;
  const rightMissing = rightKey === null ? 1 : 0;
  if (leftMissing !== rightMissing) return leftMissing - rightMissing;
  if (leftKey !== null && rightKey !== null && leftKey !== rightKey) {
    return leftKey < rightKey ? -1 : 1;
  }
  if (left.priority !== right.priority) return right.priority - left.priority;
  if (left.createdAt !== right.createdAt) {
    return left.createdAt < right.createdAt ? 1 : -1;
  }
  return 0;
}
