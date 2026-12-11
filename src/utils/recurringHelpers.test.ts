import { describe, expect, it } from "vitest";
import type { RecurringRule } from "../types/database";
import {
  describeRecurringRule,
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
    expect(
      describeRecurringRule({ ...baseRule, weekdays: [1, 5] }),
    ).toBe("每周 · 周一、周五");
    expect(
      describeRecurringRule({ ...baseRule, intervalCount: 2 }),
    ).toBe("每 2周 · 周一、周二、周三、周四、周五");
    expect(isWorkdayRule({ ...baseRule, intervalCount: 2 })).toBe(false);
  });
});
