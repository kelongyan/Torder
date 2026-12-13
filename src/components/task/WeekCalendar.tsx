import { useId, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { CalendarEvent, Task } from "../../types/database";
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

function startOfWeek(anchor: Date): Date {
  const date = new Date(
    anchor.getFullYear(),
    anchor.getMonth(),
    anchor.getDate(),
  );
  const leading = (date.getDay() + 6) % 7; // 周一开头
  date.setDate(date.getDate() - leading);
  return date;
}

export function WeekCalendar({
  tasks,
  events,
  showCompleted,
  onOpenTask,
  onCreateTask,
  onCreateEvent,
  onEditEvent,
  onMoveTaskDate,
}: {
  tasks: Task[];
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
  const [weekStart, setWeekStart] = useState(() => startOfWeek(today));
  const [selectedDate, setSelectedDate] = useState(today);
  const dayHeadingRef = useRef<HTMLHeadingElement>(null);
  const dayHeadingId = useId();
  const tasksByDate = useMemo(
    () => buildTasksByDate(tasks, showCompleted),
    [showCompleted, tasks],
  );
  const unscheduledTasks = useMemo(
    () => buildUnscheduledTasks(tasks, showCompleted),
    [showCompleted, tasks],
  );

  const eventsByDate = useMemo(() => buildEventsByDate(events), [events]);

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekStart);
      date.setDate(weekStart.getDate() + index);
      return date;
    });
  }, [weekStart]);

  const weekTitle = useMemo(() => {
    const start = weekDays[0];
    const end = weekDays[6];
    const sameMonth = start.getMonth() === end.getMonth();
    if (sameMonth && start.getFullYear() === end.getFullYear()) {
      return `${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日 - ${end.getDate()}日`;
    }
    return `${start.getMonth() + 1}月${start.getDate()}日 - ${end.getMonth() + 1}月${end.getDate()}日`;
  }, [weekDays]);

  const moveWeek = (delta: number) => {
    const next = new Date(weekStart);
    next.setDate(weekStart.getDate() + delta * 7);
    setWeekStart(next);
    setSelectedDate(next);
  };

  const selectedKey = toDateKey(selectedDate);
  const selectedTasks = tasksByDate.get(selectedKey) ?? [];
  const selectedEvents = eventsByDate.get(selectedKey) ?? [];
  const selectedCount = selectedTasks.length + selectedEvents.length;
  const selectedWeekday = WEEKDAY_LABELS[(selectedDate.getDay() + 6) % 7];

  function selectDate(date: Date) {
    setSelectedDate(date);
  }

  return (
    <CalendarTaskDndProvider onMoveTaskDate={onMoveTaskDate}>
      <div className="month-view week-view">
        <header className="month-header">
          <div className="month-nav">
            <button
              type="button"
              className="icon-button"
              onClick={() => moveWeek(-1)}
              aria-label="上一周"
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <h2 className="month-title">{weekTitle}</h2>
            <button
              type="button"
              className="icon-button"
              onClick={() => moveWeek(1)}
              aria-label="下一周"
            >
              <ChevronRight aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn-secondary month-today"
              onClick={() => {
                setWeekStart(startOfWeek(today));
                setSelectedDate(today);
              }}
            >
              今天
            </button>
          </div>
          <button
            type="button"
            className="btn-primary"
            onClick={() => onCreateEvent(todayKey)}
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

        <div className="month-weekdays" role="row">
          {WEEKDAY_LABELS.map((label) => (
            <div key={label} className="month-weekday" role="columnheader">
              周{label}
            </div>
          ))}
        </div>

        <div className="month-layout week-layout">
          <div className="month-grid week-grid" role="grid">
            {weekDays.map((date) => {
              const key = toDateKey(date);
              const weekdayLabel = WEEKDAY_LABELS[(date.getDay() + 6) % 7];
              const dayTasks = tasksByDate.get(key) ?? [];
              const dayEvents = eventsByDate.get(key) ?? [];
              const isToday = key === todayKey;
              const isSelected = key === selectedKey;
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
                  className={`month-cell week-cell ${isToday ? "is-today" : ""} ${isSelected ? "is-sel" : ""}`}
                  role="gridcell"
                  onClick={() => selectDate(date)}
                >
                  <div className="month-cell-top week-cell-top">
                    <div className="week-cell-date">
                      <span className="week-cell-date-main">
                        {date.getMonth() + 1}/{date.getDate()}
                      </span>
                      <span className="week-cell-weekday">周{weekdayLabel}</span>
                    </div>
                    <button
                      type="button"
                      className="month-cell-add week-cell-add"
                      onClick={(event) => {
                        event.stopPropagation();
                        onCreateTask(key);
                      }}
                      aria-label={`${key} 新建任务`}
                      title="新建任务"
                    >
                      <Plus aria-hidden="true" />
                    </button>
                  </div>
                  <div className="month-cell-body week-cell-body">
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
                            dayHeadingRef.current?.focus({
                              preventScroll: true,
                            });
                            dayHeadingRef.current?.scrollIntoView({
                              block: "nearest",
                            });
                          });
                        }}
                        title={`查看 ${key} 的全部事项`}
                        aria-label={`${key} 还有 ${overflowCount} 项，查看全部事项`}
                      >
                        +{overflowCount} 更多
                      </button>
                    )}
                    {dayTasks.length === 0 && dayEvents.length === 0 && (
                      <span className="week-cell-empty" aria-hidden="true" />
                    )}
                  </div>
                </CalendarDateDropZone>
              );
            })}
          </div>

          <aside className="month-side" aria-label="当周选中日期事项">
            <header className="month-side-head" aria-live="polite">
              <div>
                <h3
                  id={dayHeadingId}
                  ref={dayHeadingRef}
                  tabIndex={-1}
                >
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
