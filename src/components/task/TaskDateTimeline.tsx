import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { ChevronRight, GripVertical } from "lucide-react";
import type { AnimatedTask } from "../../hooks/useAnimatedTasks";
import { shiftDateKey } from "../../services/taskQuery";
import type { Task } from "../../types/database";
import {
  formatTimeOfDay,
  parseDateKey,
  toDateKey,
  toLocalDateKey,
} from "../../utils/taskDates";
import { SectionProgress } from "../common/SectionHeader";
import type { TaskTimelineDate } from "./TaskRow";

const timelineGroups = [
  { key: "overdue", label: "已逾期" },
  { key: "past-plans", label: "过往计划" },
  { key: "today", label: "今天" },
  { key: "tomorrow", label: "明天" },
  { key: "upcoming", label: "之后" },
  { key: "undated", label: "无日期" },
] as const;

type TimelineGroup = (typeof timelineGroups)[number]["key"];
type BranchKey = TimelineGroup | "completed";
type TimelineItem = {
  item: AnimatedTask;
  dateKey: string;
  dueTime: number;
  date: TaskTimelineDate | null;
};

export function TaskDateTimeline({
  items,
  completedItems,
  treeLines,
  manualSort = false,
  onReorderTask,
  onMoveTaskToDate,
  renderRow,
}: {
  items: AnimatedTask[];
  completedItems: AnimatedTask[];
  /** 树线与流光动画（设置键 `taskTreeLines`，默认关闭）。 */
  treeLines: boolean;
  /** B-02：手动排序模式（同组内按保存顺序排列，并启用拖拽）。 */
  manualSort?: boolean;
  onReorderTask?: (activeId: string, overId: string) => void;
  /** B-02：拖到「今天/明天」组 = 计划日期设为该日（有截止时间则同步改期）。 */
  onMoveTaskToDate?: (taskId: string, dateKey: string) => void;
  renderRow: (
    item: AnimatedTask,
    index: number,
    date: TaskTimelineDate | null,
    dragHandle?: ReactNode,
  ) => ReactNode;
}) {
  const [todayKey, setTodayKey] = useState(() => toDateKey(new Date()));
  const [collapsed, setCollapsed] = useState(() => new Set<BranchKey>());
  useEffect(() => {
    function updateToday() {
      setTodayKey(toDateKey(new Date()));
    }

    const timer = window.setInterval(updateToday, 30_000);
    window.addEventListener("focus", updateToday);
    document.addEventListener("visibilitychange", updateToday);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", updateToday);
      document.removeEventListener("visibilitychange", updateToday);
    };
  }, []);

  function setBranchOpen(key: BranchKey, open: boolean) {
    setCollapsed((current) => {
      if (current.has(key) === !open) return current;
      const next = new Set(current);
      if (open) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const tomorrowKey = shiftDateKey(todayKey, 1);
  const manualRank = new Map(
    items.map(({ task }, index) => [task.id, index] as const),
  );
  const sensors = useSensors(
    // 与看板/侧栏一致：指针 5px 起手阈值，低于它仍算点击。
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 8 },
    }),
    useSensor(KeyboardSensor),
  );

  function handleDragEnd(event: DragEndEvent) {
    if (!manualSort) return;
    const active = event.active.data.current as TimelineDragData | undefined;
    const over = event.over?.data.current as TimelineDragData | undefined;
    if (!active || active.kind !== "task" || !over) return;
    if (over.kind === "date") {
      if (over.dateKey) onMoveTaskToDate?.(active.taskId, over.dateKey);
      return;
    }
    if (active.taskId === over.taskId) return;
    if (over.groupKey === active.groupKey) {
      onReorderTask?.(active.taskId, over.taskId);
      return;
    }
    // 跨组落到「今天/明天」的行上：等价于拖到该日期组。
    if (
      over.dateKey &&
      (over.groupKey === "today" || over.groupKey === "tomorrow")
    ) {
      onMoveTaskToDate?.(active.taskId, over.dateKey);
    }
  }

  const groups: Record<TimelineGroup, TimelineItem[]> = {
    overdue: [],
    "past-plans": [],
    today: [],
    tomorrow: [],
    upcoming: [],
    undated: [],
  };

  for (const item of items) {
    const dueKey = toLocalDateKey(item.task.dueAt);
    // 到期日逾期时优先展示到期日。留位的已完成任务仍在原日期组内。
    const overdue = dueKey !== null && dueKey < todayKey;
    const dateKey = overdue ? dueKey : (planDateKey(item.task) ?? dueKey);
    const group = !dateKey
      ? "undated"
      : overdue
        ? "overdue"
        : dateKey < todayKey
          ? "past-plans"
          : dateKey === todayKey
            ? "today"
            : dateKey === tomorrowKey
              ? "tomorrow"
              : "upcoming";
    groups[group].push(
      timelineItem(
        item,
        dateKey,
        dueKey,
        todayKey,
        group !== "today" && group !== "tomorrow",
      ),
    );
  }

  const branches = [
    ...timelineGroups.map(({ key, label }) => ({
      key,
      label,
      headingDate:
        key === "today" ? todayKey : key === "tomorrow" ? tomorrowKey : null,
      rows: groups[key].sort(
        manualSort
          ? (left, right) =>
              (manualRank.get(left.item.task.id) ?? Number.MAX_SAFE_INTEGER) -
              (manualRank.get(right.item.task.id) ?? Number.MAX_SAFE_INTEGER)
          : (left, right) =>
              left.dateKey.localeCompare(right.dateKey) ||
              left.dueTime - right.dueTime,
      ),
    })),
    {
      key: "completed" as const,
      label: "已完成",
      headingDate: null,
      rows: completedItems.map((item) => {
        const dueKey = toLocalDateKey(item.task.dueAt);
        return timelineItem(
          item,
          dueKey ?? planDateKey(item.task),
          dueKey,
          todayKey,
          true,
        );
      }),
    },
  ].filter(({ rows }) => rows.length > 0);
  const activeCount = items.filter(({ leaving }) => !leaving).length;
  const done = completedItems.filter(({ leaving }) => !leaving).length;
  const total = activeCount + done;

  return (
    <div
      className="task-date-timeline"
      data-tree-lines={treeLines ? "on" : "off"}
    >
      <div className="task-tree-status">
        <h2>
          {total} 项任务
          {activeCount > 0 && (
            <span className="task-tree-count">进行中 {activeCount}</span>
          )}
        </h2>
        {total > 0 && (
          <div className="task-tree-controls">
            <SectionProgress done={done} total={total} />
          </div>
        )}
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <ol className="task-tree-branches" aria-label="按日期分组的任务">
          {branches.map(({ key, label, headingDate, rows }, branchIndex) => {
            const droppableDate =
              key === "today"
                ? todayKey
                : key === "tomorrow"
                  ? tomorrowKey
                  : null;
            const liveCount = rows.filter(({ item }) => !item.leaving).length;
            const summaryContent = (
              <>
                <span
                  className="task-tree-wire task-tree-elbow task-tree-branch-arm"
                  aria-hidden="true"
                />
                <span className="task-tree-branch-node" aria-hidden="true" />
                <span className="task-tree-branch-name">{label}</span>
                {headingDate && (
                  <time dateTime={headingDate}>
                    {formatTimelineDay(headingDate, todayKey)}
                  </time>
                )}
                <span className="task-tree-count">{liveCount}</span>
                <ChevronRight
                  className="task-tree-chevron"
                  aria-hidden="true"
                />
              </>
            );
            return (
              <li
                className="task-timeline-group"
                key={key}
                data-range={key}
                style={
                  {
                    "--tree-branch-delay": `${branchIndex * 1.12 - 1.18}s`,
                  } as CSSProperties
                }
              >
                <span
                  className="task-tree-wire task-tree-vertical task-tree-trunk"
                  aria-hidden="true"
                />
                <details
                  open={!collapsed.has(key)}
                  onToggle={(event) =>
                    setBranchOpen(key, event.currentTarget.open)
                  }
                >
                  {manualSort ? (
                    <TimelineBranchSummary
                      groupKey={key}
                      dateKey={droppableDate}
                      disabled={!droppableDate}
                    >
                      {summaryContent}
                    </TimelineBranchSummary>
                  ) : (
                    <summary className="task-tree-branch-heading">
                      {summaryContent}
                    </summary>
                  )}
                  <ol
                    className="task-timeline-rows"
                    aria-label={`${label}的任务`}
                  >
                    {rows.map(({ item, date }, index) => (
                      <li
                        className="task-tree-leaf"
                        key={item.task.id}
                        style={
                          {
                            "--tree-leaf-delay": `${Math.min(index, 8) * 0.14}s`,
                          } as CSSProperties
                        }
                      >
                        <span
                          className="task-tree-wire task-tree-vertical task-tree-leaf-stem"
                          aria-hidden="true"
                        />
                        <span
                          className="task-tree-wire task-tree-elbow task-tree-leaf-arm"
                          aria-hidden="true"
                        />
                        <span
                          className="task-tree-leaf-node"
                          aria-hidden="true"
                        />
                        {manualSort && key !== "completed" ? (
                          <TimelineDraggableRow
                            taskId={item.task.id}
                            groupKey={key}
                            dateKey={droppableDate}
                          >
                            {(dragHandle) =>
                              renderRow(item, index, date, dragHandle)
                            }
                          </TimelineDraggableRow>
                        ) : (
                          renderRow(item, index, date)
                        )}
                      </li>
                    ))}
                  </ol>
                </details>
              </li>
            );
          })}
        </ol>
      </DndContext>
    </div>
  );
}

function planDateKey({ scheduledDate }: Task): string | null {
  const date = scheduledDate && parseDateKey(scheduledDate);
  return date && toDateKey(date) === scheduledDate ? scheduledDate : null;
}

function timelineItem(
  item: AnimatedTask,
  dateKey: string | null,
  dueKey: string | null,
  todayKey: string,
  showDay: boolean,
): TimelineItem {
  if (!dateKey) return { item, dateKey: "", dueTime: 0, date: null };

  const { dueAt } = item.task;
  const dayLabel = formatTimelineDay(dateKey, todayKey);
  if (dueAt && dateKey === dueKey) {
    const due = new Date(dueAt);
    const time = formatTimeOfDay(due);
    return {
      item,
      dateKey,
      dueTime: due.getTime(),
      date: {
        kind: "due",
        dateTime: dueAt,
        label: showDay ? `${dayLabel} ${time}` : time,
      },
    };
  }

  return {
    item,
    dateKey,
    dueTime: Number.MAX_SAFE_INTEGER,
    date: {
      kind: "plan",
      dateTime: dateKey,
      label: showDay ? `计划 ${dayLabel}` : "计划",
    },
  };
}

function formatTimelineDay(dateKey: string, todayKey: string): string {
  const date =
    dateKey.slice(0, 4) === todayKey.slice(0, 4) ? dateKey.slice(5) : dateKey;
  return date.replace(/-/g, "/");
}

type TimelineDragData =
  | {
      kind: "task";
      taskId: string;
      groupKey: string;
      dateKey: string | null;
    }
  | { kind: "date"; groupKey: string; dateKey: string | null };

/**
 * B-02：日期组标题的落点。只有「今天/明天」这类有具体日期的组可接收拖放，
 * 其余组 disabled——拖到「之后/无日期」没有可写入的日期语义。
 */
function TimelineBranchSummary({
  groupKey,
  dateKey,
  disabled,
  children,
}: {
  groupKey: string;
  dateKey: string | null;
  disabled: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `timeline-group:${groupKey}`,
    disabled,
    data: { kind: "date", groupKey, dateKey } satisfies TimelineDragData,
  });
  return (
    <summary
      ref={setNodeRef}
      className={`task-tree-branch-heading${isOver && !disabled ? " is-drop-target" : ""}`}
    >
      {children}
    </summary>
  );
}

/**
 * B-02：手动排序的行包装（只用 @dnd-kit/core）。拖拽把手走 listeners，
 * 指针按住把手拖、键盘聚焦把手后空格拿起/方向键移动/空格放下；行本身
 * 同时是 droppable，拖拽中由 transform 跟随指针。
 */
function TimelineDraggableRow({
  taskId,
  groupKey,
  dateKey,
  children,
}: {
  taskId: string;
  groupKey: string;
  dateKey: string | null;
  children: (dragHandle: ReactNode) => ReactNode;
}) {
  const dragData = { kind: "task", taskId, groupKey, dateKey } satisfies TimelineDragData;
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    isDragging,
    transform,
  } = useDraggable({ id: `timeline-task:${taskId}`, data: dragData });
  const { setNodeRef: setDropNodeRef, isOver } = useDroppable({
    id: `timeline-task:${taskId}`,
    data: dragData,
  });
  const setRefs = (node: HTMLElement | null) => {
    setNodeRef(node);
    setDropNodeRef(node);
  };
  const handle = (
    <button
      ref={setActivatorNodeRef}
      type="button"
      className="sidebar-action-btn task-drag-handle"
      title="拖动排序（键盘：空格拿起，方向键移动，空格放下）"
      aria-label="拖动排序"
      {...attributes}
      {...listeners}
    >
      <GripVertical className="icon-xs" aria-hidden="true" />
    </button>
  );
  const style = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
      }
    : undefined;
  return (
    <div
      ref={setRefs}
      style={style}
      className={`task-drag-row${isDragging ? " is-dragging" : ""}${isOver && isDragging ? " is-over" : ""}`}
    >
      {children(handle)}
    </div>
  );
}
