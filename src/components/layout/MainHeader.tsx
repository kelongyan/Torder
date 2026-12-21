import { useEffect, useRef, type ReactNode } from "react";
import {
  ClipboardList,
  Cloud,
  CloudAlert,
  CloudOff,
  ListChecks,
  Menu,
  MoreHorizontal,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Timer,
} from "lucide-react";
import logoUrl from "../../assets/torder-logo.png";
import { layoutOptions } from "../../constants/taskConfig";
import { usePresence } from "../../hooks/usePresence";
import type { TaskLayout } from "../../types/database";
import type { SettingsPanelId } from "../../types/settings";
import type { SyncStatus } from "../../types/sync";
import { isMobile } from "../../utils/platform";
import { HoverFrame } from "../common/HoverFrame";
import { ViewMenu } from "../common/ViewMenu";

export function MainHeader({
  title,
  titleHidden = false,
  meta,
  taskCount,
  layout,
  showCompleted,
  batchMode,
  onOpenSidebar,
  onOpenCreate,
  onOpenSearch,
  onLayoutChange,
  onThemeToggle,
  onMenuToggle,
  menuOpen,
  onShowCompletedChange,
  manualSort,
  onToggleManualSort,
  onOpenFocus,
  onOpenReview,
  onOpenSettings,
  onOpenStats,
  onToggleBatchMode,
  syncStatus,
  showLayoutControls = true,
  headerHidden = false,
  onLayoutTransition,
}: {
  title: string;
  /** 清单页头（ProjectHeader）已承担清单标题时隐藏主头部标题，避免同屏重复。 */
  titleHidden?: boolean;
  meta?: string | ReactNode | null;
  taskCount: number;
  layout: TaskLayout;
  showCompleted: boolean;
  batchMode: boolean;
  onOpenSidebar?: () => void;
  onOpenCreate?: () => void;
  onOpenSearch: () => void;
  onLayoutChange: (layout: TaskLayout) => void;
  onThemeToggle: () => void;
  onMenuToggle: () => void;
  menuOpen: boolean;
  onShowCompletedChange: () => void;
  /** B-02：手动排序模式开关（透传给 ViewMenu）。 */
  manualSort: boolean;
  onToggleManualSort: () => void;
  onOpenSettings: (panel?: SettingsPanelId) => void;
  onOpenStats: () => void;
  /** 阶段 A · T-02：专注模式控制面板。 */
  onOpenFocus: () => void;
  /** 阶段 C · T-04：每日回顾面板。 */
  onOpenReview: () => void;
  onToggleBatchMode?: () => void;
  syncStatus: SyncStatus | null;
  showLayoutControls?: boolean;
  /** M3.2 移动端滚动折叠：向下滚动内容时整个主 header 收起（顶部滑出），true 表示收起。 */
  headerHidden?: boolean;
  onLayoutTransition?: (nextLayout: TaskLayout) => void;
}) {
  const menuPresence = usePresence(menuOpen, 280);
  const desktop = !isMobile();
  const menuAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      if (
        menuAnchorRef.current &&
        !menuAnchorRef.current.contains(event.target as Node)
      ) {
        onMenuToggle();
      }
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
    };
  }, [menuOpen, onMenuToggle]);

  const handleShowCompletedToggle = () => {
    onShowCompletedChange();
    onMenuToggle();
  };

  const handleLayoutSelect = (nextLayout: TaskLayout) => {
    (onLayoutTransition ?? onLayoutChange)(nextLayout);
    onMenuToggle();
  };

  const currentLayoutLabel =
    layoutOptions.find((item) => item.value === layout)?.label ?? "列表";
  const headerMeta =
    meta === undefined ? `${taskCount} 项 · ${currentLayoutLabel}` : meta;
  const SyncIcon =
    syncStatus?.state === "syncing"
      ? RefreshCw
      : syncStatus?.state === "error" ||
          syncStatus?.state === "needsAuth" ||
          syncStatus?.state === "incompatible" ||
          syncStatus?.state === "needsConflict"
        ? CloudAlert
        : syncStatus?.state === "disabled"
          ? CloudOff
          : Cloud;
  const syncLabel = syncStatus
    ? syncStatus.conflictCount > 0
      ? `${syncStatus.conflictCount} 个同步冲突待处理`
      : syncStatus.state === "syncing"
        ? "正在同步"
        : syncStatus.state === "success"
          ? "同步正常"
          : syncStatus.lastError || "查看同步设置"
    : "查看同步设置";

  return (
    <header
      className={`main-header${desktop ? " hover-frame-host" : ""} ${showLayoutControls ? "" : "no-layout-tabs"} ${syncStatus?.configured ? "has-sync-status" : ""} ${headerHidden ? "is-collapsed" : ""}`}
    >
      <button
        type="button"
        className="icon-button mobile-nav-toggle"
        onClick={onOpenSidebar}
        aria-label="打开导航"
        title="打开导航"
      >
        <Menu aria-hidden="true" className="menu-icon" />
      </button>

      <div className="main-header-left">
        <img src={logoUrl} alt="" className="main-header-logo" />
        {!titleHidden && (
          <div className="main-header-copy">
            <h1>{title}</h1>
            {headerMeta && <p>{headerMeta}</p>}
          </div>
        )}
      </div>

      <div
        className={`header-actions ${showLayoutControls ? "" : "no-layout-tabs"}`}
      >
        <div className="header-tools">
          {showLayoutControls && (
            <div
              className="header-view-toolbar"
              role="group"
              aria-label="布局切换"
            >
              {layoutOptions.map((item) => {
                const Icon = item.icon;
                const active = layout === item.value;
                const label = `切换到${item.label}`;
                return (
                  <button
                    key={item.value}
                    type="button"
                    className={active ? "icon-button active" : "icon-button"}
                    onClick={() =>
                      (onLayoutTransition ?? onLayoutChange)(item.value)
                    }
                    aria-label={label}
                    aria-pressed={active}
                    title={item.label}
                  >
                    <Icon aria-hidden="true" className="menu-icon" />
                  </button>
                );
              })}
            </div>
          )}

          {desktop && onToggleBatchMode && (
            <button
              type="button"
              className={`icon-button batch-toggle-btn ${batchMode ? "active" : ""}`}
              onClick={onToggleBatchMode}
              aria-label={batchMode ? "退出批量选择" : "批量选择"}
              title={batchMode ? "退出批量选择 (B)" : "批量选择 (B)"}
              aria-pressed={batchMode}
            >
              <ListChecks aria-hidden="true" className="menu-icon" />
            </button>
          )}

          {/* T-02 专注模式：移动端保留（手机更适合专注计时） */}
          <button
            type="button"
            className="icon-button focus-launch"
            onClick={onOpenFocus}
            aria-label="专注模式"
            title="专注模式"
          >
            <Timer aria-hidden="true" className="menu-icon" />
          </button>

          {/* T-04 每日回顾：纯前端聚合，移动端保留 */}
          <button
            type="button"
            className="icon-button"
            onClick={onOpenReview}
            aria-label="每日回顾"
            title="每日回顾"
          >
            <ClipboardList aria-hidden="true" className="menu-icon" />
          </button>
        </div>

        {/* 分组二：应用操作（主题 / 同步状态 / 更多）。桌面 display:contents；移动端主行。 */}
        <div className="header-app">
          <div className="tool-group tool-group--app">
            <button
              type="button"
              className="icon-button theme-toggle-btn"
              onClick={onThemeToggle}
              aria-label="切换主题"
              title="切换主题"
            >
              <Sun aria-hidden="true" className="theme-icon sun" />
              <Moon aria-hidden="true" className="theme-icon moon" />
            </button>

            {syncStatus?.configured && (
              <button
                type="button"
                className={`icon-button sync-status-button state-${syncStatus.state}`}
                onClick={() => onOpenSettings("sync")}
                aria-label={syncLabel}
                title={syncLabel}
              >
                <SyncIcon
                  aria-hidden="true"
                  className={`sync-status-icon ${syncStatus.state === "syncing" ? "is-spinning" : ""}`}
                />
                {syncStatus.conflictCount > 0 && (
                  <span className="sync-status-count">
                    {Math.min(syncStatus.conflictCount, 99)}
                  </span>
                )}
              </button>
            )}

            <div className="menu-anchor" ref={menuAnchorRef}>
              <button
                type="button"
                className={`icon-button menu-toggle-btn ${menuOpen ? "active" : ""}`}
                onClick={onMenuToggle}
                aria-label="更多设置"
                aria-expanded={menuOpen}
              >
                <MoreHorizontal aria-hidden="true" className="menu-icon" />
              </button>
              {menuPresence.rendered && (
                <ViewMenu
                  layout={showLayoutControls ? layout : undefined}
                  showCompleted={showCompleted}
                  manualSort={manualSort}
                  presence={menuPresence.phase}
                  onLayoutChange={
                    showLayoutControls ? handleLayoutSelect : undefined
                  }
                  onShowCompletedChange={handleShowCompletedToggle}
                  onToggleManualSort={onToggleManualSort}
                  onOpenSettings={() => onOpenSettings()}
                  onOpenStats={onOpenStats}
                />
              )}
            </div>
          </div>
        </div>

        <div className="header-task-actions" role="group" aria-label="任务操作">
          {showLayoutControls && onOpenCreate && (
            <button
              type="button"
              className="icon-button header-create-button"
              onClick={onOpenCreate}
              aria-label="新建事项"
              title="新建事项（Ctrl+N）"
            >
              <Plus aria-hidden="true" className="menu-icon" />
            </button>
          )}
          <button
            type="button"
            className="icon-button header-search-button"
            onClick={onOpenSearch}
            aria-haspopup="dialog"
            aria-keyshortcuts="Control+F"
            aria-label="搜索任务"
            title="搜索任务（Ctrl+F）"
          >
            <Search aria-hidden="true" className="menu-icon" />
          </button>
        </div>
      </div>
      {desktop && (
        <HoverFrame targetSelector=".header-actions .icon-button:not(:disabled), .mobile-nav-toggle:not(:disabled)" />
      )}
    </header>
  );
}
