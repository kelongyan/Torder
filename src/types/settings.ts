import type { SystemView, TaskLayout, TaskScope } from "./database";
import type { UiFontPreference } from "../utils/embeddedFonts";

export type ThemePreference = "system" | "light" | "dark";
/** T-09 强调色预设（设计稿 §2.4 六色板）；blue 为默认即无 data-accent 属性。 */
export type AccentPreference =
  "blue" | "violet" | "teal" | "green" | "amber" | "rose";
/** T-10 甲组：新建事项的默认截止。 */
export type DefaultDueDate = "none" | "today" | "tomorrow" | "next_monday";
/** T-10 甲组：提示音。system=系统默认音；silent=静音通知。 */
export type NotificationSound = "system" | "silent";
export type SavedViewIcon = "filter" | "star" | "calendar" | "tag";

/**
 * 设置面板标识。放在 types 层而非 SettingsDialog，是为了让移动壳契约
 * （mobile/types.ts）能声明「打开设置并直达某面板」而不反向依赖组件。
 */
export type SettingsPanelId =
  | "general"
  | "appearance"
  | "defaults"
  | "notifications"
  | "sync"
  | "data"
  | "shortcuts"
  | "about";

/**
 * `SettingsPanelId` 的运行期白名单。
 *
 * 面板 id 会从进程外传进来（托盘菜单 `settings:<id>`），Rust 侧只做前缀切分、
 * 不校验合法性，所以这里是唯一权威校验点：不认识的 id 一律拒绝，
 * 避免脏值流进 `settingsPanel` state（表现为「点了没反应」或退化成默认面板）。
 * 新增面板时两处一起加——`satisfies` 会让漏改在这里报编译错误。
 */
export const SETTINGS_PANEL_IDS = [
  "general",
  "appearance",
  "defaults",
  "notifications",
  "sync",
  "data",
  "shortcuts",
  "about",
] as const satisfies readonly SettingsPanelId[];

export function isSettingsPanelId(value: unknown): value is SettingsPanelId {
  return (
    typeof value === "string" &&
    (SETTINGS_PANEL_IDS as readonly string[]).includes(value)
  );
}

export interface SavedTaskView {
  id: string;
  name: string;
  icon: SavedViewIcon;
  scope: TaskScope;
  query: string;
  showCompleted: boolean;
  layout: TaskLayout;
}

export interface AppSettings {
  theme: ThemePreference;
  /** T-09：强调色预设，持久化为 data-accent 属性。 */
  accent: AccentPreference;
  uiFont: UiFontPreference;
  defaultReminderMinutes: number;
  defaultListId: string;
  defaultView: SystemView;
  trashRetentionDays: number | null;
  backupRetentionCount: number;
  savedViews: SavedTaskView[];
  /** T-10 甲组：新建事项默认截止。 */
  defaultDueDate: DefaultDueDate;
  /** T-10 甲组：新建事项默认优先级；-1 = 不预设（保持中优先级现状）。 */
  defaultPriority: -1 | 0 | 1 | 2;
  /** T-10 甲组：速记文本是否解析自然语言（关闭则整句作标题）。 */
  quickAddNaturalLanguage: boolean;
  /**
   * T-10 甲组：打勾后是否立刻把事项归入「已完成」段。
   * 关闭时刚打勾的事项暂留原位（带完成样式），切视图或重载后才归位，
   * 便于连续勾选时行不在指针下跳动。
   */
  moveCompletedImmediately: boolean;
  /** T-10 甲组：系统通知总开关（门控 useTaskReminder）。 */
  notificationsEnabled: boolean;
  /** T-10 甲组：提示音（system=系统音；silent=静音通知）。 */
  notificationSound: NotificationSound;
  /** 阶段 D · T-10 乙组：每日回顾提醒（到点发系统通知，未启动不补发）。 */
  reviewReminderEnabled: boolean;
  /** 阶段 D · T-10 乙组：每日回顾提醒时刻，格式 "HH:MM"。 */
  reviewReminderTime: string;
  /** 阶段 D · T-10 乙组：逾期任务自动顺延到明天（每日首次执行一次）。 */
  autoPostponeOverdue: boolean;
  /** 阶段 D · T-10 乙组：专注时段免打扰（专注运行期间抑制任务提醒，结束后补发）。 */
  focusDndEnabled: boolean;
  /**
   * 桌面列表时间轴的树线与流光动画。默认关闭——它是装饰效果，
   * 且常驻动画会让列表持续重绘。原先挂在列表标题栏的「流光」开关上，
   * 2026-12-09 收进设置 → 外观。
   */
  taskTreeLines: boolean;
}

export const defaultAppSettings: AppSettings = {
  theme: "dark",
  accent: "blue",
  uiFont: "default",
  defaultReminderMinutes: 1440,
  defaultListId: "work",
  defaultView: "all",
  trashRetentionDays: null,
  backupRetentionCount: 20,
  savedViews: [],
  defaultDueDate: "none",
  defaultPriority: -1,
  quickAddNaturalLanguage: true,
  moveCompletedImmediately: true,
  notificationsEnabled: true,
  reviewReminderEnabled: false,
  reviewReminderTime: "21:00",
  autoPostponeOverdue: false,
  focusDndEnabled: false,
  taskTreeLines: false,
  notificationSound: "system",
};

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
}

export interface UpdateInfo {
  hasUpdate: boolean;
  latestVersion: string;
  notes: string | null;
  downloadUrl: string;
  sha256: string | null;
}
