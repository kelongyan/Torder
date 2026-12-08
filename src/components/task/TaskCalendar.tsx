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
              <div className="calendar-date-meta">
                <span>{group.weekday}</span>
                {group.isToday && <span className="today-badge">今天</span>}
              </div>
            )}
          </header>
          <div className="calendar-items">
            {group.tasks.map((task, index) => (
              <TaskRow
                key={task.id}
                task={task}
                lists={lists}
                selected={selectedTaskId === task.id}
                batchMode={false}
                batchSelected={false}
                motionIndex={index}
                searchQuery={searchQuery}
                attachmentCount={attachmentCounts[task.id] ?? 0}
                onOpen={onOpen}
                onToggle={onToggle}
                onDelete={onDelete}
                onToggleBatchSelected={() => undefined}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
