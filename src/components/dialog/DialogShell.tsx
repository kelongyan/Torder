import type { KeyboardEventHandler, ReactNode } from "react";
import { X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { PresencePhase } from "../../hooks/usePresence";

export function DialogShell({
  title,
  subtitle,
  icon: Icon,
  width,
  variant = "dialog",
  presence = "enter",
  overlayClassName,
  leading,
  children,
  onKeyDown,
  onClose,
}: {
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  width: string;
  /** B-04：dialog = 居中弹窗；drawer = 右侧抽屉（任务新建/编辑使用）。 */
  variant?: "dialog" | "drawer";
  presence?: PresencePhase;
  overlayClassName?: string;
  /** 替换头部左侧图标槽（移动端二级页用它放返回按钮）。 */
  leading?: ReactNode;
  children: ReactNode;
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
  onClose: () => void;
}) {
  return (
    <div
      className={[
        "dialog-overlay",
        variant === "drawer" ? "is-drawer" : "",
        presence === "exit" ? "is-exiting" : "is-entering",
        overlayClassName,
      ]
        .filter(Boolean)
        .join(" ")}
      role="presentation"
    >
      <section
        className={`dialog-card${variant === "drawer" ? " is-drawer" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={onKeyDown}
        style={{ maxWidth: width }}
      >
        <header className="dialog-header">
          {leading ?? (
            <span className="dialog-icon">
              <Icon aria-hidden="true" />
            </span>
          )}
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="关闭"
          >
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
