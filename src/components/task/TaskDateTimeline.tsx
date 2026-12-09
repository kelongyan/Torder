import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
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

const TREE_LINES_STORAGE_KEY = "torder-task-tree-lines";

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
  renderRow,
}: {
  items: AnimatedTask[];
  completedItems: AnimatedTask[];
  renderRow: (
    item: AnimatedTask,
    index: number,
    date: TaskTimelineDate | null,
  ) => ReactNode;
}) {
  const [showTaskTreeLines, setShowTaskTreeLines] = useState(() => {
    try {
      return localStorage.getItem(TREE_LINES_STORAGE_KEY) !== "0";
    } catch {
      return true;
    }
  });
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

  function handleTreeLinesChange(visible: boolean) {
    setShowTaskTreeLines(visible);
    try {
      localStorage.setItem(TREE_LINES_STORAGE_KEY, visible ? "1" : "0");
    } catch {
      // 本地存储不可用时，开关仍可在当前视图使用。
    }
  }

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
        (left, right) =>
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
      data-tree-lines={showTaskTreeLines ? "on" : "off"}
    >
      <div className="task-tree-status">
        <h2>
          {total} 项任务
          {activeCount > 0 && (
            <span className="task-tree-count">进行中 {activeCount}</span>
          )}
        </h2>
        <div className="task-tree-controls">
          <label className="task-tree-flow">
            <input
              type="checkbox"
              role="switch"
              checked={showTaskTreeLines}
              onChange={(event) =>
                handleTreeLinesChange(event.currentTarget.checked)
              }
            />
            流光
          </label>
          {total > 0 && <SectionProgress done={done} total={total} />}
        </div>
      </div>
      <ol className="task-tree-branches" aria-label="按日期分组的任务">
        {branches.map(({ key, label, headingDate, rows }, branchIndex) => (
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
              onToggle={(event) => setBranchOpen(key, event.currentTarget.open)}
            >
              <summary className="task-tree-branch-heading">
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
                <span className="task-tree-count">
                  {rows.filter(({ item }) => !item.leaving).length}
                </span>
                <ChevronRight
                  className="task-tree-chevron"
                  aria-hidden="true"
                />
              </summary>
              <ol className="task-timeline-rows" aria-label={`${label}的任务`}>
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
                    <span className="task-tree-leaf-node" aria-hidden="true" />
                    {renderRow(item, index, date)}
                  </li>
                ))}
              </ol>
            </details>
          </li>
        ))}
      </ol>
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
