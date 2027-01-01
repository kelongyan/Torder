import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  getWidgetSettings,
  patchWidgetSettings,
} from "../../services/widgetService";
import {
  defaultWidgetAppearance,
  isGlassNoteTheme,
  MAX_NOTE_RADIUS,
  MIN_NOTE_GLASS_OPACITY,
  MIN_NOTE_RADIUS,
  noteThemeOptions,
  previewWidgetGlass,
  type NoteThemeId,
  type WidgetAppearance,
} from "../../services/widgetAppearance";
import { FontPicker } from "../common/FontPicker";
import { Select } from "../common/Select";
import { embeddedFontOptions } from "../../utils/embeddedFonts";
import type { WidgetTabId } from "../../utils/widgetView";
import type { ToastKind } from "../../types/ui";
import { isMobile } from "../../utils/platform";
import { Check, RotateCcw } from "lucide-react";

const NOTE_THEME_TITLES: Record<NoteThemeId, string> = {
  sky: "海蓝纸面",
  glass: "深色磨砂",
  frost: "冰蓝磨砂",
};

/** 滑杆拖动期间只更新本地状态，停顿 300ms 才落库——避免每像素一次 IPC */
const SLIDER_FLUSH_MS = 300;
/** 滑杆实时预览推送的最小间隔（节流，避免每像素重建原生背板） */
const SLIDER_PREVIEW_INTERVAL_MS = 90;

type SliderField = "noteGlassOpacity" | "noteRadius";

/**
 * 设置 → 外观 → 桌面便签：材质色样与内嵌字体。
 *
 * 2026-09-08 收敛：字号滑杆（锁死 14px）、纸面与显示开关组、旧全局不透明度
 * 滑杆全部移除。2026-09-09 定稿：新增深色磨砂（glass）主题卡，透明度归其
 * 专属——磨砂卡下方横向滑杆（2026-11-02 起 15–100%），实时预览并防抖落库。
 * 2026-11-02（issue #13）：新增浅色磨砂（frost），两种磨砂共用同一滑杆；
 * 主题与字体立即落库。卸载时 flush 防抖尾值。
 *
 * - 纸面效果以桌面小窗本体为预览（改动经广播实时生效，
 *   不再设设置界面内的预览卡——2026-08-29 用户定稿移除）。
 * - 材质色样用原生 radio，支持方向键导航。
 * - 写入走 `patchWidgetSettings`（扁平字段），主窗 → widget 窗经
 *   `widget-settings-changed` 广播实时同步；失败回滚到最近成功值并 toast——
 *   与 `SettingsDesktopSection` 的开关同一范式。
 * - 移动端没有桌面小窗，不渲染；桌面浏览器 mock 照常可用（双模式一致性）。
 */
export function SettingsWidgetAppearanceSection({
  onToast,
}: {
  onToast: (message: string, type: ToastKind) => void;
}) {
  const [appearance, setAppearance] = useState<WidgetAppearance | null>(null);
  const [signatureDraft, setSignatureDraft] = useState("");
  const signatureFocusedRef = useRef(false);
  const [busy, setBusy] = useState(false);
  /** 最近一次成功落库的外观；写失败时按字段回滚到它 */
  const persistedRef = useRef<WidgetAppearance | null>(null);
  const sliderTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPreviewAtRef = useRef(0);
  const pendingPreviewRef = useRef<WidgetAppearance | null>(null);
  /** 防抖窗口内待落库的滑杆字段（按字段合并）；卸载 flush 时读取 */
  const pendingSliderRef = useRef<Partial<
    Pick<WidgetAppearance, SliderField>
  > | null>(null);

  useEffect(() => {
    if (isMobile()) return;
    let cancelled = false;
    void (async () => {
      const settings = await getWidgetSettings();
      if (cancelled) return;
      setAppearance(settings);
      setSignatureDraft(settings.noteSignature);
      persistedRef.current = settings;
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      if (previewTimer.current) clearTimeout(previewTimer.current);
    },
    [],
  );

  // 卸载时 flush 滑杆防抖尾值：拖完立刻点「完成」也不能静默丢最后一档。
  // patch 是字段级原子写，晚到的写入不会造成半写状态；此刻失败无从回滚
  // （组件已卸载），静默落库失败可接受——重开面板读到的是数据库真值。
  useEffect(
    () => () => {
      if (sliderTimer.current) {
        clearTimeout(sliderTimer.current);
        sliderTimer.current = null;
      }
      const pending = pendingSliderRef.current;
      pendingSliderRef.current = null;
      if (pending && Object.keys(pending).length > 0) {
        void patchWidgetSettings(pending).catch(() => undefined);
      }
    },
    [],
  );

  if (isMobile() || !appearance) return null;

  /**
   * 离散控件（色卡/字体卡/开关/恢复默认）的立即落库：失败按字段回滚到
   * fallback 并 toast。滑杆走 scheduleSliderPersist 的防抖通道，不经这里。
   */
  async function persistPatch(
    patch: Partial<WidgetAppearance>,
    fallback: Partial<WidgetAppearance>,
  ) {
    try {
      persistedRef.current = await patchWidgetSettings(patch);
      if (!signatureFocusedRef.current) {
        setSignatureDraft(persistedRef.current.noteSignature);
      }
    } catch (error) {
      setAppearance((current) =>
        current ? { ...current, ...fallback } : current,
      );
      if (!signatureFocusedRef.current && persistedRef.current) {
        setSignatureDraft(persistedRef.current.noteSignature);
      }
      onToast(`便签外观设置失败: ${String(error)}`, "error");
    }
  }

  /** 滑杆字段的防抖落库：pending 按字段合并，一次 flush 带上所有待写字段 */
  function scheduleSliderPersist(patch: Partial<WidgetAppearance>) {
    pendingSliderRef.current = { ...pendingSliderRef.current, ...patch };
    if (sliderTimer.current) clearTimeout(sliderTimer.current);
    sliderTimer.current = setTimeout(() => {
      sliderTimer.current = null;
      void flushSliderPersist();
    }, SLIDER_FLUSH_MS);
  }

  async function flushSliderPersist() {
    const pending = pendingSliderRef.current;
    if (!pending || Object.keys(pending).length === 0) return;
    pendingSliderRef.current = null;
    const fallback = persistedRef.current;
    try {
      persistedRef.current = await patchWidgetSettings(pending);
    } catch (error) {
      // 回滚到最近成功值（本地未落库的拖动值不作数）
      if (fallback) setAppearance(fallback);
      onToast(`便签外观设置失败: ${String(error)}`, "error");
    }
  }

  function handleThemeChange(theme: WidgetAppearance["noteTheme"]) {
    // 函数体内自行判空：TS 的外层早退收窄不会流入函数体
    if (!appearance || busy || theme === appearance.noteTheme) return;
    setAppearance({ ...appearance, noteTheme: theme });
    setBusy(true);
    void persistPatch(
      { noteTheme: theme },
      { noteTheme: appearance.noteTheme },
    ).finally(() => setBusy(false));
  }

  function handleFontChange(font: WidgetAppearance["noteFont"]) {
    if (!appearance || busy || font === appearance.noteFont) return;
    setAppearance({ ...appearance, noteFont: font });
    setBusy(true);
    void persistPatch(
      { noteFont: font },
      { noteFont: appearance.noteFont },
    ).finally(() => setBusy(false));
  }

  /** 恢复默认外观：重置外观字段（字号已锁死、开关组已无 UI，落库值由
   *  normalizeAppearance 归一），几何/锚点/启用开关不碰 */
  function handleResetDefaults() {
    if (!appearance || busy) return;
    const previous = appearance;
    const next = { ...appearance, ...defaultWidgetAppearance };
    setAppearance(next);
    setSignatureDraft(next.noteSignature);
    setBusy(true);
    void persistPatch(defaultWidgetAppearance, previous).finally(() => {
      if (!signatureFocusedRef.current) setSignatureDraft(next.noteSignature);
      setBusy(false);
    });
  }

  /** 滑杆实时预览（节流 90ms，仅预览不写启动缓存）：磨砂浓度与圆角共用
   *  同一广播通道（previewWidgetGlass 携带完整外观对象）。 */
  function schedulePreview(next: WidgetAppearance) {
    pendingPreviewRef.current = next;
    const now = Date.now();
    const elapsed = now - lastPreviewAtRef.current;
    if (elapsed >= SLIDER_PREVIEW_INTERVAL_MS) {
      if (previewTimer.current) {
        clearTimeout(previewTimer.current);
        previewTimer.current = null;
      }
      lastPreviewAtRef.current = now;
      previewWidgetGlass(next);
      pendingPreviewRef.current = null;
    } else if (!previewTimer.current) {
      previewTimer.current = setTimeout(() => {
        previewTimer.current = null;
        lastPreviewAtRef.current = Date.now();
        if (pendingPreviewRef.current) {
          previewWidgetGlass(pendingPreviewRef.current);
          pendingPreviewRef.current = null;
        }
      }, SLIDER_PREVIEW_INTERVAL_MS - elapsed);
    }
  }

  /** 磨砂透明度滑杆：本地即时预览（swatch 内联变量 + 广播实时生效），防抖落库 */
  function handleGlassOpacityChange(percent: number) {
    if (!appearance) return;
    const value = percent / 100;
    if (value === appearance.noteGlassOpacity) return;
    const next = { ...appearance, noteGlassOpacity: value };
    setAppearance(next);
    scheduleSliderPersist({ noteGlassOpacity: value });
    schedulePreview(next);
  }

  /** 便签圆角滑杆（0–28 逻辑像素，0=直角）：CSS 变量与 Rust 裁切经广播实时跟随 */
  function handleRadiusChange(px: number) {
    if (!appearance) return;
    if (px === appearance.noteRadius) return;
    const next = { ...appearance, noteRadius: px };
    setAppearance(next);
    scheduleSliderPersist({ noteRadius: px });
    schedulePreview(next);
  }

  const glassOpacityPercent = Math.round(appearance.noteGlassOpacity * 100);
  // 渐变已选段比例按滑杆刻度折算（min 15 起步），与拇指位置逐像素一致
  const glassFillPercent = Math.round(
    ((glassOpacityPercent - MIN_NOTE_GLASS_OPACITY * 100) /
      (100 - MIN_NOTE_GLASS_OPACITY * 100)) *
      100,
  );
  const radiusFillPercent = Math.round(
    ((appearance.noteRadius - MIN_NOTE_RADIUS) /
      (MAX_NOTE_RADIUS - MIN_NOTE_RADIUS)) *
      100,
  );

  return (
    <section className="settings-section">
      <h3 className="settings-section-title">桌面便签</h3>
      <div className="settings-row">
        <span className="settings-row-label">便签主题</span>
        <div className="settings-row-control">
          <div
            className="note-theme-picker"
            role="radiogroup"
            aria-label="便签主题"
            style={
              {
                "--note-glass-alpha": appearance.noteGlassOpacity,
              } as CSSProperties
            }
          >
            {noteThemeOptions.map(({ id }) => (
              <label
                key={id}
                className="note-theme-option"
                data-note-theme={id}
                title={NOTE_THEME_TITLES[id]}
              >
                <input
                  type="radio"
                  name="note-theme"
                  value={id}
                  aria-label={NOTE_THEME_TITLES[id]}
                  checked={appearance.noteTheme === id}
                  disabled={busy}
                  onChange={() => handleThemeChange(id)}
                />
                <span className="note-theme-mini-note" aria-hidden="true">
                  <span className="note-theme-mini-line is-title" />
                  <span className="note-theme-mini-line" />
                </span>
                <Check className="note-theme-check" aria-hidden="true" />
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* 磨砂浓度：选中任一磨砂主题时显示，label 与滑杆同行（省纵向空间） */}
      {isGlassNoteTheme(appearance.noteTheme) && (
        <div className="settings-row">
          <span className="settings-row-label">磨砂浓度</span>
          <div className="settings-row-control">
            <input
              className="settings-range"
              type="range"
              min={Math.round(MIN_NOTE_GLASS_OPACITY * 100)}
              max={100}
              step={5}
              value={glassOpacityPercent}
              aria-label="磨砂浓度"
              style={
                {
                  "--glass-fill": `${glassFillPercent}%`,
                } as CSSProperties
              }
              onChange={(event) =>
                handleGlassOpacityChange(Number(event.target.value))
              }
            />
            <span className="settings-range-value">{glassOpacityPercent}%</span>
          </div>
        </div>
      )}

      {/* 便签圆角：0–28 逻辑像素（0=直角），CSS 与 Rust 裁切双端同源实时生效；
          与磨砂浓度同为单行横排（label 左滑杆右），不再各占两行 */}
      <div className="settings-row">
        <span className="settings-row-label">便签圆角</span>
        <div className="settings-row-control">
          <input
            className="settings-range"
            type="range"
            min={MIN_NOTE_RADIUS}
            max={MAX_NOTE_RADIUS}
            step={1}
            value={appearance.noteRadius}
            aria-label="便签圆角"
            style={
              {
                "--glass-fill": `${radiusFillPercent}%`,
              } as CSSProperties
            }
            onChange={(event) => handleRadiusChange(Number(event.target.value))}
          />
          <span className="settings-range-value">{appearance.noteRadius}px</span>
        </div>
      </div>

      <FontPicker
        label="便签字体"
        value={appearance.noteFont}
        options={embeddedFontOptions}
        disabled={busy}
        onChange={handleFontChange}
      />

      <div className="settings-row">
        <span className="settings-row-label">便签签名标题</span>
        <div className="settings-row-control">
          <input
            type="text"
            className="settings-text-input"
            maxLength={24}
            value={signatureDraft}
            placeholder="Cherish Now"
            aria-label="便签签名标题"
            disabled={busy}
            onChange={(event) => setSignatureDraft(event.target.value)}
            onFocus={() => {
              signatureFocusedRef.current = true;
            }}
            onBlur={() => {
              signatureFocusedRef.current = false;
              const next = signatureDraft.trim();
              if (next !== appearance.noteSignature) {
                setAppearance({ ...appearance, noteSignature: next });
                setSignatureDraft(next);
                void persistPatch(
                  { noteSignature: next },
                  { noteSignature: appearance.noteSignature },
                ).then(() => {
                  if (!signatureFocusedRef.current && persistedRef.current) {
                    setSignatureDraft(persistedRef.current.noteSignature);
                  }
                });
              } else {
                setSignatureDraft(appearance.noteSignature);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                setSignatureDraft(appearance.noteSignature);
                event.currentTarget.blur();
              }
            }}
          />
        </div>
      </div>

      <div className="settings-row">
        <span className="settings-row-label">启动默认视图</span>
        <div className="settings-row-control">
          <Select
            className="settings-widget-tab-select"
            value={appearance.noteDefaultTab}
            options={[
              { value: "todo", label: "待办（按清单分组）" },
              { value: "today", label: "今日（按日期查看）" },
              { value: "done", label: "已完成（最近 30 天）" },
              { value: "important", label: "重要（高优先级）" },
            ]}
            disabled={busy}
            ariaLabel="便签启动默认视图"
            onChange={(value) => {
              const nextTab = value as WidgetTabId;
              setAppearance({ ...appearance, noteDefaultTab: nextTab });
              void persistPatch(
                { noteDefaultTab: nextTab },
                { noteDefaultTab: appearance.noteDefaultTab },
              );
            }}
          />
        </div>
      </div>

      <div className="settings-row">
        <span className="settings-row-label">恢复默认外观</span>
        <div className="settings-row-control">
          <button
            type="button"
            className="settings-ghost-button"
            disabled={busy}
            onClick={handleResetDefaults}
          >
            <RotateCcw aria-hidden="true" className="icon-xs" />
            恢复
          </button>
        </div>
      </div>
    </section>
  );
}
