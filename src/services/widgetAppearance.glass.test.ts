import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(true),
  isTauri: () => true,
}));

vi.mock("@tauri-apps/api/event", () => ({
  emit: vi.fn(),
  listen: vi.fn(),
}));

function fakeRoot() {
  const classes = new Set<string>();
  return {
    dataset: {} as Record<string, string>,
    style: { setProperty: vi.fn() },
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
  };
}

describe("便签原生玻璃调用去重", () => {
  let root: ReturnType<typeof fakeRoot>;

  beforeEach(() => {
    vi.resetModules();
    vi.mocked(invoke).mockClear();
    root = fakeRoot();
    vi.stubGlobal("document", { documentElement: root });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("外观不变不重发，交互期只关闭一次，结束后只恢复一次", async () => {
    const {
      applyWidgetAppearance,
      setWidgetGlassSuppressed,
      normalizeAppearance,
    } = await import("./widgetAppearance");
    const appearance = normalizeAppearance({
      noteTheme: "glass",
      noteGlassOpacity: 0.5,
    });

    applyWidgetAppearance(appearance);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenLastCalledWith("set_widget_glass", {
      enabled: true,
      alpha: 0.5,
      light: false,
    });

    // 几何落盘等广播重放同一外观：不应再次重建 Acrylic 模糊层。
    applyWidgetAppearance(appearance);
    expect(invoke).toHaveBeenCalledTimes(1);

    setWidgetGlassSuppressed(true);
    expect(root.classList.contains("note-glass-suspended")).toBe(true);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenLastCalledWith("set_widget_glass", {
      enabled: false,
      alpha: 0.5,
      light: false,
    });

    // 交互期间的外观广播同样不能把玻璃提前打开。
    applyWidgetAppearance(appearance);
    expect(invoke).toHaveBeenCalledTimes(2);

    setWidgetGlassSuppressed(false);
    expect(root.classList.contains("note-glass-suspended")).toBe(false);
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(invoke).toHaveBeenLastCalledWith("set_widget_glass", {
      enabled: true,
      alpha: 0.5,
      light: false,
    });
  });
});
