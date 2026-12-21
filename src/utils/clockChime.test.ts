import { describe, expect, it } from "vitest";
import { localHourKey, shouldChimeAtHourBoundary } from "./clockChime";

describe("clockChime · 整点判定", () => {
  it("同一小时不重复报时", () => {
    const first = new Date(2026, 11, 21, 10, 0, 2);
    const later = new Date(2026, 11, 21, 10, 59, 59);
    expect(localHourKey(first)).toBe(localHourKey(later));
    expect(
      shouldChimeAtHourBoundary(localHourKey(first), localHourKey(later)),
    ).toBe(false);
  });

  it("跨到下一小时报时一次", () => {
    const before = new Date(2026, 11, 21, 10, 59, 59);
    const after = new Date(2026, 11, 21, 11, 0, 1);
    expect(
      shouldChimeAtHourBoundary(localHourKey(before), localHourKey(after)),
    ).toBe(true);
  });

  it("跨午夜也算整点边界", () => {
    const before = new Date(2026, 11, 21, 23, 59, 59);
    const after = new Date(2026, 11, 22, 0, 0, 1);
    expect(
      shouldChimeAtHourBoundary(localHourKey(before), localHourKey(after)),
    ).toBe(true);
  });

  it("首次采样只建立基准，不报时", () => {
    expect(shouldChimeAtHourBoundary(null, "2026-12-21-10")).toBe(false);
  });
});
