import { reminderOptions } from "../../constants/reminderConfig";
import { saveAppSetting } from "../../services/settingsService";
import { sendNoticeStrict } from "../../services/noticeService";
import type { AppSettings } from "../../types/settings";
import type { ToastKind } from "../../types/ui";
import { isMobile } from "../../utils/platform";
import { BellRing } from "lucide-react";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { Select, type SelectOption } from "../common/Select";

/**
 * F2 · T-10 甲组：提醒与通知 pane（原灰显结构转正）。
 * 「默认提前提醒」自偏好 pane 迁入（方案书 §5.1 定稿）。
 * 「每日回顾提醒」「专注时段免打扰」随乙组（阶段 D）转正。
 */
/** 每日回顾提醒时刻：17:00–23:30，每 30 分钟一档。 */
const reviewTimeOptions: SelectOption<string>[] = Array.from(
  { length: 14 },
  (_, index) => {
    const minutes = (17 + index * 0.5) * 60;
    const hours = Math.floor(minutes / 60);
    const mins = Math.round(minutes % 60);
    const value = `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
    return { value, label: value };
  },
);

export function SettingsNotificationsSection({
  settings,
  onSettingsChange,
  onToast,
}: {
  settings: AppSettings;
  onSettingsChange: (settings: AppSettings) => void;
  onToast: (message: string, type: ToastKind) => void;
}) {
  async function savePreference<K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
    message: string,
  ) {
    try {
      await saveAppSetting(key, value);
      onSettingsChange({ ...settings, [key]: value });
      onToast(message, "success");
    } catch (error) {
      onToast(`设置保存失败: ${String(error)}`, "error");
    }
  }

  return (
    <section className="settings-section">
      {/* 单节面板：标题与面板大标题「提醒与通知」语义重复，省略区块标题行 */}
      {isMobile() && (
        <p className="settings-section-hint">
          移动端提醒在应用打开时补发，不做后台常驻。
        </p>
      )}
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-row-label">系统通知</span>
          <span className="settings-row-desc">
            关闭后所有任务提醒与本应用通知都不再弹出
          </span>
        </div>
        <div className="settings-row-control">
          <ToggleSwitch
            checked={settings.notificationsEnabled}
            label="系统通知"
            onChange={(next) =>
              void savePreference(
                "notificationsEnabled",
                next,
                next ? "已开启系统通知" : "已关闭系统通知",
              )
            }
          />
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-row-label">每日回顾提醒</span>
          <span className="settings-row-desc">到点提醒你过一遍今天的事项</span>
        </div>
        <div className="settings-row-control">
          <ToggleSwitch
            checked={settings.reviewReminderEnabled}
            label="每日回顾提醒"
            onChange={(next) =>
              void savePreference(
                "reviewReminderEnabled",
                next,
                next ? "已开启每日回顾提醒" : "已关闭每日回顾提醒",
              )
            }
          />
        </div>
      </div>
      {settings.reviewReminderEnabled && (
        <div className="settings-row">
          <span className="settings-row-label">提醒时刻</span>
          <div className="settings-row-control">
            <Select<string>
              value={settings.reviewReminderTime}
              options={reviewTimeOptions}
              onChange={(value) =>
                void savePreference(
                  "reviewReminderTime",
                  value,
                  "已更新提醒时刻",
                )
              }
              ariaLabel="每日回顾提醒时刻"
            />
          </div>
        </div>
      )}
      {/*
       * 阶段 D · T-10 乙组：专注时段免打扰。focusStore 在专注状态切换时把
       * focusDndUntil 写入 settings KV，Rust notifier 轮询读取并抑制任务提醒
       * （暂停语义：专注结束后下轮轮询补发）。
       */}
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-row-label">专注时段免打扰</span>
          <span className="settings-row-desc">
            专注期间暂停任务提醒，结束后自动补发
          </span>
        </div>
        <div className="settings-row-control">
          <ToggleSwitch
            checked={settings.focusDndEnabled}
            label="专注时段免打扰"
            onChange={(next) =>
              void savePreference(
                "focusDndEnabled",
                next,
                next ? "已开启专注免打扰" : "已关闭专注免打扰",
              )
            }
          />
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-row-label">通知声音</span>
          <span className="settings-row-desc">
            跟随 Windows 通知设置，应用不再单独模拟静音
          </span>
        </div>
        <div className="settings-row-control">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              void sendNoticeStrict(
                "今序测试通知",
                "如果你看到这条通知，任务提醒通道可用。",
              )
                .then(() => onToast("测试通知已发送", "success"))
                .catch((error) =>
                  onToast(`测试通知发送失败: ${String(error)}`, "error"),
                );
            }}
          >
            <BellRing aria-hidden="true" className="icon-sm" />
            发送测试通知
          </button>
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-row-label">默认提前提醒</span>
          <span className="settings-row-desc">新建事项时的默认提前量</span>
        </div>
        <div className="settings-row-control">
          <Select<number>
            value={settings.defaultReminderMinutes}
            options={reminderOptions}
            onChange={(value) =>
              void savePreference(
                "defaultReminderMinutes",
                value,
                "已更新默认提醒",
              )
            }
            ariaLabel="默认提前提醒"
          />
        </div>
      </div>
    </section>
  );
}
