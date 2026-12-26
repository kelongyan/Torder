import { describe, expect, it } from "vitest";
import { easeOutCubic } from "./widgetMotion";

describe("easeOutCubic", () => {
  it("边界：0→0、1→1", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
  });

  it("越界输入夹取到 [0,1]", () => {
    expect(easeOutCubic(-0.5)).toBe(0);
    expect(easeOutCubic(1.5)).toBe(1);
  });

  it("中点超过 0.5（先快后慢）", () => {
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });

  it("t=0.25 处等于 1-(0.75)^3 ≈ 0.5781", () => {
    expect(easeOutCubic(0.25)).toBeCloseTo(0.578125, 6);
  });

  it("曲线单调不减", () => {
    let previous = 0;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const value = easeOutCubic(Math.min(1, t));
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });
});
