import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildCounts,
  parseQuickAddText,
  resolveCreateTaskInput,
} from "./taskHelpers";
import type { Task, TaskList } from "../types/database";

/**
 * 快速添加解析器纯函数测试。
 * 「到周X」截止词是跨天任务的创建入口（便签区间逐日可见，见
 * docx/widget-spanning-task-2026-09-08.md），这里锁定它的解析与占位规则，
 * 并回归普通日期词（今天/明天/周X）不被波及。
 * 用假时钟固定到 2026-09-08（周二）10:00，断言与时区/运行时刻无关。
 */

const lists: TaskList[] = [
  {
    id: "work",
    name: "工作",
    color: "#bd93f9",
    sortOrder: 0,
    isDefault: true,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
    deletedAt: null,
  },
];

/** 固定「现在」：2026-09-08 周二 10:00 本地时间。 */
function freezeNow() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 8, 8, 10, 0, 0, 0));
}

beforeEach(freezeNow);
afterEach(() => vi.useRealTimers());

describe("buildCounts · 标签筛选", () => {
  const task = (id: string, tags: string[]): Task => ({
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
    tags,
    recurringRuleId: null,
    occurrenceAt: null,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
    deletedAt: null,
  });

  it("角标与当前标签筛选的可见结果一致", () => {
    const tasks = [task("a", ["办公事"]), task("b", ["个人"])];
    const unfiltered = buildCounts(tasks, lists, true);
    expect(unfiltered.views.all).toBe(2);
    expect(unfiltered.views["no-date"]).toBe(2);

    const filtered = buildCounts(tasks, lists, true, ["办公事"]);
    expect(filtered.views.all).toBe(1);
    expect(filtered.views["no-date"]).toBe(1);
    expect(filtered.lists.work).toBe(1);

    const noMatch = buildCounts(tasks, lists, true, ["不存在"]);
    expect(noMatch.views.all).toBe(0);
    expect(noMatch.views["no-date"]).toBe(0);
  });
});

describe("parseQuickAddText · 到X 截止词", () => {
  it("到周五：截止日默认 9:00，吞掉 token 且置截止标记", () => {
    const parsed = parseQuickAddText("到周五 交周报", lists);
    expect(parsed.title).toBe("交周报");
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 11, 9, 0).toISOString());
  });

  it("到下周一 18:00：带时刻的截止 + 其余 token 照常解析", () => {
    const parsed = parseQuickAddText("到下周一 18:00 写报告 #工作 !高", lists);
    expect(parsed.title).toBe("写报告");
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.listId).toBe("work");
    expect(parsed.priority).toBe(2);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 14, 18, 0).toISOString());
  });

  it("到今天：当天 9:00 已过顺延为 23:59（与普通日期词同一时刻规则）", () => {
    const parsed = parseQuickAddText("到今天 收尾", lists);
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 8, 23, 59).toISOString());
  });

  it("到明天：跨到明天 9:00", () => {
    const parsed = parseQuickAddText("到明天 提交", lists);
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 9, 9, 0).toISOString());
  });

  it("两个截止词：先出现者生效，后者吞掉不进标题", () => {
    const parsed = parseQuickAddText("到周五 到周日 双截止占位", lists);
    expect(parsed.title).toBe("双截止占位");
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 11, 9, 0).toISOString());
  });

  it("普通日期词在前时截止词让位，标记保持 false", () => {
    const parsed = parseQuickAddText("周五 到周日 团建", lists);
    expect(parsed.title).toBe("团建");
    expect(parsed.dueIsDeadline).toBe(false);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 11, 9, 0).toISOString());
  });

  it("不完整的「到」用法不识别，保留在标题", () => {
    const parsed = parseQuickAddText("到期汇报整理", lists);
    expect(parsed.title).toBe("到期汇报整理");
    expect(parsed.dueIsDeadline).toBe(false);
    expect(parsed.dueAt).toBeNull();
  });
});

describe("parseQuickAddText · 普通日期词回归", () => {
  it("今天 15:00：只设截止，不置截止标记", () => {
    const parsed = parseQuickAddText("今天 15:00 开会", lists);
    expect(parsed.title).toBe("开会");
    expect(parsed.dueIsDeadline).toBe(false);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 8, 15, 0).toISOString());
    expect(parsed.startDateKey).toBeNull();
  });

  it("周五：flag 恒为 false", () => {
    const parsed = parseQuickAddText("周五 团建", lists);
    expect(parsed.dueIsDeadline).toBe(false);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 11, 9, 0).toISOString());
    expect(parsed.startDateKey).toBeNull();
  });
});

describe("parseQuickAddText · 月日写法与下下周（B-03）", () => {
  it("20号：当月未过取本月，默认 9:00", () => {
    const parsed = parseQuickAddText("20号 交周报", lists);
    expect(parsed.title).toBe("交周报");
    expect(parsed.dueAt).toBe(new Date(2026, 8, 20, 9, 0).toISOString());
  });

  it("8号（今天）：保留今天，9:00 已过顺延 23:59", () => {
    const parsed = parseQuickAddText("8号 收尾", lists);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 8, 23, 59).toISOString());
  });

  it("1号：当月已过顺延到下个月", () => {
    const parsed = parseQuickAddText("1号 缴费", lists);
    expect(parsed.dueAt).toBe(new Date(2026, 9, 1, 9, 0).toISOString());
  });

  it("11月20号：今年未过取今年", () => {
    const parsed = parseQuickAddText("11月20号 生日", lists);
    expect(parsed.dueAt).toBe(new Date(2026, 10, 20, 9, 0).toISOString());
  });

  it("9月1号：今年已过顺延到明年", () => {
    const parsed = parseQuickAddText("9月1号 开学", lists);
    expect(parsed.dueAt).toBe(new Date(2027, 8, 1, 9, 0).toISOString());
  });

  it("2月30号：不存在的日期收紧到月末", () => {
    const parsed = parseQuickAddText("2月30号 边界", lists);
    expect(parsed.dueAt).toBe(new Date(2027, 1, 28, 9, 0).toISOString());
  });

  it("下下周五：按两周后的周五解析", () => {
    const parsed = parseQuickAddText("下下周五 复盘", lists);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 25, 9, 0).toISOString());
  });

  it("从10号到20号：起点 + 截止词一起解析", () => {
    const parsed = parseQuickAddText("从10号到20号 冲刺", lists);
    expect(parsed.title).toBe("冲刺");
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.startDateKey).toBe("2026-09-10");
    expect(parsed.dueAt).toBe(new Date(2026, 8, 20, 9, 0).toISOString());
  });

  it("到下下周周一：带截止标记", () => {
    const parsed = parseQuickAddText("到下下周周一 交付", lists);
    expect(parsed.title).toBe("交付");
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 21, 9, 0).toISOString());
  });

  it("月日词可搭配时刻", () => {
    const parsed = parseQuickAddText("20号 15:30 面试", lists);
    expect(parsed.title).toBe("面试");
    expect(parsed.dueAt).toBe(new Date(2026, 8, 20, 15, 30).toISOString());
  });

  it("非法写法不识别，原样保留在标题", () => {
    const parsed = parseQuickAddText("13月40号 归档", lists);
    expect(parsed.title).toBe("13月40号 归档");
    expect(parsed.dueAt).toBeNull();
  });
});

describe("resolveCreateTaskInput · 新建默认值", () => {
  const defaults = {
    defaultPriority: 2 as const,
    defaultDueDate: "tomorrow" as const,
    defaultReminderMinutes: 60,
  };

  it("无显式字段时应用设置的优先级、明天截止和提醒", () => {
    const input = resolveCreateTaskInput(
      {
        title: "默认值",
        listId: "work",
        tags: [],
      },
      defaults,
      new Date(2026, 8, 8, 10, 0, 0, 0),
    );

    expect(input.priority).toBe(2);
    expect(input.dueAt).toBe(new Date(2026, 8, 9, 11, 0).toISOString());
    expect(input.remindBefore).toBe(60);
  });

  it("自然语言显式日期优先于默认截止，但仍继承默认提醒", () => {
    const explicitDue = new Date(2026, 8, 11, 9, 0).toISOString();
    const input = resolveCreateTaskInput(
      {
        title: "显式日期",
        listId: "work",
        dueAt: explicitDue,
        priority: 0,
        tags: [],
      },
      defaults,
      new Date(2026, 8, 8, 10, 0, 0, 0),
    );

    expect(input.priority).toBe(0);
    expect(input.dueAt).toBe(explicitDue);
    expect(input.remindBefore).toBe(60);
  });

  it("显式不提醒不会被设置默认值覆盖", () => {
    const input = resolveCreateTaskInput(
      {
        title: "不提醒",
        listId: "work",
        dueAt: new Date(2026, 8, 9, 11, 0).toISOString(),
        remindBefore: null,
        tags: [],
      },
      defaults,
      new Date(2026, 8, 8, 10, 0, 0, 0),
    );

    expect(input.remindBefore).toBeNull();
  });

  it("默认截止为无时保留无日期任务", () => {
    const input = resolveCreateTaskInput(
      {
        title: "无日期",
        listId: "work",
        tags: [],
      },
      {
        ...defaults,
        defaultDueDate: "none",
      },
      new Date(2026, 8, 8, 10, 0, 0, 0),
    );

    expect(input.dueAt).toBeNull();
    expect(input.remindBefore).toBeNull();
  });
});

describe("parseQuickAddText · 从X到Y / X开始", () => {
  it("从今天到下周一：显式起点 + 截止", () => {
    const parsed = parseQuickAddText("从今天到下周一 写周报", lists);
    expect(parsed.title).toBe("写周报");
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.startDateKey).toBe("2026-09-08");
    expect(parsed.dueAt).toBe(new Date(2026, 8, 14, 9, 0).toISOString());
  });

  it("从明天到下周三：起点跟随日期词", () => {
    const parsed = parseQuickAddText("从明天到下周三 交报告", lists);
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.startDateKey).toBe("2026-09-09");
    expect(parsed.dueAt).toBe(new Date(2026, 8, 16, 9, 0).toISOString());
  });

  it("今天开始 + 到下周一：分两个 token 也能组合", () => {
    const parsed = parseQuickAddText("今天开始 到下周一 写周报", lists);
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.startDateKey).toBe("2026-09-08");
    expect(parsed.dueAt).toBe(new Date(2026, 8, 14, 9, 0).toISOString());
  });

  it("只有 X开始：只落起点，不设截止", () => {
    const parsed = parseQuickAddText("明天开始 整理", lists);
    expect(parsed.title).toBe("整理");
    expect(parsed.dueIsDeadline).toBe(false);
    expect(parsed.startDateKey).toBe("2026-09-09");
    expect(parsed.dueAt).toBeNull();
  });

  it("中文逗号可断句", () => {
    const parsed = parseQuickAddText("周报，今天开始 到下周一", lists);
    expect(parsed.title).toBe("周报");
    expect(parsed.startDateKey).toBe("2026-09-08");
    expect(parsed.dueIsDeadline).toBe(true);
  });

  it("起点晚于截止时截止顺延一周，起点保留", () => {
    // 当前 2026-09-08 周二：「周五」按当日口径 = 09-11（本周），「下周一」= 09-14，
    // 起点晚于截止 → 截止顺延到下周同一天 09-18，而不是把起点丢掉
    const parsed = parseQuickAddText("从下周一到周五 写", lists);
    expect(parsed.title).toBe("写");
    expect(parsed.startDateKey).toBe("2026-09-14");
    expect(parsed.dueIsDeadline).toBe(true);
    expect(parsed.dueAt).toBe(new Date(2026, 8, 18, 9, 0).toISOString());
  });

  it("标题里的中文标点原样保留", () => {
    const parsed = parseQuickAddText("买牛奶，鸡蛋 明天", lists);
    expect(parsed.title).toBe("买牛奶，鸡蛋");
    expect(parsed.dueAt).toBe(new Date(2026, 8, 9, 9, 0).toISOString());
  });

  it("多个标题片段之间用单个空格拼接", () => {
    const parsed = parseQuickAddText("买牛奶   鸡蛋  !高", lists);
    expect(parsed.title).toBe("买牛奶 鸡蛋");
    expect(parsed.priority).toBe(2);
  });
});
