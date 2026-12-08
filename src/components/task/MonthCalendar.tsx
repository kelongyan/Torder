import { useId, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { CalendarEvent, Task, TaskList } from "../../types/database";
import { calendarEventTypeCopy } from "../../constants/calendarEventConfig";
import {
  WEEKDAY_LABELS,
  buildEventsByDate,
  buildTasksByDate,
  buildUnscheduledTasks,
  toDateKey,
} from "../../utils/calendarGrid";
import { CalendarLegend } from "./CalendarLegend";
import {
  CalendarDateDropZone,
  CalendarTaskDndProvider,
  DraggableCalendarTask,
} from "./CalendarTaskDnd";

const DAY_PREVIEW_LIMIT = 3;

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function MonthCalendar({
  tasks,
  lists,
  events,
  showCompleted,
  onOpenTask,
  onCreateTask,
  onCreateEvent,
  onEditEvent,
  onMoveTaskDate,
}: {
  tasks: Task[];
  lists: TaskList[];
  events: CalendarEvent[];
  showCompleted: boolean;
  onOpenTask: (task: Task) => void;
  onCreateTask: (date: string) => void;
  onCreateEvent: (date: string) => void;
  onEditEvent: (event: CalendarEvent) => void;
  onMoveTaskDate: (taskId: string, date: string) => Promise<void>;
}) {
  const today = new Date();
  const todayKey = toDateKey(today);
  const [{ cursor, selectedDate }, setCalendar] = useState(() => ({
    cursor: startOfMonth(today),
    selectedDate: today,
  }));
  const monthTitleId = useId();
  const dayHeadingRef = useRef<HTMLHeadingElement>(null);
  const tasksByDate = useMemo(
    () => buildTasksByDate(tasks, showCompleted),
    [showCompleted, tasks],
  );
  const unscheduledTasks = useMemo(
    () => buildUnscheduledTasks(tasks, showCompleted),
    [showCompleted, tasks],
  );

  const eventsByDate = useMemo(() => buildEventsByDate(events), [events]);

  const weeks = useMemo(() => {
    const firstDay = 1 - ((cursor.getDay() + 6) % 7); // 周一开头
    return Array.from({ length: 6 }, (_, week) =>
      WEEKDAY_LABELS.map(
        (_, day) =>
          new Date(
            cursor.getFullYear(),
            cursor.getMonth(),
            firstDay + week * WEEKDAY_LABELS.length + day,
          ),
      ),
    );
  }, [cursor]);

  const selectedKey = toDateKey(selectedDate);
  const selectedTasks = tasksByDate.get(selectedKey) ?? [];
  const selectedEvents = eventsByDate.get(selectedKey) ?? [];
  const selectedCount = selectedTasks.length + selectedEvents.length;
  const selectedWeekday = WEEKDAY_LABELS[(selectedDate.getDay() + 6) % 7];

  const moveMonth = (delta: number) => {
    setCalendar(({ cursor }) => {
      const next = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
      return { cursor: next, selectedDate: next };
    });
  };

  const selectDate = (date: Date) => {
    setCalendar((current) => ({ ...current, selectedDate: date }));
  };

  const renderDay = (date: Date) => {
    const key = toDateKey(date);
    const inMonth = date.getMonth() === cursor.getMonth();
    const isSelected = key === selectedKey;
    const isToday = key === todayKey;
    const dayTasks = tasksByDate.get(key) ?? [];
    const dayEvents = eventsByDate.get(key) ?? [];
    // 同一天有两类事项时，留一行可拖动的任务预览。
    const eventLimit = dayTasks.length
      ? DAY_PREVIEW_LIMIT - 1
      : DAY_PREVIEW_LIMIT;
    const visibleEvents = dayEvents.slice(0, eventLimit);
    const visibleTasks = dayTasks.slice(
      0,
      DAY_PREVIEW_LIMIT - visibleEvents.length,
    );
    const overflowCount =
      dayEvents.length + dayTasks.length - DAY_PREVIEW_LIMIT;

    return (
      <CalendarDateDropZone
        key={key}
        dateKey={key}
        className={`month-cell ${inMonth ? "" : "is-outside"} ${isToday ? "is-today" : ""} ${isSelected ? "is-sel" : ""}`}
        role="cell"
        onClick={() => selectDate(date)}
      >
        <div className="month-cell-top">
          <button
            type="button"
            className="month-cell-date"
            aria-pressed={isSelected}
            aria-current={isToday ? "date" : undefined}
            aria-label={`${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`}
            title={key}
          >
            <time dateTime={key}>{date.getDate()}</time>
          </button>
          <button
            type="button"
            className="month-cell-add"
            onClick={(event) => {
              event.stopPropagation();
              onCreateTask(key);
            }}
            tabIndex={isSelected ? 0 : -1}
            aria-label={`${key} 新建任务`}
            title="新建任务"
          >
            <Plus aria-hidden="true" />
          </button>
        </div>
        <div className="month-cell-body">
          {visibleEvents.map((event) => (
            <button
              key={event.id}
              type="button"
              className={`month-event month-event-${event.eventType}`}
              onClick={(click) => {
                click.stopPropagation();
                onEditEvent(event);
              }}
              title={`${calendarEventTypeCopy[event.eventType].label}：${event.title}`}
            >
              {event.title}
            </button>
          ))}
          {visibleTasks.map((task) => (
            <DraggableCalendarTask
              key={task.id}
              task={task}
              onOpen={onOpenTask}
            />
          ))}
          {overflowCount > 0 && (
            <button
              type="button"
              className="month-cell-more"
              onClick={(event) => {
                event.stopPropagation();
                selectDate(date);
                requestAnimationFrame(() => {
                  const heading = dayHeadingRef.current;
                  heading?.focus({ preventScroll: true });
                  heading?.scrollIntoView({ block: "nearest" });
                });
              }}
              title={`查看 ${key} 的全部事项`}
              aria-label={`${key} 还有 ${overflowCount} 项，查看全部事项`}
            >
              +{overflowCount} 更多
            </button>
          )}
        </div>
      </CalendarDateDropZone>
    );
  };

  return (
    <CalendarTaskDndProvider onMoveTaskDate={onMoveTaskDate}>
      <div className="month-view month-calendar">
        <header className="month-header">
          <div className="month-nav">
            <h2 className="month-title" id={monthTitleId} aria-live="polite">
              {cursor.getFullYear()}年{cursor.getMonth() + 1}月
            </h2>
            <div
              className="month-nav-arrows"
              role="group"
              aria-label="月份导航"
            >
              <button
                type="button"
                className="icon-button"
                onClick={() => moveMonth(-1)}
                aria-label="上个月"
                title="上个月"
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => moveMonth(1)}
                aria-label="下个月"
                title="下个月"
              >
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              className="btn-secondary month-today"
              onClick={() =>
                setCalendar({
                  cursor: startOfMonth(today),
                  selectedDate: today,
                })
              }
            >
              今天
            </button>
          </div>
          <button
            type="button"
            className="btn-primary"
            onClick={() => onCreateEvent(selectedKey)}
          >
            <CalendarDays aria-hidden="true" className="icon-sm" />
            新建事件
          </button>
        </header>

        {unscheduledTasks.length > 0 && (
          <section className="month-unscheduled" aria-label="待安排任务">
            <header>
              <strong>待安排</strong>
              <span>{unscheduledTasks.length} 项</span>
            </header>
            <div className="month-unscheduled-list">
              {unscheduledTasks.map((task) => (
                <DraggableCalendarTask
                  key={task.id}
                  task={task}
                  className="month-unscheduled-task"
                  onOpen={onOpenTask}
                />
              ))}
            </div>
          </section>
        )}

        <div className="month-layout">
          <div
            className="month-grid"
            role="table"
            aria-labelledby={monthTitleId}
          >
            <div className="month-weekdays" role="row">
              {WEEKDAY_LABELS.map((label) => (
                <div key={label} className="month-weekday" role="columnheader">
                  周{label}
                </div>
              ))}
            </div>
            {weeks.map((week) => (
              <div className="month-week" key={toDateKey(week[0])} role="row">
                {week.map(renderDay)}
              </div>
            ))}
          </div>

          <aside className="month-side" aria-label="当日事项">
            <header className="month-side-head" aria-live="polite">
              <div>
                <h3 ref={dayHeadingRef} tabIndex={-1}>
                  <time dateTime={selectedKey}>
                    {selectedDate.getMonth() + 1}月{selectedDate.getDate()}日
                  </time>
                </h3>
                <span className="month-side-weekday">
                  周{selectedWeekday}
                  {selectedKey === todayKey && " · 今天"}
                </span>
              </div>
              <span className="month-side-count">{selectedCount} 项</span>
            </header>
            <div className="month-side-list" key={selectedKey}>
              {selectedCount === 0 && (
                <p className="month-side-empty">当天暂无事项</p>
              )}
              {selectedEvents.length > 0 && (
                <section className="month-side-group">
                  <h4>日程事件</h4>
                  <ul>
                    {selectedEvents.map((event) => (
                      <li key={event.id}>
                        <button
                          type="button"
                          className="month-side-item"
                          onClick={() => onEditEvent(event)}
                        >
                          <span className="month-side-title">
                            {event.title}
                          </span>
                          <span className="month-side-meta">
                            <span
                              className={`month-side-type month-event-${event.eventType}`}
                            >
                              {calendarEventTypeCopy[event.eventType].label}
                            </span>
                            <span>
                              {event.startDate === event.endDate
                                ? "全天"
                                : `${event.startDate} 至 ${event.endDate}`}
                            </span>
                          </span>
                          {event.note && (
                            <span className="month-side-note">
                              {event.note}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {selectedTasks.length > 0 && (
                <section className="month-side-group">
                  <h4>任务</h4>
                  <ul>
                    {selectedTasks.map((task) => {
                      const list = lists.find(
                        (item) => item.id === task.listId,
                      );
                      const listColor = list?.color ?? "var(--accent)";
                      const time = task.dueAt
                        ? new Date(task.dueAt).toLocaleTimeString("zh-CN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "全天";
                      return (
                        <li key={task.id}>
                          <button
                            type="button"
                            className={`month-side-item ${task.status === "done" ? "is-done" : ""}`}
                            onClick={() => onOpenTask(task)}
                          >
                            <span className="month-side-title">
                              {task.title}
                            </span>
                            <span className="month-side-meta">
                              <span>{time}</span>
                              {list && (
                                <span className="month-side-list-name">
                                  <span
                                    className="list-dot"
                                    style={{
                                      backgroundColor: listColor,
                                      color: listColor,
                                    }}
                                    aria-hidden="true"
                                  />
                                  <span>{list.name}</span>
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </div>
          </aside>
        </div>

        <CalendarLegend />
      </div>
    </CalendarTaskDndProvider>
  );
}
