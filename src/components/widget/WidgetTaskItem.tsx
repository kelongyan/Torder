import { Check, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Task } from "../../types/database";
import { widgetSpanBadge } from "../../services/widgetService";

function formatTime(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${`${date.getHours()}`.padStart(2, "0")}:${`${date.getMinutes()}`.padStart(2, "0")}`;
}

const DELETE_CONFIRM_MS = 3000;

/**
 * 冰蓝便签单行任务（按清单分组后行内不再画左侧色条）：
 * - 方框勾选 + 单行省略标题（双击就地编辑，IME isComposing 保护）
 * - 行尾：有子任务显示 `x/y ›`（点击跳主窗详情），否则显示跨天/时刻；
 *   最右 `×` 走 3 秒两阶段确认后软删除（AGENTS §6.3）。
 */
export function WidgetTaskItem({
  task,
  busy,
  editable,
  onToggle,
  onRename,
  onDelete,
  onOpenDetail,
  onContextMenu,
}: {
  task: Task;
  busy: boolean;
  editable: boolean;
  onToggle: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
  onOpenDetail: () => void;
  onContextMenu: (event: React.MouseEvent<HTMLElement>) => void;
}) {
  const completed = task.status === "done";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [completing, setCompleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const completionTimer = useRef<number | null>(null);
  const deleteTimer = useRef<number | null>(null);
  const cancelledRef = useRef(false);

  const subtaskTotal = task.subtasks.length;
  const subtaskDone = task.subtasks.filter((s) => s.completed).length;
  const time = editing || subtaskTotal > 0 ? null : formatTime(task.dueAt);
  const spanBadge = editing || subtaskTotal > 0 ? null : widgetSpanBadge(task);
  const checkedVisual = completed || completing;

  const className = [
    "widget-item",
    completed ? "is-done" : "",
    completing ? "is-completing" : "",
    task.priority === 2 ? "is-high" : "",
    busy ? "is-busy" : "",
    editing ? "is-editing" : "",
  ]
    .filter(Boolean)
    .join(" ");

  function clearDeleteTimer() {
    if (deleteTimer.current !== null) {
      window.clearTimeout(deleteTimer.current);
      deleteTimer.current = null;
    }
  }

  function resetDeleteConfirm() {
    clearDeleteTimer();
    setConfirmingDelete(false);
  }

  useEffect(
    () => () => {
      if (completionTimer.current !== null) {
        window.clearTimeout(completionTimer.current);
      }
      if (deleteTimer.current !== null) {
        window.clearTimeout(deleteTimer.current);
      }
    },
    [],
  );

  function handleToggleClick() {
    if (completionTimer.current !== null) {
      window.clearTimeout(completionTimer.current);
      completionTimer.current = null;
    }
    if (!completed) {
      setCompleting(true);
      completionTimer.current = window.setTimeout(() => {
        completionTimer.current = null;
        setCompleting(false);
      }, 240);
    } else {
      setCompleting(false);
    }
    onToggle();
  }

  function handleDismissClick(event: React.MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    if (busy || editing) return;
    if (confirmingDelete) {
      resetDeleteConfirm();
      onDelete();
      return;
    }
    clearDeleteTimer();
    setConfirmingDelete(true);
    deleteTimer.current = window.setTimeout(() => {
      deleteTimer.current = null;
      setConfirmingDelete(false);
    }, DELETE_CONFIRM_MS);
  }

  useEffect(() => {
    if (!editing) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
    input.style.height = `${input.scrollHeight}px`;
  }, [editing]);

  useEffect(() => {
    if (!editing) return;
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [editing, draft]);

  function enterEdit() {
    cancelledRef.current = false;
    resetDeleteConfirm();
    setDraft(task.title);
    setEditing(true);
  }

  function commit() {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    setEditing(false);
    const next = draft.trim();
    if (!next || next === task.title) return;
    onRename(next);
  }

  return (
    <article
      className={className}
      data-task-id={task.id}
      data-tauri-drag-region="false"
      onDoubleClick={(event) => {
        if (!editable || busy || confirmingDelete) return;
        event.preventDefault();
        enterEdit();
      }}
      onContextMenu={(event) => {
        if (editing) return;
        event.preventDefault();
        onContextMenu(event);
      }}
    >
      <button
        type="button"
        className={`widget-item-checkbox ${checkedVisual ? "checked" : ""}`.trim()}
        aria-label={completed ? "取消完成" : "完成任务"}
        aria-pressed={completed}
        disabled={busy}
        onClick={(event) => {
          event.stopPropagation();
          handleToggleClick();
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {checkedVisual && <Check aria-hidden="true" />}
      </button>
      {editing ? (
        <textarea
          ref={inputRef}
          className="widget-item-edit-input"
          value={draft}
          rows={1}
          spellCheck={false}
          aria-label="编辑事项标题"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            } else if (event.key === "Escape") {
              event.preventDefault();
              cancelledRef.current = true;
              setEditing(false);
            }
          }}
        />
      ) : (
        <>
          <span className="widget-item-title" title={task.title}>
            {task.title}
          </span>
          <div className="widget-item-trailing">
            {subtaskTotal > 0 && (
              <button
                type="button"
                className="widget-subtask-badge"
                aria-label={`子任务 ${subtaskDone}/${subtaskTotal}，在主窗详情查看`}
                title={`子任务 ${subtaskDone}/${subtaskTotal}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenDetail();
                }}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                <span className="widget-subtask-count">
                  {subtaskDone}/{subtaskTotal}
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
            )}
            {spanBadge && <span className="widget-item-until">{spanBadge}</span>}
            {time && <span className="widget-item-time">{time}</span>}
            <button
              type="button"
              className={`widget-item-dismiss ${confirmingDelete ? "is-confirming" : ""}`.trim()}
              aria-label={confirmingDelete ? "确认移入回收站" : "移入回收站"}
              title={confirmingDelete ? "再次点击移入回收站" : "移入回收站"}
              disabled={busy}
              onClick={handleDismissClick}
              onDoubleClick={(event) => event.stopPropagation()}
              onBlur={resetDeleteConfirm}
              onKeyDown={(event) => {
                if (event.key === "Escape" && confirmingDelete) {
                  event.preventDefault();
                  event.stopPropagation();
                  resetDeleteConfirm();
                }
              }}
            >
              {confirmingDelete ? (
                <Check aria-hidden="true" />
              ) : (
                <X aria-hidden="true" />
              )}
            </button>
          </div>
        </>
      )}
    </article>
  );
}
