import type { Task, UpdateTaskInput } from "../types/database";

/**
 * 由 Task + 局部字段变更构造完整 UpdateTaskInput（主窗 taskStore 与便签共用）。
 * 便签禁止导入 taskStore（会共享 Zustand/localStorage 状态），改由本纯函数保证字段不丢。
 */
export function buildUpdateTaskInput(
  task: Task,
  patch: Partial<Omit<UpdateTaskInput, "id">> = {},
): UpdateTaskInput {
  return {
    id: task.id,
    title: task.title,
    note: task.note,
    status: task.status,
    priority: task.priority,
    listId: task.listId,
    scheduledDate: task.scheduledDate,
    dueAt: task.dueAt,
    sortOrder: task.sortOrder,
    remindBefore: task.remindBefore,
    repeatRule: task.repeatRule,
    subtasks: task.subtasks,
    tags: task.tags,
    ...patch,
  };
}
