import type { Task } from "../types/database";

let browserTasks = createBrowserTasks();

export function getBrowserTasksSnapshot(): Task[] {
  return browserTasks.map(cloneTask);
}

export function addBrowserTask(task: Task): void {
  browserTasks = [task, ...browserTasks];
}

export function removeBrowserTaskIncludingDeleted(id: string): boolean {
  const before = browserTasks.length;
  browserTasks = browserTasks.filter((task) => task.id !== id);
  return browserTasks.length !== before;
}

export function removeDeletedBrowserTasksBefore(timestamp?: string): number {
  const before = browserTasks.length;
  browserTasks = browserTasks.filter((task) => {
    if (!task.deletedAt) return true;
    return timestamp ? task.deletedAt > timestamp : false;
  });
  return before - browserTasks.length;
}

export function updateBrowserTask(
  id: string,
  updater: (task: Task) => Task,
): boolean {
  const index = browserTasks.findIndex(
    (task) => task.id === id && !task.deletedAt,
  );
  if (index < 0) return false;
  browserTasks = browserTasks.map((task, taskIndex) =>
    taskIndex === index ? updater(task) : task,
  );
  return true;
}

/** 与 updateBrowserTask 相同，但不排除已软删除的任务（回收站恢复用）。 */
export function updateBrowserTaskIncludingDeleted(
  id: string,
  updater: (task: Task) => Task,
): boolean {
  const index = browserTasks.findIndex((task) => task.id === id);
  if (index < 0) return false;
  browserTasks = browserTasks.map((task, taskIndex) =>
    taskIndex === index ? updater(task) : task,
  );
  return true;
}

export function findBrowserTask(id: string): Task | undefined {
  return browserTasks.find((item) => item.id === id && !item.deletedAt);
}

export function findBrowserTaskIncludingDeleted(id: string): Task | undefined {
  return browserTasks.find((item) => item.id === id);
}

/** 清单删除时把该清单的存活任务迁到目标清单，返回迁移数量。 */
export function reassignBrowserTasksFromList(
  listId: string,
  targetListId: string,
): number {
  let count = 0;
  browserTasks = browserTasks.map((task) => {
    if (task.listId !== listId || task.deletedAt) return task;
    count += 1;
    return {
      ...task,
      listId: targetListId,
      updatedAt: new Date().toISOString(),
    };
  });
  return count;
}

function createBrowserTasks(): Task[] {
  const today = new Date();
  const makeDate = (offset: number, hour = 18, minute = 0) => {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    date.setHours(hour, minute, 0, 0);
    return date.toISOString();
  };

  return [
    browserTask("preview-roadmap", "完成 Q3 产品路线图", {
      note: "与产品团队对齐，输出最终版路线图文档",
      priority: 2,
      listId: "work",
      dueAt: makeDate(1, 17, 30),
    }),
    browserTask("preview-pr", "Review PR #142 — 用户认证模块", {
      note: "auth/service.go 需要重构 token 刷新逻辑",
      priority: 2,
      listId: "work",
      dueAt: makeDate(0, 16, 0),
    }),
    browserTask("preview-docs", "更新技术方案文档", {
      note: "补充数据库迁移策略与回滚方案的详细说明",
      status: "done",
      priority: 1,
      listId: "work",
      dueAt: makeDate(-1, 14, 0),
      completedAt: makeDate(0, 9, 20),
    }),
    browserTask("preview-gym", "健身房续费", {
      note: "年卡即将到期，对比一下续费 vs 新办方案",
      priority: 0,
      listId: "personal",
      dueAt: makeDate(4, 20, 0),
    }),
    browserTask("preview-dental", "预约牙科检查", {
      note: "半年一次的常规洗牙和检查",
      priority: 1,
      listId: "personal",
      dueAt: makeDate(7, 10, 0),
    }),
    browserTask(
      "preview-ddia",
      "读《Designing Data-Intensive Applications》第5章",
      {
        note: "Replication 章节，做笔记",
        priority: 0,
        listId: "study",
        dueAt: makeDate(9, 21, 0),
      },
    ),
    browserTask("preview-ci", "配置 CI/CD 流水线", {
      note: "GitHub Actions + Docker 多阶段构建",
      priority: 2,
      listId: "work",
      dueAt: makeDate(0, 15, 0),
    }),
    browserTask("preview-books", "整理书架 & 捐赠旧书", {
      note: "清理不再需要的技术书籍，拍照挂闲鱼",
      priority: 0,
      listId: "personal",
      scheduledDate: makeDate(2, 9, 0).slice(0, 10),
      dueAt: null,
    }),
    browserTask("preview-share", "准备周五的团队分享 — Tauri 2 实战", {
      note: "PPT + Demo 项目，预计 30 分钟",
      priority: 1,
      listId: "work",
      dueAt: makeDate(3, 11, 30),
    }),
    browserTask("preview-rustlings", "Rustlings 练习 30-35", {
      note: "完成迭代器与智能指针章节",
      priority: 1,
      listId: "study",
      dueAt: makeDate(5, 19, 0),
    }),
    browserTask("preview-camping", "购买周末露营装备", {
      note: "帐篷、睡袋、防潮垫，预算 1500",
      priority: 0,
      listId: "personal",
      dueAt: makeDate(6, 13, 0),
    }),
    browserTask("preview-perf", "性能优化 — 首页加载从 3.2s 降到 1s 内", {
      note: "Code splitting + 图片懒加载 + 预加载关键资源",
      status: "done",
      priority: 2,
      listId: "work",
      dueAt: makeDate(-3, 18, 0),
      completedAt: makeDate(-2, 18, 0),
    }),
    browserTask("preview-glass-todo", "GlassToDo 桌面便签体验打磨", {
      note: "无日期常驻项目：带子任务进度示例",
      priority: 1,
      listId: "work",
      subtasks: [
        { id: "sub-1", title: "冰蓝 Acrylic 配色", completed: false, createdAt: new Date().toISOString(), completedAt: null, sortOrder: 0 },
        { id: "sub-2", title: "四段分段切换", completed: false, createdAt: new Date().toISOString(), completedAt: null, sortOrder: 1 },
        { id: "sub-3", title: "按清单分组折叠", completed: false, createdAt: new Date().toISOString(), completedAt: null, sortOrder: 2 },
        { id: "sub-4", title: "底部常驻速记", completed: false, createdAt: new Date().toISOString(), completedAt: null, sortOrder: 3 },
        { id: "sub-5", title: "Release 实机回归", completed: false, createdAt: new Date().toISOString(), completedAt: null, sortOrder: 4 },
      ],
    }),
    browserTask("preview-cocktail", "制作一杯鸡尾酒 🍸", {
      priority: 0,
      listId: "personal",
      scheduledDate: null,
      dueAt: null,
    }),
    browserTask("preview-book", "看一本新书", {
      priority: 1,
      listId: "personal",
      scheduledDate: null,
      dueAt: null,
    }),
    browserTask("preview-ai-flow", "学习 AI 工作流", {
      priority: 1,
      listId: "study",
      scheduledDate: null,
      dueAt: null,
    }),
  ];
}

function browserTask(
  id: string,
  title: string,
  overrides: Partial<Task>,
): Task {
  const timestamp = new Date().toISOString();
  return {
    id,
    title,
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
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
    ...overrides,
  };
}

function cloneTask(task: Task): Task {
  return {
    ...task,
    subtasks: task.subtasks.map((subtask) => ({ ...subtask })),
    tags: [...task.tags],
  };
}
