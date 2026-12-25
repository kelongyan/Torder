import { useEffect, useMemo, useState } from "react";
import { BarChart3, Timer } from "lucide-react";
import { DialogShell } from "./DialogShell";
import { TaskActivityTrend, type TaskActivityDay } from "./TaskActivityTrend";
import type { PresencePhase } from "../../hooks/usePresence";
import { priorityCopy } from "../../constants/taskConfig";
import { DEFAULT_LIST_COLOR } from "../../constants/listConfig";
import { toLocalDateKey } from "../../utils/taskDates";
import { localDateKey } from "../../services/taskQuery";
import { listFocusSessions } from "../../services/focusSessionService";
import { focusSummary, type FocusSummary } from "../../utils/focusStats";
import type { RecurringRule, Task, TaskList } from "../../types/database";

export function StatsDialog({
  tasks,
  lists,
  recurringRules,
  presence,
  onClose,
}: {
  tasks: Task[];
  lists: TaskList[];
  recurringRules: RecurringRule[];
  presence: PresencePhase;
  onClose: () => void;
}) {
  const stats = useMemo(
    () => buildStats(tasks, lists, recurringRules),
    [lists, recurringRules, tasks],
  );
  // C-05：专注统计（设备私有数据），打开时拉一次最近 30 天，前端聚合 7 天窗口。
  const [focus, setFocus] = useState<FocusSummary | null>(null);
  useEffect(() => {
    let cancelled = false;
    void listFocusSessions(30)
      .then((sessions) => {
        if (!cancelled) setFocus(focusSummary(sessions, localDateKey(new Date())));
      })
      .catch(() => {
        if (!cancelled) setFocus(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const taskCounts = [
    { label: "总任务", value: stats.total },
    { label: "待办", value: stats.todo },
    { label: "已完成", value: stats.done },
  ];
  const activityMetrics = [
    { label: "本周完成", value: stats.weekDone },
    { label: "连续完成", value: `${stats.streak} 天` },
    { label: "逾期率", value: `${stats.overdueRate}%` },
    { label: "循环完成", value: `${stats.recurringRate}%` },
  ];

  return (
    <DialogShell
      title="统计洞察"
      icon={BarChart3}
      width="720px"
      presence={presence}
      overlayClassName="stats-dialog"
      onClose={onClose}
    >
      <div className="dialog-form">
        <section className="stats-summary" aria-label="任务总览">
          <div className="stats-completion">
            <div className="stats-completion-heading">
              <h3>完成率</h3>
              <strong>{stats.rate}%</strong>
            </div>
            <div
              className="stats-bar-track stats-completion-track"
              aria-hidden="true"
            >
              <span style={{ width: `${stats.rate}%` }} />
            </div>
            <dl className="stats-task-counts">
              {taskCounts.map(({ label, value }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <dl className="stats-activity-metrics">
            {activityMetrics.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <TaskActivityTrend title="最近 7 天" days={stats.trend} />

        <section className="stats-focus" aria-label="专注统计">
          <h3 className="stats-focus-title">
            <Timer size={16} aria-hidden="true" />
            专注（最近 7 天）
          </h3>
          {focus ? (
            <>
              <p className="stats-focus-summary">
                {focus.sessions > 0
                  ? `共 ${focus.sessions} 轮 · ${focus.minutes} 分钟`
                  : "最近 7 天还没有完成的专注"}
              </p>
              {focus.sessions > 0 && (
                <ul className="stats-focus-days">
                  {focus.days.map((day) => (
                    <li key={day.dateKey} title={`${day.dateKey} · ${day.minutes} 分钟`}>
                      <span
                        className="stats-focus-bar"
                        aria-hidden="true"
                        style={{
                          height: `${Math.min(
                            100,
                            (day.minutes /
                              Math.max(
                                1,
                                ...focus.days.map((item) => item.minutes),
                              )) *
                              100,
                          )}%`,
                        }}
                      />
                      <span className="stats-focus-label">
                        {day.dateKey === localDateKey(new Date())
                          ? "今天"
                          : day.dateKey.slice(5).replace("-", "/")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="insight-empty">专注统计加载中…</p>
          )}
        </section>

        <div className="stats-breakdown">
          <section aria-label="优先级分布">
            <h3>优先级分布</h3>
            <ul className="stats-priorities">
              {stats.priorityBars.map((item) => (
                <li key={item.label}>
                  <span>{item.label}</span>
                  <span className="stats-bar-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${(item.count / Math.max(1, stats.total)) * 100}%`,
                        background: item.color,
                      }}
                    />
                  </span>
                  <strong>{item.count}</strong>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3>清单概况</h3>
            {stats.listRows.length > 0 ? (
              <table className="stats-lists" aria-label="清单概况">
                <thead>
                  <tr>
                    <th scope="col">清单</th>
                    <th scope="col">任务数</th>
                    <th scope="col">完成率</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.listRows.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">
                        <span className="stats-list-label">
                          <span
                            aria-hidden="true"
                            className="stats-list-dot list-color-mark"
                            style={{ color: item.color }}
                          />
                          <span title={item.name}>{item.name}</span>
                        </span>
                      </th>
                      <td>{item.count}</td>
                      <td>
                        <div className="stats-list-rate">
                          <span className="stats-bar-track" aria-hidden="true">
                            <span
                              className="list-color-mark"
                              style={{ width: `${item.rate}%`, color: item.color }}
                            />
                          </span>
                          <span>{item.rate}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="insight-empty">暂无清单</p>
            )}
          </section>
        </div>
      </div>

      <footer className="dialog-footer">
        <button type="button" className="btn-secondary" onClick={onClose}>
          完成
        </button>
      </footer>
    </DialogShell>
  );
}

function buildStats(
  tasks: Task[],
  lists: TaskList[],
  recurringRules: RecurringRule[],
) {
  // B-01：归档任务不参与统计口径（allTasks 现在同时携带归档任务）。
  const active = tasks.filter(
    (task) => !task.deletedAt && task.status !== "archived",
  );
  const total = active.length;
  const done = active.filter((task) => task.status === "done").length;
  const todo = total - done;
  const rate = total === 0 ? 0 : Math.round((done / total) * 100);
  const today = new Date();
  const weekStart = startOfWeek(today);
  const weekDone = active.filter(
    (task) =>
      task.status === "done" &&
      task.completedAt &&
      new Date(task.completedAt) >= weekStart,
  ).length;
  const streak = completionStreak(active);
  const datedTodo = active.filter(
    (task) => task.status !== "done" && task.dueAt,
  );
  const overdue = datedTodo.filter(
    (task) =>
      task.dueAt && localDateKey(new Date(task.dueAt)) < localDateKey(today),
  ).length;
  const overdueRate =
    datedTodo.length === 0 ? 0 : Math.round((overdue / datedTodo.length) * 100);
  const recurringTasks = active.filter((task) => task.recurringRuleId);
  const recurringDone = recurringTasks.filter(
    (task) => task.status === "done",
  ).length;
  const recurringRate =
    recurringTasks.length === 0
      ? recurringRules.length === 0
        ? 0
        : 100
      : Math.round((recurringDone / recurringTasks.length) * 100);

  const trend: TaskActivityDay[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(date.getDate() - offset);
    const key = localDateKey(date);
    const completed = active.filter(
      (task) =>
        task.status === "done" && toLocalDateKey(task.completedAt) === key,
    ).length;
    const created = active.filter(
      (task) => toLocalDateKey(task.createdAt) === key,
    ).length;
    trend.push({
      key,
      label: offset === 0 ? "今天" : `${date.getMonth() + 1}/${date.getDate()}`,
      completed,
      created,
    });
  }

  const priorityBars = [2, 1, 0].map((priority) => ({
    label: priorityCopy[priority as 0 | 1 | 2].label,
    color: priorityColor(priority),
    count: active.filter((task) => task.priority === priority).length,
  }));

  const listRows = lists.map((list) => {
    const listTasks = active.filter((task) => task.listId === list.id);
    const listDone = listTasks.filter((task) => task.status === "done").length;
    return {
      id: list.id,
      name: list.name,
      color: list.color ?? DEFAULT_LIST_COLOR,
      count: listTasks.length,
      rate:
        listTasks.length === 0
          ? 0
          : Math.round((listDone / listTasks.length) * 100),
    };
  });

  return {
    total,
    todo,
    done,
    rate,
    weekDone,
    streak,
    overdueRate,
    recurringRate,
    trend,
    priorityBars,
    listRows,
  };
}

function priorityColor(priority: number): string {
  if (priority === 2) return "var(--red)";
  if (priority === 1) return "var(--amber)";
  return "var(--blue)";
}

function startOfWeek(date: Date): Date {
  const value = new Date(date);
  const leading = (value.getDay() + 6) % 7;
  value.setHours(0, 0, 0, 0);
  value.setDate(value.getDate() - leading);
  return value;
}

function completionStreak(tasks: Task[]): number {
  let streak = 0;
  const date = new Date();
  for (let index = 0; index < 366; index += 1) {
    const key = localDateKey(date);
    const hasCompleted = tasks.some(
      (task) =>
        task.status === "done" && toLocalDateKey(task.completedAt) === key,
    );
    if (!hasCompleted) break;
    streak += 1;
    date.setDate(date.getDate() - 1);
  }
  return streak;
}
