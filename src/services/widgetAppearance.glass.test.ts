import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(true),
  isTauri: () => true,
}));

vi.mock("@tauri-apps/api/event", () => ({
  emit: vi.fn().mockResolvedValue(undefined),
  listen: vi.fn().mockResolvedValue(() => undefined),
}));

function fakeRoot() {
  const classes = new Set<string>();
  const vars = new Map<string, string>();
  return {
    dataset: {} as Record<string, string>,
    style: {
      setProperty: (name: string, value: string) => {
        vars.set(name, value);
      },
    },
    classList: {
      toggle: (name: string, force?: boolean) => {
        const enabled = force ?? !classes.has(name);
        if (enabled) classes.add(name);
        else classes.delete(name);
      },
      contains: (name: string) => classes.has(name),
    },
    removeAttribute: vi.fn(),
    hasAttribute: vi.fn(),
    vars,
  };
}

describe("便签原生冰蓝玻璃调用去重与材质保持", () => {
  let root: ReturnType<typeof fakeRoot>;

  beforeEach(() => {
    vi.resetModules();
    vi.mocked(invoke).mockClear();
    root = fakeRoot();
    vi.stubGlobal("document", { documentElement: root });
    // 原生玻璃/圆角调用经 120ms 防抖（滑杆拖动丝滑化），用假时钟推进。
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("frost 按冰蓝 tint 开启 Acrylic，几何广播重放不重设，绝不自动切实色", async () => {
    const { applyWidgetAppearance, normalizeAppearance } = await import(
      "./widgetAppearance"
    );
    // applyWidgetAppearance 还会按值去重调用 set_widget_corner_radius（圆角），
    // 本测试只关心玻璃命令，按命令名过滤。
    const glassCalls = () =>
      vi
        .mocked(invoke)
        .mock.calls.filter((call) => call[0] === "set_widget_glass");
    const appearance = normalizeAppearance({
      noteTheme: "frost",
      noteGlassOpacity: 0.5,
    });

    applyWidgetAppearance(appearance);
    vi.advanceTimersByTime(150);
    expect(glassCalls()).toHaveLength(1);
    const firstArgs = glassCalls()[0][1] as {
      enabled: boolean;
      nativeAlpha: number;
      light: boolean;
    };
    expect(firstArgs.enabled).toBe(true);
    expect(firstArgs.light).toBe(true);
    expect(firstArgs.nativeAlpha).toBeCloseTo(0.6235, 3);
    expect(Number(root.vars.get("--note-glass-css-alpha"))).toBeCloseTo(0.6218, 3);
    expect(root.classList.contains("note-glass-suspended")).toBe(false);

    // 几何落盘等广播重放同一外观：不应再次重建 Acrylic 模糊层。
    applyWidgetAppearance(appearance);
    vi.advanceTimersByTime(150);
    expect(glassCalls()).toHaveLength(1);

    // 浓度变化只重设 tint，不关闭玻璃、不切纸面类。
    applyWidgetAppearance(
      normalizeAppearance({ noteTheme: "frost", noteGlassOpacity: 0.8 }),
    );
    vi.advanceTimersByTime(150);
    expect(glassCalls()).toHaveLength(2);
    expect(root.classList.contains("note-glass-suspended")).toBe(false);

    // 切回纸面 sky 才关闭 Acrylic。
    applyWidgetAppearance(normalizeAppearance({ noteTheme: "sky" }));
    vi.advanceTimersByTime(150);
    expect(invoke).toHaveBeenLastCalledWith("set_widget_glass", {
      enabled: false,
      nativeAlpha: 0,
      light: false,
    });
  });
});
