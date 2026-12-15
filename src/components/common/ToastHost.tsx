import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type { ToastAction, ToastMessage } from "../../types/ui";

interface ToastHostProps {
  toasts: ToastMessage[];
  onDismiss?: (id: number) => void;
  onPause?: (id: number) => void;
  onResume?: (id: number) => void;
  onActionError?: (error: unknown) => void;
}

function ToastActionButton({
  action,
  toastId,
  onDismiss,
  onActionError,
}: {
  action: ToastAction;
  toastId: number;
  onDismiss?: ToastHostProps["onDismiss"];
  onActionError?: ToastHostProps["onActionError"];
}) {
  return (
    <button
      type="button"
      className="toast-action"
      onClick={() => {
        onDismiss?.(toastId);
        void Promise.resolve()
          .then(() => action.onClick())
          .catch((error: unknown) => onActionError?.(error));
      }}
    >
      {action.label}
    </button>
  );
}

function ToastItem({
  toast,
  onDismiss,
  onPause,
  onResume,
  onActionError,
}: {
  toast: ToastMessage;
  onDismiss?: ToastHostProps["onDismiss"];
  onPause?: ToastHostProps["onPause"];
  onResume?: ToastHostProps["onResume"];
  onActionError?: ToastHostProps["onActionError"];
}) {
  const [pointerInside, setPointerInside] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  const shouldPause = pointerInside || focusInside;

  useEffect(() => {
    if (!onPause || !onResume) return;
    if (shouldPause) onPause(toast.id);
    else if (toast.paused) onResume(toast.id);
  }, [onPause, onResume, shouldPause, toast.id, toast.paused, toast.pulseKey]);

  const Icon =
    toast.type === "success"
      ? CheckCircle2
      : toast.type === "error"
        ? AlertCircle
        : Info;
  const pulseKey = toast.pulseKey ?? 0;

  return (
    <div
      className={`toast ${toast.type}${toast.leaving ? " is-leaving" : ""}`}
      role={toast.type === "error" ? "alert" : "status"}
      aria-atomic="true"
      data-paused={toast.paused ? "true" : undefined}
      style={{ "--toast-duration": `${toast.durationMs}ms` } as CSSProperties}
      onPointerEnter={() => setPointerInside(true)}
      onPointerLeave={() => setPointerInside(false)}
      onFocusCapture={() => setFocusInside(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocusInside(false);
        }
      }}
    >
      <div className="toast-body">
        <span
          key={pulseKey}
          className={`toast-icon${pulseKey > 0 ? " is-pulsing" : ""}`}
          aria-hidden="true"
        >
          <Icon />
        </span>
        <p className="toast-text">{toast.message}</p>
        {toast.actions.length === 1 && (
          <ToastActionButton
            action={toast.actions[0]}
            toastId={toast.id}
            onDismiss={onDismiss}
            onActionError={onActionError}
          />
        )}
        {onDismiss && (
          <button
            type="button"
            className="toast-close"
            aria-label="关闭提示"
            onClick={() => onDismiss(toast.id)}
          >
            <X className="icon-xs" />
          </button>
        )}
      </div>
      {toast.actions.length > 1 && (
        <div className="toast-actions">
          {toast.actions.map((action) => (
            <ToastActionButton
              key={action.label}
              action={action}
              toastId={toast.id}
              onDismiss={onDismiss}
              onActionError={onActionError}
            />
          ))}
        </div>
      )}
      <span
        key={`${toast.id}-${pulseKey}`}
        className="toast-progress"
        aria-hidden="true"
      />
    </div>
  );
}

export function ToastHost({
  toasts,
  onDismiss,
  onPause,
  onResume,
  onActionError,
}: ToastHostProps) {
  return (
    <div className="toast-host">
      {toasts.map((toast) => (
        <ToastItem
          key={toast.id}
          toast={toast}
          onDismiss={onDismiss}
          onPause={onPause}
          onResume={onResume}
          onActionError={onActionError}
        />
      ))}
    </div>
  );
}
