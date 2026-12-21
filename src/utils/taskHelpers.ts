import {
  Archive,
  Calendar,
  CheckCircle2,
  FolderOpen,
  Star,
  type LucideIcon,
} from "lucide-react";
import {
  fromDateTimeLocal,
  getDefaultDueAtLocal,
  toDateKey,
  toDateTimeLocal,
  toLocalDateKey,
} from "./taskDates";
import { normalizeTags } from "./taskPrediction";
import { taskViewCopy } from "../constants/taskViews";
import { defaultTaskScope } from "../stores/taskStore";
import type { AppSettings, DefaultDueDate } from "../types/settings";
import type {
  CreateTaskInput,
  RecurrenceFrequency,
  RecurringRule,
  SystemView,
  Task,
  TaskList,
  TaskScope,
} from "../types/database";

export interface TaskDraft {
  title: string;
  note: string;
  priority: 0 | 1 | 2;
  listId: string;
  scheduledDate: string;
  dueAt: string;
  remindBefore: number | null;
  recurrenceFrequency: RecurrenceFrequency | null;
  recurrenceInterval: number;
  recurrenceWeekdays: number[];
  recurrenceMonthDay: number;
  generateAheadMinutes: number;
  generateAheadUnit: "hours" | "days";
  recurrenceEndAt: string;
  tagsInput: string;
}

export type CreateTaskDefaults = Pick<
  AppSettings,
  "defaultPriority" | "defaultDueDate" | "defaultReminderMinutes"
>;

/**
 * 新建任务的唯一默认值解析点。显式输入优先，其次是调用方已经确定的上下文，
 * 最后才使用设置中的默认值。快捷输入、便签和迷你速记都必须经过这里，
 * 避免不同入口各写一套默认值。
 */
export function resolveCreateTaskInput(
  input: CreateTaskInput,
  defaults: CreateTaskDefaults,
  now = new Date(),
): CreateTaskInput {
  const priority =
    input.priority ??
    (defaults.defaultPriority === 0 ||
    defaults.defaultPriority === 1 ||
    defaults.defaultPriority === 2
      ? defaults.defaultPriority
      : 1);
  const dueAt =
    input.dueAt !== undefined
      ? input.dueAt
      : fromDateTimeLocal(
          resolveDefaultDueAtLocal(defaults.defaultDueDate, now),
        );
  const remindBefore =
    input.remindBefore !== undefined
      ? input.remindBefore
      : dueAt && defaults.defaultReminderMinutes >= 0
        ? defaults.defaultReminderMinutes
        : null;

  return {
    ...input,
    priority,
    listId: input.listId ?? "",
    scheduledDate: input.scheduledDate ?? null,
    dueAt,
    remindBefore,
    tags: input.tags ?? [],
  };
}

/**
 * 默认截止的本地 datetime-local 值。目标日期沿用「当前 + 1 小时」的钟点，
 * 与新建弹窗原有行为一致。
 */
export function resolveDefaultDueAtLocal(
  defaultDueDate: DefaultDueDate,
  now = new Date(),
): string {
  if (defaultDueDate === "none") return "";
  const fallback = getDefaultDueAtLocal(now);
  const time = fallback.split("T")[1] ?? "09:00";
  const due = new Date(now);
  if (defaultDueDate === "tomorrow") due.setDate(due.getDate() + 1);
  if (defaultDueDate === "next_monday") {
    due.setDate(due.getDate() + ((8 - due.getDay()) % 7 || 7));
  }
  return `${toDateKey(due)}T${time}`;
}

export function getScopeTitle(scope: TaskScope, lists: TaskList[]): string {
  if (scope.kind === "view") return taskViewCopy[scope.view].title;
  return findList(lists, scope.listId)?.name ?? "我的清单";
}

export function isScopeActive(current: TaskScope, target: TaskScope): boolean {
  if (current.kind !== target.kind) return false;
  return current.kind === "view"
    ? current.view === (target as { kind: "view"; view: SystemView }).view
    : current.listId === (target as { kind: "list"; listId: string }).listId;
}

export function buildCounts(
  tasks: Task[],
  lists: TaskList[],
  showCompleted: boolean,
  filterTags: readonly string[] = [],
) {
  // 「全部任务」和清单角标必须和后端同名视图的过滤口径一致：始终排除归档，
  // 已完成只在用户打开「显示已完成」时计入。否则角标会比列表里的条数虚高。
  const activeTags = filterTags.map((tag) =>
    tag.toLocaleLowerCase("zh-CN"),
  );
  const tagScoped =
    activeTags.length === 0
      ? tasks
      : tasks.filter((task) =>
          task.tags.some((tag) =>
            activeTags.includes(tag.toLocaleLowerCase("zh-CN")),
          ),
        );
  const inScope = (task: Task) =>
    task.status !== "archived" && (showCompleted || task.status !== "done");

  const views: Record<SystemView, number> = {
    all: tagScoped.filter(inScope).length,
    today: tagScoped.filter((task) => matchesViewCount(task, "today")).length,
    planned: tagScoped.filter((task) => matchesViewCount(task, "planned"))
      .length,
    overdue: tagScoped.filter((task) => matchesViewCount(task, "overdue"))
      .length,
    "no-date": tagScoped.filter((task) => matchesViewCount(task, "no-date"))
      .length,
    important: tagScoped.filter((task) => matchesViewCount(task, "important"))
      .length,
    completed: tagScoped.filter((task) => task.status === "done").length,
    // 归档角标：allTasks 含归档任务（B-01），这里单独计数。
    archived: tagScoped.filter((task) => task.status === "archived").length,
    // allTasks 不含已软删除的任务，回收站角标恒为 0（侧栏对其隐藏角标）。
    deleted: 0,
  };
  const listCounts: Record<string, number> = {};
  for (const list of lists) {
    listCounts[list.id] = tagScoped.filter(
      (task) => task.listId === list.id && inScope(task),
    ).length;
  }
  return { views, lists: listCounts };
}

function matchesViewCount(task: Task, view: SystemView): boolean {
  if (task.status === "done" || task.status === "archived") return false;
  if (view === "today") {
    return taskPlanDateKey(task) === toDateKey(new Date());
  }
  if (view === "planned")
    return task.scheduledDate !== null || task.dueAt !== null;
  if (view === "overdue") {
    if (!task.dueAt) return false;
    return localDateKey(new Date(task.dueAt)) < localDateKey(new Date());
  }
  if (view === "no-date") return task.dueAt === null;
  if (view === "important") return task.priority === 2;
  return true;
}

function localDateKey(date: Date): string {
  return toDateKey(date);
}

function taskPlanDateKey(task: Task): string | null {
  return task.scheduledDate ?? toLocalDateKey(task.dueAt);
}

export function pickDefaultListId(scope: TaskScope, lists: TaskList[]): string {
  if (scope.kind === "list") return scope.listId;
  // 不偏置 "work"：该清单可能已被删除（issue #9），第一个剩余清单更可靠。
  return lists[0]?.id ?? "";
}

function findList(lists: TaskList[], id: string): TaskList | null {
  return lists.find((list) => list.id === id) ?? null;
}

export function emptyDraft(
  defaultListId: string,
  defaultReminderMinutes = 1440,
  defaultScheduledDate = "",
  /** F2 · T-10 甲组：来自设置的新建默认值。 */
  defaults?: {
    priority?: AppSettings["defaultPriority"];
    dueDate?: DefaultDueDate;
    title?: string;
  },
): TaskDraft {
  const useScheduledOnly = Boolean(defaultScheduledDate);
  // -1 表示「不预设」，回落到中优先级现状
  const presetPriority = defaults?.priority;
  const priority: 0 | 1 | 2 =
    presetPriority === 0 || presetPriority === 1 || presetPriority === 2
      ? presetPriority
      : 1;
  const dueAt = useScheduledOnly
    ? ""
    : resolveDefaultDueAtLocal(defaults?.dueDate ?? "none");
  return {
    title: defaults?.title ?? "",
    note: "",
    priority,
    listId: defaultListId,
    scheduledDate: defaultScheduledDate,
    dueAt,
    remindBefore:
      useScheduledOnly || defaultReminderMinutes < 0
        ? null
        : defaultReminderMinutes,
    recurrenceFrequency: null,
    recurrenceInterval: 1,
    recurrenceWeekdays: [new Date().getDay()],
    recurrenceMonthDay: new Date().getDate(),
    generateAheadMinutes: 1440,
    generateAheadUnit: "days",
    recurrenceEndAt: "",
    tagsInput: "",
  };
}

export function createTaskDraft(
  task: Task | null,
  lists: TaskList[],
): TaskDraft {
  if (!task) return emptyDraft(pickDefaultListId(defaultTaskScope, lists));
  return {
    title: task.title,
    note: task.note ?? "",
    priority: task.priority,
    listId: task.listId,
    scheduledDate: task.scheduledDate ?? "",
    dueAt: toDateTimeLocal(task.dueAt),
    remindBefore: task.remindBefore,
    recurrenceFrequency: null,
    recurrenceInterval: 1,
    recurrenceWeekdays: [new Date(task.dueAt ?? Date.now()).getDay()],
    recurrenceMonthDay: new Date(task.dueAt ?? Date.now()).getDate(),
    generateAheadMinutes: 1440,
    generateAheadUnit: "days",
    recurrenceEndAt: "",
    tagsInput: task.tags.join(" "),
  };
}

export function recurringRuleDraft(rule: RecurringRule): TaskDraft {
  return {
    title: rule.title,
    note: rule.note ?? "",
    priority: rule.priority,
    listId: rule.listId,
    scheduledDate: toLocalDateKey(rule.firstDueAt) ?? "",
    dueAt: toDateTimeLocal(rule.firstDueAt),
    remindBefore: rule.remindBefore,
    recurrenceFrequency: rule.frequency,
    recurrenceInterval: rule.intervalCount,
    recurrenceWeekdays: rule.weekdays,
    recurrenceMonthDay: rule.monthDay ?? new Date(rule.firstDueAt).getDate(),
    generateAheadMinutes: rule.generateAheadMinutes,
    generateAheadUnit:
      rule.generateAheadMinutes % 1440 === 0 ? "days" : "hours",
    recurrenceEndAt: toDateTimeLocal(rule.endAt),
    tagsInput: "",
  };
}

export function getEmptyCopy(scope: TaskScope): {
  icon: LucideIcon;
  title: string;
  body: string;
} {
  if (scope.kind === "view") {
    const copy = taskViewCopy[scope.view];
    const icon =
      scope.view === "today"
        ? Calendar
        : scope.view === "completed"
          ? CheckCircle2
          : scope.view === "important"
            ? Star
              : scope.view === "archived"
                ? Archive
            : FolderOpen;
    return { icon, title: copy.emptyTitle, body: copy.emptyBody };
  }
  return {
    icon: FolderOpen,
    title: "清单为空",
    body: "",
  };
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest("input, textarea, select, [contenteditable='true']"),
  );
}

export interface QuickAddParsed {
  title: string;
  priority?: 0 | 1 | 2;
  listId?: string;
  tags: string[];
  dueAt: string | null;
  /**
   * dueAt 来自「到X」截止词（如「到周五」）：任务应从创建/查看日期跨天
   * 持续到 dueAt（跨天任务，便签区间逐日可见）。普通日期词（今天/周X）
   * 恒为 false——那只表达「某天要做」，不表达「持续到某天」。
   */
  dueIsDeadline: boolean;
  /**
   * 「从X到Y」或「X开始」里的起点日期键（YYYY-MM-DD）。null = 未显式写起点，
   * 由调用方按当前视图/今天决定。起点只在跨天任务里与 scheduledDate 配合。
   */
  startDateKey: string | null;
}

const weekdayNumber: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};

/**
 * 自然语言快速添加解析：`#清单` `!高|!中|!低` `今天/明天/后天/周X/下周X`
 * `下下周X` / `X号` / `X月X号` `到X`（截止词，跨天任务）
 * `从X到Y` / `X开始`（显式起点）`HH:MM`。
 * 其余文本拼成标题；未识别的 token 一律保留，不打断输入。
 * 日期词与截止词占同一个槽位，先出现者生效（`到X` / `从X到Y` 生效时置
 * dueIsDeadline）。中文逗号/顿号/分号与空白都作分隔符便于口语式断句，
 * 但分隔符只在**两侧都是标题片段**时才留在标题里（中文标点原样保留，
 * 空白归一为单个空格）——`买牛奶，鸡蛋` 的逗号不会丢，`周报，今天开始`
 * 里被语法吃掉那半边的逗号才随 token 一起丢弃。
 */
/**
 * B-03 速记日期词（不含「从/到/开始」语法前缀）：
 * 今天/明天/后天、周X/下周X/下下周X、X号/X日、X月X号。
 * 月限定 1-12、日限定 1-31，越界写法（如 13月40号）不匹配、原样留在标题。
 */
const QUICK_ADD_DATE_WORD =
  "(?:今天|明天|后天|(?:下?下?周|星期)周?[一二三四五六日天]|(?:1[0-2]|0?[1-9])月(?:3[01]|[12]\\d|0?[1-9])[号日]|(?:3[01]|[12]\\d|0?[1-9])[号日])";
const QUICK_ADD_SPAN_PATTERN = new RegExp(
  `^从(${QUICK_ADD_DATE_WORD})到(${QUICK_ADD_DATE_WORD})$`,
);
const QUICK_ADD_START_PATTERN = new RegExp(`^(${QUICK_ADD_DATE_WORD})开始$`);
const QUICK_ADD_DEADLINE_PATTERN = new RegExp(`^到(${QUICK_ADD_DATE_WORD})$`);
const QUICK_ADD_DATE_PATTERN = new RegExp(`^${QUICK_ADD_DATE_WORD}$`);

export function parseQuickAddText(
  text: string,
  lists: TaskList[],
): QuickAddParsed {
  // token 与分隔符交替切出：分隔符要原样留着，供标题按上下文取舍
  const segments = text.trim().match(/[，、；\s]+|[^，、；\s]+/g) ?? [];
  let priority: 0 | 1 | 2 | undefined;
  let listId: string | undefined;
  const tags: string[] = [];
  let dateToken: string | undefined;
  let startDateKey: string | null = null;
  let dueIsDeadline = false;
  let timeToken: string | undefined;
  const titleParts: string[] = [];
  let pendingSeparator = "";

  for (const token of segments) {
    if (/^[，、；\s]+$/.test(token)) {
      pendingSeparator += token;
      continue;
    }
    // 进标题才算「用得上」：被语法消费的 token 会连同挂起的分隔符一起丢弃
    const separator = pendingSeparator;
    pendingSeparator = "";
    if (token.startsWith("#")) {
      const name = token.slice(1);
      const list = lists.find((item) => item.name === name);
      if (list) {
        listId = list.id;
        continue;
      }
      if (name.trim()) {
        tags.push(name.trim());
        continue;
      }
    }
    if (token.startsWith("!")) {
      const value = token.slice(1);
      if (value === "高") {
        priority = 2;
        continue;
      }
      if (value === "中") {
        priority = 1;
        continue;
      }
      if (value === "低") {
        priority = 0;
        continue;
      }
    }
    // 「从X到Y」：一个 token 同时给出起点与截止，是最贴近口语的跨天写法
    const spanMatch = token.match(QUICK_ADD_SPAN_PATTERN);
    if (spanMatch) {
      // 已有日期槽位时让位（首个日期词生效），但 token 仍然吞掉不进标题
      if (!dateToken && startDateKey === null) {
        startDateKey = resolveQuickAddStartDate(spanMatch[1]);
        dateToken = spanMatch[2];
        dueIsDeadline = true;
      }
      continue;
    }
    // 「X开始」只声明起点，不改变截止语义
    const startMatch = token.match(QUICK_ADD_START_PATTERN);
    if (startMatch) {
      startDateKey ??= resolveQuickAddStartDate(startMatch[1]);
      continue;
    }
    if (QUICK_ADD_DATE_PATTERN.test(token)) {
      dateToken ??= token;
      continue;
    }
    if (QUICK_ADD_DEADLINE_PATTERN.test(token)) {
      // 「到X」截止词：吞掉不进标题；已有日期词时让位（首个日期词生效）
      const word = token.slice(1);
      if (!dateToken) {
        dateToken = word;
        dueIsDeadline = true;
      }
      continue;
    }
    if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(token)) {
      timeToken ??= token;
      continue;
    }
    if (titleParts.length > 0) {
      titleParts.push(joinTitleSeparator(separator));
    }
    titleParts.push(token);
  }

  let dueAt = resolveQuickAddDue(dateToken, timeToken);
  // 起点晚于截止（如「从下周一到周五」按当日口径解析出本周五早于下周一）：
  // 截止顺延整周（同周内的相对位置不变），而不是丢掉起点——丢起点会让
  // 「从下周一到周五」塌成「今天到本周五」，与用户说的不是一回事。
  const dueDateKey = toLocalDateKey(dueAt);
  if (startDateKey && dueAt && dueDateKey && startDateKey > dueDateKey) {
    const shifted = new Date(dueAt);
    shifted.setDate(shifted.getDate() + 7);
    dueAt = shifted.toISOString();
  }

  return {
    title: titleParts.join(""),
    priority,
    listId,
    tags: normalizeTags(tags),
    dueAt,
    dueIsDeadline,
    startDateKey,
  };
}

/** 标题片段之间的分隔符：纯空白归一为单个空格，含中文标点则原样保留。 */
function joinTitleSeparator(separator: string): string {
  const withoutPunctuation = separator.replace(/[，、；]/g, "");
  return withoutPunctuation === separator ? " " : separator.trim();
}

export function parseTagsInput(value: string): string[] {
  return normalizeTags(value.split(/[\s,，、]+/));
}

/** 日期词 → 当地 Date（保持当前时分；只解析日期，不处理时间词）。 */
function resolveQuickAddDate(dateToken: string): Date {
  const date = new Date();
  const today = new Date();
  if (dateToken === "今天") {
    // 保持当天
  } else if (dateToken === "明天") {
    date.setDate(date.getDate() + 1);
  } else if (dateToken === "后天") {
    date.setDate(date.getDate() + 2);
  } else if (/^(?:1[0-2]|0?[1-9])月(?:3[01]|[12]\d|0?[1-9])[号日]$/.test(dateToken)) {
    // 「X月X号」：按「下一个不早于今天的那一天」理解，今年已过顺延到明年；
    // 当月不存在该日时收紧到月末（2月30号 → 2月末）。
    const match = dateToken.match(/^(\d{1,2})月(\d{1,2})[号日]$/)!;
    const month = Number(match[1]) - 1;
    const day = Number(match[2]);
    const year = today.getFullYear();
    const target = new Date(
      year,
      month,
      clampDayOfMonth(year, month, day),
    );
    if (target.getTime() < startOfLocalDay(today).getTime()) {
      const nextYear = year + 1;
      target.setFullYear(nextYear, month, clampDayOfMonth(nextYear, month, day));
    }
    date.setTime(target.getTime());
  } else if (/^(?:3[01]|[12]\d|0?[1-9])[号日]$/.test(dateToken)) {
    // 「X号」：当月已过顺延到下个月；当月不存在该日时收紧到月末。
    const day = Number(dateToken.replace(/[号日]$/, ""));
    const year = today.getFullYear();
    const month = today.getMonth();
    let target = new Date(year, month, clampDayOfMonth(year, month, day));
    if (target.getTime() < startOfLocalDay(today).getTime()) {
      const nextMonth = month + 1;
      const nextYear = year + Math.floor(nextMonth / 12);
      const normalizedMonth = nextMonth % 12;
      target = new Date(
        nextYear,
        normalizedMonth,
        clampDayOfMonth(nextYear, normalizedMonth, day),
      );
    }
    date.setTime(target.getTime());
  } else {
    const match = dateToken.match(
      /^(下下周|下周|周|星期)周?([一二三四五六日天])$/,
    );
    if (match) {
      const target = weekdayNumber[match[2]];
      const weeks = match[1] === "下下周" ? 2 : match[1] === "下周" ? 1 : 0;
      let diff = target - (today.getDay() || 7);
      diff += weeks * 7;
      if (weeks === 0 && diff <= 0) diff += 7;
      date.setDate(today.getDate() + diff);
    }
  }
  return date;
}

/** 目标月份不存在该日时收紧到当月最后一天（如 2月30号 → 2月末）。 */
function clampDayOfMonth(year: number, month: number, day: number): number {
  return Math.min(day, new Date(year, month + 1, 0).getDate());
}

/** 当天的本地零点（比较「是否已过」时忽略时刻）。 */
function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** 显式起点日期词 → YYYY-MM-DD（scheduledDate 只需要日期键，不含时刻）。 */
function resolveQuickAddStartDate(dateToken: string): string {
  return toDateKey(resolveQuickAddDate(dateToken));
}

/** 日期词 + 时间词 → ISO；无日期词时时间已过顺延到明天。 */
function resolveQuickAddDue(
  dateToken: string | undefined,
  timeToken: string | undefined,
): string | null {
  if (!dateToken && !timeToken) return null;

  const date = dateToken ? resolveQuickAddDate(dateToken) : new Date();

  if (timeToken) {
    const [hour, minute] = timeToken.split(":").map(Number);
    date.setHours(hour, minute, 0, 0);
    // 没写日期、时间已过 → 顺延到明天同一时间
    if (!dateToken && date.getTime() < Date.now()) {
      date.setDate(date.getDate() + 1);
    }
  } else {
    // 只写了日期没写时间：默认当天 9:00，已过则 23:59
    date.setHours(9, 0, 0, 0);
    if (date.getTime() < Date.now()) date.setHours(23, 59, 0, 0);
  }

  return date.toISOString();
}
