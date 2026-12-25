import { create } from "zustand";
import { persist } from "zustand/middleware";
import { countTaskAttachments } from "../services/attachmentService";
import {
  bulkPermanentDeleteTasks,
  bulkRestoreTasks,
  bulkSetTasksCompleted,
  bulkSoftDeleteTasks,
  bulkUpdateTasks,
  createTask,
  deleteTask,
  emptyTrash,
  permanentDeleteTask,
  queryTasks,
  restoreTask,
  setTaskCompleted,
  snoozeTaskReminder,
  updateTask,
} from "../services/taskService";
import { normalizeError } from "../utils/normalizeError";
import {
  predictCompletedTask,
  predictCreatedTask,
  predictDeletedTask,
  predictRestoredTask,
  predictSnoozedTask,
  predictUpdatedTask,
} from "../utils/taskPrediction";
import {
  deriveTasks,
  isDeletedScope,
  runOptimistic,
  runOptimisticBulk,
} from "./optimistic";
import type {
  CreateTaskInput,
  SystemView,
  Task,
  TaskFilter,
  TaskLayout,
  TaskScope,
  UpdateTaskInput,
} from "../types/database";
import { emptyTaskFilter } from "../types/database";

export interface TaskState {
  scope: TaskScope;
  layout: TaskLayout;
  searchQuery: string;
  /** 侧栏选中的标签。 */
  filter: TaskFilter;
  showCompleted: boolean;
  allTasks: Task[];
  tasks: Task[];
  trashTasks: Task[];
  trashLoaded: boolean;
  /** T-15：`task_id -> 附件数`，loadTasks 时随任务一并刷新，详情抽屉增删附件后本地 bump。 */
  attachmentCounts: Record<string, number>;
  initialized: boolean;
  selectedTaskId: string | null;
  batchMode: boolean;
  batchSelectedIds: string[];
  loading: boolean;
  error: string | null;
  setScope: (scope: TaskScope) => Promise<void>;
  setLayout: (layout: TaskLayout) => void;
  setSearchQuery: (query: string) => Promise<void>;
  toggleFilterTag: (tag: string) => Promise<void>;
  clearFilterTags: () => Promise<void>;
  /** T-15：详情抽屉增删附件后本地更新计数，免整表重查。 */
  bumpAttachmentCount: (taskId: string, delta: number) => void;
  setShowCompleted: (showCompleted: boolean) => Promise<void>;
  applyViewState: (state: {
    scope: TaskScope;
    searchQuery: string;
    showCompleted: boolean;
    layout?: TaskLayout;
  }) => Promise<void>;
  loadTasks: () => Promise<void>;
  addTask: (input: CreateTaskInput) => Promise<Task>;
  saveTask: (input: UpdateTaskInput) => Promise<Task>;
  toggleTask: (id: string, completed: boolean) => Promise<Task>;
  removeTask: (id: string) => Promise<void>;
  restoreTask: (id: string) => Promise<void>;
  permanentDeleteTask: (id: string) => Promise<void>;
  emptyTrash: () => Promise<number>;
  batchComplete: () => Promise<void>;
  batchDelete: () => Promise<void>;
  batchRestore: () => Promise<void>;
  batchPermanentDelete: () => Promise<void>;
  batchUpdate: (
    patch: Partial<
      Pick<
        UpdateTaskInput,
        "listId" | "priority" | "scheduledDate" | "dueAt" | "remindBefore"
      >
    >,
  ) => Promise<void>;
  patchTask: (
    id: string,
    patch: Partial<Omit<UpdateTaskInput, "id">>,
  ) => Promise<Task>;
  snoozeTask: (id: string, remindAt: string) => Promise<Task>;
  refreshTrash: () => Promise<void>;
  rederive: () => void;
  selectTask: (id: string | null) => void;
  toggleBatchMode: () => void;
  toggleBatchSelected: (id: string) => void;
  clearBatchSelection: () => void;
  clearError: () => void;
}

let taskRequestSequence = 0;

export const defaultTaskScope: TaskScope = { kind: "view", view: "all" };

export const useTaskStore = create<TaskState>()(
  persist(
    (set, get) => ({
      scope: defaultTaskScope,
      layout: "list",
      searchQuery: "",
      filter: emptyTaskFilter,
      showCompleted: true,
      allTasks: [],
      tasks: [],
      trashTasks: [],
      trashLoaded: false,
      attachmentCounts: {},
      initialized: false,
      selectedTaskId: null,
      batchMode: false,
      batchSelectedIds: [],
      loading: false,
      error: null,

      setScope: async (scope) => {
        set({
          scope,
          selectedTaskId: null,
          batchMode: false,
          batchSelectedIds: [],
        });
        if (!get().initialized) {
          await get().loadTasks();
          return;
        }
        if (isDeletedScope(scope) && !get().trashLoaded) {
          set({ loading: true });
          await get().refreshTrash();
          set({ loading: false });
          return;
        }
        get().rederive();
      },

      setLayout: (layout) => set({ layout }),

      setSearchQuery: async (searchQuery) => {
        set((state) => ({
          searchQuery,
          selectedTaskId: null,
          batchSelectedIds: [],
          tasks: deriveTasks({ ...state, searchQuery }),
        }));
      },

      toggleFilterTag: async (tag) => {
        set((state) =>
          patchFilter(state, (filter) => ({
            ...filter,
            tags: toggleValue(filter.tags, tag),
          })),
        );
      },

      clearFilterTags: async () => {
        set((state) =>
          patchFilter(state, (filter) => ({
            ...filter,
            tags: [],
          })),
        );
      },

      bumpAttachmentCount: (taskId, delta) => {
        set((state) => {
          const current = state.attachmentCounts[taskId] ?? 0;
          const next = Math.max(0, current + delta);
          if (next === current) return state;
          return {
            attachmentCounts: { ...state.attachmentCounts, [taskId]: next },
          };
        });
      },

      setShowCompleted: async (showCompleted) => {
        set((state) => ({
          showCompleted,
          selectedTaskId: null,
          batchSelectedIds: [],
          tasks: deriveTasks({ ...state, showCompleted }),
        }));
      },

      applyViewState: async (next) => {
        set((state) => ({
          scope: next.scope,
          searchQuery: next.searchQuery,
          showCompleted: next.showCompleted,
          layout: next.layout ?? state.layout,
          selectedTaskId: null,
          batchMode: false,
          batchSelectedIds: [],
          tasks: deriveTasks({
            ...state,
            scope: next.scope,
            searchQuery: next.searchQuery,
            showCompleted: next.showCompleted,
          }),
        }));
        if (!get().initialized) {
          await get().loadTasks();
          return;
        }
        if (isDeletedScope(next.scope) && !get().trashLoaded) {
          set({ loading: true });
          await get().refreshTrash();
          set({ loading: false });
        }
      },

      loadTasks: async () => {
        const requestId = ++taskRequestSequence;
        set({ loading: true, error: null });
        try {
          const { scope, trashLoaded } = get();
          const needTrash = trashLoaded || isDeletedScope(scope);
          const [allTasks, trashTasks, attachmentCounts] = await Promise.all([
            queryTasks({
              scope: defaultTaskScope,
              query: "",
              showCompleted: true,
              // B-01：allTasks 同时持有归档任务，视图派生时再按 scope 过滤。
              includeArchived: true,
            }),
            needTrash
              ? queryTasks({
                  scope: viewScope("deleted"),
                  query: "",
                  showCompleted: true,
                })
              : Promise.resolve(null),
            // T-15：计数随任务加载一并刷新（重拉点都在 loadTasks，不会漏）
            countTaskAttachments().catch(() => ({})),
          ]);
          if (requestId !== taskRequestSequence) return;
          set((state) => {
            const nextTrash = trashTasks ?? state.trashTasks;
            const merged = {
              ...state,
              allTasks,
              trashTasks: nextTrash,
              trashLoaded: state.trashLoaded || trashTasks !== null,
            };
            return {
              ...merged,
              initialized: true,
              loading: false,
              attachmentCounts,
              tasks: deriveTasks(merged),
            };
          });
        } catch (error) {
          if (requestId !== taskRequestSequence) return;
          set({ loading: false, error: normalizeError(error) });
        }
      },

      addTask: async (input) => {
        const tempId = `tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        return runOptimistic(
          get,
          set,
          [tempId],
          (state) => ({
            allTasks: [predictCreatedTask(input, tempId), ...state.allTasks],
          }),
          () => createTask(input),
          (created, state) => ({
            allTasks: upsertTask(
              removeTaskRow(state.allTasks, tempId),
              created,
            ),
            selectedTaskId:
              state.selectedTaskId === tempId
                ? created.id
                : state.selectedTaskId,
            batchSelectedIds: state.batchSelectedIds.map((id) =>
              id === tempId ? created.id : id,
            ),
          }),
        );
      },

      saveTask: async (input) => {
        const existing = get().allTasks.find((task) => task.id === input.id);
        if (!existing) throw new Error("任务不存在");
        return runOptimistic(
          get,
          set,
          [input.id],
          (state) => ({
            allTasks: upsertTask(
              state.allTasks,
              predictUpdatedTask(existing, input),
            ),
          }),
          () => updateTask(input),
          (updated, state) => ({
            allTasks: upsertTask(state.allTasks, updated),
          }),
        );
      },

      toggleTask: async (id, completed) => {
        const existing = get().allTasks.find((task) => task.id === id);
        if (!existing) throw new Error("任务不存在");
        return runOptimistic(
          get,
          set,
          [id],
          (state) => ({
            allTasks: upsertTask(
              state.allTasks,
              predictCompletedTask(existing, completed),
            ),
          }),
          () => setTaskCompleted(id, completed),
          (updated, state) => ({
            allTasks: upsertTask(state.allTasks, updated),
          }),
        );
      },

      removeTask: async (id) => {
        await runOptimistic(
          get,
          set,
          [id],
          (state) => {
            const task = state.allTasks.find((item) => item.id === id);
            const nowIso = new Date().toISOString();
            return {
              allTasks: removeTaskRow(state.allTasks, id),
              trashTasks: task
                ? [predictDeletedTask(task, nowIso), ...state.trashTasks]
                : state.trashTasks,
              selectedTaskId:
                state.selectedTaskId === id ? null : state.selectedTaskId,
              batchSelectedIds: state.batchSelectedIds.filter(
                (selectedId) => selectedId !== id,
              ),
            };
          },
          () => deleteTask(id),
        );
      },

      restoreTask: async (id) => {
        await runOptimistic(
          get,
          set,
          [id],
          (state) => {
            const task = state.trashTasks.find((item) => item.id === id);
            const nowIso = new Date().toISOString();
            return {
              trashTasks: removeTaskRow(state.trashTasks, id),
              allTasks: task
                ? [predictRestoredTask(task, nowIso), ...state.allTasks]
                : state.allTasks,
              selectedTaskId:
                state.selectedTaskId === id ? null : state.selectedTaskId,
              batchSelectedIds: state.batchSelectedIds.filter(
                (selectedId) => selectedId !== id,
              ),
            };
          },
          () => restoreTask(id),
          (restored, state) => ({
            allTasks: upsertTask(state.allTasks, restored),
            trashTasks: removeTaskRow(state.trashTasks, id),
          }),
        );
      },

      permanentDeleteTask: async (id) => {
        await runOptimistic(
          get,
          set,
          [id],
          (state) => ({
            trashTasks: removeTaskRow(state.trashTasks, id),
            selectedTaskId:
              state.selectedTaskId === id ? null : state.selectedTaskId,
            batchSelectedIds: state.batchSelectedIds.filter(
              (selectedId) => selectedId !== id,
            ),
          }),
          () => permanentDeleteTask(id),
        );
      },

      emptyTrash: async () => {
        return runOptimistic(
          get,
          set,
          get().trashTasks.map((task) => task.id),
          () => ({
            trashTasks: [],
            selectedTaskId: null,
            batchSelectedIds: [],
            batchMode: false,
          }),
          () => emptyTrash(),
        );
      },

      batchComplete: async () => {
        const selectedIds = get().batchSelectedIds;
        await runOptimisticBulk(
          get,
          set,
          (state) => {
            let allTasks = state.allTasks;
            for (const id of selectedIds) {
              const task = allTasks.find((item) => item.id === id);
              if (task)
                allTasks = upsertTask(
                  allTasks,
                  predictCompletedTask(task, true),
                );
            }
            return { allTasks, batchSelectedIds: [], batchMode: false };
          },
          () => bulkSetTasksCompleted(selectedIds, true),
          (state, updated) => {
            let allTasks = state.allTasks;
            for (const task of updated) allTasks = upsertTask(allTasks, task);
            return { allTasks };
          },
        );
      },

      batchDelete: async () => {
        const selectedIds = get().batchSelectedIds;
        await runOptimisticBulk(
          get,
          set,
          (state) => {
            const nowIso = new Date().toISOString();
            const moved = state.allTasks.filter((task) =>
              selectedIds.includes(task.id),
            );
            return {
              allTasks: state.allTasks.filter(
                (task) => !selectedIds.includes(task.id),
              ),
              trashTasks: [
                ...moved.map((task) => predictDeletedTask(task, nowIso)),
                ...state.trashTasks,
              ],
              selectedTaskId: null,
              batchSelectedIds: [],
              batchMode: false,
            };
          },
          () => bulkSoftDeleteTasks(selectedIds),
          // 软删除行带服务端时间戳，回填回收站列表。
          (state, updated) => {
            const landed = updated.filter((task) => task.deletedAt);
            return {
              trashTasks: [...landed, ...state.trashTasks].filter(
                // 快照还原失败的行也会出现在 trashTasks，按 id 去重。
                (task, index, all) =>
                  all.findIndex((item) => item.id === task.id) === index,
              ),
            };
          },
        );
      },

      batchRestore: async () => {
        const selectedIds = get().batchSelectedIds;
        await runOptimisticBulk(
          get,
          set,
          (state) => {
            const nowIso = new Date().toISOString();
            const moved = state.trashTasks.filter((task) =>
              selectedIds.includes(task.id),
            );
            return {
              trashTasks: state.trashTasks.filter(
                (task) => !selectedIds.includes(task.id),
              ),
              allTasks: [
                ...moved.map((task) => predictRestoredTask(task, nowIso)),
                ...state.allTasks,
              ],
              selectedTaskId: null,
              batchSelectedIds: [],
              batchMode: false,
            };
          },
          () => bulkRestoreTasks(selectedIds),
          (state, updated) => {
            let allTasks = state.allTasks;
            for (const task of updated) allTasks = upsertTask(allTasks, task);
            return { allTasks };
          },
        );
      },

      batchPermanentDelete: async () => {
        const selectedIds = get().batchSelectedIds;
        // 永久删除是单事务 tombstone 写入；前端只移除本地行，无行级对账。
        await runOptimisticBulk(
          get,
          set,
          (state) => ({
            trashTasks: state.trashTasks.filter(
              (task) => !selectedIds.includes(task.id),
            ),
            selectedTaskId: null,
            batchSelectedIds: [],
            batchMode: false,
          }),
          () =>
            bulkPermanentDeleteTasks(selectedIds).then(() => ({
              updated: [] as Task[],
              failedIds: [],
            })),
          () => ({}),
        );
      },

      batchUpdate: async (patch) => {
        const selectedIds = get().batchSelectedIds;
        const inputs: UpdateTaskInput[] = [];
        for (const task of get().allTasks) {
          if (!selectedIds.includes(task.id)) continue;
          inputs.push(buildUpdateInput(task, patch));
        }
        await runOptimisticBulk(
          get,
          set,
          (state) => {
            let allTasks = state.allTasks;
            for (const input of inputs) {
              const task = allTasks.find((item) => item.id === input.id);
              if (task)
                allTasks = upsertTask(
                  allTasks,
                  predictUpdatedTask(task, input),
                );
            }
            return { allTasks, batchSelectedIds: [], batchMode: false };
          },
          () => bulkUpdateTasks(inputs),
          (state, updated) => {
            let allTasks = state.allTasks;
            for (const task of updated) allTasks = upsertTask(allTasks, task);
            return { allTasks };
          },
        );
      },

      patchTask: async (id, patch) => {
        const existing =
          get().allTasks.find((item) => item.id === id) ??
          get().tasks.find((item) => item.id === id);
        if (!existing) throw new Error("任务不存在");
        const input = buildUpdateInput(existing, patch);
        return runOptimistic(
          get,
          set,
          [id],
          (state) => ({
            allTasks: upsertTask(
              state.allTasks,
              predictUpdatedTask(existing, input),
            ),
          }),
          () => updateTask(input),
          (updated, state) => ({
            allTasks: upsertTask(state.allTasks, updated),
          }),
        );
      },

      snoozeTask: async (id, remindAt) => {
        return runOptimistic(
          get,
          set,
          [id],
          (state) => {
            const task = state.allTasks.find((item) => item.id === id);
            return task
              ? {
                  allTasks: upsertTask(
                    state.allTasks,
                    predictSnoozedTask(task, remindAt),
                  ),
                }
              : {};
          },
          () => snoozeTaskReminder(id, remindAt),
          (updated, state) => ({
            allTasks: upsertTask(state.allTasks, updated),
          }),
        );
      },

      refreshTrash: async () => {
        try {
          const trashTasks = await queryTasks({
            scope: viewScope("deleted"),
            query: "",
            showCompleted: true,
          });
          set((state) => ({
            trashTasks,
            trashLoaded: true,
            tasks: isDeletedScope(state.scope)
              ? deriveTasks({ ...state, trashTasks })
              : state.tasks,
          }));
        } catch (error) {
          set({ error: normalizeError(error) });
        }
      },

      rederive: () => set((state) => ({ tasks: deriveTasks(state) })),

      selectTask: (selectedTaskId) => set({ selectedTaskId }),

      toggleBatchMode: () =>
        set((state) => ({
          batchMode: !state.batchMode,
          batchSelectedIds: [],
          selectedTaskId: state.batchMode ? state.selectedTaskId : null,
        })),

      toggleBatchSelected: (id) =>
        set((state) => ({
          batchSelectedIds: state.batchSelectedIds.includes(id)
            ? state.batchSelectedIds.filter((selectedId) => selectedId !== id)
            : [...state.batchSelectedIds, id],
        })),

      clearBatchSelection: () =>
        set({ batchSelectedIds: [], batchMode: false }),
      clearError: () => set({ error: null }),
    }),
    {
      name: "torder-ui-state",
      merge: (persisted, current) => {
        const saved = persisted as Partial<TaskState> | undefined;
        // 显式还原当前字段，旧版排序和工具栏筛选设置会在读取时丢弃。
        return {
          ...current,
          scope: saved?.scope ?? current.scope,
          layout: saved?.layout ?? current.layout,
          showCompleted: saved?.showCompleted ?? current.showCompleted,
          filter: {
            ...emptyTaskFilter,
            tags: saved?.filter?.tags ?? current.filter.tags,
          },
        };
      },
      partialize: (state) => ({
        scope: state.scope,
        layout: state.layout,
        filter: state.filter,
        showCompleted: state.showCompleted,
      }),
    },
  ),
);

export function viewScope(view: SystemView): TaskScope {
  return { kind: "view", view };
}

export function listScope(listId: string): TaskScope {
  return { kind: "list", listId };
}

/** 侧栏标签切换后同步派生当前视图。 */
function patchFilter(
  state: TaskState,
  next: (filter: TaskFilter) => TaskFilter,
): Partial<TaskState> {
  const filter = next(state.filter);
  return {
    filter,
    selectedTaskId: null,
    batchSelectedIds: [],
    tasks: deriveTasks({ ...state, filter }),
  };
}

function toggleValue<T>(list: T[], value: T): T[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

function buildUpdateInput(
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

function upsertTask(tasks: Task[], next: Task): Task[] {
  const index = tasks.findIndex((task) => task.id === next.id);
  if (index < 0) return [next, ...tasks];
  return tasks.map((task, taskIndex) => (taskIndex === index ? next : task));
}

function removeTaskRow(tasks: Task[], id: string): Task[] {
  return tasks.filter((task) => task.id !== id);
}

// P1-05b：乐观更新事务管线（OptimisticSnapshot / takeSnapshot / runOptimistic /
// runOptimisticBatch / restoreFailedRows）已拆至 ./optimistic，taskStore 仅委托调用。
