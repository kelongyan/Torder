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
import { TaskActivityTrend } from "./TaskActivityTrend";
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
import { formatTimeOfDay } from "../../utils/taskDates";

function ReviewTaskList({
  tasks,
  limit = tasks.length,
  dueFormat,
}: {
  tasks: Task[];
  limit?: number;
  dueFormat?: "time" | "date-time";
}) {
  if (tasks.length === 0) return <p className="insight-empty">暂无</p>;

  return (
    <ul className="review-list">
      {tasks.slice(0, limit).map((task) => (
        <li key={task.id} className="review-item">
          <span className="review-item-title">{task.title}</span>
          {dueFormat && task.dueAt && (
            <time className="review-item-meta" dateTime={task.dueAt}>
              {dueFormat === "time"
                ? formatTimeOfDay(new Date(task.dueAt))
                : new Date(task.dueAt).toLocaleString("zh-CN", {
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

  const hasOverdue = overdue.length > 0;

  return (
    <DialogShell
      title="每日回顾"
      icon={CalendarCheck}
      width="640px"
      presence={presence}
      overlayClassName="review-dialog"
      onClose={onClose}
    >
      <div className="dialog-form review-body">
        <dl className="review-stats" aria-label="今日概况">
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

        {hasOverdue && (
          <section className="review-late">
            <div className="review-section-head">
              <h3 className="review-heading">
                <ClockAlert aria-hidden="true" />
                逾期待办
              </h3>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={busy}
                onClick={() => void handleShiftOverdue()}
              >
                <ArrowRightToLine aria-hidden="true" className="icon-sm" />
                全部顺延到明天
              </button>
            </div>
            <ReviewTaskList tasks={overdue} limit={8} dueFormat="date-time" />
          </section>
        )}

        <div className="review-today">
          <section>
            <h3 className="review-heading">
              <Clock aria-hidden="true" className="review-created" />
              今日到期
            </h3>
            <ReviewTaskList tasks={dueToday} dueFormat="time" />
          </section>
          <section>
            <h3 className="review-heading">
              <CheckCircle2 aria-hidden="true" className="review-completed" />
              今日完成
            </h3>
            <ReviewTaskList tasks={completed} limit={6} />
          </section>
        </div>

        <TaskActivityTrend title="近 7 日趋势" days={trend} />
      </div>
    </DialogShell>
  );
}
