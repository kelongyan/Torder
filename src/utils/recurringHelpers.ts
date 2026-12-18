import type { RecurringRule } from "../types/database";

const weekdayCopy = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const workdayValues = [1, 2, 3, 4, 5] as const;

export type RecurringGenerationState =
  "scheduled" | "due" | "paused" | "ended" | "invalid";

export interface RecurringGenerationInfo {
  state: RecurringGenerationState;
  creationAt: string | null;
}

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
  if (minutes === 0) return "到期时生成";
  if (minutes % 1440 === 0) return `提前 ${minutes / 1440} 天生成`;
  if (minutes % 60 === 0) return `提前 ${minutes / 60} 小时生成`;
  return `提前 ${minutes} 分钟生成`;
}

export function getRecurringCreationAt(
  dueAt: string | null | undefined,
  generateAheadMinutes: number,
): string | null {
  if (
    !dueAt ||
    !Number.isFinite(generateAheadMinutes) ||
    generateAheadMinutes < 0
  ) {
    return null;
  }
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return null;
  return new Date(due.getTime() - generateAheadMinutes * 60_000).toISOString();
}

export function getRecurringGenerationInfo(
  rule: Pick<RecurringRule, "enabled" | "nextDueAt" | "generateAheadMinutes">,
  now = new Date(),
): RecurringGenerationInfo {
  if (!rule.nextDueAt) {
    return { state: "ended", creationAt: null };
  }
  const creationAt = getRecurringCreationAt(
    rule.nextDueAt,
    rule.generateAheadMinutes,
  );
  if (!creationAt) {
    return { state: "invalid", creationAt: null };
  }
  if (!rule.enabled) {
    return { state: "paused", creationAt };
  }
  return {
    state:
      new Date(creationAt).getTime() <= now.getTime() ? "due" : "scheduled",
    creationAt,
  };
}
