import { ArrowDownUp, BarChart3, Check, Eye, Settings } from "lucide-react";
import { layoutOptions } from "../../constants/taskConfig";
import type { PresencePhase } from "../../hooks/usePresence";
import type { TaskLayout } from "../../types/database";
import { isMobile } from "../../utils/platform";
import { HoverFrame } from "./HoverFrame";

export function ViewMenu({
  layout,
  showCompleted,
  manualSort,
  presence,
  onLayoutChange,
  onShowCompletedChange,
  onToggleManualSort,
  onOpenSettings,
  onOpenStats,
}: {
  layout?: TaskLayout;
  showCompleted: boolean;
  /** B-02：手动排序模式是否开启（设备本地偏好）。 */
  manualSort: boolean;
  presence: PresencePhase;
  onLayoutChange?: (layout: TaskLayout) => void;
  onShowCompletedChange: () => void;
  onToggleManualSort: () => void;
  onOpenSettings: () => void;
  onOpenStats: () => void;
}) {
  const showLayoutMenu = layout !== undefined && onLayoutChange !== undefined;
  const mobile = isMobile();

  return (
    <div
      className={`view-menu${mobile ? "" : " hover-frame-host"} ${presence === "exit" ? "is-exiting" : "is-entering"}`}
      role="menu"
    >
      {showLayoutMenu && (
        <div className="menu-layout-section">
          <div className="menu-label">视图</div>
          {layoutOptions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.value}
                type="button"
                className={`menu-item ${layout === item.value ? "active" : ""}`}
                onClick={() => onLayoutChange(item.value)}
                aria-label={`切换到${item.label}`}
                title={item.label}
              >
                <Icon aria-hidden="true" className="icon-sm" />
                <span>{item.label}</span>
                {layout === item.value && (
                  <Check aria-hidden="true" className="icon-sm" />
                )}
              </button>
            );
          })}
          <div className="menu-separator" />
        </div>
      )}
      <div className="menu-label">显示</div>
      <button
        type="button"
        className="menu-item"
        onClick={onShowCompletedChange}
      >
        <Eye aria-hidden="true" className="icon-sm" />
        <span>显示已完成</span>
        {showCompleted && <Check aria-hidden="true" className="icon-sm" />}
      </button>
      <button
        type="button"
        className="menu-item"
        onClick={onToggleManualSort}
        aria-pressed={manualSort}
      >
        <ArrowDownUp aria-hidden="true" className="icon-sm" />
        <span>手动排序</span>
        {manualSort && <Check aria-hidden="true" className="icon-sm" />}
      </button>
      <div className="menu-separator" />
      <button type="button" className="menu-item" onClick={onOpenStats}>
        <BarChart3 aria-hidden="true" className="icon-sm" />
        <span>统计洞察</span>
      </button>
      <button type="button" className="menu-item" onClick={onOpenSettings}>
        <Settings aria-hidden="true" className="icon-sm" />
        <span>{mobile ? "设置" : "设置与备份"}</span>
      </button>
      {!mobile && <HoverFrame targetSelector=".menu-item:not(:disabled)" />}
    </div>
  );
}
