import { describe, expect, it } from "vitest";
import type { FocusSession } from "../types/database";
import { focusSummary } from "./focusStats";

function session(startedAt: string, endedAt: string, durationSec: number): FocusSession {
  return {
    id: `s-${startedAt}`,
    startedAt,
    endedAt,
    durationSec,
    focusTaskId: null,
    createdAt: endedAt,
  };
}

describe("focusSummary", () => {
  it("按本地日期键聚合轮数与分钟", () => {
    const summary = focusSummary(
      [
        session(
          "2026-12-24T01:00:00.000Z",
          "2026-12-24T01:25:00.000Z",
          1500,
        ),
        session(
          "2026-12-24T05:00:00.000Z",
          "2026-12-24T05:45:00.000Z",
          2700,
        ),
        session(
          "2026-12-25T02:00:00.000Z",
          "2026-12-25T02:10:30.000Z",
          630,
        ),
      ],
      "2026-12-25",
    );
    // UTC 01:25 = 本地(UTC+8) 09:25 → 12-24；10 分钟轮落在 12-25。
    expect(summary.days.find((day) => day.dateKey === "2026-12-24")).toEqual({
      dateKey: "2026-12-24",
      sessions: 2,
      minutes: 70,
    });
    expect(summary.days.find((day) => day.dateKey === "2026-12-25")).toMatchObject({
      sessions: 1,
      minutes: 10,
    });
    expect(summary.sessions).toBe(3);
    expect(summary.minutes).toBe(80);
  });

  it("窗口固定 7 天并从早到晚排序，空数据补零", () => {
    const summary = focusSummary([], "2026-12-25");
    expect(summary.days).toHaveLength(7);
    expect(summary.days[6].dateKey).toBe("2026-12-25");
    expect(summary.days[0].dateKey).toBe("2026-12-19");
    expect(summary.sessions).toBe(0);
    expect(summary.minutes).toBe(0);
  });

  it("窗口外的会话不计入", () => {
    const summary = focusSummary(
      [session("2026-12-10T01:00:00.000Z", "2026-12-10T01:30:00.000Z", 1800)],
      "2026-12-25",
    );
    expect(summary.sessions).toBe(0);
    expect(summary.minutes).toBe(0);
  });
});
