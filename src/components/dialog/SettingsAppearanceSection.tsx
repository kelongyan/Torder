import {
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
} from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  applyUiFont,
  loadUiFont,
  uiFontOptions,
  type UiFontPreference,
} from "../../utils/embeddedFonts";
import { saveAppSetting } from "../../services/settingsService";
import type {
  AccentPreference,
  AppSettings,
  TaskDensity,
  ThemePreference,
} from "../../types/settings";
import type { ToastKind } from "../../types/ui";
import { isMobile } from "../../utils/platform";
import {
  SegmentedControl,
  type SegmentedOption,
} from "../common/SegmentedControl";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { FontPicker } from "../common/FontPicker";
import { SettingsWidgetAppearanceSection } from "./SettingsWidgetAppearanceSection";

/**
 * 设置 → 外观分区的组合出口。
 * R7：应用主题（真实生效，写 settings.theme）+ T-09 强调色六色板
 * （真实生效，写 settings.accent → data-accent）；桌面便签分组在最后。
 * 2026-09-08 老大定稿：「显示偏好」（界面密度/字号）整段移除，界面恒标准档。
 * 2026-11-03 结构级重构：主题三卡 → 行内分段选择器，强调色板 → 行内色点。
 * 面板由此前的 4 个分节、11 个描边盒收敛为「界面 + 桌面便签」两个分组。
 */

const THEME_OPTIONS: SegmentedOption<ThemePreference>[] = [
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
  { value: "system", label: "跟随系统", icon: Monitor },
];

const THEME_TEXT_OPTIONS = THEME_OPTIONS.map(({ value, label }) => ({
  value,
  label,
}));

const DENSITY_OPTIONS: SegmentedOption<TaskDensity>[] = [
  { value: "standard", label: "标准" },
  { value: "compact", label: "紧凑" },
];

const ACCENT_SWATCHES: Array<{ value: AccentPreference; color: string }> = [
  { value: "blue", color: "var(--swatch-blue)" },
  { value: "violet", color: "var(--swatch-violet)" },
  { value: "teal", color: "var(--swatch-teal)" },
  { value: "green", color: "var(--swatch-green)" },
  { value: "amber", color: "var(--swatch-amber)" },
  { value: "rose", color: "var(--swatch-rose)" },
];

export function SettingsAppearanceSection({
  settings,
  onSettingsChange,
  onToast,
}: {
  settings: AppSettings;
  onSettingsChange: Dispatch<SetStateAction<AppSettings>>;
  onToast: (message: string, type: ToastKind) => void;
}) {
  const desktop = !isMobile();
  const [savingFont, setSavingFont] = useState(false);

  /**
   * 其余 pane 的通用落盘模式（saveAppSetting + onSettingsChange + 失败 toast）。
   * 修复 F2 回归：主题卡片与强调色板此前只更新内存 state，重启后回默认值。
   */
  async function savePreference<K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
    message: string,
  ) {
    try {
      await saveAppSetting(key, value);
      onSettingsChange((current) => ({ ...current, [key]: value }));
      onToast(message, "success");
    } catch (error) {
      onToast(`设置保存失败: ${String(error)}`, "error");
    }
  }

  function handleThemeChange(theme: ThemePreference) {
    if (theme === settings.theme) return;
    void savePreference(
      "theme",
      theme,
      theme === "system"
        ? "已跟随系统主题"
        : `已切换到${theme === "dark" ? "深色" : "浅色"}主题`,
    );
  }

  function handleAccentChange(accent: AccentPreference) {
    if (accent === settings.accent) return;
    void savePreference("accent", accent, "已更新强调色");
  }

  async function handleFontChange(font: UiFontPreference) {
    if (savingFont || (font === "default" && font === settings.uiFont)) return;
    setSavingFont(true);
    try {
      await loadUiFont(font);
      if (font === settings.uiFont) {
        applyUiFont(font);
        onToast("已重新加载界面字体", "success");
      } else {
        await savePreference("uiFont", font, "已更新界面字体");
      }
    } catch {
      onToast("界面字体加载失败，请重试", "error");
    } finally {
      setSavingFont(false);
    }
  }

  return (
    <>
      <section className="settings-section">
        <h3 className="settings-section-title">界面</h3>
        <div className="settings-row">
          <span className="settings-row-label">应用主题</span>
          <div
            className={
              desktop ? "settings-row-control" : "settings-row-control is-wide"
            }
          >
            <SegmentedControl<ThemePreference>
              value={settings.theme}
              options={desktop ? THEME_OPTIONS : THEME_TEXT_OPTIONS}
              onChange={handleThemeChange}
              ariaLabel="应用主题"
              iconOnly={desktop}
            />
          </div>
        </div>
        {desktop && (
          <FontPicker
            label="界面字体"
            value={settings.uiFont}
            options={uiFontOptions}
            disabled={savingFont}
            onChange={(font) => void handleFontChange(font)}
          />
        )}
        <div className="settings-row">
          <span className="settings-row-label">强调色</span>
          <div className="settings-row-control">
            <div
              className="accent-swatches"
              role="radiogroup"
              aria-label="强调色"
            >
              {ACCENT_SWATCHES.map(({ value, color }) => {
                const on = settings.accent === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={ACCENT_SWATCH_LABELS[value]}
                    className={`accent-swatch ${on ? "is-on" : ""}`}
                    style={{ "--swatch": color } as CSSProperties}
                    onClick={() => handleAccentChange(value)}
                  />
                );
              })}
            </div>
          </div>
        </div>
        {desktop && (
          <div className="settings-row">
            <div className="settings-row-copy">
              <span className="settings-row-label">列表密度</span>
              <span className="settings-row-desc">
                紧凑模式会缩短行高并收窄任务列表
              </span>
            </div>
            <div className="settings-row-control">
              <SegmentedControl<TaskDensity>
                value={settings.density}
                options={DENSITY_OPTIONS}
                onChange={(density) =>
                  void savePreference(
                    "density",
                    density,
                    density === "compact"
                      ? "已切换为紧凑列表"
                      : "已切换为标准列表",
                  )
                }
                ariaLabel="任务列表密度"
              />
            </div>
          </div>
        )}
        {desktop && (
          <div className="settings-row">
            <span className="settings-row-label">列表树线与流光</span>
            <div className="settings-row-control">
              <ToggleSwitch
                checked={settings.taskTreeLines}
                label="列表树线与流光"
                onChange={(next) =>
                  void savePreference(
                    "taskTreeLines",
                    next,
                    next ? "已开启列表树线与流光" : "已关闭列表树线与流光",
                  )
                }
              />
            </div>
          </div>
        )}
      </section>

      <SettingsWidgetAppearanceSection onToast={onToast} />
    </>
  );
}

const ACCENT_SWATCH_LABELS: Record<AccentPreference, string> = {
  blue: "蓝（默认）",
  violet: "紫",
  teal: "青",
  green: "绿",
  amber: "琥珀",
  rose: "玫红",
};
