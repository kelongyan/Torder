import { useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { CreateTaskInput, Task, TaskList } from "../../types/database";
import type { CreateTaskDefaults } from "../../utils/taskHelpers";
import {
  resolveWidgetQuickAdd,
  WIDGET_QUICK_ADD_LIST_STORAGE_KEY,
  readWidgetLocalPref,
  writeWidgetLocalPref,
  type WidgetTabId,
} from "../../utils/widgetView";
import { parseQuickAddText } from "../../utils/taskHelpers";
import { WidgetListPicker } from "./WidgetListPicker";

interface ComposerHint {
  text: string;
  isError?: boolean;
  targetListId?: string;
}

export function WidgetComposer({
  lists,
  defaultListId,
  targetDateKey,
  todayKey,
  activeTab,
  createDefaults,
  naturalLanguageEnabled,
  noteDots,
  externalMenuOpen,
  onCreate,
  onGoView,
  onCloseItemMenu,
}: {
  lists: TaskList[];
  defaultListId: string;
  targetDateKey: string;
  todayKey: string;
  activeTab: WidgetTabId;
  createDefaults: CreateTaskDefaults;
  naturalLanguageEnabled: boolean;
  noteDots: boolean;
  externalMenuOpen: boolean;
  onCreate: (input: CreateTaskInput) => Promise<Task>;
  onGoView: (listId: string) => void;
  onCloseItemMenu: () => void;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedListId, setSelectedListId] = useState<string>(() => {
    return readWidgetLocalPref(WIDGET_QUICK_ADD_LIST_STORAGE_KEY) ?? "";
  });
  const [hint, setHint] = useState<ComposerHint | null>(null);
  const [hoverHint, setHoverHint] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hintTimer = useRef<number | null>(null);

  const effectiveSelected = useMemo(() => {
    if (selectedListId && lists.some((l) => l.id === selectedListId && !l.deletedAt)) {
      return selectedListId;
    }
    if (defaultListId && lists.some((l) => l.id === defaultListId && !l.deletedAt)) {
      return defaultListId;
    }
    return lists.find((l) => !l.deletedAt)?.id ?? "";
  }, [selectedListId, defaultListId, lists]);

  // 文本里显式写 #清单 时，下拉按钮实时显示将落入的清单名，所见即所得。
  const textListPreview = useMemo(() => {
    if (!naturalLanguageEnabled || !title.trim()) return null;
    const parsed = parseQuickAddText(title, lists);
    if (!parsed.listId) return null;
    const list = lists.find((l) => l.id === parsed.listId);
    return list?.name ?? null;
  }, [title, lists, naturalLanguageEnabled]);

  // hint 自动消失（悬停暂停计时）
  useEffect(() => {
    if (!hint || hint.isError || hoverHint) return;
    hintTimer.current = window.setTimeout(() => setHint(null), 4500);
    return () => {
      if (hintTimer.current !== null) {
        window.clearTimeout(hintTimer.current);
        hintTimer.current = null;
      }
    };
  }, [hint, hoverHint]);

  useEffect(
    () => () => {
      if (hintTimer.current !== null) window.clearTimeout(hintTimer.current);
    },
    [],
  );

  async function submit() {
    const text = title.trim();
    if (!text || busy) return;
    const resolved = resolveWidgetQuickAdd({
      text,
      lists,
      selectedListId: effectiveSelected,
      defaultListId,
      tab: activeTab,
      targetDateKey,
      todayKey,
      naturalLanguageEnabled,
      createDefaults,
    });
    if (!resolved.input.title.trim()) return;
    setBusy(true);
    try {
      await onCreate(resolved.input);
      setTitle("");
      const targetList = lists.find((l) => l.id === resolved.effectiveListId);
      if (!resolved.visibleInCurrentTab) {
        setHint({
          text: `已添加到「${targetList?.name ?? "清单"}」，当前视图不显示`,
          targetListId: resolved.effectiveListId,
        });
      } else {
        setHint(null);
      }
      inputRef.current?.focus();
    } catch {
      setHint({ text: "添加失败，请重试（草稿已保留）", isError: true });
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="widget-composer" data-tauri-drag-region="false">
      {hint && (
        <div
          className={`widget-composer-hint ${hint.isError ? "is-error" : ""}`.trim()}
          role="status"
          onMouseEnter={() => setHoverHint(true)}
          onMouseLeave={() => setHoverHint(false)}
        >
          <span className="widget-composer-hint-text">{hint.text}</span>
          {hint.targetListId && (
            <button
              type="button"
              className="widget-composer-hint-action"
              onClick={() => {
                onGoView(hint.targetListId!);
                setHint(null);
                inputRef.current?.focus();
              }}
            >
              去查看
            </button>
          )}
        </div>
      )}
      <form
        className="widget-composer-bar"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <input
          ref={inputRef}
          className="widget-composer-input"
          type="text"
          name="widget-composer"
          autoComplete="off"
          value={title}
          placeholder="添加待办…"
          aria-label="快速添加任务"
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              // IME 组合中的 Enter 是确认候选词，不触发提交（修旧 QuickAdd 缺陷）。
              if (event.nativeEvent.isComposing) {
                event.preventDefault();
                return;
              }
              event.preventDefault();
              void submit();
            } else if (event.key === "Escape") {
              event.preventDefault();
              if (title) setTitle("");
              else inputRef.current?.blur();
            }
          }}
        />
        <WidgetListPicker
          lists={lists}
          value={effectiveSelected}
          overrideLabel={textListPreview}
          showDots={noteDots}
          disabled={busy}
          externalMenuOpen={externalMenuOpen}
          onChange={(id) => {
            setSelectedListId(id);
            writeWidgetLocalPref(WIDGET_QUICK_ADD_LIST_STORAGE_KEY, id);
          }}
          onOpenChange={(open) => {
            if (open) onCloseItemMenu();
          }}
          onReturnFocus={() => inputRef.current?.focus()}
        />
        <button
          type="submit"
          className="widget-composer-submit"
          aria-label="添加任务"
          disabled={busy || !title.trim()}
          onMouseDown={(event) => event.preventDefault()}
        >
          <Plus aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
