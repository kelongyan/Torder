import { describe, expect, it } from "vitest";
import type { Task, TaskList } from "../types/database";
import {
  formatDateCaption,
  groupWidgetTasksByList,
  isTaskInWidgetTab,
  normalizeCollapsedListIds,
  resolveWidgetQuickAdd,
  widgetEmptyText,
  widgetTabLabel,
} from "./widgetView";

function makeList(id: string, name: string, sortOrder: number): TaskList {
  return {
    id,
    name,
    color: "#58a6ff",
    sortOrder,
    isDefault: false,
    createdAt: `2026-01-01T00:00:0${sortOrder}Z`,
    updatedAt: "2026-01-01T00:00:00Z",
    deletedAt: null,
  };
}

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    note: null,
    status: "todo",
    priority: 1,
    listId: "work",
    scheduledDate: null,
    dueAt: null,
    completedAt: null,
    sortOrder: 0,
    remindBefore: null,
    remindAt: null,
    remindedAt: null,
    repeatRule: null,
    subtasks: [],
    tags: [],
    recurringRuleId: null,
    occurrenceAt: null,
    createdAt: "2026-12-20T08:00:00.000Z",
    updatedAt: "2026-12-20T08:00:00.000Z",
    deletedAt: null,
    ...overrides,
  };
}

const now = (() => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d;
})();
const todayKey = `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}-${`${now.getDate()}`.padStart(2, "0")}`;
const tomorrowKey = (() => {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}-${`${d.getDate()}`.padStart(2, "0")}`;
})();
const recentIso = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
const oldIso = new Date(now.getTime() - 55 * 24 * 3600 * 1000).toISOString();

describe("widgetView 分组与过滤", () => {
  it("Tab 标签在常规与窄窗下切换，空态文案符合语境", () => {
    expect(widgetTabLabel("done")).toBe("已完成");
    expect(widgetTabLabel("done", true)).toBe("完成");
    expect(widgetEmptyText("today", true)).toContain("今天");
    expect(widgetEmptyText("today", false)).toContain("这一天");
  });

  it("按 lists 顺序排列非空分组，空组不渲染，孤儿清单归「其他」且不丢任务", () => {
    const lists = [makeList("life", "生活", 0), makeList("work", "工作", 1)];
    const tasks = [
      makeTask("w1", { listId: "work" }),
      makeTask("l1", { listId: "life" }),
      makeTask("orphan1", { listId: "deleted-list" }),
      makeTask("done1", { listId: "life", status: "done" }),
    ];
    const groups = groupWidgetTasksByList(tasks, lists, new Set(["work"]), "todo", todayKey, now);
    expect(groups.map((g) => g.key)).toEqual(["life", "work", "__orphan__"]);
    expect(groups.map((g) => g.title)).toEqual(["生活", "工作", "其他"]);
    expect(groups[1].collapsed).toBe(true);
    expect(groups[2].tasks.map((t) => t.id)).toEqual(["orphan1"]);
  });

  it("组内排序：高优在前，日期升序、无日期在后", () => {
    const lists = [makeList("work", "工作", 0)];
    const tasks = [
      makeTask("nodate-low", { priority: 0 }),
      makeTask("tomorrow-high", { priority: 2, scheduledDate: tomorrowKey }),
      makeTask("today-low", { priority: 0, scheduledDate: todayKey }),
      makeTask("today-high", { priority: 2, scheduledDate: todayKey }),
    ];
    const [group] = groupWidgetTasksByList(tasks, lists, new Set(), "todo", todayKey, now);
    expect(group.tasks.map((t) => t.id)).toEqual([
      "today-high",
      "tomorrow-high",
      "today-low",
      "nodate-low",
    ]);
  });

  it("done Tab 按完成时间倒序且只收近 30 天，软删除与归档永不命中任何 Tab", () => {
    const recent = makeTask("recent", {
      status: "done",
      completedAt: recentIso,
    });
    const older = makeTask("older", {
      status: "done",
      completedAt: oldIso,
    });
    expect(isTaskInWidgetTab(recent, "done", todayKey, now)).toBe(true);
    expect(isTaskInWidgetTab(older, "done", todayKey, now)).toBe(false);
    const deleted = makeTask("del", { deletedAt: "2026-12-25T00:00:00Z" });
    for (const tab of ["todo", "today", "done", "important"] as const) {
      expect(isTaskInWidgetTab(deleted, tab, todayKey, now)).toBe(false);
    }
  });

  it("折叠集合归一去除重复与非法值", () => {
    expect(normalizeCollapsedListIds(["work", "work", "", 123, " life "])).toEqual(["work", " life "]);
    expect(normalizeCollapsedListIds("bad")).toEqual([]);
  });
});

describe("resolveWidgetQuickAdd 速记参数优先级", () => {
  const lists = [makeList("work", "工作", 0), makeList("study", "学习", 1)];
  const base = {
    lists,
    selectedListId: "study",
    defaultListId: "work",
    tab: "todo" as const,
    targetDateKey: todayKey,
    todayKey,
    naturalLanguageEnabled: true,
    createDefaults: {
      defaultPriority: 1 as const,
      defaultDueDate: "none" as const,
      defaultReminderMinutes: 1440,
    },
    now,
  };

  it("下拉选中清单优先于全局默认清单，文本 #清单 又优先于下拉", () => {
    expect(resolveWidgetQuickAdd({ ...base, text: "写周报" }).effectiveListId).toBe("study");
    const withText = resolveWidgetQuickAdd({ ...base, text: "写周报 #工作" });
    expect(withText.effectiveListId).toBe("work");
    expect(withText.input.title).toBe("写周报");
    const invalidSelected = resolveWidgetQuickAdd({ ...base, selectedListId: "missing", text: "任务" });
    expect(invalidSelected.effectiveListId).toBe("work");
  });

  it("自然语言关闭时不拆日期词，整句作为标题", () => {
    const r = resolveWidgetQuickAdd({
      ...base,
      naturalLanguageEnabled: false,
      text: "明天下午开会 #工作",
    });
    expect(r.input.title).toBe("明天下午开会 #工作");
    expect(r.input.scheduledDate).toBeNull();
    expect(r.input.dueAt).toBeNull();
  });

  it("today Tab 未写日期默认排到当前查看日期；其他 Tab 不强制排今天", () => {
    const inToday = resolveWidgetQuickAdd({ ...base, tab: "today", text: "晨会" });
    expect(inToday.input.scheduledDate).toBe(todayKey);
    expect(inToday.visibleInCurrentTab).toBe(true);

    const inTodo = resolveWidgetQuickAdd({ ...base, tab: "todo", text: "读书" });
    expect(inTodo.input.scheduledDate).toBeNull();
    expect(inTodo.input.dueAt).toBeNull();
    expect(inTodo.visibleInCurrentTab).toBe(true);
  });

  it("「明天」词生成明天截止且不塞进今天；today Tab 预判不在当前视图并给跳转", () => {
    const r = resolveWidgetQuickAdd({ ...base, tab: "today", text: "明天 买牛奶" });
    expect(r.input.title).toBe("买牛奶");
    expect(r.input.scheduledDate).toBeNull();
    expect(r.input.dueAt).toBeTruthy();
    const dueKey = r.input.dueAt!.slice(0, 10);
    expect(dueKey > todayKey).toBe(true);
    expect(r.visibleInCurrentTab).toBe(false);
  });

  it("important Tab 默认给 priority=2，用户显式 p:1（!低/!中）优先覆盖", () => {
    const auto = resolveWidgetQuickAdd({ ...base, tab: "important", text: "重要事" });
    expect(auto.input.priority).toBe(2);
    expect(auto.visibleInCurrentTab).toBe(true);
    const explicit = resolveWidgetQuickAdd({ ...base, tab: "important", text: "普通事 !低" });
    expect(explicit.input.priority).toBe(0);
    expect(explicit.visibleInCurrentTab).toBe(false);
  });
});

describe("formatDateCaption 日期副标题", () => {
  const baseDay = "2026-12-31"; // 周四

  it("今天 / 明天带相对日前缀，其余只显示月日与周几", () => {
    expect(formatDateCaption("2026-12-31", baseDay)).toBe("今天 · 12月31日 周四");
    expect(formatDateCaption("2027-01-01", baseDay)).toBe("明天 · 1月1日 周五");
    expect(formatDateCaption("2027-01-02", baseDay)).toBe("1月2日 周六");
    expect(formatDateCaption("2026-12-30", baseDay)).toBe("12月30日 周三");
  });

  it("无签名时关闭相对日前缀，避免与标题重复", () => {
    expect(formatDateCaption("2026-12-31", baseDay, false)).toBe("12月31日 周四");
    expect(formatDateCaption("2027-01-01", baseDay, false)).toBe("1月1日 周五");
  });

  it("跨年跨月与非法日期安全处理", () => {
    expect(formatDateCaption("2026-12-31", "2027-01-01")).toBe("12月31日 周四");
    expect(formatDateCaption("not-a-date", baseDay)).toBe("");
  });
});
