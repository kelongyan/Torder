import { describe, expect, it } from "vitest";
import {
  defaultNoteFont,
  embeddedFontOptions,
  embeddedFontStack,
} from "../utils/embeddedFonts";
import {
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
    expect(normalizeAppearance({ noteTheme: "sakura" }).noteTheme).toBe("sky");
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

  it("原生玻璃请求只在开关/浓度/明暗真实变化时重发", () => {
    expect(glassRequestKey(false, 0.5, false)).toBe("off");
    expect(glassRequestKey(false, 1, true)).toBe("off");
    expect(glassRequestKey(true, 0.5, false)).toBe("on:0.5:false");
    expect(glassRequestKey(true, 0.5, true)).not.toBe(
      glassRequestKey(true, 0.5, false),
    );
  });
});
