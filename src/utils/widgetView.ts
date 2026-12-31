import type {
  CreateTaskInput,
  Task,
  TaskList,
} from "../types/database";
import { localDateKey, taskPlanDateKey } from "../services/taskQuery";
import {
  parseQuickAddText,
  resolveCreateTaskInput,
  type CreateTaskDefaults,
} from "./taskHelpers";
import { parseDateKey as parseStrictDateKey } from "./taskDates";

const WEEKDAY_NAMES = ["日", "一", "二", "三", "四", "五", "六"];

function parseDateKeyStrict(dateKey: string): Date {
  return parseStrictDateKey(dateKey) ?? new Date(NaN);
}

export function formatDateHeadline(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return "今天";
  const date = parseDateKeyStrict(dateKey);
  const tomorrow = parseDateKeyStrict(todayKey);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (date.getTime() === tomorrow.getTime()) return "明天";
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatWeekdayLabel(dateKey: string): string {
  return `周${WEEKDAY_NAMES[parseDateKeyStrict(dateKey).getDay()]}`;
}

/**
 * 便签头部日期副标题（今日 Tab 常驻显示）：
 * 有签名时带相对日前缀（今天 · 12月31日 周四 / 明天 · 1月1日 周五），
 * 无签名时标题已是日期，副标题只补「几月几日 周几」避免重复。
 */
export function formatDateCaption(
  dateKey: string,
  todayKey: string,
  includeRelative = true,
): string {
  const date = parseDateKeyStrict(dateKey);
  if (Number.isNaN(date.getTime())) return "";
  const dateLabel = `${date.getMonth() + 1}月${date.getDate()}日 ${formatWeekdayLabel(dateKey)}`;
  if (!includeRelative) return dateLabel;
  const tomorrow = parseDateKeyStrict(todayKey);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (dateKey === todayKey) return `今天 · ${dateLabel}`;
  if (date.getTime() === tomorrow.getTime()) return `明天 · ${dateLabel}`;
  return dateLabel;
}

export type WidgetTabId = "todo" | "today" | "done" | "important";

export const WIDGET_TAB_IDS: readonly WidgetTabId[] = [
  "todo",
  "today",
  "done",
  "important",
];

export function isWidgetTabId(value: unknown): value is WidgetTabId {
  return (
    typeof value === "string" &&
    (WIDGET_TAB_IDS as readonly string[]).includes(value)
  );
}

const TAB_LABELS: Record<
  WidgetTabId,
  { label: string; compactLabel: string }
> = {
  todo: { label: "待办", compactLabel: "待办" },
  today: { label: "今日", compactLabel: "今日" },
  done: { label: "已完成", compactLabel: "完成" },
  important: { label: "重要", compactLabel: "重要" },
};

export function widgetTabLabel(tab: WidgetTabId, compact = false): string {
  return compact ? TAB_LABELS[tab].compactLabel : TAB_LABELS[tab].label;
}

export function widgetTabFullLabel(tab: WidgetTabId): string {
  return TAB_LABELS[tab].label;
}

export function widgetEmptyText(tab: WidgetTabId, isTodayAnchor: boolean): string {
  switch (tab) {
    case "todo":
      return "还没有待办事项，在下方记一笔吧";
    case "today":
      return isTodayAnchor ? "今天没有待办安排" : "这一天还没有待办安排";
    case "done":
      return "最近 30 天还没有已完成的任务";
    case "important":
      return "没有高优先级事项";
  }
}

export const WIDGET_DONE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** 已完成任务用于排序/时间窗判断的时间（completedAt 缺失时回落 updatedAt）。 */
export function widgetCompletionTimestamp(task: Task): number {
  const raw = task.completedAt ?? task.updatedAt;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** 判断任务是否属于某个便签 Tab（与 Rust query_for_widget_tab 的 WHERE 同口径）。 */
export function isTaskInWidgetTab(
  task: Task,
  tab: WidgetTabId,
  dateKey: string,
  now: Date,
): boolean {
  if (task.deletedAt || task.status === "archived") return false;
  switch (tab) {
    case "todo":
      return task.status === "todo";
    case "important":
      return task.status === "todo" && task.priority === 2;
    case "today": {
      if (task.status !== "todo") return false;
      if (taskPlanDateKey(task) === dateKey) return true;
      if (!task.scheduledDate || !task.dueAt) return false;
      return (
        task.scheduledDate <= dateKey &&
        localDateKey(new Date(task.dueAt)) >= dateKey
      );
    }
    case "done": {
      if (task.status !== "done") return false;
      const ts = widgetCompletionTimestamp(task);
      const nowTs = now.getTime();
      return ts >= nowTs - WIDGET_DONE_WINDOW_MS && ts <= nowTs + 60_000;
    }
  }
}

function compareText(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 组内排序（非 done Tab）：priority DESC → 计划/截止日升序（无日期在后）→ 时刻升序 → createdAt DESC。 */
export function compareWidgetGroupTasks(a: Task, b: Task): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  const aDate = taskPlanDateKey(a);
  const bDate = taskPlanDateKey(b);
  const dateCmp = compareText(aDate, bDate);
  if (dateCmp !== 0) return dateCmp;
  const timeCmp = compareText(a.dueAt, b.dueAt);
  if (timeCmp !== 0) return timeCmp;
  return b.createdAt.localeCompare(a.createdAt);
}

/** 与 Rust SQL 预排序一致的列表排序（查询返回顺序；分组后组内仍走 compareWidgetGroupTasks）。 */
export function sortWidgetQueryTasks(
  tasks: Task[],
  tab: WidgetTabId,
): Task[] {
  if (tab === "done") {
    return [...tasks].sort((a, b) => {
      const diff = widgetCompletionTimestamp(b) - widgetCompletionTimestamp(a);
      if (diff !== 0) return diff;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }
  return [...tasks].sort(compareWidgetGroupTasks);
}

/** 浏览器 mock 查询入口（与 Rust query_for_widget_tab_at 共享向量测试锁定）。 */
export function queryWidgetTasksFromList(
  source: readonly Task[],
  tab: WidgetTabId,
  dateKey: string,
  limit = 200,
  now = new Date(),
): { tasks: Task[]; hasMore: boolean } {
  const safeLimit = Math.min(500, Math.max(1, Math.round(limit)));
  const filtered = source.filter((task) =>
    isTaskInWidgetTab(task, tab, dateKey, now),
  );
  const sorted = sortWidgetQueryTasks(filtered, tab);
  const hasMore = sorted.length > safeLimit;
  return {
    tasks: hasMore ? sorted.slice(0, safeLimit) : sorted,
    hasMore,
  };
}

export interface WidgetGroupView {
  key: string;
  list: TaskList | null;
  title: string;
  color: string | null;
  tasks: Task[];
  collapsed: boolean;
}

export const ORPHAN_GROUP_KEY = "__orphan__";

/** 按清单分组（只返回非空组，孤儿 listId 归到末尾「其他」组）。 */
export function groupWidgetTasksByList(
  tasks: readonly Task[],
  lists: readonly TaskList[],
  collapsedListIds: ReadonlySet<string>,
  tab: WidgetTabId,
  dateKey: string,
  now: Date,
): WidgetGroupView[] {
  const visibleLists = [...lists]
    .filter((list) => !list.deletedAt)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  const knownIds = new Set(visibleLists.map((list) => list.id));
  const buckets = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!isTaskInWidgetTab(task, tab, dateKey, now)) continue;
    const key = knownIds.has(task.listId) ? task.listId : ORPHAN_GROUP_KEY;
    const arr = buckets.get(key) ?? [];
    arr.push(task);
    buckets.set(key, arr);
  }

  const groups: WidgetGroupView[] = [];
  for (const list of visibleLists) {
    const bucket = buckets.get(list.id);
    if (!bucket || bucket.length === 0) continue;
    groups.push({
      key: list.id,
      list,
      title: list.name,
      color: list.color,
      tasks:
        tab === "done"
          ? sortWidgetQueryTasks(bucket, "done")
          : [...bucket].sort(compareWidgetGroupTasks),
      collapsed: collapsedListIds.has(list.id),
    });
  }
  const orphan = buckets.get(ORPHAN_GROUP_KEY);
  if (orphan && orphan.length > 0) {
    groups.push({
      key: ORPHAN_GROUP_KEY,
      list: null,
      title: "其他",
      color: null,
      tasks: [...orphan].sort(compareWidgetGroupTasks),
      collapsed: collapsedListIds.has(ORPHAN_GROUP_KEY),
    });
  }
  return groups;
}

export interface ResolveWidgetQuickAddArgs {
  text: string;
  lists: readonly TaskList[];
  selectedListId: string;
  defaultListId: string;
  tab: WidgetTabId;
  targetDateKey: string;
  todayKey: string;
  naturalLanguageEnabled: boolean;
  createDefaults: CreateTaskDefaults;
  now?: Date;
}

export interface ResolvedWidgetQuickAdd {
  input: CreateTaskInput;
  effectiveListId: string;
  textListId: string | null;
  visibleInCurrentTab: boolean;
}

function pickExistingListId(
  candidates: ReadonlyArray<string | null | undefined>,
  lists: readonly TaskList[],
): string {
  for (const candidate of candidates) {
    if (candidate && lists.some((list) => list.id === candidate && !list.deletedAt)) {
      return candidate;
    }
  }
  return lists.find((list) => !list.deletedAt)?.id ?? lists[0]?.id ?? "";
}

/** 速记默认值与提交参数纯函数（与方案 02 §8.3、03 任务 1.2 一致）。 */
export function resolveWidgetQuickAdd(
  args: ResolveWidgetQuickAddArgs,
): ResolvedWidgetQuickAdd {
  const now = args.now ?? new Date();
  const trimmed = args.text.trim();
  const textLists = [...args.lists];
  const parsed = args.naturalLanguageEnabled
    ? parseQuickAddText(trimmed, textLists)
    : null;
  const cleanTitle = (parsed?.title ?? trimmed).trim() || trimmed;

  const textListId = parsed?.listId ?? null;
  const effectiveListId = pickExistingListId(
    [textListId, args.selectedListId, args.defaultListId],
    args.lists,
  );

  // 日期规则：用户写了显式日期/截止时间 → 沿用旧 QuickAdd 的起点/截止分支；
  // 没写日期词 → today Tab 落 targetDateKey，其余 Tab 不强制排期（dueAt 显式置 null，
  // 避免 resolveCreateTaskInput 把 defaultDueDate 混进来偷偷改到今天）。
  const hasExplicitDate =
    Boolean(parsed?.dueAt) || Boolean(parsed?.startDateKey);
  let scheduledDate: string | null;
  let dueAt: string | null | undefined;
  if (parsed && hasExplicitDate) {
    dueAt = parsed.dueAt || null;
    scheduledDate =
      parsed.startDateKey ??
      (parsed.dueAt
        ? parsed.dueIsDeadline
          ? args.targetDateKey
          : null
        : args.targetDateKey);
  } else {
    scheduledDate = args.tab === "today" ? args.targetDateKey : null;
    dueAt = null;
  }

  const priority =
    args.tab === "important" && parsed?.priority === undefined
      ? 2
      : (parsed?.priority ?? (args.tab === "important" ? 2 : undefined));

  const input = resolveCreateTaskInput(
    {
      title: cleanTitle,
      priority,
      listId: effectiveListId,
      dueAt,
      scheduledDate,
      tags: parsed?.tags ?? [],
    },
    args.createDefaults,
    now,
  );

  const probe: Task = {
    id: "__probe__",
    title: input.title,
    note: null,
    status: "todo",
    priority: (input.priority ?? 1) as Task["priority"],
    listId: input.listId ?? effectiveListId,
    scheduledDate: input.scheduledDate ?? null,
    dueAt: input.dueAt ?? null,
    completedAt: null,
    sortOrder: 0,
    remindBefore: input.remindBefore ?? null,
    remindAt: null,
    remindedAt: null,
    repeatRule: null,
    subtasks: [],
    tags: input.tags ?? [],
    recurringRuleId: null,
    occurrenceAt: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    deletedAt: null,
  };
  const visibleInCurrentTab = isTaskInWidgetTab(
    probe,
    args.tab,
    args.targetDateKey,
    now,
  );

  return { input, effectiveListId, textListId, visibleInCurrentTab };
}

export function normalizeCollapsedListIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) out.add(item);
  }
  return [...out];
}

export const WIDGET_COLLAPSED_LISTS_STORAGE_KEY = "torder.widget-collapsed-lists";
export const WIDGET_QUICK_ADD_LIST_STORAGE_KEY = "torder.widget-quick-add-list";

export function readWidgetLocalPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeWidgetLocalPref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // localStorage 不可用时退化为会话内状态
  }
}
