import { Lock, RotateCcw, Unlock, X } from "lucide-react";

export function WidgetHeader({
  title,
  titleHint,
  dateCaption,
  showDateNav,
  isAnchored,
  locked,
  onPrev,
  onNext,
  onBackToToday,
  onToggleLock,
  onClose,
}: {
  title: string;
  titleHint?: string;
  dateCaption?: string;
  showDateNav: boolean;
  isAnchored: boolean;
  locked: boolean;
  onPrev: () => void;
  onNext: () => void;
  onBackToToday: () => void;
  onToggleLock: () => void;
  onClose: () => void;
}) {
  return (
    <header className="widget-header">
      <div className="widget-header-left">
        {showDateNav && (
          <>
            <button
              type="button"
              className="widget-icon-btn widget-date-nav"
              aria-label="上一天"
              title="上一天"
              onMouseDown={(event) => event.preventDefault()}
              onClick={onPrev}
            >
              ‹
            </button>
            <button
              type="button"
              className="widget-icon-btn widget-date-nav"
              aria-label="下一天"
              title="下一天"
              onMouseDown={(event) => event.preventDefault()}
              onClick={onNext}
            >
              ›
            </button>
            {isAnchored && (
              <button
                type="button"
                className="widget-icon-btn widget-back-today"
                aria-label="回到今天"
                title="回到今天"
                onMouseDown={(event) => event.preventDefault()}
                onClick={onBackToToday}
              >
                <RotateCcw aria-hidden="true" />
              </button>
            )}
          </>
        )}
      </div>
      <div className="widget-header-center">
        <h1 className="widget-title" title={titleHint ?? title}>
          {title}
        </h1>
        {dateCaption && (
          <span className="widget-date-caption" title={titleHint}>
            {dateCaption}
          </span>
        )}
      </div>
      <div className="widget-header-actions">
        <button
          type="button"
          className={`widget-icon-btn widget-lock-btn ${locked ? "is-active" : ""}`.trim()}
          aria-label={locked ? "解除固定便签" : "固定便签"}
          title={locked ? "便签已固定位置与大小（点击解除）" : "固定便签位置与大小"}
          aria-pressed={locked}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onToggleLock}
        >
          {locked ? <Lock aria-hidden="true" /> : <Unlock aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="widget-icon-btn widget-close-btn"
          aria-label="隐藏小窗"
          title="隐藏便签"
          onMouseDown={(event) => event.preventDefault()}
          onClick={onClose}
        >
          <X aria-hidden="true" strokeWidth={2} />
        </button>
      </div>
    </header>
  );
}
