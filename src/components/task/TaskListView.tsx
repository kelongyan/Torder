import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, Pencil, Trash2 } from "lucide-react";
import type { Task, TaskList, TaskScope } from "../../types/database";
import {
  useAnimatedTasks,
  type AnimatedTask,
} from "../../hooks/useAnimatedTasks";
import { isMobile } from "../../utils/platform";
import { applyManualOrder } from "../../utils/manualOrder";
import { predictCompletedTask } from "../../utils/taskPrediction";
import { EmptyState } from "../common/EmptyState";
import { HoverFrame } from "../common/HoverFrame";
import { TaskDateTimeline } from "./TaskDateTimeline";
import { TaskRow, type TaskTimelineDate } from "./TaskRow";
import { TaskTodayAgenda } from "./TaskTodayAgenda";

const COMPLETION_FALLBACK_MS = 520;

export function TaskListView({
  tasks,
  completedToday = [],
  lists,
  loading,
  selectedTaskId,
  batchMode,
  batchSelectedIds,
  searchQuery,
  scope,
  trashRetentionDays,
  trashFiltered,
  attachmentCounts = {},
  moveCompletedImmediately = true,
  treeLines = false,
  manualSort = false,
  manualOrder = [],
  onOpenCreateDialog,
  onOpen,
  onToggle,
  onDelete,
  onRestore,
  onPermanentDelete,
  onUnarchive,
  onToggleBatchSelected,
  onBatchRestore,
  onBatchPermanentDelete,
  onExitBatch,
  onBatchEdit,
  onEmptyTrash,
  onExitTrash,
  onReorderTasks,
  onMoveTaskToDate,
}: {
  tasks: Task[];
  /** D4 今日已完成段：completedAt 在今天的已完成任务（App 层从 allTasks 筛出）。 */
  completedToday?: Task[];
  lists: TaskList[];
  loading: boolean;
  selectedTaskId: string | null;
  batchMode: boolean;
  batchSelectedIds: string[];
  searchQuery: string;
  scope: TaskScope;
  /** T-14 回收站保留策略提示；null 表示未开启自动清理。 */
  trashRetentionDays?: number | null;
  trashFiltered: boolean;
  /** T-15：`task_id -> 附件数` 映射（App 层透传 store.attachmentCounts）。 */
  attachmentCounts?: Record<string, number>;
  /** T-10 甲组：关闭时刚打勾的事项暂留原位，不立刻跳到「已完成」段。 */
  moveCompletedImmediately?: boolean;
  /** 时间轴树线与流光动画（设置键 `taskTreeLines`，默认关闭）。 */
  treeLines?: boolean;
  /** B-02：手动排序模式（设备本地视图偏好，不改查询语义）。 */
  manualSort?: boolean;
  /** B-02：当前视图保存的手动顺序（任务 id）。 */
  manualOrder?: string[];
  /** T-12：空工作区引导的主动作（打开新建事项弹窗）。 */
  onOpenCreateDialog?: () => void;
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
  onDelete: (task: Task) => void;
  onRestore: (task: Task) => void;
  onPermanentDelete: (task: Task) => void;
  /** B-01：归档视图行内「恢复归档」。 */
  onUnarchive?: (task: Task) => void;
  onToggleBatchSelected: (id: string) => void;
  onBatchRestore: () => void;
  onBatchPermanentDelete: () => void;
  onExitBatch: () => void;
  /** A-01：非回收站视图打开批量编辑弹窗。 */
  onBatchEdit?: () => void;
  onEmptyTrash: () => void;
  onExitTrash: () => void;
  onReorderTasks?: (activeId: string, overId: string) => void;
  onMoveTaskToDate?: (taskId: string, dateKey: string) => void;
}) {
  const deletedView = scope.kind === "view" && scope.view === "deleted";
  const selectingTrash = deletedView && batchMode;
  /** A-01：普通视图的批量选择（批量编辑）。 */
  const selectingEditable = !deletedView && batchMode;
  const selecting = selectingTrash || selectingEditable;
  const todayView = scope.kind === "view" && scope.view === "today";
  const sharedHover = todayView && !isMobile();
  const [completionFeedback, setCompletionFeedback] = useState(
    () => new Map<string, { task: Task; index: number }>(),
  );
  const completionTimers = useRef(new Map<string, number>());
  useEffect(() => {
    const timers = completionTimers.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const orderedTasks = useMemo(
    () => (manualSort ? applyManualOrder(tasks, manualOrder) : tasks),
    [manualOrder, manualSort, tasks],
  );
  const animatedTasks = useAnimatedTasks(orderedTasks);
  const displayRows = useMemo(() => {
    if (completionFeedback.size === 0) return animatedTasks;
    const rows = animatedTasks.filter(
      ({ task, leaving }) => !leaving || !completionFeedback.has(task.id),
    );
    const visibleIds = new Set(rows.map(({ task }) => task.id));
    const finishing = [...completionFeedback.values()]
      .filter(({ task }) => !visibleIds.has(task.id))
      .sort((a, b) => a.index - b.index);
    // 只在动效期间保留被筛选掉的事项，数据库的完成状态立即更新。
    for (const { task, index } of finishing) {
      rows.splice(index, 0, { task, leaving: false });
    }
    return rows;
  }, [animatedTasks, completionFeedback]);
  /**
   * T-10 甲组「完成后立刻归入已完成」关闭时的留位行为：记住本次浏览中刚打勾的
   * 任务，让它们继续留在「进行中」段的原位，切视图（contentKey 换 key 重挂载）
   * 或重载后才归位。
   * 生效范围是保留已完成行的视图（全部 / 单个清单 / 已完成）。今天等视图的口径
   * 本身剔除已完成（taskQuery.matchesSystemView），关掉「显示已完成」时派生结果
   * 也已剔除该行——两种情况下隐藏都是视图过滤的语义，优先级高于本开关，故用
   * present 兜一层：不在派生结果里的 id 不留位，避免行整个消失。
   */
  const [pinnedDoneIds, setPinnedDoneIds] = useState<string[]>([]);
  const pinnedDone = useMemo(() => {
    if (moveCompletedImmediately || pinnedDoneIds.length === 0)
      return new Set<string>();
    const present = new Set(displayRows.map((item) => item.task.id));
    return new Set(pinnedDoneIds.filter((id) => present.has(id)));
  }, [displayRows, moveCompletedImmediately, pinnedDoneIds]);

  function finishCompletionFeedback(id: string) {
    const timer = completionTimers.current.get(id);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    completionTimers.current.delete(id);
    setCompletionFeedback((current) => {
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  }

  function handleToggle(task: Task) {
    if (!moveCompletedImmediately) {
      setPinnedDoneIds((ids) =>
        task.status === "done"
          ? // 撤销完成：解除留位，下次打勾重新记
            ids.filter((id) => id !== task.id)
          : ids.includes(task.id)
            ? ids
            : [...ids, task.id],
      );
    }
    if (task.status === "done") {
      finishCompletionFeedback(task.id);
    } else if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const index = displayRows.findIndex(
        ({ task: rowTask }) => rowTask.id === task.id,
      );
      if (index !== -1) {
        const timers = completionTimers.current;
        window.clearTimeout(timers.get(task.id));
        timers.set(
          task.id,
          window.setTimeout(
            () => finishCompletionFeedback(task.id),
            COMPLETION_FALLBACK_MS,
          ),
        );
        const completedTask = predictCompletedTask(task, true);
        setCompletionFeedback((current) =>
          new Map(current).set(task.id, { task: completedTask, index }),
        );
      }
    }
    onToggle(task);
  }

  const activeTasks = displayRows.filter(
    (item) =>
      item.task.status !== "done" ||
      pinnedDone.has(item.task.id) ||
      completionFeedback.has(item.task.id),
  );
  const completedTasks = displayRows.filter(
    (item) =>
      item.task.status === "done" &&
      !pinnedDone.has(item.task.id) &&
      !completionFeedback.has(item.task.id),
  );
  /**
   * T-14 回收站分组：按 deletedAt 落到「今天删除 / 本周删除 / 更早」三桶。
   * 只在回收站视图用；deletedAt 缺失或不可解析时归入「更早」，保证任务不会因
   * 脏数据从列表里消失。
   */
  const trashGroups = useMemo(() => {
    if (!deletedView) return [];
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(startOfToday);
    // 周一为一周起点（getDay() 周日为 0）
    startOfWeek.setDate(
      startOfToday.getDate() - ((startOfToday.getDay() + 6) % 7),
    );

    const buckets: Record<string, typeof animatedTasks> = {
      today: [],
      week: [],
      earlier: [],
    };
    for (const item of animatedTasks) {
      const raw = item.task.deletedAt;
      const time = raw ? new Date(raw).getTime() : Number.NaN;
      if (Number.isNaN(time)) buckets.earlier.push(item);
      else if (time >= startOfToday.getTime()) buckets.today.push(item);
      else if (time >= startOfWeek.getTime()) buckets.week.push(item);
      else buckets.earlier.push(item);
    }
    return [
      { key: "today", label: "今天删除", items: buckets.today },
      { key: "week", label: "本周删除", items: buckets.week },
      { key: "earlier", label: "更早删除", items: buckets.earlier },
    ].filter((group) => group.items.length > 0);
  }, [animatedTasks, deletedView]);
  function renderRow(
    { task, leaving }: AnimatedTask,
    index: number,
    timelineDate?: TaskTimelineDate | null,
    dragHandle?: ReactNode,
  ) {
    return (
      <TaskRow
        key={task.id}
        task={task}
        lists={lists}
        selected={task.id === selectedTaskId}
        batchSelected={selecting && batchSelectedIds.includes(task.id)}
        leaving={leaving}
        motionIndex={index}
        searchQuery={searchQuery}
        deleted={deletedView}
        timelineDate={timelineDate}
        onCompletionFeedbackEnd={
          task.status === "done" && completionFeedback.has(task.id)
            ? () => finishCompletionFeedback(task.id)
            : undefined
        }
        attachmentCount={attachmentCounts[task.id] ?? 0}
        onOpen={onOpen}
        onToggle={deletedView ? onToggle : handleToggle}
        onDelete={onDelete}
        onRestore={onRestore}
        onPermanentDelete={onPermanentDelete}
        onUnarchive={onUnarchive}
        dragHandle={dragHandle}
        onToggleBatchSelected={selecting ? onToggleBatchSelected : undefined}
      />
    );
  }

  if (loading && tasks.length === 0 && completionFeedback.size === 0) {
    return (
      <div className="list-container">
        <div className="skeleton-list" aria-label="任务加载中">
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  }

  if (tasks.length === 0 && deletedView) {
    const filtered = trashFiltered || Boolean(searchQuery.trim());

    return (
      <section className="trash-empty" aria-labelledby="trash-empty-title">
        <span className="trash-empty-icon" aria-hidden="true">
          <Trash2 />
        </span>
        <div className="trash-empty-copy">
          <h2 id="trash-empty-title">
            {filtered ? "没有匹配的事项" : "回收站为空"}
          </h2>
          {filtered && <p>可以清除侧栏标签再试。</p>}
        </div>
        <button type="button" className="btn-secondary" onClick={onExitTrash}>
          <ArrowLeft aria-hidden="true" className="icon-sm" />
          返回全部任务
        </button>
      </section>
    );
  }

  if (tasks.length === 0 && completionFeedback.size === 0) {
    return (
      <div className="list-container">
        <EmptyState
          scope={scope}
          searchQuery={searchQuery}
          onPrimary={onOpenCreateDialog}
        />
      </div>
    );
  }

  return (
    <div
      className={`list-container${deletedView ? " trash-list" : ""}${selecting ? " batching" : ""}${sharedHover ? " hover-frame-host" : ""}`}
    >
      {selectingEditable && (
        <div className="batch-bar">
          <span>已选 {batchSelectedIds.length} 项</span>
          <button
            type="button"
            onClick={onBatchEdit}
            disabled={batchSelectedIds.length === 0 || !onBatchEdit}
          >
            <Pencil aria-hidden="true" className="icon-sm" />
            批量编辑
          </button>
          <button type="button" onClick={onExitBatch}>
            退出
          </button>
        </div>
      )}
      {deletedView ? (
        <>
          {selectingTrash && (
            <div className="batch-bar">
              <span>已选 {batchSelectedIds.length} 项</span>
              <button
                type="button"
                onClick={onBatchRestore}
                disabled={batchSelectedIds.length === 0}
              >
                <Check aria-hidden="true" className="icon-sm" />
                恢复
              </button>
              <button
                type="button"
                onClick={onBatchPermanentDelete}
                disabled={batchSelectedIds.length === 0}
              >
                <Trash2 aria-hidden="true" className="icon-sm" />
                永久删除
              </button>
              <button type="button" onClick={onExitBatch}>
                退出
              </button>
            </div>
          )}
          <div className="trash-toolbar">
            <div className="trash-summary">
              <strong>
                {trashFiltered ? "符合筛选" : "已删除"} {tasks.length} 项
              </strong>
              <span>
                {trashRetentionDays == null
                  ? "未开启自动清理"
                  : `保留 ${trashRetentionDays} 天`}
              </span>
            </div>
            <button type="button" className="btn-danger" onClick={onEmptyTrash}>
              <Trash2 aria-hidden="true" className="icon-sm" />
              清空回收站
            </button>
          </div>
          {/* F1 · T-14：按删除时间分组（今天 / 本周 / 更早），组内保持原顺序 */}
          {trashGroups.map((group) => (
            <section key={group.key} className="trash-group">
              <h2 className="trash-group-title">
                {group.label} <span>{group.items.length}</span>
              </h2>
              {group.items.map((item, index) => renderRow(item, index))}
            </section>
          ))}
        </>
      ) : todayView ? (
        <TaskTodayAgenda
          items={animatedTasks}
          completedItems={completedToday}
          lists={lists}
          selectedTaskId={selectedTaskId}
          searchQuery={searchQuery}
          batchSelectedIds={selecting ? batchSelectedIds : undefined}
          onToggleBatchSelected={selecting ? onToggleBatchSelected : undefined}
          onOpen={onOpen}
          onToggle={onToggle}
          onDelete={onDelete}
        />
      ) : (
        <TaskDateTimeline
          items={activeTasks}
          completedItems={completedTasks}
          treeLines={treeLines}
          manualSort={manualSort}
          onReorderTask={onReorderTasks}
          onMoveTaskToDate={onMoveTaskToDate}
          renderRow={renderRow}
        />
      )}
      {sharedHover && (
        <HoverFrame targetSelector=".task-item:not(.deleted, .is-leaving)" />
      )}
    </div>
  );
}
