import { type KeyboardEvent, useCallback, useEffect, useState } from "react";
import { ChevronRight, Cloud, RefreshCw } from "lucide-react";
import type { ToastKind } from "../../types/ui";
import { usePresence } from "../../hooks/usePresence";
import {
  cleanupSyncHistory,
  exportSyncDiagnostics,
  getSyncStatus,
  listPendingSyncChanges,
  listSyncConflicts,
  listSyncDevices,
  pruneRevokedSyncDevices,
  removeSyncConfig,
  revokeSyncDevice,
  resolveSyncConflict,
  rotateSyncEncryption,
  runSync,
  rebindSyncCollection,
  saveSyncConfig,
  testSyncConnection,
} from "../../services/syncService";
import { getAttachmentTransferStatus } from "../../services/attachmentService";
import { upsertSetting } from "../../services/settingsService";
import type {
  InitialSyncMode,
  SyncChange,
  SyncConflict,
  SyncDevice,
  SyncRemoteInspection,
  SyncStatus,
} from "../../types/sync";
import type { AttachmentTransferStatus } from "../../types/database";
import { isMobile } from "../../utils/platform";
import { isTauri } from "@tauri-apps/api/core";
import { mergedConflictPayload } from "../../utils/syncConflict";
import { normalizeError } from "../../utils/normalizeError";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { SegmentedControl } from "../common/SegmentedControl";
import { SyncConflictPanel } from "./SyncConflictPanel";
import { SyncDevicesPanel } from "./SyncDevicesPanel";
import { SyncEncryptionCard } from "./SyncEncryptionCard";
import { SyncConfirmOverlay } from "./SyncConfirmOverlay";
import { SyncRotationDialog } from "./SyncRotationDialog";
import {
  attachmentSyncLabel,
  pendingQueueLabel,
  syncQueueBreakdown,
} from "./syncQueueSummary";

export function SettingsSyncSection({
  syncAutoEnabled,
  syncWifiOnly,
  externalSyncStatus,
  onSyncAutoEnabledChange,
  onSyncWifiOnlyChange,
  onSyncStatusChange,
  onToast,
}: {
  syncAutoEnabled: boolean;
  syncWifiOnly: boolean;
  externalSyncStatus: SyncStatus | null;
  onSyncAutoEnabledChange: (enabled: boolean) => void;
  onSyncWifiOnlyChange: (enabled: boolean) => void;
  onSyncStatusChange: (status: SyncStatus) => void;
  onToast: (message: string, type: ToastKind) => void;
}) {
  const mobile = isMobile();
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[]>([]);
  const [mergeChoices, setMergeChoices] = useState<
    Record<string, Record<string, "local" | "remote">>
  >({});
  const [syncDevices, setSyncDevices] = useState<SyncDevice[]>([]);
  const [syncServerUrl, setSyncServerUrl] = useState("");
  const [syncRemotePath, setSyncRemotePath] = useState(".torder");
  const [syncUsername, setSyncUsername] = useState("");
  const [syncDeviceName, setSyncDeviceName] = useState("");
  const [syncPassword, setSyncPassword] = useState("");
  const [syncEncryptionEnabled, setSyncEncryptionEnabled] = useState(false);
  const [syncEncryptionPassword, setSyncEncryptionPassword] = useState("");
  const [syncEncryptionPasswordConfirm, setSyncEncryptionPasswordConfirm] =
    useState("");
  const [syncSetupStep, setSyncSetupStep] = useState<1 | 2 | 3>(1);
  const [syncInitialMode, setSyncInitialMode] =
    useState<InitialSyncMode>("merge");
  const [syncInspection, setSyncInspection] =
    useState<SyncRemoteInspection | null>(null);
  const [syncInspectionKey, setSyncInspectionKey] = useState("");
  const [syncRemoteConfirmed, setSyncRemoteConfirmed] = useState(false);
  const [editingConnection, setEditingConnection] = useState(false);
  const [connectionOptionsOpen, setConnectionOptionsOpen] = useState(false);
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  // A-02/A-03：维护面板打开时拉取同步队列明细与附件同步状态，关闭后保留上次结果。
  const [pendingSyncChanges, setPendingSyncChanges] = useState<
    SyncChange[] | null
  >(null);
  const [attachmentStatus, setAttachmentStatus] =
    useState<AttachmentTransferStatus | null>(null);
  const [connectionIssue, setConnectionIssue] = useState<string | null>(null);
  const [pendingSyncRemoval, setPendingSyncRemoval] = useState(false);
  const [pendingSyncRebind, setPendingSyncRebind] = useState(false);
  const [pendingDeviceRevoke, setPendingDeviceRevoke] =
    useState<SyncDevice | null>(null);
  const [pendingSyncCleanup, setPendingSyncCleanup] = useState(false);
  const [pendingSyncRotation, setPendingSyncRotation] = useState(false);
  const [syncRotationPassword, setSyncRotationPassword] = useState("");
  const [syncRotationPasswordConfirm, setSyncRotationPasswordConfirm] =
    useState("");
  const [syncBusy, setSyncBusy] = useState<
    "test" | "save" | "run" | "remove" | "rotate" | null
  >(null);

  // 确认浮层统一走 usePresence（rendered + phase），避免裸条件渲染缺失退场动画
  const syncRemovalPresence = usePresence(pendingSyncRemoval, 280);
  const syncRebindPresence = usePresence(pendingSyncRebind, 280);
  const deviceRevokePresence = usePresence(pendingDeviceRevoke, 280);
  const syncRotationPresence = usePresence(pendingSyncRotation, 280);
  const syncCleanupPresence = usePresence(pendingSyncCleanup, 280);

  const applySyncStatus = useCallback(
    (status: SyncStatus, syncForm = false) => {
      setSyncStatus(status);
      onSyncStatusChange(status);
      if (!syncForm) return;

      setSyncServerUrl(status.serverUrl ?? "");
      setSyncRemotePath(status.remotePath ?? ".torder");
      setSyncUsername(status.username ?? "");
      setSyncDeviceName(status.deviceName ?? "");
      setSyncEncryptionEnabled(status.encryptionEnabled);
      if (!status.configured) {
        setSyncPassword("");
        setSyncEncryptionPassword("");
        setSyncEncryptionPasswordConfirm("");
        setSyncInspection(null);
        setSyncInspectionKey("");
        setSyncRemoteConfirmed(false);
        setSyncSetupStep(1);
        setSyncInitialMode("merge");
      }
    },
    [onSyncStatusChange],
  );

  useEffect(() => {
    void getSyncStatus()
      .then((status) => {
        applySyncStatus(status, true);
        if (status.conflictCount > 0) {
          void listSyncConflicts()
            .then(setSyncConflicts)
            .catch(() => setSyncConflicts([]));
        }
        if (mobile) {
          void listSyncDevices()
            .then(setSyncDevices)
            .catch(() => setSyncDevices([]));
        }
      })
      .catch(() => setConnectionIssue("无法读取同步配置，请重新打开设置。"));
  }, [applySyncStatus, mobile]);

  useEffect(() => {
    if (!externalSyncStatus) return;
    const timer = window.setTimeout(() => setSyncStatus(externalSyncStatus), 0);
    return () => window.clearTimeout(timer);
  }, [externalSyncStatus]);

  async function refreshSyncStatus(syncForm = false) {
    const status = await getSyncStatus();
    applySyncStatus(status, syncForm);
    const [conflicts, devices] = await Promise.all([
      status.conflictCount > 0 ? listSyncConflicts().catch(() => []) : [],
      mobile || maintenanceOpen ? listSyncDevices().catch(() => []) : null,
    ]);
    setSyncConflicts(conflicts);
    setMergeChoices((current) => {
      const active = new Set(conflicts.map((conflict) => conflict.id));
      return Object.fromEntries(
        Object.entries(current).filter(([id]) => active.has(id)),
      );
    });
    if (devices) setSyncDevices(devices);
    return status;
  }

  function updateMergeChoice(
    conflictId: string,
    field: string,
    choice: "local" | "remote",
  ) {
    setMergeChoices((current) => ({
      ...current,
      [conflictId]: { ...current[conflictId], [field]: choice },
    }));
  }

  async function handleResolveConflict(
    conflict: SyncConflict,
    resolution: "keepLocal" | "acceptRemote" | "merge" | "copy",
  ) {
    setSyncBusy("run");
    try {
      await resolveSyncConflict(
        conflict.id,
        resolution,
        resolution === "merge"
          ? mergedConflictPayload(conflict, mergeChoices)
          : undefined,
      );
      await refreshSyncStatus();
      const message =
        resolution === "keepLocal"
          ? "已保留本地版本"
          : resolution === "acceptRemote"
            ? "已接受远端版本"
            : resolution === "merge"
              ? "已合并保存冲突版本"
              : "已复制为新副本";
      onToast(message, "success");
    } catch (error) {
      onToast(`处理冲突失败: ${String(error)}`, "error");
    } finally {
      setSyncBusy(null);
    }
  }

  function reportConnectionIssue(message: string) {
    if (mobile) onToast(message, "error");
    else setConnectionIssue(message);
  }

  function validateSyncForm(): boolean {
    if (!syncServerUrl.trim() || !syncRemotePath.trim()) {
      reportConnectionIssue("请填写 WebDAV 地址和同步目录。");
      return false;
    }
    if (!syncServerUrl.trim().startsWith("https://")) {
      reportConnectionIssue("WebDAV 地址需要以 https:// 开头。");
      return false;
    }
    return true;
  }

  const encryptionKeyAvailable =
    syncStatus?.encryptionKeyAvailable === true &&
    (mobile ||
      !syncInspection?.encryptionKeyId ||
      syncInspection.encryptionKeyId === syncStatus.encryptionKeyId);
  const confirmEncryptionPassword =
    mobile || (!syncStatus?.configured && !syncInspection?.encryptionEnabled);

  function validateSyncEncryptionForm(): boolean {
    const enabled =
      syncEncryptionEnabled || syncInspection?.encryptionEnabled === true;
    if (!enabled) return true;
    const password = syncEncryptionPassword;
    const confirmation = syncEncryptionPasswordConfirm;
    if (!encryptionKeyAvailable && !password) {
      if (!mobile) setConnectionOptionsOpen(true);
      reportConnectionIssue("请输入加密密码。");
      return false;
    }
    if (password && password.length < 8) {
      reportConnectionIssue("加密密码至少 8 位。");
      return false;
    }
    if (confirmEncryptionPassword && password && password !== confirmation) {
      reportConnectionIssue("两次加密密码不一致。");
      return false;
    }
    if (confirmEncryptionPassword && !password && confirmation) {
      reportConnectionIssue("请先输入加密密码。");
      return false;
    }
    return true;
  }

  function handleSyncServerNext() {
    if (!syncServerUrl.trim() || !syncRemotePath.trim()) {
      onToast("填写地址和目录", "error");
      return;
    }
    if (!syncServerUrl.trim().startsWith("https://")) {
      onToast("WebDAV 需使用 HTTPS", "error");
      return;
    }
    if (!syncDeviceName.trim()) {
      onToast("填写设备名称", "error");
      return;
    }
    setSyncSetupStep(2);
  }

  async function handleTestSync() {
    if (!validateSyncForm()) return;
    setSyncBusy("test");
    try {
      const inspection = await testSyncConnection(
        syncServerUrl.trim(),
        syncUsername.trim(),
        syncRemotePath.trim(),
        syncPassword || undefined,
      );
      setSyncInspection(inspection);
      setSyncInspectionKey(currentSyncFormKey());
      setSyncRemoteConfirmed(false);
      if (inspection.encryptionEnabled) {
        setSyncEncryptionEnabled(true);
      }
      setSyncInitialMode(inspection.initialized ? "merge" : "upload");
      if (!syncStatus?.configured) setSyncSetupStep(3);
      onToast("连接检查通过", "success");
    } catch (error) {
      onToast(`连接测试失败: ${String(error)}`, "error");
    } finally {
      setSyncBusy(null);
    }
  }

  function handleSyncCredentialKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    if (syncStatus?.configured || syncSetupStep !== 2 || syncBusy !== null) {
      return;
    }
    event.preventDefault();
    void handleTestSync();
  }

  async function handleSaveSync() {
    if (!validateSyncForm()) return;
    if (!validateSyncEncryptionForm()) return;
    const formChanged = syncInspectionKey !== currentSyncFormKey();
    if (mobile && (formChanged || !syncInspection)) {
      onToast("先测试连接", "error");
      return;
    }
    if (
      mobile &&
      syncInspection?.requiresConfirmation &&
      !syncRemoteConfirmed
    ) {
      onToast("先确认目录", "error");
      return;
    }
    setSyncBusy("save");
    setConnectionIssue(null);
    const firstSetup = !syncStatus?.configured;
    const encryptionEnabled =
      syncEncryptionEnabled || syncInspection?.encryptionEnabled === true;
    try {
      const status = await saveSyncConfig(
        syncServerUrl.trim(),
        syncRemotePath.trim(),
        syncUsername.trim(),
        syncPassword || undefined,
        syncDeviceName.trim() || undefined,
        mobile
          ? syncRemoteConfirmed
          : !formChanged && syncInspection?.requiresConfirmation === true,
        encryptionEnabled,
        syncEncryptionPassword || undefined,
      );
      setSyncPassword("");
      setSyncEncryptionPassword("");
      setSyncEncryptionPasswordConfirm("");
      setSyncEncryptionEnabled(status.encryptionEnabled);
      applySyncStatus(status);
      if (!mobile) {
        setEditingConnection(false);
        invalidateSyncInspection();
      }
    } catch (error) {
      try {
        if (mobile) onToast(`保存同步失败: ${String(error)}`, "error");
        else {
          const message = normalizeError(error);
          if (
            message ===
              "remote sync directory requires explicit confirmation" ||
            message ===
              "remote sync collection requires end-to-end encryption" ||
            message === "sync encryption password is required on this device"
          ) {
            const inspection = await testSyncConnection(
              syncServerUrl.trim(),
              syncUsername.trim(),
              syncRemotePath.trim(),
              syncPassword || undefined,
            );
            setSyncInspection(inspection);
            setSyncInspectionKey(currentSyncFormKey());
            if (inspection.encryptionEnabled) {
              setSyncEncryptionEnabled(true);
              setConnectionOptionsOpen(true);
              if (
                message !==
                "remote sync directory requires explicit confirmation"
              ) {
                setConnectionIssue("远端已启用加密。请输入原来的加密密码。");
              }
            }
          } else
            setConnectionIssue(
              syncIssueMessage(error, "无法保存连接。请检查配置后重试。"),
            );
        }
      } catch (inspectionError) {
        setConnectionIssue(
          syncIssueMessage(inspectionError, "无法检查同步目录。请重试。"),
        );
      } finally {
        setSyncBusy(null);
      }
      return;
    }

    if (firstSetup) {
      setSyncBusy("run");
      try {
        await runSync(mobile ? syncInitialMode : undefined);
        const synced = await refreshSyncStatus();
        const action =
          mobile && syncInitialMode === "upload"
            ? "本机数据已上传"
            : mobile && syncInitialMode === "download"
              ? "远端数据已下载"
              : "两端数据已合并";
        onToast(
          synced.conflictCount > 0
            ? `${action}，有 ${synced.conflictCount} 项冲突待处理`
            : `${action}，首次同步完成`,
          synced.conflictCount > 0 ? "info" : "success",
        );
      } catch (error) {
        await refreshSyncStatus().catch(() => undefined);
        onToast(
          mobile
            ? `配置已保存，同步失败: ${String(error)}`
            : syncIssueMessage(error, "连接已保存。请重试同步。"),
          "error",
        );
      }
    } else {
      onToast("同步配置已保存", "success");
    }
    setSyncBusy(null);
  }

  function currentSyncFormKey(): string {
    return [
      syncServerUrl.trim(),
      syncRemotePath.trim(),
      syncUsername.trim(),
    ].join("|");
  }

  function invalidateSyncInspection() {
    setSyncInspection(null);
    setSyncInspectionKey("");
    setSyncRemoteConfirmed(false);
    setConnectionIssue(null);
  }

  function startEditingConnection() {
    if (!syncStatus) return;
    applySyncStatus(syncStatus, true);
    setSyncPassword("");
    setSyncEncryptionPassword("");
    setSyncEncryptionPasswordConfirm("");
    invalidateSyncInspection();
    setConnectionOptionsOpen(
      syncStatus.encryptionEnabled && !syncStatus.encryptionKeyAvailable,
    );
    setEditingConnection(true);
  }

  async function handleRunSync() {
    setSyncBusy("run");
    try {
      await runSync();
      const status = await refreshSyncStatus();
      onToast(
        status.conflictCount > 0 ? "同步完成，有冲突" : "同步完成",
        status.conflictCount > 0 ? "info" : "success",
      );
    } catch (error) {
      await refreshSyncStatus().catch(() => undefined);
      onToast(
        mobile
          ? `同步失败: ${String(error)}`
          : syncIssueMessage(error, "同步暂时失败，请重试。"),
        "error",
      );
    } finally {
      setSyncBusy(null);
    }
  }

  async function handleRebindSync() {
    setSyncBusy("run");
    try {
      await rebindSyncCollection();
      setPendingSyncRebind(false);
      const status = await refreshSyncStatus();
      onToast(
        status.conflictCount > 0
          ? "已重新绑定并同步，有冲突待处理"
          : "已重新绑定远端目录，本机数据已上传",
        status.conflictCount > 0 ? "info" : "success",
      );
    } catch (error) {
      await refreshSyncStatus().catch(() => undefined);
      onToast(syncIssueMessage(error, "重新绑定失败，请重试。"), "error");
    } finally {
      setSyncBusy(null);
    }
  }

  async function handleRemoveSync() {
    setSyncBusy("remove");
    try {
      await removeSyncConfig();
      setPendingSyncRemoval(false);
      setEditingConnection(false);
      setMaintenanceOpen(false);
      setConnectionOptionsOpen(false);
      setSyncPassword("");
      setSyncEncryptionPassword("");
      setSyncEncryptionPasswordConfirm("");
      setSyncEncryptionEnabled(false);
      await refreshSyncStatus(true);
      onToast("已移除同步配置", "info");
    } catch (error) {
      onToast(`移除同步配置失败: ${String(error)}`, "error");
    } finally {
      setSyncBusy(null);
    }
  }

  async function handleRevokeDevice() {
    if (!pendingDeviceRevoke) return;
    setSyncBusy("run");
    try {
      await revokeSyncDevice(pendingDeviceRevoke.id);
      setPendingDeviceRevoke(null);
      await refreshSyncStatus();
      onToast("设备已撤销", "info");
    } catch (error) {
      onToast(`撤销设备失败: ${String(error)}`, "error");
    } finally {
      setSyncBusy(null);
    }
  }

  async function handlePruneRevokedDevices() {
    setSyncBusy("run");
    try {
      const removed = await pruneRevokedSyncDevices();
      await refreshSyncStatus();
      onToast(
        removed > 0 ? `已清理 ${removed} 个已撤销设备` : "没有需要清理的设备",
        "info",
      );
    } catch (error) {
      onToast(`清理设备失败: ${String(error)}`, "error");
    } finally {
      setSyncBusy(null);
    }
  }

  async function handleCleanupHistory() {
    setSyncBusy("run");
    try {
      const result = await cleanupSyncHistory();
      setPendingSyncCleanup(false);
      await refreshSyncStatus();
      onToast(
        `已清理 ${result.changesRemoved} 条历史 · ${result.tombstonesRemoved} 个墓碑`,
        "info",
      );
    } catch (error) {
      onToast(`清理历史失败: ${String(error)}`, "error");
    } finally {
      setSyncBusy(null);
    }
  }

  async function handleRotateSyncEncryption() {
    if (!syncStatus?.configured) return;
    if (syncStatus.pendingChanges > 0) {
      onToast("先完成待上传变更", "error");
      return;
    }
    if (syncRotationPassword.length < 8) {
      onToast("新密码至少 8 位", "error");
      return;
    }
    if (syncRotationPassword !== syncRotationPasswordConfirm) {
      onToast("两次密码不一致", "error");
      return;
    }
    setSyncBusy("rotate");
    try {
      await rotateSyncEncryption(syncRotationPassword);
      setPendingSyncRotation(false);
      setSyncRotationPassword("");
      setSyncRotationPasswordConfirm("");
      await refreshSyncStatus();
      onToast("密钥已轮换", "success");
    } catch (error) {
      onToast("密钥轮换失败: " + String(error), "error");
    } finally {
      setSyncBusy(null);
    }
  }

  async function handleExportSyncDiagnostics() {
    setSyncBusy("run");
    try {
      const path = await exportSyncDiagnostics();
      onToast(`诊断已导出：${path}`, "success");
    } catch (error) {
      onToast(`导出诊断失败: ${String(error)}`, "error");
    } finally {
      setSyncBusy(null);
    }
  }

  async function handleSyncAutoToggle(enabled: boolean) {
    try {
      await upsertSetting("syncAutoEnabled", enabled);
      onSyncAutoEnabledChange(enabled);
      onToast(enabled ? "已开启自动同步" : "已暂停自动同步", "info");
    } catch (error) {
      onToast(`设置保存失败: ${String(error)}`, "error");
    }
  }

  async function handleSyncWifiOnlyToggle(enabled: boolean) {
    try {
      await upsertSetting("syncWifiOnly", enabled);
      onSyncWifiOnlyChange(enabled);
      onToast(enabled ? "仅 Wi-Fi 自动同步" : "已允许蜂窝同步", "info");
    } catch (error) {
      onToast(`设置保存失败: ${String(error)}`, "error");
    }
  }

  function syncPhaseLabel(phase: SyncStatus["phase"]): string {
    return phase === "download"
      ? "下载远端变更"
      : phase === "merge"
        ? "合并本地数据"
        : phase === "downloadBlobs"
          ? "下载附件"
          : phase === "upload"
            ? "上传本地变更"
            : "准备同步";
  }

  /** 首次同步方式的后果说明。 */
  function initialModeHint(
    mode: InitialSyncMode,
    status: SyncStatus | null,
  ): string {
    if (mode === "upload") {
      return syncInspection?.initialized
        ? "远端已有数据，此方式不可用"
        : "以本机数据建立远端集合";
    }
    if (mode === "download") {
      const pending = status?.pendingChanges ?? 0;
      return pending > 0
        ? `待上传 ${pending} 项，先把本机改动同步上去再选`
        : "以远端为准，本机不留存改动";
    }
    return "推荐：两边的改动都保留，逐项合并";
  }

  const initialModeDescription = initialModeHint(syncInitialMode, syncStatus);
  const configured = syncStatus?.configured === true;
  // 只有「远端集合与本机绑定不一致」才可能是目录被重置。协议不兼容（incompatible
  // 的另一条来源）重新绑定也没用，所以按钮按错误正文判定，不按状态枚举。
  const collectionMismatch =
    syncStatus?.lastError
      ?.toLowerCase()
      .includes("incompatible sync collection") === true;
  const busy = syncBusy !== null || syncStatus?.state === "syncing";
  const showingProgress = syncBusy === "run" || syncStatus?.state === "syncing";
  const serverRow = (
    <div className="settings-row">
      <label className="settings-row-label" htmlFor="sync-server-url">
        WebDAV 地址
      </label>
      <div className="settings-row-control">
        <input
          id="sync-server-url"
          type="url"
          inputMode="url"
          autoComplete="url"
          placeholder="https://…"
          value={syncServerUrl}
          readOnly={!mobile && configured}
          onChange={(event) => {
            setSyncServerUrl(event.target.value);
            invalidateSyncInspection();
          }}
        />
      </div>
    </div>
  );
  const connectionOptions = (
    <>
      <div className="settings-row">
        <label className="settings-row-label" htmlFor="sync-remote-path">
          远端目录
        </label>
        <div className="settings-row-control">
          <input
            id="sync-remote-path"
            type="text"
            value={syncRemotePath}
            readOnly={!mobile && configured}
            onChange={(event) => {
              setSyncRemotePath(event.target.value);
              invalidateSyncInspection();
            }}
          />
        </div>
      </div>
      <div className="settings-row">
        <label className="settings-row-label" htmlFor="sync-device-name">
          设备名称
        </label>
        <div className="settings-row-control">
          <input
            id="sync-device-name"
            type="text"
            maxLength={128}
            placeholder={mobile ? "设备名称" : "自动使用本机名称"}
            value={syncDeviceName}
            onChange={(event) => setSyncDeviceName(event.target.value)}
          />
        </div>
      </div>
    </>
  );
  const credentialRows = (
    <>
      <div className="settings-row">
        <label className="settings-row-label" htmlFor="sync-username">
          用户名
        </label>
        <div className="settings-row-control">
          <input
            id="sync-username"
            type="text"
            autoComplete="username"
            enterKeyHint="next"
            value={syncUsername}
            onChange={(event) => {
              setSyncUsername(event.target.value);
              invalidateSyncInspection();
            }}
          />
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-row-copy">
          <label className="settings-row-label" htmlFor="sync-password">
            应用密码
          </label>
          {syncStatus?.hasCredential && (
            <span id="sync-password-hint" className="settings-row-desc">
              留空沿用已保存的密码
            </span>
          )}
        </div>
        <div className="settings-row-control">
          <input
            id="sync-password"
            type="password"
            autoComplete="current-password"
            enterKeyHint="done"
            aria-describedby={
              syncStatus?.hasCredential ? "sync-password-hint" : undefined
            }
            value={syncPassword}
            onChange={(event) => {
              setSyncPassword(event.target.value);
              if (!mobile) invalidateSyncInspection();
            }}
            onKeyDown={mobile ? handleSyncCredentialKeyDown : undefined}
          />
        </div>
      </div>
    </>
  );
  const showEncryptionRows =
    mobile || !configured || (syncEncryptionEnabled && !encryptionKeyAvailable);
  const encryptionRows = showEncryptionRows && (
    <SyncEncryptionCard
      enabled={syncEncryptionEnabled}
      remoteEnabled={syncInspection?.encryptionEnabled}
      configured={configured}
      keyAvailable={encryptionKeyAvailable}
      password={syncEncryptionPassword}
      passwordConfirm={syncEncryptionPasswordConfirm}
      requireConfirmation={confirmEncryptionPassword}
      onEnabledChange={setSyncEncryptionEnabled}
      onPasswordChange={setSyncEncryptionPassword}
      onPasswordConfirmChange={setSyncEncryptionPasswordConfirm}
    />
  );
  const devicesPanel = (
    <SyncDevicesPanel
      devices={syncDevices}
      status={syncStatus}
      busy={busy}
      onRevokeRequest={setPendingDeviceRevoke}
      onPruneRevokedRequest={() => void handlePruneRevokedDevices()}
      onCleanupRequest={() => setPendingSyncCleanup(true)}
      onRotateRequest={() => setPendingSyncRotation(true)}
      onExport={() => void handleExportSyncDiagnostics()}
    />
  );
  const autoSyncRow = (
    <div className="settings-row">
      <div className="settings-row-copy">
        <span className="settings-row-label">自动同步</span>
        <span className="settings-row-desc">在后台同步任务改动</span>
      </div>
      <div className="settings-row-control">
        <ToggleSwitch
          checked={syncAutoEnabled}
          label="自动同步"
          disabled={busy}
          onChange={(next) => void handleSyncAutoToggle(next)}
        />
      </div>
    </div>
  );
  const conflictPanel = (
    <SyncConflictPanel
      conflicts={syncConflicts}
      mergeChoices={mergeChoices}
      busy={busy}
      onMergeChoice={updateMergeChoice}
      onResolve={(conflict, resolution) =>
        void handleResolveConflict(conflict, resolution)
      }
    />
  );
  const statusDetail = syncStatus
    ? [
        syncStatus.lastSyncAt
          ? `最近同步 ${formatSyncTime(syncStatus.lastSyncAt)}`
          : "尚未完成同步",
        syncStatus.pendingChanges > 0 &&
          `待上传 ${syncStatus.pendingChanges} 项`,
        syncStatus.conflictCount > 0 &&
          `${syncStatus.conflictCount} 项冲突待处理`,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const confirmationRequired = syncInspection?.requiresConfirmation === true;

  return (
    <>
      {!mobile ? (
        <section
          className="settings-section sync-desktop"
          aria-label="WebDAV 同步设置"
        >
          {!isTauri() ? (
            <p className="settings-section-hint">请在桌面应用中连接 WebDAV。</p>
          ) : !syncStatus ? (
            <p className="settings-section-hint" role="status">
              {connectionIssue ?? "正在读取同步配置…"}
            </p>
          ) : configured && !editingConnection ? (
            <>
              <div className="settings-row sync-overview">
                <div className="settings-row-copy" role="status">
                  <span
                    className={`settings-row-label sync-status-label${syncStatus.lastError ? " has-issue" : ""}`}
                  >
                    <Cloud aria-hidden="true" className="icon-sm" />
                    {showingProgress
                      ? syncPhaseLabel(syncStatus.phase)
                      : syncStatus.lastError
                        ? "同步待处理"
                        : "已连接"}
                  </span>
                  <span className="sync-status-detail">{statusDetail}</span>
                </div>
                <div className="settings-row-control">
                  <button
                    className="btn-primary"
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRunSync()}
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={`icon-sm${showingProgress ? " is-spinning" : ""}`}
                    />
                    {showingProgress ? "同步中…" : "立即同步"}
                  </button>
                </div>
              </div>
              {syncStatus.lastError && !showingProgress && (
                <p className="sync-issue" role="status">
                  {syncIssueMessage(
                    syncStatus.lastError,
                    "同步暂时失败。可重试，或在设备与维护中导出诊断。",
                  )}
                </p>
              )}
              {collectionMismatch && !showingProgress && (
                <button
                  className="settings-row settings-row-action"
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingSyncRebind(true)}
                >
                  <span className="settings-row-label">
                    远端目录已被重置，重新绑定
                  </span>
                </button>
              )}
              {autoSyncRow}
              <button
                className="settings-row settings-row-nav"
                type="button"
                disabled={busy}
                onClick={startEditingConnection}
              >
                <span className="settings-row-label">连接设置</span>
                <ChevronRight
                  aria-hidden="true"
                  className="settings-row-chevron"
                />
              </button>
              {conflictPanel}
              <details
                className="sync-disclosure"
                open={maintenanceOpen}
                onToggle={(event) => {
                  const open = event.currentTarget.open;
                  setMaintenanceOpen(open);
                  if (open) {
                    void listSyncDevices()
                      .then(setSyncDevices)
                      .catch(() => setSyncDevices([]));
                    void listPendingSyncChanges()
                      .then(setPendingSyncChanges)
                      .catch(() => setPendingSyncChanges([]));
                    void getAttachmentTransferStatus()
                      .then(setAttachmentStatus)
                      .catch(() => setAttachmentStatus(null));
                  }
                }}
              >
                <summary className="settings-row settings-row-nav">
                  <span className="settings-row-label">设备与维护</span>
                  <ChevronRight
                    aria-hidden="true"
                    className="settings-row-chevron"
                  />
                </summary>
                {maintenanceOpen && devicesPanel}
                {maintenanceOpen && (
                  <>
                    <div className="settings-row">
                      <span className="settings-row-label">待上传变更</span>
                      <span className="settings-row-value">
                        {pendingQueueLabel(pendingSyncChanges)}
                      </span>
                    </div>
                    {pendingSyncChanges && pendingSyncChanges.length > 0 && (
                      <p className="settings-section-hint">
                        {syncQueueBreakdown(pendingSyncChanges)}
                      </p>
                    )}
                    <div className="settings-row">
                      <span className="settings-row-label">附件同步</span>
                      <span className="settings-row-value">
                        {attachmentSyncLabel(attachmentStatus)}
                      </span>
                    </div>
                  </>
                )}
                <button
                  className="settings-row settings-row-action"
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingSyncRemoval(true)}
                >
                  <span className="settings-row-label">断开连接</span>
                </button>
              </details>
            </>
          ) : (
            <form
              className="sync-editor"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (!busy) void handleSaveSync();
              }}
            >
              <h3 className="settings-section-title">
                {configured ? "连接设置" : "连接 WebDAV"}
              </h3>
              <fieldset className="sync-editor-fields" disabled={busy}>
                {serverRow}
                {credentialRows}
                <details
                  className="sync-disclosure"
                  open={connectionOptionsOpen}
                  onToggle={(event) =>
                    setConnectionOptionsOpen(event.currentTarget.open)
                  }
                >
                  <summary className="settings-row settings-row-nav">
                    <span className="settings-row-label">高级选项</span>
                    <ChevronRight
                      aria-hidden="true"
                      className="settings-row-chevron"
                    />
                  </summary>
                  {connectionOptions}
                  {encryptionRows}
                </details>
                {syncInspection?.requiresConfirmation && (
                  <div className="sync-inspection" role="status">
                    <span className="sync-inspection-copy">
                      <strong>
                        {syncInspection.initialized
                          ? "请确认同步目录"
                          : "将在此处建立同步"}
                      </strong>
                      <span>{syncRemotePath.trim()}</span>
                      {syncInspection.unknownEntries.length > 0 && (
                        <span>
                          检测到其他项目（
                          {syncInspection.unknownEntries.join("、")}
                          ）。请确认这是要使用的目录。
                        </span>
                      )}
                    </span>
                  </div>
                )}
                {connectionIssue && (
                  <p className="sync-issue" role="alert">
                    {connectionIssue}
                  </p>
                )}
                {!configured && !confirmationRequired && !connectionIssue && (
                  <p className="settings-section-hint">
                    首次同步会合并本机和远端数据。
                  </p>
                )}
                <div className="settings-row sync-actions">
                  {configured && (
                    <button
                      className="settings-ghost-button"
                      type="button"
                      onClick={() => setEditingConnection(false)}
                    >
                      取消
                    </button>
                  )}
                  <button className="btn-primary" type="submit">
                    {syncBusy === "save"
                      ? "正在检查连接…"
                      : confirmationRequired
                        ? configured
                          ? "确认并保存"
                          : "确认并同步"
                        : configured
                          ? "保存连接"
                          : "连接并同步"}
                  </button>
                </div>
              </fieldset>
            </form>
          )}
        </section>
      ) : (
        <section className="settings-section">
          <h3 className="settings-section-title">
            <Cloud aria-hidden="true" className="icon-sm" />
            同步
          </h3>
          {syncStatus?.configured && (
            <p className="settings-section-hint">
              待上传 {syncStatus.pendingChanges} · 冲突{" "}
              {syncStatus.conflictCount}
            </p>
          )}
          {syncStatus?.state === "syncing" && (
            <div className="sync-progress" aria-label="同步阶段">
              <strong>{syncPhaseLabel(syncStatus.phase)}</strong>
              <div className="sync-progress-steps">
                {["download", "merge", "upload"].map((phase) => (
                  <span
                    key={phase}
                    className={syncStatus.phase === phase ? "is-current" : ""}
                  >
                    {phase === "download"
                      ? "下载"
                      : phase === "merge"
                        ? "合并"
                        : "上传"}
                  </span>
                ))}
              </div>
            </div>
          )}
          {!isTauri() ? (
            <div className="settings-status-note">浏览器模式不可用。</div>
          ) : (
            <div className="sync-config-grid">
              {!syncStatus?.configured && (
                <div className="sync-setup-steps" aria-label="同步设置进度">
                  {["服务器", "认证", "确认"].map((label, index) => (
                    <span
                      key={label}
                      className={
                        syncSetupStep === index + 1 ? "is-current" : ""
                      }
                    >
                      {index + 1}. {label}
                    </span>
                  ))}
                </div>
              )}
              {(configured || syncSetupStep === 1) && (
                <>
                  {serverRow}
                  {connectionOptions}
                </>
              )}
              {(configured || syncSetupStep === 2) && credentialRows}
              {(configured || syncSetupStep === 2 || syncSetupStep === 3) &&
                encryptionRows}
              {syncInspection &&
                (syncStatus?.configured || syncSetupStep === 3) && (
                  <div className="sync-inspection" role="status">
                    <span className="sync-inspection-copy">
                      <strong>
                        {syncInspection.initialized
                          ? "已发现同步集合"
                          : "将新建同步集合"}
                      </strong>
                      {syncInspection.unknownEntries.length > 0 && (
                        <span>
                          未知项目：{syncInspection.unknownEntries.join("、")}
                        </span>
                      )}
                    </span>
                    {syncInspection.requiresConfirmation && (
                      <label className="sync-confirm-row">
                        <input
                          type="checkbox"
                          checked={syncRemoteConfirmed}
                          onChange={(event) =>
                            setSyncRemoteConfirmed(event.target.checked)
                          }
                        />
                        <span>
                          <strong>确认服务器和目录</strong>
                          {mobile && (
                            <small>将使用当前目录作为同步集合。</small>
                          )}
                        </span>
                      </label>
                    )}
                  </div>
                )}
              {!syncStatus?.configured &&
                syncSetupStep === 3 &&
                syncInspection && (
                  <div className="settings-row">
                    <div className="settings-row-copy">
                      <span className="settings-row-label">首次同步</span>
                      <span className="settings-row-desc">
                        {initialModeDescription}
                      </span>
                    </div>
                    <div
                      className="settings-row-control is-wide"
                      title={initialModeDescription}
                    >
                      <SegmentedControl
                        value={syncInitialMode}
                        options={[
                          { value: "merge", label: "安全合并" },
                          {
                            value: "upload",
                            label: "上传本机",
                            disabled: syncInspection.initialized,
                          },
                          {
                            value: "download",
                            label: "下载远端",
                            disabled: (syncStatus?.pendingChanges ?? 0) > 0,
                          },
                        ]}
                        onChange={setSyncInitialMode}
                        ariaLabel="首次同步方式"
                      />
                    </div>
                  </div>
                )}
              <div className="settings-row sync-actions">
                {syncStatus?.configured ? (
                  <>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={syncBusy !== null}
                      onClick={() => void handleRunSync()}
                    >
                      <RefreshCw
                        aria-hidden="true"
                        className={`icon-sm ${
                          syncBusy === "run" ? "is-spinning" : ""
                        }`}
                      />
                      {syncBusy === "run" ? "同步中…" : "立即同步"}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={syncBusy !== null}
                      onClick={() => void handleTestSync()}
                    >
                      <Cloud aria-hidden="true" className="icon-sm" />
                      {syncBusy === "test" ? "测试中…" : "测试连接"}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={syncBusy !== null}
                      onClick={() => void handleSaveSync()}
                    >
                      {syncBusy === "save" ? "保存中…" : "保存"}
                    </button>
                    <button
                      type="button"
                      className="btn-danger-solid"
                      disabled={syncBusy !== null}
                      onClick={() => setPendingSyncRemoval(true)}
                    >
                      {syncBusy === "remove" ? "移除中…" : "移除"}
                    </button>
                  </>
                ) : syncSetupStep === 1 ? (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={syncBusy !== null}
                    onClick={handleSyncServerNext}
                  >
                    下一步
                  </button>
                ) : syncSetupStep === 2 ? (
                  <>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={syncBusy !== null}
                      onClick={() => setSyncSetupStep(1)}
                    >
                      返回
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={syncBusy !== null}
                      onClick={() => void handleTestSync()}
                    >
                      <Cloud aria-hidden="true" className="icon-sm" />
                      {syncBusy === "test" ? "测试中…" : "测试连接"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={syncBusy !== null}
                      onClick={() => setSyncSetupStep(2)}
                    >
                      返回
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={syncBusy !== null || !syncInspection}
                      onClick={() => void handleSaveSync()}
                    >
                      {syncBusy === "save"
                        ? "保存中…"
                        : syncBusy === "run"
                          ? "首次同步中…"
                          : "保存并同步"}
                    </button>
                  </>
                )}
              </div>
              {configured && autoSyncRow}
              {syncStatus?.configured && mobile && (
                <div className="settings-row">
                  <div className="settings-row-copy">
                    <span className="settings-row-label">
                      仅 Wi-Fi 自动同步
                    </span>
                    <span className="settings-row-desc">
                      移动网络下不自动同步
                    </span>
                  </div>
                  <div className="settings-row-control">
                    <ToggleSwitch
                      checked={syncWifiOnly}
                      label="仅 Wi-Fi 自动同步"
                      disabled={syncBusy !== null}
                      onChange={(next) => void handleSyncWifiOnlyToggle(next)}
                    />
                  </div>
                </div>
              )}
              {devicesPanel}
            </div>
          )}
          {syncStatus?.lastError && (
            <p className="settings-section-hint">
              同步失败：{syncStatus.lastError}
            </p>
          )}
          {conflictPanel}
        </section>
      )}

      <SyncConfirmOverlay
        rendered={syncRebindPresence.rendered}
        className={syncRebindPresence.className}
        title="重新绑定远端同步目录？"
        confirmLabel="重新绑定并同步"
        busy={syncBusy !== null}
        onCancel={() => setPendingSyncRebind(false)}
        onConfirm={() => void handleRebindSync()}
      >
        <p>
          仅当远端目录是空集合时才会执行：本机的任务、清单与附件不会改动，同步记录会按当前数据重建并整体上传到远端新目录。
        </p>
        <p>如果远端目录里还有别处同步来的数据，请改回原来的目录再试。</p>
      </SyncConfirmOverlay>
      <SyncConfirmOverlay
        rendered={syncRemovalPresence.rendered}
        className={syncRemovalPresence.className}
        title={mobile ? "确认移除同步配置?" : "断开 WebDAV 连接？"}
        confirmLabel={mobile ? "确认移除" : "断开连接"}
        danger
        busy={syncBusy !== null}
        onCancel={() => setPendingSyncRemoval(false)}
        onConfirm={() => void handleRemoveSync()}
      >
        <p>
          {mobile
            ? "删除本机同步配置，不影响远端数据。"
            : "将清除本机连接信息、待上传队列和冲突记录。"}
        </p>
      </SyncConfirmOverlay>
      <SyncConfirmOverlay
        rendered={
          deviceRevokePresence.rendered && Boolean(deviceRevokePresence.value)
        }
        className={deviceRevokePresence.className}
        title="确认撤销设备?"
        confirmLabel="确认撤销"
        danger
        busy={syncBusy !== null}
        onCancel={() => setPendingDeviceRevoke(null)}
        onConfirm={() => void handleRevokeDevice()}
      >
        <p>
          撤销 <strong>{deviceRevokePresence.value?.name}</strong>{" "}
          后不能继续同步。
        </p>
      </SyncConfirmOverlay>
      <SyncRotationDialog
        rendered={syncRotationPresence.rendered}
        className={syncRotationPresence.className}
        encryptionEnabled={syncStatus?.encryptionEnabled}
        password={syncRotationPassword}
        passwordConfirm={syncRotationPasswordConfirm}
        busy={syncBusy}
        onPasswordChange={setSyncRotationPassword}
        onPasswordConfirmChange={setSyncRotationPasswordConfirm}
        onCancel={() => {
          setPendingSyncRotation(false);
          setSyncRotationPassword("");
          setSyncRotationPasswordConfirm("");
        }}
        onConfirm={() => void handleRotateSyncEncryption()}
      />
      <SyncConfirmOverlay
        rendered={syncCleanupPresence.rendered}
        className={syncCleanupPresence.className}
        title="确认清理同步历史?"
        confirmLabel="确认清理"
        danger
        busy={syncBusy !== null}
        onCancel={() => setPendingSyncCleanup(false)}
        onConfirm={() => void handleCleanupHistory()}
      >
        <p>删除已确认的 30 天前历史，保留冲突记录。</p>
      </SyncConfirmOverlay>
    </>
  );
}

function formatSyncTime(time: string): string {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return time;
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function syncIssueMessage(error: unknown, fallback: string): string {
  const message = normalizeError(error).toLowerCase();
  if (
    message.includes("incompatible sync collection") ||
    message.includes("remote sync history moved backwards")
  ) {
    return "远端同步目录与本机记录不一致。请核对原 WebDAV 账号和目录，恢复原目录后再试。";
  }
  if (message.includes("remote sync collection is not empty")) {
    return "远端目录里已经有别的同步数据，不能重新绑定。请改回原来的目录再试。";
  }
  if (message.includes("remote sync collection still matches this device")) {
    return "远端目录与本机记录一致，无需重新绑定，直接同步即可。";
  }
  if (message.includes("remote sync collection is encrypted")) {
    return "远端目录已启用加密。请先在连接设置里输入原来的加密密码，再重新绑定。";
  }
  if (message.includes("trafficrateexhausted"))
    return "WebDAV 服务的流量额度已用完，请等额度恢复后再试。";
  if (
    message.includes("http 401") ||
    message.includes("http 403") ||
    message.includes("credential")
  ) {
    return "WebDAV 登录失败，请在连接设置中核对用户名和应用密码。";
  }
  if (message.includes("timed out") || message.includes("timeout"))
    return "WebDAV 连接超时，请检查网络后再试。";
  if (message.includes("sync is already running"))
    return "同步正在进行，请稍后再试。";
  if (message.includes("invalid webdav remote path"))
    return "同步目录无效，请填写 WebDAV 账户下的文件夹路径。";
  if (
    message.includes("invalid remote manifest") ||
    message.includes("unsupported sync") ||
    message.includes("incompatible sync")
  ) {
    return "远端同步数据无法读取，请检查所选目录和其他设备的今序版本。";
  }
  if (message.includes("configure the existing collection first")) {
    return "此目录尚未加密。请关闭当前加密选项，连接后可在设备与维护中启用。";
  }
  if (message.includes("encryption password"))
    return "请核对原有的加密密码后重试。";
  return fallback;
}
