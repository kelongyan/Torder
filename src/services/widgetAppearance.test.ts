import { describe, expect, it } from "vitest";
import {
  defaultNoteFont,
  embeddedFontOptions,
  embeddedFontStack,
} from "../utils/embeddedFonts";
import {
  computeFrostGlassParams,
  DEFAULT_NOTE_RADIUS,
  glassRequestKey,
  isGlassNoteTheme,
  MIN_NOTE_GLASS_OPACITY,
  normalizeAppearance,
  noteThemeIds,
} from "./widgetAppearance";

describe("便签内嵌字体", () => {
  it("保留选择的内嵌字体，每款都有独立于主界面的缺字兜底", () => {
    for (const { value } of embeddedFontOptions) {
      expect(normalizeAppearance({ noteFont: value }).noteFont).toBe(value);
      expect(embeddedFontStack(value)).toContain("var(--font-ui-fallback)");
    }
  });

  it("旧无衬线与系统默认值迁移到思源真黑", () => {
    for (const noteFont of ["sans", "system"]) {
      expect(normalizeAppearance({ noteFont }).noteFont).toBe("gen-shin-gothic");
    }
    expect(defaultNoteFont).toBe("gen-shin-gothic");
    expect(embeddedFontStack("gen-shin-gothic")).toBe(
      '"Torder Gen Shin Gothic", "Torder Gothic SC Supplement", var(--font-ui-fallback)',
    );
  });

  it("旧手写体、系统字体名和损坏值回退到默认内嵌字体", () => {
    for (const noteFont of ["handwriting", "custom", "微软雅黑", "", 42, null]) {
      expect(normalizeAppearance({ noteFont }).noteFont).toBe(defaultNoteFont);
    }
    expect(normalizeAppearance(undefined).noteFont).toBe(defaultNoteFont);
  });

  it("归一化时丢弃旧导入字体字段", () => {
    const appearance = normalizeAppearance({
      noteFont: "custom",
      noteCustomFontName: "MyFont",
    });
    expect("noteCustomFontName" in appearance).toBe(false);
  });
});

describe("noteTheme：glass / frost", () => {
  it("主题枚举包含 sky / glass / frost", () => {
    expect(noteThemeIds).toEqual(["sky", "glass", "frost"]);
  });

  it("frost 是合法主题，归一后保留", () => {
    expect(normalizeAppearance({ noteTheme: "frost" }).noteTheme).toBe("frost");
  });

  it("glass 仍保持原值，未知主题回退 sky", () => {
    expect(normalizeAppearance({ noteTheme: "glass" }).noteTheme).toBe("glass");
    expect(normalizeAppearance({ noteTheme: "sakura" }).noteTheme).toBe("frost");
    expect(normalizeAppearance(undefined).noteTheme).toBe("frost");
    expect(normalizeAppearance({ noteTheme: "sky" }).noteTheme).toBe("sky");
  });

  it("isGlassNoteTheme 只认两种磨砂", () => {
    expect(isGlassNoteTheme("glass")).toBe(true);
    expect(isGlassNoteTheme("frost")).toBe(true);
    expect(isGlassNoteTheme("sky")).toBe(false);
  });

  it("noteGlassOpacity 下限降到 0.15，上界仍为 1", () => {
    expect(MIN_NOTE_GLASS_OPACITY).toBe(0.15);
    expect(
      normalizeAppearance({ noteGlassOpacity: 0.05 }).noteGlassOpacity,
    ).toBe(MIN_NOTE_GLASS_OPACITY);
    expect(
      normalizeAppearance({ noteGlassOpacity: 0.15 }).noteGlassOpacity,
    ).toBe(0.15);
    expect(
      normalizeAppearance({ noteGlassOpacity: 1.5 }).noteGlassOpacity,
    ).toBe(1);
  });

  it("noteRadius 默认 20，区间 0–28（0=直角，28=旧版值）", () => {
    expect(DEFAULT_NOTE_RADIUS).toBe(20);
    expect(normalizeAppearance(undefined).noteRadius).toBe(20);
    expect(normalizeAppearance({ noteRadius: 0 }).noteRadius).toBe(0);
    expect(normalizeAppearance({ noteRadius: 28 }).noteRadius).toBe(28);
    expect(normalizeAppearance({ noteRadius: 40 }).noteRadius).toBe(28);
    expect(normalizeAppearance({ noteRadius: -5 }).noteRadius).toBe(0);
    expect(normalizeAppearance({ noteRadius: "x" }).noteRadius).toBe(20);
  });

  it("原生玻璃请求只在开关/浓度/明暗真实变化时重发", () => {
    expect(glassRequestKey(false, "glass", 0.5)).toBe("off");
    expect(glassRequestKey(false, "frost", 1)).toBe("off");
    expect(glassRequestKey(true, "glass", 0.5)).toBe("glass:0.5000");
    expect(glassRequestKey(true, "frost", 0.5)).not.toBe(
      glassRequestKey(true, "glass", 0.5),
    );
    expect(glassRequestKey(true, "frost", 0.6)).not.toBe(
      glassRequestKey(true, "frost", 0.5),
    );
  });
});

describe("frost 冰蓝双层标定与对比度", () => {
  function hexToRgb(hex: string): [number, number, number] {
    const n = Number.parseInt(hex.replace("#", ""), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function over(
    fg: [number, number, number],
    bg: [number, number, number],
    alpha: number,
  ): [number, number, number] {
    return fg.map((v, i) => v * alpha + bg[i] * (1 - alpha)) as [
      number,
      number,
      number,
    ];
  }
  function relLum(c: [number, number, number]): number {
    const f = (v: number) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function contrast(
    a: [number, number, number],
    b: [number, number, number],
  ): number {
    const l1 = relLum(a);
    const l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  it("全滑杆区间壁纸透过率单调递减，且参数始终在合法开区间", () => {
    let prevW = Number.POSITIVE_INFINITY;
    for (let s = 0.15; s <= 1.0001; s += 0.05) {
      const p = computeFrostGlassParams(s);
      expect(p.wallpaperTransmission).toBeLessThan(prevW);
      prevW = p.wallpaperTransmission;
      expect(p.alphaNative).toBeGreaterThan(0);
      expect(p.alphaNative).toBeLessThan(1);
      expect(p.alphaCss).toBeGreaterThan(0);
      expect(p.alphaCss).toBeLessThan(1);
    }
  });

  it("边界输入（0 / NaN / 2 / Infinity）归一后仍输出有限合法参数", () => {
    for (const bad of [0, -1, Number.NaN, 2, Number.POSITIVE_INFINITY]) {
      const p = computeFrostGlassParams(bad);
      expect(Number.isFinite(p.alphaNative)).toBe(true);
      expect(Number.isFinite(p.alphaCss)).toBe(true);
      expect(p.alphaNative).toBeGreaterThan(0);
      expect(p.alphaCss).toBeGreaterThan(0);
    }
  });

  it("默认 50% 档的原生 alpha 与 CSS alpha 符合标定曲线", () => {
    const p = computeFrostGlassParams(0.5);
    expect(p.alphaNative).toBeCloseTo(0.6235, 3);
    expect(p.alphaCss).toBeCloseTo(0.6218, 3);
    expect(p.wallpaperTransmission).toBeCloseTo(0.1424, 3);
  });

  it("在 6 种黑白蓝深浅壁纸下，正文/次级/高优红/强调蓝全滑杆区间对比度 ≥ 4.5", () => {
    const walls = [
      "#000000",
      "#141A24",
      "#202838",
      "#1E78D8",
      "#E8F2FA",
      "#FFFFFF",
    ];
    const inks = ["#22374B", "#2B455A", "#861A1A", "#134570"];
    const tint = hexToRgb("#A8DDFC");
    const cssBg = hexToRgb("#C4EAFD");
    for (let s = 0.15; s <= 1.0001; s += 0.05) {
      const p = computeFrostGlassParams(s);
      for (const wall of walls) {
        const bg = over(cssBg, over(tint, hexToRgb(wall), p.alphaNative), p.alphaCss);
        for (const ink of inks) {
          expect(contrast(bg, hexToRgb(ink))).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe("便签签名与启动默认视图守卫", () => {
  it("noteSignature 去首尾空白、限 24 字、非法类型回空串", () => {
    expect(normalizeAppearance({ noteSignature: "  龙哥的清单  " }).noteSignature).toBe("龙哥的清单");
    expect(normalizeAppearance({ noteSignature: "a".repeat(30) }).noteSignature).toHaveLength(24);
    expect(normalizeAppearance({ noteSignature: 123 }).noteSignature).toBe("");
    expect(normalizeAppearance(undefined).noteSignature).toBe("");
  });

  it("noteDefaultTab 只接受四个便签 Tab，非法值回 todo", () => {
    for (const tab of ["todo", "today", "done", "important"]) {
      expect(normalizeAppearance({ noteDefaultTab: tab }).noteDefaultTab).toBe(tab);
    }
    for (const bad of ["archived", "cancelled", "", 1, null]) {
      expect(normalizeAppearance({ noteDefaultTab: bad }).noteDefaultTab).toBe("todo");
    }
  });

  it("noteWrapTitle 默认关闭，布尔值保留，非法值回退 false", () => {
    expect(normalizeAppearance(undefined).noteWrapTitle).toBe(false);
    expect(normalizeAppearance({ noteWrapTitle: true }).noteWrapTitle).toBe(true);
    expect(normalizeAppearance({ noteWrapTitle: false }).noteWrapTitle).toBe(false);
    for (const bad of ["true", 1, null, {}]) {
      expect(normalizeAppearance({ noteWrapTitle: bad }).noteWrapTitle).toBe(false);
    }
  });
});
