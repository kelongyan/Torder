import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  X,
} from "lucide-react";
import {
  isSameDay,
  pad,
  toDateKey,
  toLocalDateTimeValue,
} from "../../utils/taskDates";
import { usePresence } from "../../hooks/usePresence";

const weekdayLabels = ["一", "二", "三", "四", "五", "六", "日"];
const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "long",
  day: "numeric",
});
const weekdayFormatter = new Intl.DateTimeFormat("zh-CN", { weekday: "short" });
const quickTimes = ["09:00", "14:00", "18:00", "21:00"];
const hours = Array.from({ length: 24 }, (_, index) => index);
const minutes = Array.from({ length: 60 }, (_, index) => index);

export function TaskDateTimeField({
  value,
  onChange,
  label = "截止日期时间",
  variant = "default",
  validationMessage,
  hint,
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  variant?: "default" | "compact" | "date" | "deadline";
  validationMessage?: string;
  hint?: string;
}) {
  const errorId = useId();
  const pickerId = `${errorId}-picker`;
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dateOnly = variant === "date";
  const selectedDate = useMemo(
    () => getSafeDate(dateOnly && value ? `${value}T00:00` : value),
    [dateOnly, value],
  );
  const [open, setOpen] = useState(false);
  const pickerPresence = usePresence(open, 180);
  const [viewDate, setViewDate] = useState(
    () => new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1),
  );

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  const days = useMemo(() => buildMonthGrid(viewDate), [viewDate]);
  const selectedKey = value ? toDateKey(selectedDate) : "";
  const dateLabel = value ? dateFormatter.format(selectedDate) : "选择计划日期";

  function closePicker() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function togglePicker() {
    if (open) {
      setOpen(false);
      return;
    }

    setViewDate(
      new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1),
    );
    setOpen(true);
  }

  function selectDate(date: Date) {
    if (dateOnly) {
      onChange(toDateKey(date));
      closePicker();
      return;
    }
    const next = new Date(date);
    next.setHours(selectedDate.getHours(), selectedDate.getMinutes(), 0, 0);
    setViewDate(new Date(next.getFullYear(), next.getMonth(), 1));
    onChange(toLocalDateTimeValue(next));
  }

  function selectTime(hour: number, minute: number) {
    const next = new Date(selectedDate);
    next.setHours(hour, minute, 0, 0);
    onChange(toLocalDateTimeValue(next));
  }

  function moveMonth(offset: number) {
    setViewDate(
      (current) =>
        new Date(current.getFullYear(), current.getMonth() + offset, 1),
    );
  }

  return (
    <div
      ref={containerRef}
      className={`form-field date-time-field date-time-field--${variant}`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          closePicker();
        }
      }}
    >
      <span>{label}</span>
      <div className={`date-time-control ${value ? "has-value" : ""}`}>
        <button
          ref={triggerRef}
          type="button"
          className={`date-time-trigger ${variant === "compact" ? "date-time-compact-trigger" : ""} ${open ? "active" : ""}`}
          onClick={togglePicker}
          aria-label={`${label}：${value ? (dateOnly ? dateLabel : formatDateTimeLabel(value)) : "未设置"}`}
          aria-invalid={validationMessage ? true : undefined}
          aria-describedby={validationMessage ? errorId : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={pickerPresence.rendered ? pickerId : undefined}
        >
          {dateOnly ? (
            <>
              <CalendarDays aria-hidden="true" className="icon-sm" />
              <span className="date-only-value">{dateLabel}</span>
              {value && (
                <span className="date-only-weekday">
                  {weekdayFormatter.format(selectedDate)}
                </span>
              )}
            </>
          ) : variant === "deadline" ? (
            <>
              <Clock3 aria-hidden="true" className="icon-sm" />
              <span>
                {value ? formatCompactDateLabel(value) : "设置截止时间"}
              </span>
              {value && (
                <span className="deadline-time">
                  {formatCompactTimeLabel(value)}
                </span>
              )}
            </>
          ) : variant === "compact" ? (
            <>
              <span className="date-time-chip date-time-date-chip">
                <CalendarDays aria-hidden="true" className="icon-sm" />
                <span>{formatCompactDateLabel(value)}</span>
              </span>
              <span className="date-time-chip date-time-hour-chip">
                <Clock3 aria-hidden="true" className="icon-sm" />
                <span>{formatCompactTimeLabel(value)}</span>
              </span>
            </>
          ) : (
            <>
              <CalendarDays aria-hidden="true" className="icon-sm" />
              <span>
                <strong>{formatDateTimeLabel(value)}</strong>
                <small>{formatMonthHint(value)}</small>
              </span>
            </>
          )}
        </button>
        {value && !dateOnly && (
          <button
            type="button"
            className="date-time-clear"
            onClick={() => onChange("")}
            aria-label={
              variant === "deadline" ? "清除截止时间" : "清除截止日期"
            }
          >
            <X aria-hidden="true" />
          </button>
        )}
      </div>
      {hint && <span className="form-field-hint">{hint}</span>}
      {validationMessage && (
        <span className="form-field-error" id={errorId} role="alert">
          {validationMessage}
        </span>
      )}

      {pickerPresence.rendered && (
        <div
          id={pickerId}
          className={`date-picker-panel ${pickerPresence.className}`}
          role="dialog"
          aria-label={`选择${label}`}
          aria-hidden={!open}
        >
          <div>
            <div className="date-picker-toolbar">
              <button
                type="button"
                className="date-picker-nav"
                onClick={() => moveMonth(-1)}
                aria-label="上个月"
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <strong>{formatMonthTitle(viewDate)}</strong>
              <button
                type="button"
                className="date-picker-nav"
                onClick={() => moveMonth(1)}
                aria-label="下个月"
              >
                <ChevronRight aria-hidden="true" />
              </button>
            </div>

            <div className="date-picker-grid" aria-label="日期">
              {weekdayLabels.map((label) => (
                <span key={label} className="date-picker-weekday">
                  {label}
                </span>
              ))}
              {days.map((day) => (
                <button
                  key={day.key}
                  type="button"
                  className={[
                    "date-picker-day",
                    day.inMonth ? "" : "muted",
                    day.isToday ? "today" : "",
                    day.key === selectedKey ? "selected" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  aria-label={dateFormatter.format(day.date)}
                  aria-pressed={day.key === selectedKey}
                  onClick={() => selectDate(day.date)}
                >
                  {day.date.getDate()}
                </button>
              ))}
            </div>
            {dateOnly && (
              <div className="date-only-actions">
                <button type="button" onClick={() => selectDate(new Date())}>
                  今天
                </button>
                {value && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange("");
                      closePicker();
                    }}
                  >
                    清除
                  </button>
                )}
              </div>
            )}
          </div>

          {!dateOnly && (
            <div className="date-picker-time">
              <div className="date-picker-time-title">
                <Clock3 aria-hidden="true" className="icon-sm" />
                <span>时间</span>
              </div>
              <div className="time-select-row">
                <label>
                  <span>时</span>
                  <select
                    value={String(selectedDate.getHours())}
                    onChange={(event) =>
                      selectTime(
                        Number(event.target.value),
                        selectedDate.getMinutes(),
                      )
                    }
                  >
                    {hours.map((hour) => (
                      <option key={hour} value={hour}>
                        {pad(hour)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>分</span>
                  <select
                    value={String(selectedDate.getMinutes())}
                    onChange={(event) =>
                      selectTime(
                        selectedDate.getHours(),
                        Number(event.target.value),
                      )
                    }
                  >
                    {minutes.map((minute) => (
                      <option key={minute} value={minute}>
                        {pad(minute)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="quick-time-row">
                {quickTimes.map((time) => {
                  const [hour, minute] = time.split(":").map(Number);
                  const active =
                    selectedDate.getHours() === hour &&
                    selectedDate.getMinutes() === minute;
                  return (
                    <button
                      key={time}
                      type="button"
                      className={active ? "active" : ""}
                      onClick={() => selectTime(hour, minute)}
                    >
                      {time}
                    </button>
                  );
                })}
              </div>
              <div className="date-picker-actions">
                <button type="button" onClick={() => onChange("")}>
                  清除
                </button>
                <button type="button" onClick={() => selectDate(new Date())}>
                  今天
                </button>
                <button type="button" className="primary" onClick={closePicker}>
                  完成
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function buildMonthGrid(month: Date) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(firstDay);
  gridStart.setDate(firstDay.getDate() - mondayOffset);

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    return {
      date,
      key: toDateKey(date),
      inMonth: date.getMonth() === month.getMonth(),
      isToday: isSameDay(date, new Date()),
    };
  });
}

function getSafeDate(value: string): Date {
  const date = value ? new Date(value) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function formatDateTimeLabel(value: string): string {
  if (!value) return "选择截止日期时间";
  const date = getSafeDate(value);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  const dateLabel = isSameDay(date, today)
    ? "今天"
    : isSameDay(date, tomorrow)
      ? "明天"
      : `${date.getFullYear()}年${pad(date.getMonth() + 1)}月${pad(date.getDate())}日`;

  return `${dateLabel} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatMonthHint(value: string): string {
  if (!value) return "未设置截止时间";
  const date = getSafeDate(value);
  return formatMonthTitle(date);
}

function formatMonthTitle(date: Date): string {
  return `${date.getFullYear()}年${pad(date.getMonth() + 1)}月`;
}

function formatCompactDateLabel(value: string): string {
  if (!value) return "日期";
  const date = getSafeDate(value);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (isSameDay(date, today)) return "今天";
  if (isSameDay(date, tomorrow)) return "明天";
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

function formatCompactTimeLabel(value: string): string {
  if (!value) return "时间";
  const date = getSafeDate(value);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
