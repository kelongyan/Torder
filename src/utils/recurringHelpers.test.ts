import { describe, expect, it } from "vitest";
import type { RecurringRule } from "../types/database";
import {
  describeGenerationLead,
  describeRecurringRule,
  getRecurringCreationAt,
  getRecurringGenerationInfo,
  isWorkdayRule,
  isWorkdayWeekdays,
} from "./recurringHelpers";

const baseRule: RecurringRule = {
  id: "rule",
  title: "测试",
  note: null,
  priority: 1,
  listId: "work",
  frequency: "weekly",
  intervalCount: 1,
  weekdays: [1, 2, 3, 4, 5],
  monthDay: null,
  firstDueAt: "2026-12-11T09:00:00Z",
  nextDueAt: "2026-12-11T09:00:00Z",
  timezone: "Asia/Shanghai",
  generateAheadMinutes: 1440,
  remindBefore: null,
  endAt: null,
  enabled: true,
  createdAt: "2026-12-11T00:00:00Z",
  updatedAt: "2026-12-11T00:00:00Z",
  deletedAt: null,
};

describe("工作日循环", () => {
  it("只认周一至周五这五个完整星期", () => {
    expect(isWorkdayWeekdays([1, 2, 3, 4, 5])).toBe(true);
    expect(isWorkdayWeekdays([5, 3, 1, 2, 4])).toBe(true);
    expect(isWorkdayWeekdays([1, 2, 3, 4])).toBe(false);
    expect(isWorkdayWeekdays([1, 2, 3, 4, 6])).toBe(false);
  });

  it("每周一至五的周规则描述为每个工作日", () => {
    expect(isWorkdayRule(baseRule)).toBe(true);
    expect(describeRecurringRule(baseRule)).toBe("每个工作日");
  });

  it("自定义星期或跨周间隔仍按原周规则描述", () => {
    expect(describeRecurringRule({ ...baseRule, weekdays: [1, 5] })).toBe(
      "每周 · 周一、周五",
    );
    expect(describeRecurringRule({ ...baseRule, intervalCount: 2 })).toBe(
      "每 2周 · 周一、周二、周三、周四、周五",
    );
    expect(isWorkdayRule({ ...baseRule, intervalCount: 2 })).toBe(false);
  });
});

describe("循环任务创建时间", () => {
  it("提前量统一使用生成语义描述", () => {
    expect(describeGenerationLead(0)).toBe("到期时生成");
    expect(describeGenerationLead(1440)).toBe("提前 1 天生成");
    expect(describeGenerationLead(120)).toBe("提前 2 小时生成");
    expect(describeGenerationLead(45)).toBe("提前 45 分钟生成");
  });

  it("按截止时刻精确向前推算提前量", () => {
    expect(getRecurringCreationAt("2026-12-19T06:00:00Z", 1440)).toBe(
      "2026-12-18T06:00:00.000Z",
    );
    expect(getRecurringCreationAt("2026-12-19T06:00:00Z", 120)).toBe(
      "2026-12-19T04:00:00.000Z",
    );
    expect(getRecurringCreationAt("2026-12-19T06:00:00Z", 0)).toBe(
      "2026-12-19T06:00:00.000Z",
    );
  });

  it("拒绝缺失截止时间、非法日期或负提前量", () => {
    expect(getRecurringCreationAt(null, 1440)).toBeNull();
    expect(getRecurringCreationAt("not-a-date", 1440)).toBeNull();
    expect(getRecurringCreationAt("2026-12-19T06:00:00Z", -1)).toBeNull();
  });

  it("区分待生成、即将生成、暂停、结束与非法状态", () => {
    const scheduled = {
      ...baseRule,
      nextDueAt: "2026-12-19T06:00:00Z",
      generateAheadMinutes: 1440,
    };
    expect(
      getRecurringGenerationInfo(scheduled, new Date("2026-12-18T05:59:59Z")),
    ).toEqual({
      state: "scheduled",
      creationAt: "2026-12-18T06:00:00.000Z",
    });
    expect(
      getRecurringGenerationInfo(scheduled, new Date("2026-12-18T06:00:00Z"))
        .state,
    ).toBe("due");
    expect(
      getRecurringGenerationInfo(
        { ...scheduled, enabled: false },
        new Date("2026-12-18T06:00:00Z"),
      ).state,
    ).toBe("paused");
    expect(
      getRecurringGenerationInfo({ ...scheduled, nextDueAt: null }).state,
    ).toBe("ended");
    expect(
      getRecurringGenerationInfo({ ...scheduled, nextDueAt: "bad" }).state,
    ).toBe("invalid");
  });
});
