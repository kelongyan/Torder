import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToastMessage } from "../types/ui";
import {
  TOAST_DURATION_MS,
  TOAST_EXIT_MS,
  createToastController,
  getToastDuration,
} from "./toastController";

function setupController() {
  let latest: ToastMessage[] = [];
  const onChange = vi.fn((toasts: ToastMessage[]) => {
    latest = toasts;
  });
  const controller = createToastController({ onChange });
  return {
    controller,
    onChange,
    getLatest: () => latest,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("toastController", () => {
  it("按类型和操作数量选择有界展示时长", () => {
    expect(getToastDuration("success", false)).toBe(TOAST_DURATION_MS.default);
    expect(getToastDuration("error", false)).toBe(TOAST_DURATION_MS.error);
    expect(getToastDuration("info", true)).toBe(TOAST_DURATION_MS.action);
  });

  it("到时先离场，再在退出动画结束后移除", () => {
    const { controller, getLatest } = setupController();
    controller.pushToast("任务已创建", "success");

    vi.advanceTimersByTime(TOAST_DURATION_MS.default - 1);
    expect(getLatest()[0]?.leaving).not.toBe(true);

    vi.advanceTimersByTime(1);
    expect(getLatest()[0]?.leaving).toBe(true);

    vi.advanceTimersByTime(TOAST_EXIT_MS - 1);
    expect(getLatest()).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(getLatest()).toHaveLength(0);
  });

  it("重复推送同一消息时复用卡片并仍能自动消失", () => {
    const { controller, getLatest } = setupController();
    const firstId = controller.pushToast("任务已创建", "success");
    vi.advanceTimersByTime(1000);

    const secondId = controller.pushToast("任务已创建", "success");
    expect(secondId).toBe(firstId);
    expect(getLatest()[0]).toMatchObject({
      id: firstId,
      pulseKey: 1,
      leaving: false,
    });

    vi.advanceTimersByTime(TOAST_DURATION_MS.default - 1);
    expect(getLatest()[0]?.leaving).not.toBe(true);

    vi.advanceTimersByTime(1);
    expect(getLatest()[0]?.leaving).toBe(true);

    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(getLatest()).toHaveLength(0);
  });

  it("不同消息使用单调递增 id，并替换上一张卡片", () => {
    const { controller, getLatest } = setupController();
    const firstId = controller.pushToast("第一条", "info");
    const secondId = controller.pushToast("第二条", "success");

    expect(secondId).toBeGreaterThan(firstId);
    expect(getLatest()).toHaveLength(1);
    expect(getLatest()[0]).toMatchObject({ id: secondId, message: "第二条" });
  });

  it("悬停或聚焦暂停剩余时长，恢复后继续倒计时", () => {
    const { controller, getLatest } = setupController();
    const id = controller.pushToast("保存失败", "error");
    vi.advanceTimersByTime(1200);

    controller.pauseToast(id);
    expect(getLatest()[0]).toMatchObject({ paused: true, leaving: false });
    vi.advanceTimersByTime(10_000);
    expect(getLatest()[0]).toMatchObject({ paused: true, leaving: false });

    controller.resumeToast(id);
    expect(getLatest()[0]?.paused).toBe(false);
    vi.advanceTimersByTime(TOAST_DURATION_MS.error - 1200 - 1);
    expect(getLatest()[0]?.leaving).not.toBe(true);

    vi.advanceTimersByTime(1);
    expect(getLatest()[0]?.leaving).toBe(true);
  });

  it("dispose 会清空计时器，不再更新已卸载组件", () => {
    const { controller, onChange } = setupController();
    controller.pushToast("稍后消失", "success");
    expect(onChange).toHaveBeenCalledTimes(1);

    controller.dispose();
    vi.advanceTimersByTime(TOAST_DURATION_MS.default + TOAST_EXIT_MS + 1000);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
