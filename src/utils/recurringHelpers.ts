import type { RecurringRule } from "../types/database";

const weekdayCopy = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const workdayValues = [1, 2, 3, 4, 5] as const;

/** 周一至周五；SQLite/JS 的星期编号一致：0=周日，1=周一。 */
export function isWorkdayWeekdays(weekdays: readonly number[]): boolean {
  const values = new Set(weekdays);
  return (
    values.size === workdayValues.length &&
    workdayValues.every((day) => values.has(day))
  );
}

export function isWorkdayRule(
  rule: Pick<RecurringRule, "frequency" | "intervalCount" | "weekdays">,
): boolean {
  return (
    rule.frequency === "weekly" &&
    rule.intervalCount === 1 &&
    isWorkdayWeekdays(rule.weekdays)
  );
}

export function describeRecurringRule(rule: RecurringRule): string {
  const interval = rule.intervalCount > 1 ? `每 ${rule.intervalCount}` : "每";
  if (rule.frequency === "daily") return `${interval}天`;
  if (rule.frequency === "weekly") {
    if (isWorkdayRule(rule)) return "每个工作日";
    const days = [...rule.weekdays]
      .sort((left, right) => ((left + 6) % 7) - ((right + 6) % 7))
      .map((day) => weekdayCopy[day])
      .join("、");
    return `${interval}周 · ${days}`;
  }
  const day = rule.monthDay ?? new Date(rule.firstDueAt).getDate();
  if (rule.frequency === "quarterly") {
    return rule.intervalCount > 1
      ? `每 ${rule.intervalCount} 个季度 · ${day} 日`
      : `每季度 · ${day} 日`;
  }
  return `${interval}月 · ${day} 日`;
}

export function describeGenerationLead(minutes: number): string {
  if (minutes === 0) return "到期时创建";
  if (minutes % 1440 === 0) return `提前 ${minutes / 1440} 天创建`;
  if (minutes % 60 === 0) return `提前 ${minutes / 60} 小时创建`;
  return `提前 ${minutes} 分钟创建`;
}
