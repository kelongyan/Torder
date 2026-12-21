import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  ArchiveRestore,
  Check,
  Clock3,
  Flag,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
} from "lucide-react";
import { priorityCopy } from "../../constants/taskConfig";
import { useSwipeAction } from "../../hooks/useSwipeAction";
import type { Task, TaskList } from "../../types/database";
import { isOverdue } from "../../utils/taskDates";
import { HighlightedText } from "../common/HighlightedText";
import { TaskListLabel, TaskMeta } from "./TaskMeta";

export type TaskTimelineDate = {
  kind: "due" | "plan";
  dateTime: string;
  label: string;
};

export function TaskRow({
  task,
  lists,
  selected,
  batchSelected = false,
  leaving = false,
  motionIndex = 0,
  searchQuery,
  deleted = false,
  timeGutter,
  timelineDate,
  calendarDate,
  onCompletionFeedbackEnd,
  attachmentCount = 0,
  onOpen,
  onToggle,
  onDelete,
  onRestore,
  onPermanentDelete,
  onUnarchive,
  dragHandle,
  onToggleBatchSelected,
}: {
  task: Task;
  lists: TaskList[];
  selected: boolean;
  batchSelected?: boolean;
  leaving?: boolean;
  motionIndex?: number;
  searchQuery: string;
  /** 回收站视图：任务已软删除，行内操作变为恢复。 */
  deleted?: boolean;
  /** 今天视图时间轴（提案 D）：行首 HH:mm 时间槽；出现时隐藏元信息里的日期标签。 */
  timeGutter?: string;
  /** 桌面日期时间线。null 为无日期，保留一列宽度。 */
  timelineDate?: TaskTimelineDate | null;
  /** 日历列表的分组日期已在组标题显示。 */
  calendarDate?: string;
  onCompletionFeedbackEnd?: () => void;
  /** T-15：附件数（0 不显示），App 层从 store.attachmentCounts 查表。 */
  attachmentCount?: number;
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
  onDelete: (task: Task) => void;
  onRestore?: (task: Task) => void;
  onPermanentDelete?: (task: Task) => void;
  /** B-01：归档任务的行内恢复入口。 */
  onUnarchive?: (task: Task) => void;
  /** B-02：手动排序模式下由时间轴注入的拖拽手柄。 */
  dragHandle?: ReactNode;
  /** 仅在回收站的批量选择模式传入。 */
  onToggleBatchSelected?: (id: string) => void;
}) {
  const completed = task.status === "done";
  const list = lists.find((item) => item.id === task.listId) ?? null;
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const deleteTimer = useRef<number | null>(null);
  const timeline = timelineDate !== undefined;
  const overdue = timeline && isOverdue(task.dueAt, task.status);
  const completionAction = completed ? "恢复任务" : "完成任务";
  const priority = priorityCopy[task.priority];
  const priorityIcon = task.priority > 0 && (
    <span
      className={`task-priority-icon ${priority.className}`}
      role="img"
      title={`${priority.label}优先级`}
      aria-label={`${priority.label}优先级`}
    >
      <Flag aria-hidden="true" />
    </span>
  );

  useEffect(() => {
    return () => {
      if (deleteTimer.current !== null) {
        window.clearTimeout(deleteTimer.current);
      }
    };
  }, [task.id]);

  function handleDeleteClick() {
    if (confirmingDelete) {
      if (deleteTimer.current !== null) {
        window.clearTimeout(deleteTimer.current);
        deleteTimer.current = null;
      }
      setConfirmingDelete(false);
      onDelete(task);
      return;
    }

    setConfirmingDelete(true);
    deleteTimer.current = window.setTimeout(() => {
      deleteTimer.current = null;
      setConfirmingDelete(false);
    }, 3000);
  }

  function handleRowDoubleClick(event: MouseEvent<HTMLElement>) {
    if (deleted || onToggleBatchSelected) return;
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("button, input, textarea, select, a")
    ) {
      return;
    }
    event.preventDefault();
    onOpen(task);
  }

  // M2.1 移动端滑动手势：左滑完成 / 右滑详情（回收站行与批量模式下行内为复选，不触发）
  const { ref: swipeRef } = useSwipeAction({
    swipeClass: "is-swiping",
    threshold: 88,
    onAction: (direction) => {
      if (deleted) return;
      if (direction === "left") {
        navigator.vibrate?.(12);
        onToggle(task);
      } else {
        navigator.vibrate?.(8);
        onOpen(task);
      }
    },
  });

  return (
    <article
      ref={swipeRef}
      className={`task-item ${priority.className} ${selected ? "selected" : ""} ${completed ? "completed" : ""} ${
        leaving ? "is-leaving" : ""
      } ${deleted ? "deleted" : ""} ${timeline ? "task-item--timeline" : ""} ${
        onCompletionFeedbackEnd ? "is-completing" : ""
      }`}
      style={{ "--item-index": motionIndex } as CSSProperties}
      onClick={
        onToggleBatchSelected ? () => onToggleBatchSelected(task.id) : undefined
      }
      onDoubleClick={handleRowDoubleClick}
      onAnimationEnd={
        onCompletionFeedbackEnd &&
        ((event) => {
          if (
            event.target === event.currentTarget &&
            event.animationName === "task-completion-trail"
          ) {
            onCompletionFeedbackEnd();
          }
        })
      }
    >
      {timeGutter && <span className="task-time">{timeGutter}</span>}

      {onToggleBatchSelected ? (
        <button
          type="button"
          className={`batch-check ${batchSelected ? "checked" : ""}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggleBatchSelected(task.id);
          }}
          aria-label={batchSelected ? "取消选择任务" : "选择任务"}
        >
          {batchSelected && <Check aria-hidden="true" />}
        </button>
      ) : (
        !deleted && (
          <button
            type="button"
            className={`task-check${completed ? " checked" : overdue ? " is-overdue" : ""}`}
            disabled={task.status === "archived"}
            onClick={(event) => {
              event.stopPropagation();
              // M1.4 触感：完成 8ms / 恢复 6ms（navigator.vibrate 桌面不可用时自动 no-op）
              navigator.vibrate?.(completed ? 6 : 8);
              onToggle(task);
            }}
            aria-label={
              task.status === "archived" ? "已归档任务" : completionAction
            }
            title={
              task.status === "archived"
                ? "已归档任务"
                : timeline
                ? overdue
                  ? "已逾期，点击完成"
                  : completionAction
                : undefined
            }
          >
            {timeline ? (
              <span className="task-check-mark" aria-hidden="true">
                {overdue && <Clock3 className="task-check-clock" />}
                <Check className="task-check-tick" />
              </span>
            ) : (
              completed && <Check aria-hidden="true" />
            )}
          </button>
        )
      )}

      {timelineDate && (
        <time
          className={`task-timeline-time${timelineDate.kind === "due" ? " task-timeline-time--due" : ""}`}
          dateTime={timelineDate.dateTime}
          aria-label={
            timelineDate.kind === "due"
              ? `截止 ${timelineDate.label}`
              : undefined
          }
        >
          {timelineDate.label}
        </time>
      )}

      <div className="task-content">
        <div className="task-title-line">
          {!timeline && priorityIcon}
          <h3>
            <HighlightedText text={task.title} query={searchQuery} />
          </h3>
        </div>
        <TaskMeta
          task={task}
          list={list}
          hideList={timeline}
          hideDue={Boolean(timeGutter) || timelineDate?.kind === "due"}
          hideSchedule={timelineDate?.kind === "plan"}
          calendarDate={calendarDate}
          attachmentCount={attachmentCount}
        />
      </div>

      {timeline && (
        <>
          <div className="task-timeline-list">
            <TaskListLabel list={list} />
          </div>
          {priorityIcon}
        </>
      )}

      {!onToggleBatchSelected && (
        <div className="task-actions">
          {dragHandle}
          {!deleted && (
            <button
              type="button"
              className="task-action-soon"
              disabled
              aria-label="星标"
              aria-disabled="true"
            >
              <Star aria-hidden="true" />
            </button>
          )}
          {deleted ? (
            <>
              <button
                type="button"
                className="trash-restore-button"
                onClick={(event) => {
                  event.stopPropagation();
                  onRestore?.(task);
                }}
                aria-label="恢复任务"
                title="恢复到原清单"
              >
                <RotateCcw aria-hidden="true" />
                恢复
              </button>
              <button
                type="button"
                className="trash-delete-button"
                onClick={(event) => {
                  event.stopPropagation();
                  onPermanentDelete?.(task);
                }}
                aria-label="永久删除任务"
                title="永久删除"
              >
                <Trash2 aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="task-action-soon"
                disabled
                aria-label="更多操作"
                aria-disabled="true"
              >
                <MoreHorizontal aria-hidden="true" />
              </button>
              {task.status === "archived" && onUnarchive && (
                <button
                  type="button"
                  className="task-action-unarchive"
                  onClick={(event) => {
                    event.stopPropagation();
                    onUnarchive(task);
                  }}
                  aria-label="恢复归档"
                  title="恢复归档"
                >
                  <ArchiveRestore aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className={`task-action-edit ${selected ? "is-active" : ""}`.trim()}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpen(task);
                }}
                aria-label="编辑任务"
                title="编辑任务"
              >
                <Pencil aria-hidden="true" />
              </button>
              <button
                type="button"
                className={confirmingDelete ? "is-confirming" : undefined}
                onClick={(event) => {
                  event.stopPropagation();
                  handleDeleteClick();
                }}
                onBlur={() => {
                  if (deleteTimer.current !== null) {
                    window.clearTimeout(deleteTimer.current);
                    deleteTimer.current = null;
                  }
                  setConfirmingDelete(false);
                }}
                aria-label={
                  confirmingDelete ? "再次点击确认删除任务" : "删除任务"
                }
                title={confirmingDelete ? "再次点击确认删除" : "删除任务"}
              >
                {confirmingDelete ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Trash2 aria-hidden="true" />
                )}
              </button>
            </>
          )}
        </div>
      )}
    </article>
  );
}
