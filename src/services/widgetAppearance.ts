import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import {
  defaultNoteFont,
  embeddedFontStack,
  isEmbeddedFont,
  type EmbeddedFontId,
} from "../utils/embeddedFonts";

/** 便签四个分段 Tab 的合法取值（就地声明，避免底层 appearance 模块反向依赖 widgetView 产生 ESM 环）。 */
export type WidgetTabPreference = "todo" | "today" | "done" | "important";

function isWidgetTabPreference(value: unknown): value is WidgetTabPreference {
  return (
    value === "todo" ||
    value === "today" ||
    value === "done" ||
    value === "important"
  );
}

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
  { id: "frost", name: "冰蓝磨砂" },
];

/** 磨砂透明度区间（UI 用百分数 15–100 展示）。
 *  2026-11-02 从 30% 下调到 15%：30–100 在双层面板叠加后观感差异被压缩（issue #13）。
 *  下限仍保留非零 alpha；如 Release 透明像素白合成复现，回退到 0.2。 */
export const MIN_NOTE_GLASS_OPACITY = 0.15;

/** 磨砂透明度默认值。同一数值同时驱动 Acrylic tint alpha 与 CSS 纸面 alpha，
 *  有效覆盖率 = 1-(1-α)²（双层叠加），0.5 → 75% 模糊覆盖：磨砂感与可读性的
 *  平衡点；0.65 时实际近乎实色（88%），是首版「看不出变化」的诱因之一。 */
export const DEFAULT_NOTE_GLASS_OPACITY = 0.5;

/** 便签整窗圆角半径（逻辑像素）。0 = 直角（Rust 侧显式清除 SetWindowRgn 裁切区），
 *  28 = 2.8.32 精修前的旧值。CSS `--note-radius` 与 Rust region 都从本设置派生，
 *  单一来源避免双端错位（2027-01 开放用户调整）。 */
export const MIN_NOTE_RADIUS = 0;
export const MAX_NOTE_RADIUS = 28;
export const DEFAULT_NOTE_RADIUS = 20;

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
  /** 整窗圆角半径（逻辑像素 0–28，默认 20）。同时驱动 CSS --note-radius
   *  （纸面/折角视觉）与 Rust SetWindowRgn 物理裁切（set_widget_corner_radius），
   *  双端同源；0 为直角。跨设备同步（settings_policy widget 白名单）。 */
  noteRadius: number;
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
  /** 便签标题自动换行（行为字段：关闭时单行省略，开启后长标题多行显示） */
  noteWrapTitle: boolean;
  /** 签名/顶部居中标题自定义文案（空串 = 默认「Cherish Now」/日期标题），最多 24 字 */
  noteSignature: string;
  /** 启动时打开的默认分段 Tab（设备私有、不同步、仅启动读取一次） */
  noteDefaultTab: WidgetTabPreference;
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
    // 默认回退冰蓝磨砂（frost）；已显式存档 noteTheme 的用户（含 "sky"）原值保留。
    noteTheme: isNoteThemeId(raw.noteTheme) ? raw.noteTheme : "frost",
    noteOpacity: 1,
    noteGlassOpacity: clampNumber(
      raw.noteGlassOpacity,
      MIN_NOTE_GLASS_OPACITY,
      1,
      DEFAULT_NOTE_GLASS_OPACITY,
    ),
    noteRadius: clampNumber(
      raw.noteRadius,
      MIN_NOTE_RADIUS,
      MAX_NOTE_RADIUS,
      DEFAULT_NOTE_RADIUS,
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
    noteWrapTitle:
      typeof raw.noteWrapTitle === "boolean" ? raw.noteWrapTitle : false,
    noteSignature:
      typeof raw.noteSignature === "string"
        ? Array.from(raw.noteSignature.trim()).slice(0, 24).join("")
        : "",
    noteDefaultTab: isWidgetTabPreference(raw.noteDefaultTab)
      ? raw.noteDefaultTab
      : "todo",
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
let lastGlassRequest: string | null = null;

export interface FrostGlassParams {
  /** 原生 Acrylic tint alpha（0..1），传给 set_widget_glass 的 nativeAlpha */
  alphaNative: number;
  /** CSS 薄膜 --note-glass-css-alpha（0..1） */
  alphaCss: number;
  /** 对壁纸的有效透过率 w = (1-alphaNative)(1-alphaCss) */
  wallpaperTransmission: number;
}

/**
 * frost 冰蓝双层标定纯函数（2026-12-26 UI 精修重标定，参考 GlassToDo 渐变玻璃）：
 * s ∈ [0.15, 1] → t ∈ [0, 1]，w = 0.20 - 0.14t，alphaNative = 0.50 + 0.30t，
 * alphaCss = 1 - w/(1 - alphaNative)（约 0.600 → 0.700）。
 * 冰蓝 tint #A8DDFC (168,221,252) + 薄膜 #C4EAFD (196,234,253) 合成浅天青蓝，
 * 比纯白 frost 更接近参考图的天青色调；精修后整段更通透（透过率 +0.02，
 * 50% 档 0.122 → 0.142），纯黑壁纸最透端的最严墨色（高优红）对比度约 4.6，
 * 全区间 ≥ 4.5 由 widgetAppearance.test.ts 锁定。
 * 原生层只接收最终 nativeAlpha 换算字节并套 tint RGB，不在 Rust 重复曲线公式。
 */
export function computeFrostGlassParams(
  noteGlassOpacity: number,
): FrostGlassParams {
  const s = clampNumber(
    noteGlassOpacity,
    MIN_NOTE_GLASS_OPACITY,
    1,
    DEFAULT_NOTE_GLASS_OPACITY,
  );
  const t = (s - MIN_NOTE_GLASS_OPACITY) / (1 - MIN_NOTE_GLASS_OPACITY);
  const wallpaperTransmission = 0.2 - 0.14 * t;
  const alphaNative = 0.5 + 0.3 * t;
  const alphaCss = 1 - wallpaperTransmission / (1 - alphaNative);
  return { alphaNative, alphaCss, wallpaperTransmission };
}

interface GlassPlan {
  enabled: boolean;
  nativeAlpha: number;
  cssAlpha: number;
  light: boolean;
}

function resolveGlassPlan(appearance: WidgetAppearance): GlassPlan {
  if (appearance.noteTheme === "frost") {
    const { alphaNative, alphaCss } = computeFrostGlassParams(
      appearance.noteGlassOpacity,
    );
    return {
      enabled: true,
      nativeAlpha: alphaNative,
      cssAlpha: alphaCss,
      light: true,
    };
  }
  if (appearance.noteTheme === "glass") {
    const s = clampNumber(
      appearance.noteGlassOpacity,
      MIN_NOTE_GLASS_OPACITY,
      1,
      DEFAULT_NOTE_GLASS_OPACITY,
    );
    return {
      enabled: true,
      nativeAlpha: s * 0.45,
      cssAlpha: 0.24,
      light: false,
    };
  }
  return { enabled: false, nativeAlpha: 0, cssAlpha: 1, light: false };
}

/** 原生玻璃请求的去重键：关闭态恒为 "off"，开启态按主题与 nativeAlpha 去重。 */
export function glassRequestKey(
  enabled: boolean,
  theme: NoteThemeId,
  nativeAlpha: number,
): string {
  return enabled ? `${theme}:${nativeAlpha.toFixed(4)}` : "off";
}

/**
 * 原生 Acrylic 与 CSS 薄膜 alpha 应用。原生调用按 glassRequestKey 去重，
 * 便签几何落盘触发的广播重放不会反复重建模糊层；SetWindowCompositionAttribute
 * 是同步窗口操作，防抖 120ms 合并连续请求（磨砂浓度滑杆拖动丝滑的前提）。
 */
function applyGlassPlan(appearance: WidgetAppearance): void {
  const plan = resolveGlassPlan(appearance);
  document.documentElement.style.setProperty(
    "--note-glass-css-alpha",
    String(plan.cssAlpha),
  );
  if (!isTauri()) return;
  const key = glassRequestKey(
    plan.enabled,
    appearance.noteTheme,
    plan.nativeAlpha,
  );
  if (glassNativeTimer) clearTimeout(glassNativeTimer);
  glassNativeTimer = setTimeout(() => {
    glassNativeTimer = null;
    if (key === lastGlassRequest) return;
    lastGlassRequest = key;
    void invoke("set_widget_glass", {
      enabled: plan.enabled,
      nativeAlpha: plan.nativeAlpha,
      light: plan.light,
    }).catch(() => {
      if (lastGlassRequest === key) lastGlassRequest = null;
    });
  }, NATIVE_APPLY_DEBOUNCE_MS);
}

export const WIDGET_GLASS_PREVIEW_EVENT = "widget-glass-preview";

/** 原生圆角请求的去重值：广播幂等重放（几何落盘等）不反复 SetWindowRgn。 */
let lastRadiusRequest: number | null = null;
/** 拖动中的原生重裁防抖：滑杆每 tick 只动 CSS（零 IPC），停顿才推原生。 */
let radiusNativeTimer: ReturnType<typeof setTimeout> | null = null;
/** 拖动中的玻璃请求防抖：SetWindowRgn/SetWindowCompositionAttribute 都是
 *  同步窗口操作，每 tick 一次必然掉帧，拖动丝滑的前提是压频。 */
let glassNativeTimer: ReturnType<typeof setTimeout> | null = null;
const NATIVE_APPLY_DEBOUNCE_MS = 120;

/**
 * CSS 圆角变量 + 原生 SetWindowRgn 裁切。两者都从 noteRadius 派生（双端同源）；
 * radius=0 时 Rust 清除裁切区域。CSS 部分每调用即时生效（零 IPC，拖动丝滑）；
 * 原生 SetWindowRgn 是同步窗口操作（会发窗口消息+重裁 GDI），防抖 120ms 合并——
 * 拖动中每 tick 一次会掉帧（2027-01 用户反馈「拉动滑杆不丝滑」）。
 */
function applyRadiusPlan(appearance: WidgetAppearance): void {
  document.documentElement.style.setProperty(
    "--note-radius",
    `${appearance.noteRadius}px`,
  );
  if (!isTauri()) return;
  if (radiusNativeTimer) clearTimeout(radiusNativeTimer);
  radiusNativeTimer = setTimeout(() => {
    radiusNativeTimer = null;
    if (lastRadiusRequest === appearance.noteRadius) return;
    lastRadiusRequest = appearance.noteRadius;
    void invoke("set_widget_corner_radius", {
      radius: appearance.noteRadius,
    }).catch(() => {
      if (lastRadiusRequest === appearance.noteRadius) lastRadiusRequest = null;
    });
  }, NATIVE_APPLY_DEBOUNCE_MS);
}

export function applyWidgetAppearance(appearance: WidgetAppearance): void {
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
  root.classList.toggle("note-wrap-title", appearance.noteWrapTitle);
  applyRadiusPlan(appearance);
  applyGlassPlan(appearance);
}

/**
 * 磨砂滑杆拖动中的实时预览：只应用当前窗口 CSS 变量与原生玻璃（不写启动缓存），
 * 同时广播给其他窗口；权威落库仍由防抖 patchWidgetSettings 完成。
 */
export function previewWidgetGlass(appearance: WidgetAppearance): void {
  applyGlassPlan(appearance);
  if (isTauri()) {
    void emit(WIDGET_GLASS_PREVIEW_EVENT, appearance).catch(() => undefined);
    return;
  }
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(WIDGET_GLASS_PREVIEW_EVENT);
  channel.postMessage(appearance);
  channel.close();
}

/** 订阅滑杆实时预览（仅更新 CSS 变量与原生玻璃参数，不写缓存、不落库）。 */
export function listenWidgetGlassPreview(
  handler: (appearance: WidgetAppearance) => void,
): () => void {
  const onPreview = (raw: unknown) => {
    const normalized = normalizeAppearance(raw);
    handler(normalized);
    applyGlassPlan(normalized);
  };
  if (isTauri()) {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listen<WidgetAppearance>(WIDGET_GLASS_PREVIEW_EVENT, (event) => {
      onPreview(event.payload);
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
  const channel = new BroadcastChannel(WIDGET_GLASS_PREVIEW_EVENT);
  channel.onmessage = (event) => onPreview(event.data);
  return () => channel.close();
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
