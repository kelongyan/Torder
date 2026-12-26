import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { WidgetGroupView } from "../../utils/widgetView";

function panelDomId(key: string): string {
  return `widget-group-panel-${key.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
}

export function WidgetTaskGroup({
  group,
  showDots,
  onToggleCollapse,
  children,
}: {
  group: WidgetGroupView;
  showDots: boolean;
  onToggleCollapse: (groupKey: string) => void;
  children: ReactNode;
}) {
  const panelId = panelDomId(group.key);
  const showCountAlways = group.collapsed;
  return (
    <section className="widget-group" data-group-key={group.key}>
      <h2 className="widget-group-heading">
        <button
          type="button"
          className="widget-group-toggle"
          aria-expanded={!group.collapsed}
          aria-controls={panelId}
          data-tauri-drag-region="false"
          onClick={() => onToggleCollapse(group.key)}
        >
          <ChevronDown className="widget-group-chevron" aria-hidden="true" />
          {showDots && group.color && (
            <span
              className="widget-group-dot"
              style={{ backgroundColor: group.color }}
              aria-hidden="true"
            />
          )}
          <span className="widget-group-name">{group.title}</span>
          <span
            className={`widget-group-count ${showCountAlways ? "is-pinned" : ""}`.trim()}
            aria-hidden="true"
          >
            {group.tasks.length}
          </span>
        </button>
      </h2>
      {!group.collapsed && (
        <div className="widget-group-items" id={panelId}>
          {children}
        </div>
      )}
    </section>
  );
}
