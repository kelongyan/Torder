import { invoke, isTauri } from "@tauri-apps/api/core";
import type { AccentPreference, ThemePreference } from "../types/settings";
import { applyUiFont, readCachedUiFont } from "./embeddedFonts";
import {
  broadcastAppTheme,
  cacheAppTheme,
  readCachedAppTheme,
} from "../services/widgetAppearance";

const DESKTOP_ACCENT_CACHE_KEY = "torder.app-accent-cache";

function setRootTheme(dark: boolean): void {
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.dataset.theme = dark ? "dark" : "light";
}

function setRootAccent(accent: string | null): void {
  if (accent && accent !== "blue") {
    document.documentElement.dataset.accent = accent;
  } else {
    delete document.documentElement.dataset.accent;
  }
}

/**
 * T-09 强调色：把预设写到 <html data-accent>，由 theme-tokens.css 的静态
 * 预设层接管全部派生（设计稿 §2.4 复现取舍：统一走静态层，不走内联变量）。
 * blue 是默认值，此时移除属性让主体 token 生效。
 */
export function applyAccentPreference(accent: AccentPreference): void {
  setRootAccent(accent);
  if (document.documentElement.hasAttribute("data-desktop-main")) {
    try {
      localStorage.setItem(DESKTOP_ACCENT_CACHE_KEY, accent);
    } catch {
      // 受限存储只影响速记窗的颜色同步。
    }
  }
}

/** 速记窗与主窗同源。首帧读已解析的颜色，隐藏期间的变化在重新聚焦时也能补上。 */
export function followMainWindowAppearance(): void {
  function apply() {
    setRootTheme(
      readCachedAppTheme() ??
        window.matchMedia("(prefers-color-scheme: dark)").matches,
    );
    applyUiFont(readCachedUiFont());
    try {
      setRootAccent(localStorage.getItem(DESKTOP_ACCENT_CACHE_KEY));
    } catch {
      setRootAccent(null);
    }
  }
  apply();
  window.addEventListener("storage", apply);
  window.addEventListener("focus", apply);
}

export function applyThemePreference(theme: ThemePreference): () => void {
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  let materialRequest = 0;

  function apply() {
    const dark = theme === "dark" || (theme === "system" && media.matches);
    setRootTheme(dark);
    // 便签「跟随应用」主题的两个数据源：首帧缓存 + 跨窗口广播
    cacheAppTheme(dark);
    broadcastAppTheme(dark);
    if (isTauri()) {
      const request = ++materialRequest;
      void invoke<boolean>("set_window_material_theme", { dark })
        .catch(() => false)
        .then((applied) => {
          if (
            request === materialRequest &&
            root.hasAttribute("data-desktop-main")
          ) {
            root.toggleAttribute("data-native-mica", applied === true);
          }
        });
    }
  }

  apply();
  if (theme === "system") media.addEventListener("change", apply);
  return () => {
    materialRequest++;
    media.removeEventListener("change", apply);
  };
}
