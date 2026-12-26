import { describe, expect, it } from "vitest";
import { localDateKey, shiftDateKey } from "./taskQuery";
import { queryWidgetTasksFromList } from "../utils/widgetView";
import type { Task } from "../types/database";
import vectors from "./__fixtures__/widget-task-vectors.json";

type VectorTask = Partial<Task> & { id: string; completedAtOffsetDays?: number; updatedAtOffsetDays?: number; createdAtOffsetMinutes?: number };

function localNoonIso(dayOffset: number): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 12, 0, 0, 0);
  return d.toISOString();
}

function renderDateKey(raw: string): string {
  const today = localDateKey(new Date());
  switch (raw) {
    case "$today":
      return today;
    case "$yesterday":
      return shiftDateKey(today, -1);
    case "$tomorrow":
      return shiftDateKey(today, 1);
    case "$dayBeforeYesterday":
      return shiftDateKey(today, -2);
    default:
      return raw;
  }
}

function renderDueAt(raw: string): string {
  switch (raw) {
    case "$todayNoon":
      return localNoonIso(0);
    case "$yesterdayNoon":
      return localNoonIso(-1);
    case "$tomorrowNoon":
      return localNoonIso(1);
    default:
      return raw;
  }
}

function buildTask(raw: VectorTask, now: Date): Task {
  const createdAt =
    raw.createdAtOffsetMinutes !== undefined
      ? new Date(now.getTime() + raw.createdAtOffsetMinutes * 60_000).toISOString()
      : new Date(now.getTime() - 2 * 86_400_000).toISOString();
  const updatedAt =
    raw.updatedAtOffsetDays !== undefined
      ? new Date(now.getTime() + raw.updatedAtOffsetDays * 86_400_000).toISOString()
      : createdAt;
  let completedAt: string | null = null;
  if (typeof raw.completedAt === "string") {
    completedAt = raw.completedAt;
  } else if (raw.completedAtOffsetDays !== undefined) {
    completedAt = new Date(now.getTime() + raw.completedAtOffsetDays * 86_400_000).toISOString();
  }
  return {
    id: raw.id,
    title: raw.title ?? "未命名",
    note: raw.note ?? null,
    status: raw.status ?? "todo",
    priority: raw.priority ?? 0,
    listId: raw.listId ?? "work",
    scheduledDate: raw.scheduledDate ? renderDateKey(raw.scheduledDate) : null,
    dueAt: raw.dueAt ? renderDueAt(raw.dueAt) : null,
    completedAt,
    sortOrder: 0,
    remindBefore: null,
    remindAt: null,
    remindedAt: null,
    repeatRule: null,
    subtasks: [],
    tags: [],
    recurringRuleId: null,
    occurrenceAt: null,
    createdAt,
    updatedAt,
    deletedAt: raw.deletedAt
      ? raw.deletedAt === "$yesterdayNoon"
        ? localNoonIso(-1)
        : raw.deletedAt
      : null,
  };
}

describe("便签四段查询共享向量（浏览器 mock 侧）", () => {
  const now = new Date();
  const dateKey = localDateKey(now);
  for (const testCase of vectors.cases) {
    it(testCase.name, () => {
      const tasks = (testCase.tasks as VectorTask[]).map((t) => buildTask(t, now));
      const batch = queryWidgetTasksFromList(
        tasks,
        testCase.tab as "todo" | "today" | "done" | "important",
        dateKey,
        "limit" in testCase ? (testCase.limit as number) : 200,
        now,
      );
      expect(batch.tasks.map((t) => t.id)).toEqual(testCase.expectIds);
      expect(batch.hasMore).toBe(testCase.expectHasMore);
    });
  }
});
