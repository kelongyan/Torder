import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  Delete,
  History,
  Search,
  X,
} from "lucide-react";
import type { PresencePhase } from "../../hooks/usePresence";
import type { Task, TaskFilter, TaskList } from "../../types/database";
import { HighlightedText } from "../common/HighlightedText";
import { searchAllTasks } from "./searchUtils";
import {
  clearSearchHistory,
  readSearchHistory,
  recordSearchHistory,
} from "../../utils/searchHistory";

export function TaskSearchDialog({
  tasks,
  lists,
  filter,
  showCompleted,
  initialQuery,
  presence,
  onClose,
  onOpenTask,
  onShowAll,
}: {
  tasks: Task[];
  lists: TaskList[];
  filter: TaskFilter;
  showCompleted: boolean;
  initialQuery: string;
  presence: PresencePhase;
  onClose: () => void;
  onOpenTask: (task: Task) => void;
  onShowAll: (query: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initialQuery);
  const [history, setHistory] = useState<string[]>(() => readSearchHistory());
  const term = query.trim();
  const results = useMemo(
    () => (term ? searchAllTasks(tasks, term, filter, showCompleted) : []),
    [tasks, term, filter, showCompleted],
  );

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || presence !== "enter") return;
    if (!dialog.open) dialog.showModal();
    inputRef.current?.focus({ preventScroll: true });
  }, [presence]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => dialog?.close();
  }, []);

  function closeAndRun(action: () => void) {
    dialogRef.current?.close();
    onClose();
    action();
  }

  /** B-06：只在「已提交」的搜索上记历史，逐字输入不落库。 */
  function rememberSearch(value: string) {
    setHistory(recordSearchHistory(value));
  }

  return (
    <dialog
      ref={dialogRef}
      className={`task-search-dialog ${presence === "exit" ? "is-exiting" : "is-entering"}`}
      aria-label="搜索任务"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.ctrlKey && event.key.toLowerCase() === "f") {
          event.preventDefault();
          inputRef.current?.focus();
        }
      }}
    >
      <form
        className="task-search-card"
        onSubmit={(event) => {
          event.preventDefault();
          if (results.length) {
            rememberSearch(term);
            closeAndRun(() => onShowAll(term));
          }
        }}
      >
        <div className="task-search-field">
          <Search aria-hidden="true" className="task-search-icon" />
          <input
            ref={inputRef}
            type="text"
            aria-label="搜索关键词"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label="清空关键词"
              title="清空关键词"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
            >
              <Delete aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭搜索"
            title="关闭搜索（Esc）"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        {!term &&
          (history.length > 0 ? (
            <div className="task-search-history">
              <div className="task-search-history-head">
                <span>最近搜索</span>
                <button
                  type="button"
                  onClick={() => setHistory(clearSearchHistory())}
                  aria-label="清空搜索历史"
                >
                  清空
                </button>
              </div>
              <ul aria-label="最近搜索">
                {history.map((entry) => (
                  <li key={entry}>
                    <button
                      type="button"
                      className="task-search-history-item"
                      onClick={() => {
                        setQuery(entry);
                        inputRef.current?.focus();
                      }}
                    >
                      <History aria-hidden="true" />
                      <span className="task-search-history-text">{entry}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="task-search-empty" role="status">
              输入关键词，或用 l:清单 / tag:标签 / p:2 / due:今天 精确检索
            </p>
          ))}

        {term &&
          (results.length ? (
            <>
              <ul className="task-search-results" aria-label="匹配任务">
                {results.slice(0, 6).map((task) => {
                  const list = lists.find((entry) => entry.id === task.listId);
                  return (
                    <li key={task.id}>
                      <button
                        type="button"
                        className="task-search-result"
                        onClick={() => {
                          rememberSearch(term);
                          closeAndRun(() => onOpenTask(task));
                        }}
                      >
                        <span className="task-search-result-title">
                          <HighlightedText text={task.title} query={term} />
                        </span>
                        {list && (
                          <span className="task-search-result-list">
                            <span
                              className="list-color-mark"
                              style={{ color: list.color ?? "var(--accent)" }}
                            />
                            {list.name}
                          </span>
                        )}
                        <ChevronRight aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <footer className="task-search-footer">
                <span role="status">找到 {results.length} 项</span>
                <button type="submit">
                  查看全部结果
                  <ArrowRight aria-hidden="true" />
                </button>
              </footer>
            </>
          ) : (
            <p className="task-search-empty" role="status">
              没有匹配的任务
            </p>
          ))}
      </form>
    </dialog>
  );
}
