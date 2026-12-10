import type { CSSProperties } from "react";
import { Calendar, CalendarDays, ListTodo, Paperclip } from "lucide-react";
import {
  formatTaskDate,
  formatTaskScheduleDate,
  formatTimeOfDay,
  isOverdue,
  toLocalDateKey,
} from "../../utils/taskDates";
import { DEFAULT_LIST_COLOR } from "../../constants/listConfig";
import type { Task, TaskList } from "../../types/database";

export function TaskListLabel({ list }: { list: TaskList | null }) {
  const name = list?.name ?? "未分类";

  return (
    <span
      className="list-inline"
      style={{ color: list?.color ?? DEFAULT_LIST_COLOR }}
      title={name}
    >
      <span className="list-dot" aria-hidden="true" />
      <span className="list-inline-name">{name}</span>
    </span>
  );
}

export function TaskMeta({
  task,
  list,
  hideList = false,
  hideDue = false,
  hideSchedule = false,
  calendarDate,
  attachmentCount = 0,
}: {
  task: Task;
  list: TaskList | null;
  hideList?: boolean;
  /** 截止时间已显示在时间列。 */
  hideDue?: boolean;
  /** 计划日已显示在时间列。 */
  hideSchedule?: boolean;
  calendarDate?: string;
  /** T-15：附件数（0 不显示），来自 store 的 attachmentCounts 映射。 */
  attachmentCount?: number;
}) {
  const dueDateKey = toLocalDateKey(task.dueAt);
  const dueOnGroupDate = dueDateKey !== null && dueDateKey === calendarDate;
  const dueLabel =
    !hideDue &&
    dueDateKey &&
    task.dueAt &&
    (dueOnGroupDate
      ? formatTimeOfDay(new Date(task.dueAt))
      : formatTaskDate(task.dueAt));
  const scheduleLabel =
    !hideSchedule &&
    task.scheduledDate !== dueDateKey &&
    task.scheduledDate !== calendarDate &&
    formatTaskScheduleDate(task.scheduledDate);
  if (
    hideList &&
    !dueLabel &&
    !scheduleLabel &&
    task.subtasks.length === 0 &&
    attachmentCount <= 0 &&
    task.tags.length === 0
  ) {
    return null;
  }

  const overdue = isOverdue(task.dueAt, task.status);
  // 日期紧急度着色（提案 §3-A/C）：今天 accent、明天次级、逾期红、其余灰
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const urgencyClass = overdue
    ? "overdue"
    : dueDateKey && dueDateKey === toLocalDateKey(new Date().toISOString())
      ? "today"
      : task.dueAt && dueDateKey === toLocalDateKey(tomorrow.toISOString())
        ? "tomorrow"
        : "";
  const completedSubtasks = task.subtasks.filter(
    (subtask) => subtask.completed,
  ).length;

  return (
    <div className="task-meta">
      {!hideList && <TaskListLabel list={list} />}
      {dueLabel && (
        <time
          className={`due-label ${urgencyClass}`}
          dateTime={task.dueAt ?? undefined}
          aria-label={dueOnGroupDate ? `截止 ${dueLabel}` : undefined}
        >
          {!dueOnGroupDate && <Calendar aria-hidden="true" className="icon-xs" />}
          {dueLabel}
        </time>
      )}
      {scheduleLabel && (
        <span className="due-label">
          <CalendarDays aria-hidden="true" className="icon-xs" />
          计划 {scheduleLabel}
        </span>
      )}
      {task.subtasks.length > 0 && (
        <span
          className="subtask-meta"
          title={`子任务 ${completedSubtasks}/${task.subtasks.length}`}
        >
          <ListTodo aria-hidden="true" className="icon-xs" />
          <span className="subtask-meta-count">
            {completedSubtasks}/{task.subtasks.length}
          </span>
          <i
            className="subtask-meta-bar"
            aria-hidden="true"
            style={
              {
                "--subtask-done": `${(completedSubtasks / task.subtasks.length) * 100}%`,
              } as CSSProperties
            }
          />
        </span>
      )}
      {attachmentCount > 0 && (
        <span
          className="subtask-meta attachment-meta"
          title={`${attachmentCount} 个附件`}
        >
          <Paperclip aria-hidden="true" className="icon-xs" />
          <span className="subtask-meta-count">{attachmentCount}</span>
        </span>
      )}
      {task.tags.slice(0, 3).map((tag) => (
        <span key={tag} className="tag-pill">
          #{tag}
        </span>
      ))}
    </div>
  );
}
