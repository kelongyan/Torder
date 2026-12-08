import { useMemo, useState } from "react";
import {
  ArrowRightToLine,
  CalendarCheck,
  CheckCircle2,
  CirclePlus,
  Clock,
  ClockAlert,
} from "lucide-react";
import { DialogShell } from "./DialogShell";
import type { PresencePhase } from "../../hooks/usePresence";
import type { Task } from "../../types/database";
import { localDateKey, shiftDateKey } from "../../services/taskQuery";
import {
  completedToday,
  createdTodayCount,
  dueTodayTodos,
  overdueTodos,
  shiftOverdueTaskPatch,
  weekTrend,
} from "../../utils/taskStats";
import { useTaskStore } from "../../stores/taskStore";

function ReviewTaskList({
  tasks,
  limit = tasks.length,
  showDueAt = false,
}: {
  tasks: Task[];
  limit?: number;
  showDueAt?: boolean;
}) {
  if (tasks.length === 0) return <p className="review-empty">暂无</p>;

  return (
    <ul className="review-list">
      {tasks.slice(0, limit).map((task) => (
        <li key={task.id} className="review-item">
          <span className="review-item-title">{task.title}</span>
          {showDueAt && task.dueAt && (
            <time className="review-item-meta" dateTime={task.dueAt}>
              {new Date(task.dueAt).toLocaleString("zh-CN", {
                month: "numeric",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          )}
        </li>
      ))}
      {tasks.length > limit && (
        <li className="review-item review-item--more">
          另有 {tasks.length - limit} 项
        </li>
      )}
    </ul>
  );
}

export function ReviewDialog({
  tasks,
  presence,
  onClose,
  onShiftsApplied,
}: {
  tasks: Task[];
  presence: PresencePhase;
  onClose: () => void;
  onShiftsApplied: (count: number) => void;
}) {
  const todayKey = localDateKey(new Date());
  const [busy, setBusy] = useState(false);

  const { completed, created, overdue, dueToday, trend } = useMemo(() => {
    const done = completedToday(tasks, todayKey);
    const due = dueTodayTodos(tasks, todayKey);
    const late = overdueTodos(tasks, todayKey);
    return {
      completed: done,
      created: createdTodayCount(tasks, todayKey),
      overdue: late,
      dueToday: due,
      trend: weekTrend(tasks, todayKey),
    };
  }, [tasks, todayKey]);

  async function handleShiftOverdue() {
    if (busy || overdue.length === 0) return;
    setBusy(true);
    try {
      const tomorrow = shiftDateKey(todayKey, 1);
      let shifted = 0;
      for (const task of overdue) {
        const patch = shiftOverdueTaskPatch(task, tomorrow);
        if (!patch) continue;
        await useTaskStore.getState().patchTask(task.id, patch);
        shifted += 1;
      }
      onShiftsApplied(shifted);
    } finally {
      setBusy(false);
    }
  }

  const maxTrend = Math.max(
    ...trend.map((day) => Math.max(day.completed, day.created)),
  );
  const trendScale = maxTrend || 1;
  const hasOverdue = overdue.length > 0;

  return (
    <DialogShell
      title="每日回顾"
      icon={CalendarCheck}
      width="560px"
      presence={presence}
      overlayClassName="review-dialog"
      onClose={onClose}
    >
      <div className="dialog-form review-body">
        <dl className="review-stats">
          <div>
            <dt>
              <CheckCircle2 aria-hidden="true" className="review-completed" />
              今日完成
            </dt>
            <dd>{completed.length}</dd>
          </div>
          <div>
            <dt>
              <CirclePlus aria-hidden="true" className="review-created" />
              今日新增
            </dt>
            <dd>{created}</dd>
          </div>
          <div className={hasOverdue ? "review-overdue" : undefined}>
            <dt>
              <ClockAlert aria-hidden="true" />
              当前逾期
            </dt>
            <dd>{overdue.length}</dd>
          </div>
        </dl>

        <section className="review-history">
          <div className="review-section-head">
            <h3 className="review-heading">近 7 日趋势</h3>
            <div className="review-trend-legend" aria-hidden="true">
              <span>
                <span className="review-trend-swatch review-completed" />
                完成
              </span>
              <span>
                <span className="review-trend-swatch review-created" />
                新增
              </span>
            </div>
          </div>
          <div className="review-trend">
            <div className="review-trend-scale" aria-hidden="true">
              <span>{maxTrend > 0 ? maxTrend : null}</span>
              <span>0</span>
            </div>
            <div className="review-trend-plot">
              <ol className="review-trend-days">
                {trend.map((day) => {
                  const counts = `完成 ${day.completed} 项，新增 ${day.created} 项`;
                  return (
                    <li key={day.key} title={counts}>
                      <div className="review-trend-pair" aria-hidden="true">
                        <span
                          className="review-trend-bar review-completed"
                          style={{
                            height: `${(day.completed / trendScale) * 100}%`,
                          }}
                        />
                        <span
                          className="review-trend-bar review-created"
                          style={{
                            height: `${(day.created / trendScale) * 100}%`,
                          }}
                        />
                      </div>
                      <time
                        dateTime={day.key}
                        aria-current={day.key === todayKey ? "date" : undefined}
                      >
                        {day.label}
                      </time>
                      <span className="visually-hidden">{counts}</span>
                    </li>
                  );
                })}
              </ol>
              {maxTrend === 0 && (
                <p className="review-trend-empty">暂无完成或新增</p>
              )}
            </div>
          </div>
        </section>

        <section>
          <div className="review-section-head">
            <h3 className="review-heading">逾期待办</h3>
            {hasOverdue && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={busy}
                onClick={() => void handleShiftOverdue()}
              >
                <ArrowRightToLine aria-hidden="true" className="icon-sm" />
                全部顺延到明天
              </button>
            )}
          </div>
          <ReviewTaskList tasks={overdue} limit={8} showDueAt />
        </section>

        <div className="review-today">
          <section>
            <h3 className="review-heading">
              <CheckCircle2 aria-hidden="true" className="review-completed" />
              今日完成
            </h3>
            <ReviewTaskList tasks={completed} limit={6} />
          </section>
          <section>
            <h3 className="review-heading">
              <Clock aria-hidden="true" />
              今日到期
            </h3>
            <ReviewTaskList tasks={dueToday} />
          </section>
        </div>
      </div>
    </DialogShell>
  );
}
