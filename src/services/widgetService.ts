import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { getSetting } from "./settingsService";
import { localDateKey, taskPlanDateKey } from "./taskQuery";
import { isMobile } from "../utils/platform";
import {
  defaultWidgetAppearance,
  normalizeAppearance,
  publishWidgetSettings,
  type WidgetAppearance,
} from "./widgetAppearance";
import type { Task } from "../types/database";

export type TasksChangedSource = "main" | "widget" | "mini";

export interface TasksChangedPayload {
  source: TasksChangedSource;
  /**
   * 受影响日期键（YYYY-MM-DD）。主窗推送时算好；widget 收到后，
   * 若自己当前显示日期命中此列表再重拉，避免主窗的任意写操作都触发小窗全量刷新。
   * 空数组意味着"可能影响任意日期"，接收方按需保守处理。
   */
  affectedDateKeys: string[];
}

export interface WidgetSettings extends WidgetAppearance {
  enabled: boolean;
  x: number | null;
  y: number | null;
  /**
   * 窗口逻辑宽高。`h` 只在用户手动拉伸过之后才有值，跟随内容自适应期间为 null；
   * `w` 在 auto 模式下也可由设置页宽度预设单独写入。因此仍以「有没有 h」
   * 派生尺寸模式，不再单独存一个字段（两份状态迟早会不一致）。
   */
  w: number | null;
  h: number | null;
  /** null = 跟随今天；"YYYY-MM-DD" = 锚定日期 */
  anchorDate: string | null;
  /** 是否固定（锁定）便签位置与大小，不许拖拽移动和拉伸 */
  locked: boolean;
}

const WIDGET_SETTING_KEY = "widget";
/**
 * mock 模式的权威存储。settingsService 的浏览器 mock 是**内存态**（刷新即重置），
 * 而 widget 几何/外观必须跨刷新保持——否则启动缓存（持久）会被权威读取（重置为
 * 默认）覆盖，出现「闪一下又弹回」。所以 mock 的 `widget` 键单独落 localStorage，
 * 与 Tauri 的 SQLite 设置键语义对齐（该键仅本服务消费，无其它读取方）。
 */
const WIDGET_MOCK_STORE_KEY = "torder.widget-settings";

const defaultWidgetSettings: WidgetSettings = {
  ...defaultWidgetAppearance,
  enabled: false,
  x: null,
  y: null,
  w: null,
  h: null,
  anchorDate: null,
  locked: false,
};

export async function getWidgetSettings(): Promise<WidgetSettings> {
  if (!isTauri()) return readMockStore();
  const setting = await getSetting(WIDGET_SETTING_KEY);
  if (!setting) return { ...defaultWidgetSettings };
  try {
    return normalizeWidgetSettings(
      JSON.parse(setting.value) as Partial<WidgetSettings>,
    );
  } catch {
    return { ...defaultWidgetSettings };
  }
}

function readMockStore(): WidgetSettings {
  try {
    const raw = window.localStorage.getItem(WIDGET_MOCK_STORE_KEY);
    if (raw) return normalizeWidgetSettings(JSON.parse(raw));
  } catch {
    // 存档损坏走默认
  }
  return { ...defaultWidgetSettings };
}

function writeMockStore(next: WidgetSettings): void {
  try {
    window.localStorage.setItem(WIDGET_MOCK_STORE_KEY, JSON.stringify(next));
  } catch {
    // localStorage 不可用（隐私模式）：mock 退化为会话内有效
  }
}

function normalizeWidgetSettings(
  parsed: Partial<WidgetSettings>,
): WidgetSettings {
  return {
    enabled: parsed.enabled === true,
    x: typeof parsed.x === "number" ? parsed.x : null,
    y: typeof parsed.y === "number" ? parsed.y : null,
    w: typeof parsed.w === "number" ? parsed.w : null,
    h: typeof parsed.h === "number" ? parsed.h : null,
    anchorDate:
      typeof parsed.anchorDate === "string" ? parsed.anchorDate : null,
    locked: parsed.locked === true,
    // 外观字段（noteTheme/noteOpacity/noteFont/...）的守卫与默认值单点在
    // widgetAppearance.normalizeAppearance，非法值一律回默认
    ...normalizeAppearance(parsed),
  };
}

/**
 * 对 `widget` 设置键做字段级 patch，替代旧的整键读-改-写。
 * Tauri 模式：合并由 Rust 命令 `patch_widget_settings` 在单条事务内完成——
 * 主窗开关与 widget 窗几何防抖写分属两个窗口，各自 get→merge→upsert 会
 * 互相吞字段；Rust 单点串行合并后不再竞态，且 `anchorDate` 等 Rust
 * `WidgetSettings` 未声明的前端字段原样保留。
 * 浏览器 mock：权威存储见 `WIDGET_MOCK_STORE_KEY`（localStorage 持久化，
 * 单窗环境无跨窗竞态，本地 get→merge→write 即可）。
 *
 * 两条路径成功后都经 `publishWidgetSettings` 写通外观启动缓存并广播
 * `widget-settings-changed`（外观分区 → widget 窗的实时同步通道，
 * 几何写入触发的广播由接收方幂等吸收）。
 */
export async function patchWidgetSettings(
  patch: Partial<WidgetSettings>,
): Promise<WidgetSettings> {
  if (!isTauri()) {
    const current = await getWidgetSettings();
    // 与 Tauri 路径同口径：合并结果先归一化再返回/发布（非法 patch 值回默认）
    const next = normalizeWidgetSettings({ ...current, ...patch });
    writeMockStore(next);
    publishWidgetSettings(next);
    return next;
  }
  const merged = await invoke<Partial<WidgetSettings>>(
    "patch_widget_settings",
    {
      patch,
    },
  );
  const next = normalizeWidgetSettings(merged);
  publishWidgetSettings(next);
  return next;
}

/**
 * 「固定便签」的窗口层副作用（2026-09-29）：锁定 → 清可最小化样式位并把
 * 窗口 **owner** 设为桌面宿主 Progman，「显示桌面」的最小化与全局 sweep
 * 动画完全免疫，而窗口**始终保持顶层**（应用窗口可盖住它，Acrylic 磨砂
 * 照常可用）；解锁 → 恢复样式位并清 owner，显示桌面时随其他窗口一起被
 * 最小化。幂等可重复调用；mock 无窗口层，no-op；失败静默——只影响豁免效果，
 * 不影响锁定语义本身。机制与实测依据详见 src-tauri `widget.rs::set_widget_locked`。
 */
export function applyWidgetLock(locked: boolean): void {
  if (!isTauri()) return;
  void invoke("set_widget_locked", { locked }).catch(() => undefined);
}

/**
 * 收集 tasks 中所有非空 `taskPlanDateKey`，去重返回；存在跨天任务
 * （计划日期与截止日期并存且不是同一天——便签按区间显示，见 Rust
 * `query_for_widget`）时返回 null：区间中间日期无法枚举，调用方应
 * 改发空数组（"任意日期都可能受影响"）让便签保守重拉。
 * 与完成状态无关——完成后区间中间日同样需要重拉才能刷新掉。
 */
function collectDateKeys(tasks: ReadonlyArray<Task>): string[] | null {
  const set = new Set<string>();
  for (const task of tasks) {
    if (isSpanningTask(task)) return null;
    const key = taskPlanDateKey(task);
    if (key) set.add(key);
  }
  return [...set];
}

/** 跨天任务：计划日期与截止日期齐全且不属于同一天。 */
function isSpanningTask(task: Task): boolean {
  if (!task.scheduledDate || !task.dueAt) return false;
  const due = new Date(task.dueAt);
  return (
    !Number.isNaN(due.getTime()) && task.scheduledDate !== localDateKey(due)
  );
}

/**
 * 跨天任务在便签条目上的截止标识（「至 MM-DD」，本地日期）；非跨天任务
 * 返回 null。判定与查询口径（Rust `query_for_widget` 的区间子句）同源。
 */
export function widgetSpanBadge(task: Task): string | null {
  if (!isSpanningTask(task) || !task.dueAt) return null;
  return `至 ${localDateKey(new Date(task.dueAt)).slice(5)}`;
}

let notifyTimer: ReturnType<typeof setTimeout> | null = null;
/** 防抖窗口内累积的受影响日期键（并集）。 */
let pendingDateKeys: Set<string> | null = null;
/**
 * 防抖窗口内是否出现过空数组调用。空数组意为"任意日期都可能受影响"，
 * 只要出现过一次，最终发出的就是空数组（保守语义不能被后续精准键稀释）。
 */
let pendingAnyDate = false;

/**
 * 变更后广播全窗口（含自身），接收方按 source 自排除；150ms 防抖合并连续变更。
 * 携带 `affectedDateKeys` 让 widget 可以只对显示日期做精准重拉。
 * - 主窗调用：传 `previousTasks`（apply 前快照）和 `currentTasks`（apply 后状态），
 *   diff 两侧日期，包括"被删任务的旧日期"。
 * - widget 调用：无需 diff，传 undefined 即可，widget 自身按 source 自排除。
 *
 * 防抖窗口内多次调用按**并集**累积日期键（只保留最后一次会丢掉前面的键）；
 * 任一次为空数组则最终发出空数组。
 */
export function notifyTasksChanged(
  source: TasksChangedSource,
  context?: {
    previousTasks?: ReadonlyArray<Task>;
    currentTasks?: ReadonlyArray<Task>;
  },
): void {
  if (!isTauri() || isMobile()) return;
  let affectedDateKeys: string[] = [];
  if (source === "main" && context) {
    const prev = collectDateKeys(context.previousTasks ?? []);
    const curr = collectDateKeys(context.currentTasks ?? []);
    if (prev === null || curr === null) {
      // 任一侧存在跨天任务：受影响日期不可枚举，空数组走保守广播
      affectedDateKeys = [];
    } else {
      const merged = new Set<string>([...curr, ...prev]);
      affectedDateKeys = [...merged];
    }
  }
  if (affectedDateKeys.length === 0) {
    pendingAnyDate = true;
  } else {
    if (!pendingDateKeys) pendingDateKeys = new Set<string>();
    for (const key of affectedDateKeys) pendingDateKeys.add(key);
  }
  if (notifyTimer) clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    const mergedKeys = pendingAnyDate ? [] : [...(pendingDateKeys ?? [])];
    pendingAnyDate = false;
    pendingDateKeys = null;
    const payload: TasksChangedPayload = {
      source,
      affectedDateKeys: mergedKeys,
    };
    void emit("tasks-changed", payload).catch(() => undefined);
  }, 150);
}

/** 小窗点击任务：主窗监听事件选中任务，这里同时把主窗拉到前台。 */
export function openTaskInMainWindow(taskId: string): void {
  if (!isTauri()) return;
  void emit("widget-open-task", { taskId }).catch(() => undefined);
  void invoke("show_main_window").catch(() => undefined);
}

/**
 * 小窗右键菜单的循环入口：主窗监听 `widget-open-recurring` 后打开循环规则弹窗
 * （有规则则编辑既有规则、无则新建），这里同样把主窗拉到前台。
 * 与 `openTaskInMainWindow` 同构——两条通路各自一个事件，主窗侧分别落到
 * 详情抽屉与循环弹窗，互不干扰。
 */
export function openTaskRecurringInMainWindow(taskId: string): void {
  if (!isTauri()) return;
  void emit("widget-open-recurring", { taskId }).catch(() => undefined);
  void invoke("show_main_window").catch(() => undefined);
}
