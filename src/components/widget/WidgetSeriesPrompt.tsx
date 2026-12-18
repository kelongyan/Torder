import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { normalizeError } from "../../utils/normalizeError";

const OFFER_TIMEOUT_MS = 8000;
const ENDED_TIMEOUT_MS = 1400;

type PromptMode = "offer" | "confirm" | "ending" | "ended";

export function WidgetSeriesPrompt({
  initialMode,
  completesCurrentTask,
  onConfirm,
  onDismiss,
}: {
  initialMode: "offer" | "confirm";
  completesCurrentTask: boolean;
  onConfirm: () => Promise<void>;
  onDismiss: () => void;
}) {
  const [mode, setMode] = useState<PromptMode>(initialMode);
  const [pointerInside, setPointerInside] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const paused = pointerInside || focusInside;

  useEffect(() => {
    if (mode === "ended") {
      const timer = window.setTimeout(onDismiss, ENDED_TIMEOUT_MS);
      return () => window.clearTimeout(timer);
    }
    if (mode !== "offer" || paused) return;
    const timer = window.setTimeout(onDismiss, OFFER_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [mode, onDismiss, paused]);

  useEffect(() => {
    if (mode === "confirm") cancelRef.current?.focus();
  }, [mode]);

  async function confirm() {
    if (mode === "ending") return;
    setError(null);
    setMode("ending");
    try {
      await onConfirm();
    } catch (nextError) {
      setError(normalizeError(nextError));
      setMode("confirm");
      return;
    }
    setMode("ended");
  }

  return (
    <section
      className={`widget-series-prompt is-${mode}`}
      data-tauri-drag-region="false"
      role={mode === "offer" || mode === "ended" ? "status" : "region"}
      aria-live={mode === "offer" || mode === "ended" ? "polite" : undefined}
      aria-label={
        mode === "offer"
          ? "循环任务已完成"
          : mode === "ended"
            ? "已结束后续循环，不会再生成新的提醒"
            : "结束后续循环"
      }
      onPointerEnter={() => setPointerInside(true)}
      onPointerLeave={() => setPointerInside(false)}
      onFocusCapture={() => setFocusInside(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocusInside(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && mode !== "ending") {
          event.preventDefault();
          onDismiss();
        }
      }}
    >
      {mode === "offer" && (
        <div className="widget-series-card">
          <div className="widget-series-offer">
            <span className="widget-series-check" aria-hidden="true">
              <Check />
            </span>
            <strong className="widget-series-copy">本次已完成</strong>
            <button
              type="button"
              className="widget-series-primary"
              onClick={() => setMode("confirm")}
            >
              结束后续循环
            </button>
          </div>
        </div>
      )}

      {mode === "ended" && (
        <div className="widget-series-card">
          <div className="widget-series-ended">
            <span className="widget-series-check" aria-hidden="true">
              <Check />
            </span>
            <strong>已结束后续循环</strong>
          </div>
        </div>
      )}

      {(mode === "confirm" || mode === "ending") && (
        <div className="widget-series-card">
          <div className="widget-series-confirm">
            <strong>结束后续循环？</strong>
            <p>
              {completesCurrentTask
                ? "本次会标记完成；其余待办将取消，之后不再生成。"
                : "其余待办将取消，之后不再生成新的提醒。"}
            </p>
            {error && (
              <span className="widget-series-error" role="alert">
                {error}
              </span>
            )}
            <div className="widget-series-actions">
              <button
                ref={cancelRef}
                type="button"
                className="widget-series-secondary"
                disabled={mode === "ending"}
                onClick={onDismiss}
              >
                取消
              </button>
              <button
                type="button"
                className="widget-series-primary is-confirming"
                disabled={mode === "ending"}
                onClick={() => void confirm()}
              >
                {mode === "ending" ? "处理中..." : "确认结束"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
