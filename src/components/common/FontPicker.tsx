import { isTauri } from "@tauri-apps/api/core";
import { Check, ChevronDown, Search } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  fontStackFor,
  noteFontOptions,
  type NoteFontId,
} from "../../services/widgetAppearance";
import { SegmentedControl } from "./SegmentedControl";

const presets = noteFontOptions.map(({ id, name }) => ({
  value: id,
  label: id === "system" ? "系统默认" : name,
}));

function fontLabel(font: NoteFontId) {
  return presets.find((preset) => preset.value === font)?.label ?? font;
}

export function FontPicker({
  value,
  fonts,
  disabled,
  onChange,
  onOpen,
}: {
  value: NoteFontId;
  fonts: string[] | null;
  disabled: boolean;
  onChange: (value: NoteFontId) => void;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const browseRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const activeOptionRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const listId = useId();
  const hasFonts = Boolean(fonts?.length);
  const hasPreset = presets.some((preset) => preset.value === value);
  const preview = draft ?? value;
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (fonts ?? []).filter((font) => font.toLowerCase().includes(needle));
  }, [fonts, query]);
  const activeIndex = filtered.indexOf(preview);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (
      document.activeElement === browseRef.current ||
      document.activeElement === panel
    ) {
      (searchRef.current ?? panel)?.focus();
    }
  }, [open, hasFonts]);

  useEffect(() => {
    const option = activeOptionRef.current;
    const list = option?.closest(".font-picker-list");
    if (!option || !list) return;
    const row = option.getBoundingClientRect();
    const area = list.getBoundingClientRect();
    if (row.top < area.top) list.scrollTop += row.top - area.top;
    else if (row.bottom > area.bottom)
      list.scrollTop += row.bottom - area.bottom;
  }, [activeIndex, open]);

  function toggleBrowser() {
    if (!open) {
      setQuery("");
      setDraft(null);
      onOpen();
    }
    setOpen(!open);
  }

  function choosePreset(font: NoteFontId) {
    setOpen(false);
    onChange(font);
  }

  function applyFont() {
    if (disabled || !draft || draft === value) return;
    browseRef.current?.focus({ preventScroll: true });
    setOpen(false);
    onChange(draft);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      browseRef.current?.focus({ preventScroll: true });
      return;
    }
    if (event.target !== searchRef.current || !filtered.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const index =
        event.key === "ArrowDown"
          ? Math.min(activeIndex + 1, filtered.length - 1)
          : Math.max(activeIndex - 1, 0);
      setDraft(filtered[index]);
    } else if (event.key === "Enter") {
      event.preventDefault();
      setDraft(filtered[Math.max(activeIndex, 0)]);
    }
  }

  return (
    <>
      <div className="settings-row settings-font-presets">
        <span className="settings-row-label">便签字体</span>
        <div className="settings-row-control is-wide">
          <SegmentedControl<NoteFontId>
            value={value}
            options={presets.map((preset) => ({ ...preset, disabled }))}
            onChange={choosePreset}
            ariaLabel="常用便签字体"
          />
        </div>
      </div>

      <button
        ref={browseRef}
        type="button"
        className="settings-row settings-row-nav font-picker-toggle"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        disabled={disabled}
        onClick={toggleBrowser}
      >
        <span className="settings-row-label">已安装字体</span>
        <span className="settings-row-control">
          <span
            className="font-picker-current"
            title={hasPreset ? undefined : value}
          >
            {hasPreset ? "浏览" : value}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`select-chevron${open ? " rotated" : ""}`}
          />
        </span>
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="region"
          aria-label="选择已安装字体"
          tabIndex={-1}
          className="font-picker-workspace"
          onKeyDown={handleKeyDown}
        >
          <div className="font-picker-browser">
            {hasFonts && (
              <div className="font-picker-search">
                <Search aria-hidden="true" className="icon-sm" />
                <input
                  ref={searchRef}
                  role="combobox"
                  aria-label="搜索已安装字体"
                  aria-autocomplete="list"
                  aria-expanded="true"
                  aria-controls={listId}
                  aria-activedescendant={
                    activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined
                  }
                  placeholder="搜索字体"
                  type="text"
                  autoComplete="off"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
            )}
            <ul
              id={listId}
              className="font-picker-list"
              role="listbox"
              aria-label="已安装字体列表"
            >
              {filtered.map((font, index) => (
                <li key={font} role="presentation">
                  <button
                    ref={index === activeIndex ? activeOptionRef : undefined}
                    id={`${listId}-${index}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === activeIndex}
                    className={`select-option${index === activeIndex ? " selected" : ""}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setDraft(font)}
                  >
                    <span className="font-picker-option-name">{font}</span>
                    {font === value && (
                      <Check
                        aria-hidden="true"
                        className="icon-sm select-check"
                      />
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {!filtered.length && (
              <p className="font-picker-empty" role="status">
                {fonts === null
                  ? "正在读取已安装字体…"
                  : hasFonts
                    ? "没有匹配的字体"
                    : isTauri()
                      ? "未读取到已安装字体"
                      : "已安装字体可在桌面版中选择。"}
              </p>
            )}
          </div>

          <div className="font-picker-preview">
            <span
              className="font-picker-preview-name"
              title={fontLabel(preview)}
            >
              {fontLabel(preview)}
            </span>
            <div
              className="font-picker-sample"
              style={{ fontFamily: fontStackFor(preview) }}
            >
              <p>今天，专注一件事。</p>
              <span>Aa · 09:30</span>
            </div>
            {hasFonts && (
              <button
                type="button"
                className="btn-primary"
                disabled={disabled || !draft || draft === value}
                onClick={applyFont}
              >
                应用字体
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
