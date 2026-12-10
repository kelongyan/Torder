import { useMemo } from "react";
import { useTaskStore } from "../../stores/taskStore";
import type { Task, TaskList } from "../../types/database";
import { groupCalendarTasks } from "../../utils/calendarHelpers";
import { TaskRow } from "./TaskRow";

export function TaskCalendar({
  tasks,
  lists,
  searchQuery,
  selectedTaskId,
  onOpen,
  onToggle,
  onDelete,
}: {
  tasks: Task[];
  lists: TaskList[];
  searchQuery: string;
  selectedTaskId: string | null;
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
  onDelete: (task: Task) => void;
}) {
  const groups = useMemo(() => groupCalendarTasks(tasks), [tasks]);
  const attachmentCounts = useTaskStore((state) => state.attachmentCounts);

  return (
    <div className="calendar-view">
      {groups.map((group) => (
        <section key={group.key} className="calendar-group">
          <header className="calendar-date">
            <h2>
              {group.weekday ? (
                <time dateTime={group.key}>{group.title}</time>
              ) : (
                group.title
              )}
            </h2>
            {group.weekday && (
              <span className={group.isToday ? "calendar-date-today" : undefined}>
                {group.isToday ? "今天" : group.weekday}
              </span>
            )}
          </header>
          <div className="calendar-items">
            {group.tasks.map((task, index) => (
              <TaskRow
                key={task.id}
                task={task}
                lists={lists}
                selected={selectedTaskId === task.id}
                motionIndex={index}
                searchQuery={searchQuery}
                calendarDate={group.weekday ? group.key : undefined}
                attachmentCount={attachmentCounts[task.id] ?? 0}
                onOpen={onOpen}
                onToggle={onToggle}
                onDelete={onDelete}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
