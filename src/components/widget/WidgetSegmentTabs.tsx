import { useEffect, useRef, useState } from "react";
import {
  WIDGET_TAB_IDS,
  widgetTabFullLabel,
  widgetTabLabel,
  type WidgetTabId,
} from "../../utils/widgetView";

function useCompactTabs(): boolean {
  const [compact, setCompact] = useState(() =>
    typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 299px)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(max-width: 299px)");
    const update = () => setCompact(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return compact;
}

export function WidgetSegmentTabs({
  active,
  onChange,
}: {
  active: WidgetTabId;
  onChange: (tab: WidgetTabId) => void;
}) {
  const compact = useCompactTabs();
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function focusAndSelect(index: number) {
    const next = WIDGET_TAB_IDS[index];
    onChange(next);
    btnRefs.current[index]?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent, index: number) {
    const last = WIDGET_TAB_IDS.length - 1;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      focusAndSelect(index === last ? 0 : index + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusAndSelect(index === 0 ? last : index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusAndSelect(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusAndSelect(last);
    }
  }

  return (
    <div className="widget-tabs-wrap" data-tauri-drag-region="false">
      <div className="widget-tabs" role="tablist" aria-label="便签视图">
        {WIDGET_TAB_IDS.map((tab, index) => {
          const selected = tab === active;
          return (
            <button
              key={tab}
              ref={(el) => {
                btnRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`widget-tab-${tab}`}
              aria-controls="widget-panel"
              aria-selected={selected}
              aria-label={widgetTabFullLabel(tab)}
              tabIndex={selected ? 0 : -1}
              className={`widget-tab ${selected ? "is-active" : ""}`.trim()}
              onClick={() => onChange(tab)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              {widgetTabLabel(tab, compact)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
