import type { CSSProperties } from "react";
import { CalendarDays, Check, ListTodo } from "lucide-react";
import {
  formatTaskDate,
  formatTaskScheduleDate,
  isOverdue,
} from "../../utils/taskDates";
import { DEFAULT_LIST_COLOR } from "../../constants/listConfig";
import type { Task, TaskList } from "../../types/database";
import { HighlightedText } from "../common/HighlightedText";

export function TaskCard({
  task,
  list,
  searchQuery,
  selected,
  motionIndex = 0,
  onOpen,
  onToggle,
  /** 拖拽起手已交给外层 dnd-kit 包装（见 TaskBoard 的 DraggableBoardCard），
   *  卡片本身不再挂 HTML5 draggable：主窗口开着 dragDropEnabled（附件拖入需要
   *  它），此时 WebView2 会接管拖放，HTML5 drop 收不到，卡片就拖不动（issue #10）。 */
  overlay = false,
}: {
  task: Task;
  list: TaskList | null;
  searchQuery: string;
  selected: boolean;
  motionIndex?: number;
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
  /** 拖拽浮层里渲染的副本：不可交互、不带选中态。 */
  overlay?: boolean;
}) {
  const listColor = list?.color ?? DEFAULT_LIST_COLOR;
  const completedSubtasks = task.subtasks.filter(
    (subtask) => subtask.completed,
  ).length;
  const completed = task.status === "done";
  const dueLabel = formatTaskDate(task.dueAt);
  const scheduleLabel = formatTaskScheduleDate(task.scheduledDate);
  const dateLabel =
    dueLabel ?? (scheduleLabel ? `计划 ${scheduleLabel}` : null);
  const overdue = isOverdue(task.dueAt, task.status);
  const title = (
    <span className="board-card-title-text">
      <HighlightedText text={task.title} query={searchQuery} />
    </span>
  );

  return (
    <article
      className={`board-card ${overlay ? "board-card-overlay" : ""} ${selected ? "selected" : ""} ${completed ? "completed" : ""} ${priorityClass(task.priority)}`}
      style={{ "--item-index": motionIndex } as CSSProperties}
      aria-hidden={overlay || undefined}
      onClick={() => {
        if (overlay) return;
        onOpen(task);
      }}
      onKeyDown={(event) => {
        if (
          event.target instanceof HTMLButtonElement &&
          (event.key === " " || event.key === "Enter")
        ) {
          event.stopPropagation();
        }
      }}
    >
      <h3 className="board-card-title" title={task.title}>
        {overlay ? (
          title
        ) : (
          <button
            type="button"
            className="board-card-open"
            onClick={(event) => {
              event.stopPropagation();
              onOpen(task);
            }}
          >
            {title}
          </button>
        )}
      </h3>
      <button
        type="button"
        className={`task-check compact ${completed ? "checked" : ""}`}
        tabIndex={overlay ? -1 : undefined}
        onClick={(event) => {
          event.stopPropagation();
          if (overlay) return;
          onToggle(task);
        }}
        aria-label={completed ? "恢复任务" : "完成任务"}
      >
        {completed && <Check aria-hidden="true" />}
      </button>
      <div className="board-card-meta">
        <span
          className="list-inline board-card-list"
          style={{ color: listColor }}
        >
          <span className="list-dot" aria-hidden="true" />
          <span className="list-inline-name" title={list?.name ?? "未分类"}>
            {list?.name ?? "未分类"}
          </span>
        </span>
        {dateLabel && (
          <span className={`board-card-date${overdue ? " is-overdue" : ""}`}>
            <CalendarDays className="icon-xs" aria-hidden="true" />
            {dateLabel}
          </span>
        )}
        {task.subtasks.length > 0 && (
          <span
            className="board-card-subtasks"
            title={`子任务 ${completedSubtasks}/${task.subtasks.length}`}
          >
            <ListTodo className="icon-xs" aria-hidden="true" />
            {completedSubtasks}/{task.subtasks.length}
          </span>
        )}
      </div>
    </article>
  );
}

function priorityClass(priority: Task["priority"]): string {
  return priority === 2
    ? "priority-high"
    : priority === 1
      ? "priority-medium"
      : "priority-low";
}
