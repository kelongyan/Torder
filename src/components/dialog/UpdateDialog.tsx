import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  X,
} from "lucide-react";
import { usePresence, type PresencePhase } from "../../hooks/usePresence";
import { ReleaseNotes } from "../common/ReleaseNotes";
import {
  downloadUpdate,
  launchInstallerAndExit,
  openDownloadPage,
  type DownloadEvent,
  type DownloadResult,
} from "../../services/appService";
import type { UpdateInfo } from "../../types/settings";
import { normalizeError } from "../../utils/normalizeError";

type Installer = Extract<DownloadResult, { status: "ready" }>;
type UpdateState =
  | DownloadEvent
  | { phase: "available" | "cancelling" | "cancelled" }
  | { phase: "ready" | "launching"; installer: Installer }
  | { phase: "downloadFailed"; message: string }
  | { phase: "installFailed"; message: string; installer: Installer };

const phaseLabels = {
  available: "发现新版本",
  connecting: "正在连接更新源",
  downloading: "正在下载更新",
  verifying: "正在校验安装包",
  cancelling: "正在取消下载",
  cancelled: "下载已取消",
  ready: "安装包已就绪",
  launching: "正在打开安装程序",
  downloadFailed: "下载更新失败",
  installFailed: "打开安装程序失败",
} satisfies Record<UpdateState["phase"], string>;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.floor(bytes)} B`;
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  return `${(bytes / 1024 ** i).toFixed(1)} ${units[i]}`;
}

export function UpdateDialog({
  open,
  updateInfo,
  currentVersion,
  onClose,
}: {
  open: boolean;
  updateInfo: UpdateInfo;
  currentVersion: string;
  onClose: () => void;
}) {
  const presence = usePresence(open, 160);
  const [state, setState] = useState<UpdateState>({ phase: "available" });
  const operation = useRef<AbortController | "install" | null>(null);

  useEffect(
    () => () => {
      if (operation.current instanceof AbortController)
        operation.current.abort();
    },
    [],
  );

  async function startDownload() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setState({ phase: "connecting" });
    try {
      const result = await downloadUpdate(
        updateInfo.downloadUrl,
        updateInfo.sha256,
        controller.signal,
        setState,
      );
      setState(
        result.status === "ready"
          ? { phase: "ready", installer: result }
          : { phase: "cancelled" },
      );
    } catch (error) {
      setState({ phase: "downloadFailed", message: normalizeError(error) });
    } finally {
      operation.current = null;
    }
  }

  function cancelDownload() {
    const controller = operation.current;
    if (!(controller instanceof AbortController) || controller.signal.aborted)
      return;
    setState({ phase: "cancelling" });
    controller.abort();
  }

  async function installUpdate() {
    if (
      operation.current ||
      (state.phase !== "ready" && state.phase !== "installFailed")
    )
      return;
    const { installer } = state;
    operation.current = "install";
    setState({ phase: "launching", installer });
    try {
      await launchInstallerAndExit(installer.installerPath);
      setState({ phase: "ready", installer });
      onClose();
    } catch (error) {
      setState({
        phase: "installFailed",
        installer,
        message: normalizeError(error),
      });
    } finally {
      operation.current = null;
    }
  }

  return (
    presence.rendered && (
      <UpdateWindow
        updateInfo={updateInfo}
        currentVersion={currentVersion}
        state={state}
        presence={presence.phase}
        onClose={onClose}
        onDownload={() => void startDownload()}
        onCancelDownload={cancelDownload}
        onInstall={() => void installUpdate()}
      />
    )
  );
}

function UpdateWindow({
  updateInfo,
  currentVersion,
  state,
  presence,
  onClose,
  onDownload,
  onCancelDownload,
  onInstall,
}: {
  updateInfo: UpdateInfo;
  currentVersion: string;
  state: UpdateState;
  presence: PresencePhase;
  onClose: () => void;
  onDownload: () => void;
  onCancelDownload: () => void;
  onInstall: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [readyOnOpen] = useState(() => state.phase === "ready");
  const phase = state.phase;
  const transferring =
    phase === "connecting" || phase === "downloading" || phase === "verifying";
  const downloading = transferring || phase === "cancelling";
  const installing = phase === "launching";
  const inert = presence === "exit";
  const canClose = !downloading && !installing && !inert;
  const canInstall = phase === "ready" || phase === "installFailed";
  const failed =
    state.phase === "downloadFailed" || state.phase === "installFailed";
  const verified = state.phase === "ready" && state.installer.verified;
  const total = state.phase === "downloading" ? state.totalBytes : 0;
  const percentage =
    state.phase === "downloading" && total > 0
      ? Math.min(100, (state.downloadedBytes / total) * 100)
      : undefined;
  const errorMessage = failed ? state.message : browserError;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    titleRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  async function openInBrowser() {
    setBrowserError(null);
    try {
      await openDownloadPage(updateInfo.downloadUrl);
    } catch (error) {
      setBrowserError(normalizeError(error));
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={`dialog-card update-dialog-card ${inert ? "is-exiting" : "is-entering"}`}
      onCancel={(event) => {
        event.preventDefault();
        if (canClose) onClose();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header className="dialog-header update-dialog-header">
        <div>
          <h2 id={titleId} ref={titleRef} tabIndex={-1}>
            软件更新
          </h2>
          <div
            className="update-version-line"
            aria-label={`从 v${currentVersion} 更新至 v${updateInfo.latestVersion}`}
          >
            <span>v{currentVersion}</span>
            <ArrowRight aria-hidden="true" className="icon-xs" />
            <strong>v{updateInfo.latestVersion}</strong>
          </div>
        </div>
        <button
          type="button"
          className="icon-button"
          disabled={!canClose}
          aria-label="关闭"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </header>

      <div className="update-dialog-body">
        <div className="update-state" data-phase={phase}>
          <div className="update-state-heading">
            <div role="status" className="update-state-label">
              {verified && (
                <Check
                  className={`update-verified-icon${readyOnOpen ? "" : " is-confirming"}`}
                  aria-hidden="true"
                />
              )}
              {phaseLabels[phase]}
            </div>
            {percentage !== undefined && (
              <span className="update-progress-number" aria-hidden="true">
                {Math.floor(percentage)}%
              </span>
            )}
          </div>
          <div className="update-track-slot">
            {transferring && (
              <div
                className="update-progress-track"
                role="progressbar"
                aria-label="下载进度"
                aria-valuenow={
                  phase === "verifying"
                    ? 100
                    : percentage === undefined
                      ? undefined
                      : Math.floor(percentage)
                }
              >
                <div
                  className="update-progress-fill"
                  data-indeterminate={
                    phase !== "verifying" && percentage === undefined
                  }
                  style={{
                    transform:
                      phase === "verifying"
                        ? "scaleX(1)"
                        : percentage === undefined
                          ? undefined
                          : `scaleX(${percentage / 100})`,
                  }}
                />
              </div>
            )}
          </div>
          <div className="update-state-detail">
            {state.phase === "downloading" && (
              <>
                <span>
                  {total > 0
                    ? `${formatBytes(state.downloadedBytes)} / ${formatBytes(total)}`
                    : `已下载 ${formatBytes(state.downloadedBytes)}`}
                </span>
                {state.speedBps > 0 && (
                  <span>{formatBytes(state.speedBps)}/s</span>
                )}
              </>
            )}
            {phase === "available" && <span>下载完成后可选择安装时间</span>}
            {phase === "cancelled" && <span>可以重新下载安装包</span>}
            {phase === "ready" && (
              <span>
                {verified ? "校验通过" : "安装包未校验"} · 安装时会关闭今序
              </span>
            )}
            {phase === "launching" && (
              <span>接下来由 Windows 安装程序继续</span>
            )}
            {phase === "downloadFailed" && (
              <span>
                {state.message.includes("校验失败")
                  ? "安装包校验失败，请重新下载"
                  : "可重试下载，或通过浏览器下载"}
              </span>
            )}
            {phase === "installFailed" && (
              <span>可以使用已下载的安装包重试</span>
            )}
            {errorMessage && (
              <details className="update-details update-error-details">
                <summary>
                  {failed ? "查看原因" : "未能打开浏览器"}
                  <ChevronDown aria-hidden="true" className="icon-xs" />
                </summary>
                <p>{errorMessage}</p>
              </details>
            )}
          </div>
        </div>

        {updateInfo.notes && (
          <details className="update-details" open>
            <summary>
              更新说明
              <ChevronDown aria-hidden="true" className="icon-xs" />
            </summary>
            <ReleaseNotes
              markdown={updateInfo.notes}
              className="update-release-notes"
            />
          </details>
        )}
      </div>

      <footer className="update-dialog-footer">
        <button
          type="button"
          className="update-link-btn"
          disabled={downloading || installing || inert}
          onClick={() => void openInBrowser()}
        >
          <ExternalLink size={12} aria-hidden="true" />
          浏览器下载
        </button>
        <div className="update-footer-actions">
          {downloading ? (
            <button
              type="button"
              className="btn-secondary"
              aria-disabled={phase === "cancelling"}
              onClick={onCancelDownload}
            >
              取消下载
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={!canClose}
                onClick={onClose}
              >
                {canInstall || installing ? "稍后安装" : "稍后"}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={installing || inert}
                onClick={canInstall ? onInstall : onDownload}
              >
                {!canInstall && !installing && (
                  <Download aria-hidden="true" className="icon-xs" />
                )}
                {phase === "installFailed"
                  ? "重试安装"
                  : canInstall || installing
                    ? "安装更新"
                    : phase === "downloadFailed"
                      ? "重试下载"
                      : "下载更新"}
              </button>
            </>
          )}
        </div>
      </footer>
    </dialog>
  );
}
