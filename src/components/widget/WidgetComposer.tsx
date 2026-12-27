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
  // 速记条收起/展开：默认收起只显示加号，点击加号展开输入区（从右至左动画）。
  const [expanded, setExpanded] = useState(false);
  // 右下角热区悬浮：仅悬浮此处才唤起隐身的加号胶囊（悬浮便签其他部位不触发）。
  const [hotspotHover, setHotspotHover] = useState(false);
  const [selectedListId, setSelectedListId] = useState<string>(() => {
    return readWidgetLocalPref(WIDGET_QUICK_ADD_LIST_STORAGE_KEY) ?? "";
  });
  const [hint, setHint] = useState<ComposerHint | null>(null);
  const [hoverHint, setHoverHint] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const barRef = useRef<HTMLFormElement | null>(null);
  const hintTimer = useRef<number | null>(null);

  // 展开后点击便签其他区域自动收起（输入非空时保留草稿不收）。
  useEffect(() => {
    if (!expanded) return;
    function onPointerDown(event: MouseEvent) {
      if (barRef.current && !barRef.current.contains(event.target as Node)) {
        if (!title.trim()) setExpanded(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [expanded, title]);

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

  // 收起时加号即展开入口；展开后按原提交语义工作。
  function handleSubmitClick() {
    if (!expanded) {
      setExpanded(true);
      // 等 flex 动画把输入框铺出来再聚焦，避免焦点被打断。
      window.setTimeout(() => inputRef.current?.focus(), 180);
      return;
    }
    if (title.trim()) {
      void submit();
    } else {
      // 展开但空文本：再点加号收起。
      setExpanded(false);
    }
  }

  return (
    <div
      className={`widget-composer${hotspotHover && !expanded ? " is-hot" : ""}`.trim()}
      data-tauri-drag-region="false"
    >
      {!expanded && (
        <div
          className="widget-composer-hotspot"
          aria-hidden="true"
          onMouseEnter={() => setHotspotHover(true)}
          onMouseLeave={() => setHotspotHover(false)}
        />
      )}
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
        ref={barRef}
        className={`widget-composer-bar${expanded ? "" : " is-collapsed"}`}
        onMouseEnter={() => setHotspotHover(true)}
        onMouseLeave={() => setHotspotHover(false)}
        onSubmit={(event) => {
          event.preventDefault();
          if (!expanded) {
            event.preventDefault();
            handleSubmitClick();
            return;
          }
          void submit();
        }}
      >
        <input
          ref={inputRef}
          className={`widget-composer-input${expanded ? "" : " is-collapsed"}`}
          type="text"
          name="widget-composer"
          autoComplete="off"
          value={title}
          placeholder="添加待办…"
          aria-label="快速添加任务"
          aria-hidden={!expanded}
          tabIndex={expanded ? 0 : -1}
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
              else setExpanded(false);
            }
          }}
        />
        <WidgetListPicker
          lists={lists}
          value={effectiveSelected}
          overrideLabel={textListPreview}
          showDots={noteDots}
          disabled={busy || !expanded}
          collapsed={!expanded}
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
          className={`widget-composer-submit${expanded && title.trim() ? "" : " is-idle"}`}
          aria-label={expanded ? "添加任务" : "新建待办"}
          disabled={busy}
          onMouseDown={(event) => event.preventDefault()}
          onClick={handleSubmitClick}
        >
          <Plus aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
