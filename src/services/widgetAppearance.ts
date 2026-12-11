import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import {
  defaultNoteFont,
  embeddedFontStack,
  isEmbeddedFont,
  type EmbeddedFontId,
} from "../utils/embeddedFonts";

/**
 * 便签外观（个性化）领域：类型、归一化守卫、DOM 应用、启动缓存与跨窗口广播。
 *
 * 存储与广播分工（见 docs/widget-personalization-plan.md §3.1/§3.5）：
 * - 权威数据在 `widget` 设置键（widgetService.ts 经 `patch_widget_settings` 原子合并）；
 * - 本模块负责把归一化后的外观字段应用到 `document.documentElement`
 *   （`data-note-theme` 属性 + `--note-opacity` / `--font-note` 变量），
 *   widget 窗口与设置界面的预览卡片共用同一套 CSS token 选择器；
 * - 每次成功 patch 都写通 localStorage 启动缓存（两窗口共享）并广播
 *   `widget-settings-changed`，widget 窗口幂等重放外观字段。
 *   缓存只读于首帧前（main.tsx），用于消灭「默认纸色闪一帧」，不作数据源。
 */

export const noteThemeIds = ["sky", "glass", "frost"] as const;
export type NoteThemeId = (typeof noteThemeIds)[number];

/** glass / frost 共用同一套玻璃结构样式（data-note-material="glass"），
 *  仅配色与 Rust tint 不同；sky 是不透明纸面，不参与。 */
export function isGlassNoteTheme(
  theme: NoteThemeId,
): theme is "glass" | "frost" {
  return theme === "glass" || theme === "frost";
}

/** 主题展示名（设置界面色卡）。顺序即 UI 呈现顺序；id 须与 widget.css 主题块一一对应。
 *  2026-09-08 老大定稿：纸色只保留海蓝（sky）并作为默认，其余配色与「跟随应用」
 *  全部移除；normalizeAppearance 会把旧存档里的历史主题值归一到 sky。
 *  2026-09-09 定稿：新增深色磨砂（glass）——DWM Acrylic 模糊 + 海蓝纸色
 *  alpha 化，透明度为该主题专属（见 noteGlassOpacity）。
 *  2026-11-02 新增浅色磨砂（frost）：同一套 Acrylic 结构，浅色 tint + 深色墨迹，
 *  解决深色磨砂与浅色桌面融合生硬的问题。 */
export const noteThemeOptions: ReadonlyArray<{
  id: NoteThemeId;
  name: string;
}> = [
  { id: "sky", name: "海蓝" },
  { id: "glass", name: "深色磨砂" },
  { id: "frost", name: "浅色磨砂" },
];

/** 磨砂透明度区间（UI 用百分数 15–100 展示）。
 *  2026-11-02 从 30% 下调到 15%：30–100 在双层面板叠加后观感差异被压缩（issue #13）。
 *  下限仍保留非零 alpha；如 Release 透明像素白合成复现，回退到 0.2。 */
export const MIN_NOTE_GLASS_OPACITY = 0.15;

/** 磨砂透明度默认值。同一数值同时驱动 Acrylic tint alpha 与 CSS 纸面 alpha，
 *  有效覆盖率 = 1-(1-α)²（双层叠加），0.5 → 75% 模糊覆盖：磨砂感与可读性的
 *  平衡点；0.65 时实际近乎实色（88%），是首版「看不出变化」的诱因之一。 */
export const DEFAULT_NOTE_GLASS_OPACITY = 0.5;

/** 便签外观字段的扁平集合；`widget` 设置键在此基础上再带几何/锚点字段。 */
export interface WidgetAppearance {
  noteTheme: NoteThemeId;
  /** 纸面不透明度（旧全局滑杆）。2026-09-09 起透明度归磨砂主题专属，
   *  滑杆 UI 已移除，字段保留但归一恒为 1（历史存档值一并失效）。 */
  noteOpacity: number;
  /** 磨砂主题专属透明度（0.15–1，UI 百分数展示）。仅 glass / frost 生效：
   *  驱动 Rust set_widget_glass 的 Acrylic tint alpha 与 CSS --note-glass-alpha
   *  （纸面渐变 alpha 化）。 */
  noteGlassOpacity: number;
  noteFont: EmbeddedFontId;
  noteFontSize: number;
  /** 纸面白点纹理 */
  noteTexture: boolean;
  /** 条目间行格线 */
  noteRules: boolean;
  /** 顶部图钉 */
  notePin: boolean;
  /** 清单色点 */
  noteDots: boolean;
  /** 隐藏已完成条目（行为字段：列表派生过滤，非样式） */
  noteHideDone: boolean;
  /** 双击条目就地编辑标题（行为字段：交互开关，防误触可在设置关闭） */
  noteDblEdit: boolean;
}

/** 默认外观（= 经典黄）。经 normalizeAppearance 生成，与守卫共用同一份默认值来源。 */
export const defaultWidgetAppearance: WidgetAppearance =
  normalizeAppearance(undefined);

export function isNoteThemeId(value: unknown): value is NoteThemeId {
  return (
    typeof value === "string" &&
    (noteThemeIds as readonly string[]).includes(value)
  );
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/**
 * 非法值一律回默认（与 settingsService 的守卫风格一致）。null/undefined/坏对象
 * 都返回默认外观——即海蓝纸，保证旧存档与损坏缓存天然兼容。
 *
 * 2026-09-08 老大定稿收敛：
 * - 纸色只保留 sky，历史存档里的任何主题值（classic/sakura/auto…）都归一到 sky；
 * - 字号设置面已移除，noteFontSize 锁死 14px（存档中的历史值一并忽略）；
 * - 纸面细节开关（纹理/格线/图钉/色点）的设置面已移除，字段与归一逻辑保留，
 *   历史存档值继续生效（无 UI 可再修改）。
 * 2026-09-09 定稿：新增深色磨砂（glass），透明度归其专属——
 * noteOpacity 锁死 1（旧全局滑杆移除），noteGlassOpacity 接管透明度语义。
 * 2026-11-02 新增浅色磨砂（frost），与 glass 共用结构、独立配色。
 */
export function normalizeAppearance(parsed: unknown): WidgetAppearance {
  const raw = (
    typeof parsed === "object" && parsed !== null ? parsed : {}
  ) as Partial<WidgetAppearance>;
  return {
    noteTheme: isNoteThemeId(raw.noteTheme) ? raw.noteTheme : "sky",
    noteOpacity: 1,
    noteGlassOpacity: clampNumber(
      raw.noteGlassOpacity,
      MIN_NOTE_GLASS_OPACITY,
      1,
      DEFAULT_NOTE_GLASS_OPACITY,
    ),
    noteFont: parseNoteFont(raw.noteFont),
    noteFontSize: 14,
    noteTexture: typeof raw.noteTexture === "boolean" ? raw.noteTexture : true,
    noteRules: typeof raw.noteRules === "boolean" ? raw.noteRules : true,
    notePin: typeof raw.notePin === "boolean" ? raw.notePin : true,
    noteDots: typeof raw.noteDots === "boolean" ? raw.noteDots : true,
    noteHideDone:
      typeof raw.noteHideDone === "boolean" ? raw.noteHideDone : false,
    noteDblEdit: typeof raw.noteDblEdit === "boolean" ? raw.noteDblEdit : true,
  };
}

function parseNoteFont(value: unknown): EmbeddedFontId {
  if (isEmbeddedFont(value)) return value;
  if (value === "sans" || value === "system") return "gen-shin-gothic";
  return defaultNoteFont;
}

/**
 * 把外观应用到当前窗口的 documentElement。幂等：重复调用结果一致，
 * 因此广播接收方（widget 收到自己几何写入触发的广播）无需按来源排除。
 * 字号经 `--note-fs` 基准 token 缩放整套便签字号（widget.css 派生比值）；
 * 纸面细节开关以 `.note-no-*` 类表达（CSS 定义见 widget.css 末尾）；
 * `noteHideDone` 是行为过滤不是样式，由 WidgetApp 的条目派生消费（不在此处理）。
 *
 * 磨砂玻璃（2026-09-09）：仅 widget 窗口上下文调用本函数（WidgetApp +
 * main.tsx 缓存重放），故在此内聚 invoke `set_widget_glass`——glass / frost
 * 开 Acrylic（tint alpha = noteGlassOpacity，tint 由 Rust 按 light 选择），
 * 切走即清除；非 Tauri（mock）只落 CSS alpha，玻璃退化为半透明无模糊。
 * 非 Windows 平台 Rust 侧 no-op。
 *
 * 2026-11-02：glass 与 frost 共用结构样式，靠 data-note-material="glass"
 * 标记；具体配色仍由 data-note-theme 区分。
 *
 * 固定态无需降级（2026-09-29 收敛）：便签「固定」只把窗口 owner 设为
 * Progman（`widget.rs::set_widget_locked`），窗口**始终是顶层窗口**，SWCA
 * Acrylic 照常可用——此前那套「挂成 Progman 子窗口」的实现会让玻璃黑死，
 * 现已移除，`locked` 参数随之删除。
 */
let latestAppearance: WidgetAppearance | null = null;
let glassSuspended = false;
let lastGlassRequest: string | null = null;

/** 原生玻璃请求的去重键：关闭态不关心 alpha/light，开启态三者任一变化都要重发。 */
export function glassRequestKey(
  enabled: boolean,
  alpha: number,
  light: boolean,
): string {
  return enabled ? `on:${alpha}:${light}` : "off";
}

/**
 * 原生 Acrylic 只在真实变化时调用。
 *
 * 便签自己的几何落盘（拖动/缩放后 300ms 防抖）也会广播完整外观；如果每次
 * 广播都重设 SWCA，窗口在拖动期间会额外反复重建模糊层，和逐帧拖拽叠加后
 * 就是用户看到的掉帧。这里按 enabled/alpha/light 去重，保证一次稳定外观
 * 只对应一次原生调用。
 */
function applyNativeGlass(appearance: WidgetAppearance): void {
  if (!isTauri()) return;
  const enabled = !glassSuspended && isGlassNoteTheme(appearance.noteTheme);
  const light = appearance.noteTheme === "frost";
  const alpha = appearance.noteGlassOpacity;
  const key = glassRequestKey(enabled, alpha, light);
  if (key === lastGlassRequest) return;
  lastGlassRequest = key;
  void invoke("set_widget_glass", { enabled, alpha, light }).catch(() => {
    // 调用失败（窗口未就绪等）时清掉键，下次外观广播允许重试。
    if (lastGlassRequest === key) lastGlassRequest = null;
  });
}

/**
 * 交互期暂停原生 Acrylic（拖动、缩放、窗口高度动画）。
 *
 * Win10 v1903+/Win11 的 SWCA Acrylic 在窗口移动/改变大小时会逐帧重算
 * 模糊，这是已知的未公开 API 性能缺陷；此时改用 `note-glass-suspended`
 * 的实色纸面，交互结束再恢复玻璃。只切换原生层，不动用户的外观设置。
 */
export function setWidgetGlassSuppressed(suppressed: boolean): void {
  if (glassSuspended === suppressed) return;
  glassSuspended = suppressed;
  document.documentElement.classList.toggle("note-glass-suspended", suppressed);
  if (latestAppearance) applyNativeGlass(latestAppearance);
}

export function applyWidgetAppearance(appearance: WidgetAppearance): void {
  latestAppearance = appearance;
  const root = document.documentElement;
  const glass = isGlassNoteTheme(appearance.noteTheme);
  root.dataset.noteTheme = appearance.noteTheme;
  if (glass) root.dataset.noteMaterial = "glass";
  else root.removeAttribute("data-note-material");
  root.style.setProperty("--note-opacity", String(appearance.noteOpacity));
  root.style.setProperty(
    "--note-glass-alpha",
    String(appearance.noteGlassOpacity),
  );
  root.style.setProperty("--note-fs", `${appearance.noteFontSize}px`);
  root.style.setProperty(
    "--font-note",
    embeddedFontStack(parseNoteFont(appearance.noteFont)),
  );
  root.classList.toggle("note-no-texture", !appearance.noteTexture);
  root.classList.toggle("note-no-rules", !appearance.noteRules);
  root.classList.toggle("note-no-pin", !appearance.notePin);
  root.classList.toggle("note-no-dots", !appearance.noteDots);
  root.classList.toggle("note-glass-suspended", glassSuspended && glass);
  applyNativeGlass(appearance);
}

const APPEARANCE_CACHE_KEY = "torder.widget-appearance";
export const WIDGET_SETTINGS_EVENT = "widget-settings-changed";

/** 启动缓存写入（localStorage 两窗口共享，只作首帧提示，不作数据源）。 */
function writeAppearanceCache(appearance: WidgetAppearance): void {
  try {
    window.localStorage.setItem(
      APPEARANCE_CACHE_KEY,
      JSON.stringify(appearance),
    );
  } catch {
    // 隐私模式等 localStorage 不可用：仅失去首帧防闪，不影响功能
  }
}

/**
 * 首帧前的同步外观应用（main.tsx 在 createRoot 之前调用，仅 widget 入口）。
 * 权威设置随后仍由 WidgetApp 异步读取并覆盖。
 */
export function applyWidgetAppearanceFromCache(): void {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_CACHE_KEY);
    if (!raw) return;
    applyWidgetAppearance(normalizeAppearance(JSON.parse(raw)));
  } catch {
    // 缓存损坏即保持默认（:root token 即经典黄）
  }
}

/**
 * patch 成功后的统一发布点：写通启动缓存 + 广播。
 * - Tauri：`emit` 广播所有窗口（含发送者自身；接收方幂等应用，无需排除来源）。
 * - mock：BroadcastChannel 跨标签页送达 /#widget 预览页。
 */
export function publishWidgetSettings(appearance: WidgetAppearance): void {
  writeAppearanceCache(normalizeAppearance(appearance));
  if (isTauri()) {
    void emit(WIDGET_SETTINGS_EVENT, appearance).catch(() => undefined);
    return;
  }
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(WIDGET_SETTINGS_EVENT);
  channel.postMessage(appearance);
  channel.close();
}

/**
 * 监听外观广播。Tauri 的 listen 是异步注册，这里把注册未完成时的清理
 * 兜住（与 WidgetApp 现有 unlisteners 范式一致）；mock 走 BroadcastChannel。
 * 返回同步清理函数。
 */
export function listenWidgetSettings(
  handler: (appearance: WidgetAppearance) => void,
): () => void {
  if (isTauri()) {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listen<WidgetAppearance>(WIDGET_SETTINGS_EVENT, (event) => {
      handler(event.payload);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(WIDGET_SETTINGS_EVENT);
  channel.onmessage = (event) => handler(event.data as WidgetAppearance);
  return () => channel.close();
}

/* === 应用主题广播 ===
   theme.ts 的 applyThemePreference 每次应用暗/亮时广播 { dark }；widget 窗口
   监听后更新自身 data-theme。原「跟随应用」纸色（auto）已随主题收敛移除，
   广播链保留：data-theme 仍影响 widget 窗口内的壳层样式，成本为零。 */

export const APP_THEME_EVENT = "app-theme-changed";

export function broadcastAppTheme(dark: boolean): void {
  if (isTauri()) {
    void emit(APP_THEME_EVENT, { dark }).catch(() => undefined);
    return;
  }
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(APP_THEME_EVENT);
  channel.postMessage({ dark });
  channel.close();
}

export function listenAppTheme(handler: (dark: boolean) => void): () => void {
  if (isTauri()) {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listen<{ dark: boolean }>(APP_THEME_EVENT, (event) => {
      handler(event.payload.dark);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(APP_THEME_EVENT);
  channel.onmessage = (event) => handler(Boolean(event.data?.dark));
  return () => channel.close();
}

/** 应用主题的 localStorage 启动缓存：auto 主题在 widget 首帧前解析暗/亮用。 */
const APP_THEME_CACHE_KEY = "torder.app-theme-cache";

export function cacheAppTheme(dark: boolean): void {
  try {
    window.localStorage.setItem(APP_THEME_CACHE_KEY, dark ? "1" : "0");
  } catch {
    // 仅失去 auto 主题的首帧精度，不影响功能
  }
}

/** widget 入口首帧前读取（main.tsx）；返回 dark 或 null（无缓存）。 */
export function readCachedAppTheme(): boolean | null {
  try {
    const raw = window.localStorage.getItem(APP_THEME_CACHE_KEY);
    if (raw === "1") return true;
    if (raw === "0") return false;
  } catch {
    // 读不到就保持 light 默认
  }
  return null;
}
