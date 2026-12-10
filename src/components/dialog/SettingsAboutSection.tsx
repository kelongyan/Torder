import { useEffect, useState } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { isMobile } from "../../utils/platform";
import { checkForUpdate, getAppInfo } from "../../services/appService";
import { normalizeError } from "../../utils/normalizeError";
import type { AppInfo, UpdateInfo } from "../../types/settings";

type UpdateState =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "none" }
  | { state: "error"; message: string };

export function SettingsAboutSection({
  updateInfo,
  onOpenUpdateDialog,
}: {
  updateInfo: UpdateInfo | null;
  onOpenUpdateDialog: (info: UpdateInfo) => void;
}) {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [updateState, setUpdateState] = useState<UpdateState>({
    state: "idle",
  });

  useEffect(() => {
    let cancelled = false;
    void getAppInfo()
      .then((info) => {
        if (!cancelled) setAppInfo(info);
      })
      .catch(() => {
        if (!cancelled) setAppInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCheckUpdate() {
    if (updateState.state === "checking") return;
    setUpdateState({ state: "checking" });
    try {
      const info = await checkForUpdate();
      if (info.hasUpdate) {
        setUpdateState({ state: "idle" });
        onOpenUpdateDialog(info);
      } else {
        setUpdateState({ state: "none" });
      }
    } catch (error) {
      setUpdateState({ state: "error", message: normalizeError(error) });
    }
  }

  const desktop = !isMobile();
  const checking = updateState.state === "checking";
  const error = updateState.state === "error" ? updateState.message : undefined;

  return (
    <section className="settings-section">
      {/* 单节面板：标题与面板大标题「关于」同名，省略区块标题行 */}
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-row-label">当前版本</span>
          {desktop && (
            <span
              className="settings-row-desc settings-version-status"
              role="status"
              title={error}
            >
              {updateState.state === "none" && "当前已是最新版本"}
              {error !== undefined && "检查更新失败，请重试"}
            </span>
          )}
        </div>
        <div className="settings-row-control">
          <span className="settings-version">
            {appInfo ? `v${appInfo.version}` : ""}
          </span>
          {desktop && (
            <button
              type="button"
              className="settings-ghost-button"
              aria-disabled={checking}
              onClick={() => void handleCheckUpdate()}
            >
              <RefreshCw
                aria-hidden="true"
                className={`icon-sm ${checking ? "is-spinning" : ""}`}
              />
              {checking
                ? "正在检查…"
                : error !== undefined
                  ? "重试检查"
                  : "检查更新"}
            </button>
          )}
        </div>
      </div>
      {desktop && updateInfo && (
        <button
          type="button"
          className="settings-row settings-row-nav"
          onClick={() => onOpenUpdateDialog(updateInfo)}
        >
          <span className="settings-row-label">
            查看更新 v{updateInfo.latestVersion}
          </span>
          <ChevronRight aria-hidden="true" className="settings-row-chevron" />
        </button>
      )}
    </section>
  );
}
