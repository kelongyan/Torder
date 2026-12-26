import gothicUrl from "../assets/fonts/GenShinGothic-Regular.woff2";
import gothicSupplementUrl from "../assets/fonts/GothicSC-Supplement.woff2";
import smileyUrl from "../assets/fonts/SmileySans-Oblique.woff2";
import wenkaiUrl from "../assets/fonts/LXGWWenKai-Regular.woff2";
import moonKaiUrl from "../assets/fonts/MoonStarsKaiHW-Bold.woff2";
import arianaUrl from "../assets/fonts/ArianaVioleta-Regular.woff2";

// 本机补充字库也会进本机构建，但干净的 checkout 可以独立构建。
const localFontUrls = import.meta.glob<string>("../assets/fonts/local/*.woff2", {
  eager: true,
  query: "?url",
  import: "default",
});

const fonts = {
  "gen-shin-gothic": {
    label: "思源真黑",
    family: "Torder Gen Shin Gothic",
    url: gothicUrl,
    weight: "400",
  },
  "smiley-sans": {
    label: "得意黑",
    family: "Torder Smiley Sans",
    url: smileyUrl,
    weight: "400",
  },
  "lxgw-wenkai": {
    label: "霞鹜文楷",
    family: "Torder LXGW WenKai",
    url: wenkaiUrl,
    weight: "400",
  },
  "moon-stars-kai": {
    label: "月星楷 HW Bold",
    family: "Torder Moon Stars Kai",
    url: moonKaiUrl,
    weight: "700",
  },
  "bailu-tongtong": {
    label: "白路彤彤手写体",
    family: "Torder Bailu Tongtong",
    url: localFontUrls["../assets/fonts/local/BailuTongtong-Regular.woff2"],
    weight: "500",
  },
  "nano-minwen-fangsong": {
    label: "纳米民文仿宋",
    family: "Torder Nano Minwen FangSong",
    url: localFontUrls["../assets/fonts/local/NanoMinwenFangSong-Regular.woff2"],
    weight: "400",
  },
};

const gothicSupplement = {
  family: "Torder Gothic SC Supplement",
  url: gothicSupplementUrl,
  weight: "400",
};

/**
 * 签名标题专用艺术字面（不进字体选择器）：仅拉丁字形，供便签顶部
 * 默认英文签名「Cherish Now」使用；用户自定义中文签名经 CSS 回退链
 * 落到霞鹜文楷，正文 noteFont 选择逻辑不受影响。
 */
const signatureFont = {
  family: "Torder Ariana Violeta",
  url: arianaUrl,
  weight: "400",
};

export type EmbeddedFontId = keyof typeof fonts;
export type UiFontPreference = EmbeddedFontId | "default";
export const defaultNoteFont: EmbeddedFontId = "gen-shin-gothic";

export const embeddedFontOptions = (Object.keys(fonts) as EmbeddedFontId[])
  .filter((id) => Boolean(fonts[id].url))
  .map((value) => ({ value, label: fonts[value].label }));

export const uiFontOptions: { value: UiFontPreference; label: string }[] = [
  { value: "default", label: "默认界面字体" },
  ...embeddedFontOptions,
];

export function isEmbeddedFont(value: unknown): value is EmbeddedFontId {
  return embeddedFontOptions.some((option) => option.value === value);
}

export function normalizeUiFont(value: unknown): UiFontPreference {
  return isEmbeddedFont(value) ? value : "default";
}

function fontAssetsFor(font: EmbeddedFontId) {
  const primary = fonts[font];
  return font === "gen-shin-gothic" ? [primary, gothicSupplement] : [primary];
}

export function embeddedFontStack(font: EmbeddedFontId): string {
  return fontAssetsFor(font)
    .map(({ family }) => `"${family}"`)
    .concat("var(--font-ui-fallback)")
    .join(", ");
}

const registeredFonts = new Map<string, FontFace>();

function getEmbeddedFontFace({
  family,
  url,
  weight,
}: { family: string; url: string; weight: string }): FontFace {
  const registered = registeredFonts.get(family);
  if (registered && registered.status !== "error") return registered;
  if (registered) document.fonts.delete(registered);
  if (!url) throw new Error("找不到字体资源");
  const source = new URL(url, document.baseURI).href;
  const face = new FontFace(
    family,
    `url(${JSON.stringify(source)}) format("woff2")`,
    { weight, display: "swap" },
  );
  document.fonts.add(face);
  registeredFonts.set(family, face);
  return face;
}

/** 注册字体描述，WebView 只在实际使用某款字形时加载对应资源。 */
export function registerEmbeddedFonts(): void {
  for (const { value } of embeddedFontOptions) {
    for (const asset of fontAssetsFor(value)) getEmbeddedFontFace(asset);
  }
  getEmbeddedFontFace(signatureFont);
}

export async function loadUiFont(font: UiFontPreference): Promise<void> {
  if (font === "default") return;
  await Promise.all(
    fontAssetsFor(font).map((asset) => getEmbeddedFontFace(asset).load()),
  );
}

/** 便签签名标题字面按需加载（widget 窗口首帧前调用）。 */
export function loadSignatureFont(): void {
  void getEmbeddedFontFace(signatureFont).load().catch(() => undefined);
}

const UI_FONT_CACHE_KEY = "torder.app-font-cache";

export function readCachedUiFont(): UiFontPreference {
  try {
    return normalizeUiFont(window.localStorage.getItem(UI_FONT_CACHE_KEY));
  } catch {
    return "default";
  }
}

export function cacheUiFont(font: UiFontPreference): void {
  try {
    window.localStorage.setItem(UI_FONT_CACHE_KEY, font);
  } catch {
    // 桌面版仍以设置表为准。
  }
}

export function applyUiFont(font: UiFontPreference): void {
  const { style } = document.documentElement;
  if (isEmbeddedFont(font)) style.setProperty("--font-ui", embeddedFontStack(font));
  else style.removeProperty("--font-ui");
}
