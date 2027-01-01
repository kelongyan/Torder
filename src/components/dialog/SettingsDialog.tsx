import { type Dispatch, type ReactNode, type SetStateAction, useState } from "react";
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  Cloud,
  DatabaseBackup,
  Info,
  Keyboard,
  Palette,
  RotateCcw,
  Search,
  Settings,
  Settings2,
  SlidersHorizontal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { DialogShell } from "./DialogShell";
import { ConfirmDialog } from "./ConfirmDialog";
import { usePresence } from "../../hooks/usePresence";
import type { PresencePhase } from "../../hooks/usePresence";
import type { ToastKind } from "../../types/ui";
import type { SyncStatus } from "../../types/sync";
import { isMobile } from "../../utils/platform";
import { resetAppSettings } from "../../services/settingsService";
import { HoverFrame } from "../common/HoverFrame";
import { SettingsSyncSection } from "./SettingsSyncSection";
import { SettingsDataSection } from "./SettingsDataSection";
import { SettingsAboutSection } from "./SettingsAboutSection";
import { SettingsPreferencesSection } from "./SettingsPreferencesSection";
import { SettingsDesktopSection } from "./SettingsDesktopSection";
import { SettingsAppearanceSection } from "./SettingsAppearanceSection";
import { SettingsDefaultsSection } from "./SettingsDefaultsSection";
import { SettingsNotificationsSection } from "./SettingsNotificationsSection";
import { SettingsShortcutsSection } from "./SettingsShortcutsSection";
import { SettingsAboutExtras } from "./SettingsAboutExtras";
import type {
  AppSettings,
  SettingsPanelId,
  UpdateInfo,
} from "../../types/settings";
import type { TaskList } from "../../types/database";

type SettingsPanel = SettingsPanelId;

const settingsPanels = [
  {
    id: "general",
    title: "常规",
    description: "启动视图、备份与回收站、桌面行为",
    descriptionMobile: "启动视图、回收站清理与逾期顺延",
    icon: Settings2,
    keywords: "启动视图 备份 回收站 清理 开机 桌面 便签 时钟",
  },
  {
    id: "appearance",
    title: "外观",
    description: "应用主题、强调色与字体",
    icon: Palette,
    keywords: "主题 深色 浅色 强调色 颜色 便签 冰蓝 磨砂 玻璃 签名 速记 分组 清单 启动视图 圆角",
  },
  {
    id: "defaults",
    title: "事项默认值",
    description: "新建事项的默认清单、截止与优先级，以及完成后的归位方式",
    descriptionMobile: "新建事项的默认清单、截止与优先级",
    icon: SlidersHorizontal,
    keywords: "默认清单 默认截止 默认优先级 速记 自然语言 新建 完成 归入已完成",
  },
  {
    id: "notifications",
    title: "提醒与通知",
    navTitle: "提醒",
    description: "系统通知、提示音与默认提前提醒",
    icon: Bell,
    keywords: "通知 提醒 提示音 声音 静音 到期",
  },
  {
    id: "sync",
    title: "WebDAV 同步",
    navTitle: "同步",
    description: "账号、自动同步、设备与冲突",
    icon: Cloud,
    keywords: "同步 webdav 账号 设备 冲突",
  },
  {
    id: "data",
    title: "数据与备份",
    navTitle: "数据",
    description: "备份、恢复、导入和导出",
    icon: DatabaseBackup,
    desktopOnly: true,
    keywords: "备份 恢复 导入 导出 数据",
  },
  {
    id: "shortcuts",
    title: "快捷键",
    description: "全局、事项与视图快捷键速查",
    icon: Keyboard,
    desktopOnly: true,
    keywords: "快捷键 键盘 ctrl 组合键",
  },
  {
    id: "about",
    title: "关于",
    description: "版本信息与更新",
    descriptionMobile: "版本信息与开源许可",
    icon: Info,
    keywords: "版本 更新 日志 许可 开源 关于",
  },
] satisfies Array<{
  id: SettingsPanel;
  title: string;
  navTitle?: string;
  description: string;
  /** 移动端描述（面板内容被裁剪后，描述也不能承诺桌面独有的项）。 */
  descriptionMobile?: string;
  icon: LucideIcon;
  desktopOnly?: boolean;
  keywords: string;
}>;

type PanelMeta = (typeof settingsPanels)[number];

function mobilePanelDescription(panel: PanelMeta): string {
  return panel.descriptionMobile ?? panel.description;
}

export function SettingsDialog({
  autoBackup,
  settings,
  lists,
  syncAutoEnabled,
  syncWifiOnly,
  externalSyncStatus,
  presence,
  activePanel,
  onActivePanelChange,
  onClose,
  onAutoBackupChange,
  onSettingsChange,
  onSyncAutoEnabledChange,
  onSyncWifiOnlyChange,
  onSyncStatusChange,
  onToast,
  onImportComplete,
  updateInfo,
  onOpenUpdateDialog,
}: {
  autoBackup: boolean;
  settings: AppSettings;
  lists: TaskList[];
  syncAutoEnabled: boolean;
  syncWifiOnly: boolean;
  externalSyncStatus: SyncStatus | null;
  presence: PresencePhase;
  /**
   * 当前面板。null = 移动端停在分类列表（桌面兜底到首个面板）。
   * 由 App 的 dialog 管理器持有，好让安卓系统返回能把二级面板当一层弹层退。
   */
  activePanel: SettingsPanel | null;
  onActivePanelChange: (panel: SettingsPanel | null) => void;
  onClose: () => void;
  onAutoBackupChange: (enabled: boolean) => void;
  onSettingsChange: Dispatch<SetStateAction<AppSettings>>;
  onSyncAutoEnabledChange: (enabled: boolean) => void;
  onSyncWifiOnlyChange: (enabled: boolean) => void;
  onSyncStatusChange: (status: SyncStatus) => void;
  onToast: (message: string, type: ToastKind) => void;
  onImportComplete: () => Promise<void>;
  updateInfo: UpdateInfo | null;
  onOpenUpdateDialog: (info: UpdateInfo) => void;
}) {
  const mobile = isMobile();
  const visiblePanels = settingsPanels.filter(
    (panel) => !panel.desktopOnly || !mobile,
  );
  const [resetRequested, setResetRequested] = useState(false);
  const resetConfirm = usePresence<boolean>(resetRequested, 220);
  const selectedMeta =
    visiblePanels.find((panel) => panel.id === activePanel) ?? null;

  async function handleResetConfirm() {
    try {
      const next = await resetAppSettings();
      onSettingsChange(next);
      onToast("已恢复默认设置", "success");
    } finally {
      setResetRequested(false);
    }
  }

  const resetConfirmDialog = (
    <ConfirmDialog
      state={
        resetConfirm.rendered
          ? {
              title: "恢复默认设置？",
              body: "主题、强调色与默认值恢复初始；任务与同步配置不受影响。",
              confirmText: "恢复默认",
              onConfirm: handleResetConfirm,
            }
          : null
      }
      presence={resetConfirm.phase}
      onClose={() => setResetRequested(false)}
    />
  );

  function renderPanelBody(meta: PanelMeta): ReactNode {
    return (
      <div className="settings-panel">
        {meta.id === "general" && (
          <>
            <SettingsPreferencesSection
              settings={settings}
              onSettingsChange={onSettingsChange}
              onToast={onToast}
            />
            <SettingsDesktopSection onToast={onToast} />
          </>
        )}

        {meta.id === "appearance" && (
          <SettingsAppearanceSection
            settings={settings}
            onSettingsChange={onSettingsChange}
            onToast={onToast}
          />
        )}

        {/* F2 · T-10 甲组：事项默认值 / 提醒与通知 / 快捷键转正 */}
        {meta.id === "defaults" && (
          <SettingsDefaultsSection
            settings={settings}
            lists={lists}
            onSettingsChange={onSettingsChange}
            onToast={onToast}
          />
        )}

        {meta.id === "notifications" && (
          <SettingsNotificationsSection
            settings={settings}
            onSettingsChange={onSettingsChange}
            onToast={onToast}
          />
        )}

        {meta.id === "shortcuts" && <SettingsShortcutsSection />}

        {meta.id === "sync" && (
          <SettingsSyncSection
            syncAutoEnabled={syncAutoEnabled}
            syncWifiOnly={syncWifiOnly}
            externalSyncStatus={externalSyncStatus}
            onSyncAutoEnabledChange={onSyncAutoEnabledChange}
            onSyncWifiOnlyChange={onSyncWifiOnlyChange}
            onSyncStatusChange={onSyncStatusChange}
            onToast={onToast}
          />
        )}

        {meta.id === "data" && !mobile && (
          <SettingsDataSection
            autoBackup={autoBackup}
            lists={lists}
            onAutoBackupChange={onAutoBackupChange}
            onClose={onClose}
            onToast={onToast}
            onImported={onImportComplete}
          />
        )}

        {meta.id === "about" && (
          <>
            <SettingsAboutSection
              updateInfo={updateInfo}
              onOpenUpdateDialog={onOpenUpdateDialog}
            />
            {/* F2 · T-11：更新日志 / 开源许可转正 */}
            <SettingsAboutExtras onToast={onToast} />
          </>
        )}
      </div>
    );
  }

  if (mobile) {
    return (
      <>
        <MobileSettings
          panels={visiblePanels}
          selected={selectedMeta}
          presence={presence}
          renderPanelBody={renderPanelBody}
          onSelect={onActivePanelChange}
          onRequestReset={() => setResetRequested(true)}
          onClose={onClose}
        />
        {resetConfirmDialog}
      </>
    );
  }

  const desktopMeta = selectedMeta ?? visiblePanels[0];

  return (
    <>
      <DialogShell
        title="设置"
        icon={Settings}
        width="840px"
        presence={presence}
        overlayClassName="settings-dialog settings-dialog-desktop"
        onClose={onClose}
      >
        <div className="settings-layout">
          <aside className="settings-sidebar" aria-label="设置分类">
            <nav
              className="settings-side-nav hover-frame-host"
              role="tablist"
              aria-label="设置分类"
            >
              {visiblePanels.map((panel) => {
                const Icon = panel.icon;
                const selected = panel.id === desktopMeta.id;
                return (
                  <button
                    key={panel.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={[
                      "settings-side-nav-item",
                      selected ? "is-active" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => onActivePanelChange(panel.id)}
                  >
                    <Icon aria-hidden="true" />
                    <span>
                      <strong>{panel.navTitle ?? panel.title}</strong>
                    </span>
                  </button>
                );
              })}
              <HoverFrame targetSelector=".settings-side-nav-item:not(:disabled)" />
            </nav>
          </aside>

          <div
            className="settings-content"
            role="tabpanel"
            aria-label={desktopMeta.title}
          >
            <h3 className="settings-content-head">{desktopMeta.title}</h3>
            <div key={desktopMeta.id} className="settings-content-scroll">
              {renderPanelBody(desktopMeta)}
            </div>
          </div>
        </div>

        <footer className="dialog-footer settings-footer">
          <button
            type="button"
            className="settings-reset-button"
            onClick={() => setResetRequested(true)}
          >
            <RotateCcw aria-hidden="true" className="icon-xs" />
            恢复默认设置
          </button>
          <button type="button" className="btn-secondary" onClick={onClose}>
            完成
          </button>
        </footer>
      </DialogShell>

      {/* 确认框必须是 DialogShell 的兄弟节点：.dialog-card 带 will-change: transform，
          会成为 fixed 后代的包含块，嵌在里面的浮层会被它的 overflow: hidden 裁掉。 */}
      {resetConfirmDialog}
    </>
  );
}

/**
 * 移动端设置：底部 sheet 内的两级流。
 *
 * 一级是分类列表（每行「图标 + 标题 + 说明 + chevron」，触摸目标 ≥ 56px），
 * 二级是面板正文，头部左侧图标槽换成返回按钮。这样做的原因是原来的横向
 * Tab 条在 390px 宽下要塞 6 个分类，每格只剩约 22px，图标与标题会互相压字；
 * 而分类列表是移动端惯用形态，也与「我的」页的 m-nav-row 语言一致。
 */
function MobileSettings({
  panels,
  selected,
  presence,
  renderPanelBody,
  onSelect,
  onRequestReset,
  onClose,
}: {
  panels: readonly PanelMeta[];
  selected: PanelMeta | null;
  presence: PresencePhase;
  renderPanelBody: (meta: PanelMeta) => ReactNode;
  onSelect: (panel: SettingsPanel | null) => void;
  onRequestReset: () => void;
  onClose: () => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");

  if (selected) {
    return (
      <DialogShell
        title={selected.title}
        icon={selected.icon}
        width="800px"
        presence={presence}
        overlayClassName="settings-dialog settings-dialog-mobile"
        leading={
          <button
            type="button"
            className="icon-button settings-m-back"
            aria-label="返回设置分类"
            onClick={() => onSelect(null)}
          >
            <ArrowLeft aria-hidden="true" />
          </button>
        }
        onClose={onClose}
      >
        <div className="settings-m-body">
          <p className="settings-m-panel-hint">
            {mobilePanelDescription(selected)}
          </p>
          {renderPanelBody(selected)}
        </div>
      </DialogShell>
    );
  }

  const query = searchQuery.trim().toLowerCase();
  const filteredPanels = query
    ? panels.filter((panel) =>
        `${panel.title} ${panel.navTitle ?? ""} ${panel.description} ${panel.keywords}`
          .toLowerCase()
          .includes(query),
      )
    : panels;

  return (
    <DialogShell
      title="设置"
      icon={Settings}
      width="800px"
      presence={presence}
      overlayClassName="settings-dialog settings-dialog-mobile"
      onClose={onClose}
    >
      <div className="settings-m-body">
        <label className="settings-search">
          <Search aria-hidden="true" className="icon-xs" />
          <input
            type="text"
            value={searchQuery}
            placeholder="搜索设置"
            aria-label="搜索设置"
            autoComplete="off"
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>
        {filteredPanels.length === 0 ? (
          <p className="settings-search-empty">没有匹配的设置项</p>
        ) : (
          <nav className="settings-m-list" aria-label="设置分类">
            {filteredPanels.map((panel) => {
              const Icon = panel.icon;
              return (
                <button
                  key={panel.id}
                  type="button"
                  className="settings-m-row"
                  onClick={() => onSelect(panel.id)}
                >
                  <span className="settings-m-row-icon">
                    <Icon aria-hidden="true" />
                  </span>
                  <span className="settings-m-row-copy">
                    <strong>{panel.title}</strong>
                    <span>{mobilePanelDescription(panel)}</span>
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="settings-m-row-chevron"
                  />
                </button>
              );
            })}
          </nav>
        )}
        {!query && (
          <button
            type="button"
            className="settings-m-reset"
            onClick={onRequestReset}
          >
            <RotateCcw aria-hidden="true" className="icon-xs" />
            恢复默认设置
          </button>
        )}
      </div>
    </DialogShell>
  );
}
