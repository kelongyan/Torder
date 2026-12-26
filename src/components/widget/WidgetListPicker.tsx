import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import type { TaskList } from "../../types/database";

interface PickerPosition {
  left: number;
  bottom: number;
  width: number;
  maxHeight: number;
}

export function WidgetListPicker({
  lists,
  value,
  overrideLabel,
  showDots,
  disabled = false,
  collapsed = false,
  externalMenuOpen,
  onChange,
  onOpenChange,
  onReturnFocus,
}: {
  lists: readonly TaskList[];
  value: string;
  overrideLabel?: string | null;
  showDots: boolean;
  disabled?: boolean;
  /** 速记条收起态：触发钮视觉隐藏（宽度归零随展开动画浮现）。 */
  collapsed?: boolean;
  externalMenuOpen: boolean;
  onChange: (listId: string) => void;
  onOpenChange?: (open: boolean) => void;
  onReturnFocus: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [pos, setPos] = useState<PickerPosition | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const optionId = useCallback(
    (index: number) => `widget-list-opt-${baseId}-${index}`,
    [baseId],
  );
  // 受控派生激活态：外部菜单打开或控件禁用时立即隐藏，不用 effect 同步 setState。
  const activeOpen = open && !externalMenuOpen && !disabled;

  const selectedIndex = Math.max(
    0,
    lists.findIndex((list) => list.id === value),
  );
  const selected = lists[selectedIndex] ?? lists[0] ?? null;

  const updatePosition = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(196, window.innerWidth - 16);
    const left = Math.min(
      Math.max(8, rect.right - width),
      window.innerWidth - width - 8,
    );
    const bottom = window.innerHeight - rect.top + 4;
    const maxHeight = Math.max(96, Math.min(240, rect.top - 16));
    setPos({ left, bottom, width, maxHeight });
  }, []);

  function openPicker() {
    if (disabled || lists.length === 0) return;
    setHighlight(selectedIndex);
    updatePosition();
    setOpen(true);
    onOpenChange?.(true);
  }

  const closePicker = useCallback((returnFocus = false) => {
    setOpen(false);
    onOpenChange?.(false);
    if (returnFocus) {
      onReturnFocus();
    }
  }, [onOpenChange, onReturnFocus]);

  useEffect(() => {
    if (!activeOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      closePicker(false);
    };
    const onBlur = (event: FocusEvent) => {
      if (event.target === window) closePicker(false);
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && panelRef.current?.contains(event.target)) {
        return;
      }
      closePicker(false);
    };
    const onResize = () => updatePosition();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [activeOpen, closePicker, updatePosition]);

  useEffect(() => {
    if (!activeOpen) return;
    panelRef.current
      ?.querySelector<HTMLElement>(`#${CSS.escape(optionId(highlight))}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [highlight, activeOpen, optionId]);

  function commitIndex(index: number) {
    const item = lists[index];
    if (!item) return;
    onChange(item.id);
    closePicker(true);
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (disabled || lists.length === 0) return;
    if (!activeOpen) {
      if (
        event.key === "Enter" ||
        event.key === " " ||
        event.key === "ArrowDown" ||
        event.key === "ArrowUp"
      ) {
        event.preventDefault();
        openPicker();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closePicker(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((h) => (h + 1) % lists.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((h) => (h <= 0 ? lists.length - 1 : h - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setHighlight(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setHighlight(lists.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      commitIndex(highlight);
    } else if (event.key === "Tab") {
      closePicker(false);
    }
  }

  const activeLabel = overrideLabel ?? selected?.name ?? "未分组";
  const activeColor = overrideLabel
    ? (lists.find((l) => l.name === overrideLabel)?.color ?? selected?.color ?? null)
    : (selected?.color ?? null);

  return (
    <div
      ref={rootRef}
      className="widget-list-picker"
      data-tauri-drag-region="false"
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`widget-list-picker-trigger ${activeOpen ? "is-open" : ""} ${overrideLabel ? "has-override" : ""} ${collapsed ? "is-collapsed" : ""}`.trim()}
        aria-haspopup="listbox"
        aria-expanded={activeOpen}
        aria-controls={activeOpen ? `${baseId}-listbox` : undefined}
        aria-activedescendant={activeOpen ? optionId(highlight) : undefined}
        aria-label={`选择清单，当前 ${activeLabel}`}
        aria-hidden={collapsed || undefined}
        tabIndex={collapsed ? -1 : 0}
        title={overrideLabel ? `文本已指定清单：${overrideLabel}` : `添加到：${activeLabel}`}
        disabled={disabled || lists.length === 0}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (activeOpen ? closePicker(false) : openPicker())}
      >
        {overrideLabel && <span className="widget-picker-override-dot" aria-hidden="true" />}
        {showDots && activeColor && (
          <span
            className="widget-picker-dot"
            style={{ backgroundColor: activeColor }}
            aria-hidden="true"
          />
        )}
        <span className="widget-picker-label">{activeLabel}</span>
        <ChevronDown className="widget-picker-chevron" aria-hidden="true" />
      </button>
      {activeOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            id={`${baseId}-listbox`}
            className="widget-list-picker-panel"
            role="listbox"
            aria-label="选择清单"
            data-tauri-drag-region="false"
            style={
              pos
                ? {
                    left: pos.left,
                    bottom: pos.bottom,
                    width: pos.width,
                    maxHeight: pos.maxHeight,
                  }
                : { visibility: "hidden" }
            }
            onKeyDown={handleKeyDown}
          >
            {lists.map((list, index) => {
              const isSelected = list.id === selected?.id;
              return (
                <button
                  key={list.id}
                  id={optionId(index)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`widget-list-picker-option ${isSelected ? "is-selected" : ""} ${index === highlight ? "is-highlighted" : ""}`.trim()}
                  tabIndex={-1}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => commitIndex(index)}
                >
                  {list.color && (
                    <span
                      className="widget-picker-dot"
                      style={{ backgroundColor: list.color }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="widget-picker-option-name">{list.name}</span>
                  {isSelected && <Check className="widget-picker-check" aria-hidden="true" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
