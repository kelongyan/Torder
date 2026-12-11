import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { DEFAULT_LIST_COLOR } from "../../constants/listConfig";
import { priorityOptions } from "../../constants/taskConfig";
import {
  describeReminder,
  reminderOptions,
} from "../../constants/reminderConfig";
import type { RecurrenceFrequency, TaskList } from "../../types/database";
import { isMobile } from "../../utils/platform";
import type { TaskDraft } from "../../utils/taskHelpers";
import { toDateTimeLocal, toDateKey } from "../../utils/taskDates";
import { isWorkdayWeekdays } from "../../utils/recurringHelpers";
import { SegmentedControl } from "../common/SegmentedControl";
import { Select } from "../common/Select";
import { TaskDateField } from "./TaskDateField";
import { TaskDateTimeField } from "./TaskDateTimeField";
import { TaskTagField } from "./TaskTagField";

const repeatOptions = [
  { value: "none", label: "不重复" },
  { value: "daily", label: "每天" },
  { value: "workdays", label: "每个工作日" },
  { value: "weekly", label: "每周" },
  { value: "monthly", label: "每月" },
  { value: "quarterly", label: "每季度" },
];

const weekdayOptions = [
  { value: 1, label: "一" },
  { value: 2, label: "二" },
  { value: 3, label: "三" },
  { value: 4, label: "四" },
  { value: 5, label: "五" },
  { value: 6, label: "六" },
  { value: 0, label: "日" },
];

const aheadUnitOptions = [
  { value: "hours" as const, label: "小时" },
  { value: "days" as const, label: "天" },
];

export function TaskFormFields({
  draft,
  lists,
  onChange,
  onSubmit,
  titleInvalid,
  dueDateInvalid = false,
  recurrenceRequired = false,
  compactDateTime = false,
  showTags = true,
  showScheduledDate = true,
  layout = "default",
}: {
  draft: TaskDraft;
  lists: TaskList[];
  onChange: (draft: TaskDraft) => void;
  onSubmit?: () => void;
  titleInvalid?: boolean;
  dueDateInvalid?: boolean;
  recurrenceRequired?: boolean;
  compactDateTime?: boolean;
  showTags?: boolean;
  showScheduledDate?: boolean;
  layout?: "default" | "create";
}) {
  const titleId = useId();
  const [optionsOpen, setOptionsOpen] = useState(true);
  const frequency = draft.recurrenceFrequency;
  const repeatValue =
    frequency === "weekly" &&
    draft.recurrenceInterval === 1 &&
    isWorkdayWeekdays(draft.recurrenceWeekdays)
      ? "workdays"
      : (frequency ?? "none");
  const recurrenceMode = recurrenceRequired || Boolean(frequency);
  const parsedDue = draft.dueAt ? new Date(draft.dueAt) : null;
  const dueIsFuture = Boolean(
    parsedDue &&
      !Number.isNaN(parsedDue.getTime()) &&
      toDateKey(parsedDue) > toDateKey(new Date()),
  );
  const createLayout = layout === "create";
  const tagsVisible = showTags && !(createLayout && frequency);

  const titleField = (
    <div className="form-title-field">
      {createLayout && <label htmlFor={titleId}>任务名称</label>}
      <input
        id={titleId}
        autoFocus={!isMobile()}
        value={draft.title}
        onChange={(event) => onChange({ ...draft, title: event.target.value })}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.nativeEvent.isComposing &&
            onSubmit
          ) {
            event.preventDefault();
            onSubmit();
          }
        }}
        className={titleInvalid ? "invalid" : ""}
        autoComplete={createLayout ? "off" : undefined}
        aria-label={createLayout ? undefined : "任务名称"}
        aria-invalid={titleInvalid || undefined}
        aria-describedby={titleInvalid ? `${titleId}-error` : undefined}
        placeholder={
          createLayout ? "输入要做的事，例如：整理本周周报数据" : "任务名称"
        }
      />
      {titleInvalid && (
        <span id={`${titleId}-error`} className="form-title-error" role="alert">
          任务名称不能为空
        </span>
      )}
    </div>
  );

  const descriptionFields = (
    <>
      <label className="form-field">
        <span>
          描述
          {createLayout && <span className="task-create-optional">可选</span>}
        </span>
        <textarea
          value={draft.note}
          onChange={(event) => onChange({ ...draft, note: event.target.value })}
          onKeyDown={(event) => {
            if (
              (event.ctrlKey || event.metaKey) &&
              event.key === "Enter" &&
              !event.nativeEvent.isComposing &&
              onSubmit
            ) {
              event.preventDefault();
              onSubmit();
            }
          }}
          placeholder={
            createLayout ? "补充任务细节、验收标准或相关链接…" : "描述"
          }
          rows={4}
        />
      </label>

      {tagsVisible &&
        (createLayout ? (
          <TaskTagField
            value={draft.tagsInput}
            onChange={(tagsInput) => onChange({ ...draft, tagsInput })}
          />
        ) : (
          <label className="form-field">
            <span>标签</span>
            <input
              value={draft.tagsInput}
              onChange={(event) =>
                onChange({ ...draft, tagsInput: event.target.value })
              }
              placeholder="#项目 #地点"
            />
          </label>
        ))}
    </>
  );

  const scheduledField =
    showScheduledDate &&
    !frequency &&
    (createLayout ? (
      <TaskDateTimeField
        label="计划日期"
        value={draft.scheduledDate}
        onChange={(scheduledDate) => onChange({ ...draft, scheduledDate })}
        variant="date"
      />
    ) : (
      <TaskDateField
        value={draft.scheduledDate}
        onChange={(scheduledDate) => onChange({ ...draft, scheduledDate })}
      />
    ));
  const dueField = (
    <TaskDateTimeField
      label={
        recurrenceMode
          ? "首次日期时间"
          : createLayout
            ? "截止时间"
            : undefined
      }
      value={draft.dueAt}
      onChange={(dueAt) => onChange({ ...draft, dueAt })}
      variant={
        createLayout ? "deadline" : compactDateTime ? "compact" : "default"
      }
      validationMessage={
        dueDateInvalid ? "循环任务需要设置首次日期时间" : undefined
      }
      hint={
        recurrenceMode && dueIsFuture
          ? "首次日期是循环开始，不是结束日期；小窗不会提前显示。想今天开始就把日期改成今天。"
          : undefined
      }
    />
  );
  const reminderField = (createLayout || draft.dueAt) && (
    <div className="form-field">
      <span>提醒</span>
      <Select<number>
        value={draft.dueAt ? (draft.remindBefore ?? -1) : null}
        disabled={!draft.dueAt}
        placeholder="先设置截止时间"
        options={reminderOptions}
        onChange={(value) =>
          onChange({ ...draft, remindBefore: value < 0 ? null : value })
        }
        ariaLabel="提醒时间"
      />
    </div>
  );
  const priorityField = (
    <div className="form-field">
      <span>优先级</span>
      <SegmentedControl
        value={draft.priority}
        options={priorityOptions}
        onChange={(priority) => onChange({ ...draft, priority })}
        ariaLabel="优先级"
      />
    </div>
  );
  const listField = (
    <div className="form-field">
      <span>所属清单</span>
      <Select<string>
        value={draft.listId}
        options={lists.map((list) => ({
          value: list.id,
          label: list.name,
          dotColor: list.color ?? DEFAULT_LIST_COLOR,
        }))}
        onChange={(listId) => onChange({ ...draft, listId })}
        ariaLabel="所属清单"
      />
    </div>
  );
  const repeatField = (
    <div className="form-field">
      <span>重复</span>
      <Select<string>
        value={repeatValue}
        options={recurrenceRequired ? repeatOptions.slice(1) : repeatOptions}
        onChange={(value) => {
          const due = new Date(draft.dueAt || Date.now());
          if (value === "workdays") {
            let dueAt = draft.dueAt;
            if (draft.dueAt && (due.getDay() === 0 || due.getDay() === 6)) {
              const nextWorkday = new Date(due);
              do {
                nextWorkday.setDate(nextWorkday.getDate() + 1);
              } while (
                nextWorkday.getDay() === 0 || nextWorkday.getDay() === 6
              );
              dueAt = toDateTimeLocal(nextWorkday.toISOString());
            }
            onChange({
              ...draft,
              dueAt,
              recurrenceFrequency: "weekly",
              recurrenceInterval: 1,
              recurrenceWeekdays: [1, 2, 3, 4, 5],
              recurrenceMonthDay: due.getDate(),
            });
            return;
          }
          onChange({
            ...draft,
            recurrenceFrequency:
              value === "none" ? null : (value as RecurrenceFrequency),
            recurrenceWeekdays:
              draft.recurrenceWeekdays.length > 0
                ? draft.recurrenceWeekdays
                : [due.getDay()],
            recurrenceMonthDay: due.getDate(),
          });
        }}
        ariaLabel="重复规则"
      />
    </div>
  );
  const recurrenceFields = frequency && (
    <RecurrenceFields draft={draft} frequency={frequency} onChange={onChange} />
  );

  if (!createLayout) {
    return (
      <>
        {titleField}
        {descriptionFields}
        <div className="form-grid">
          {scheduledField}
          {dueField}
          {reminderField}
          {priorityField}
          {listField}
          {repeatField}
          {recurrenceFields}
        </div>
      </>
    );
  }

  const repeatLabel = repeatOptions.find(
    (option) => option.value === repeatValue,
  )?.label;
  const optionsSummary = [
    "描述",
    tagsVisible && "标签",
    !optionsOpen && draft.dueAt && draft.remindBefore !== null
      ? `${describeReminder(draft.remindBefore)}提醒`
      : "提醒",
    !optionsOpen && repeatLabel ? `${repeatLabel}重复` : "重复",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      {titleField}
      <div className="form-grid task-create-fields">
        {scheduledField}
        {dueField}
        {listField}
        {priorityField}
      </div>
      <details
        className="task-create-options"
        open={optionsOpen}
        onToggle={(event) => setOptionsOpen(event.currentTarget.open)}
        onInvalid={(event) => {
          event.currentTarget.open = true;
        }}
      >
        <summary>
          <span>更多选项</span>
          <span className="task-create-options-meta">{optionsSummary}</span>
          <ChevronDown aria-hidden="true" className="icon-sm" />
        </summary>
        <div className="task-create-options-body">
          {descriptionFields}
          <div className="form-grid">
            {reminderField}
            {repeatField}
            {recurrenceFields}
          </div>
        </div>
      </details>
    </>
  );
}

function RecurrenceFields({
  draft,
  frequency,
  onChange,
}: {
  draft: TaskDraft;
  frequency: RecurrenceFrequency;
  onChange: (draft: TaskDraft) => void;
}) {
  return (
    <div className="recurrence-config form-grid-full">
      <div className="recurrence-config-header">
        <div>
          <strong>循环计划</strong>
        </div>
      </div>

      <div className="recurrence-config-grid">
        <label className="form-field compact-number-field">
          <span>循环间隔</span>
          <div className="inline-number-control">
            <input
              type="number"
              min={1}
              max={365}
              value={draft.recurrenceInterval}
              onChange={(event) =>
                onChange({
                  ...draft,
                  recurrenceInterval: Math.max(
                    1,
                    Number(event.target.value) || 1,
                  ),
                })
              }
              aria-label="循环间隔"
            />
            <span>{frequencyUnit(frequency)}</span>
          </div>
        </label>

        <label className="form-field compact-number-field">
          <span>提前创建</span>
          <div className="inline-number-control ahead-control">
            <input
              type="number"
              min={0}
              max={365}
              value={aheadValue(draft)}
              onChange={(event) => {
                const value = Math.max(0, Number(event.target.value) || 0);
                onChange({
                  ...draft,
                  generateAheadMinutes:
                    value * (draft.generateAheadUnit === "days" ? 1440 : 60),
                });
              }}
              aria-label="提前创建数值"
            />
            <Select<"hours" | "days">
              value={draft.generateAheadUnit}
              options={aheadUnitOptions}
              onChange={(unit) => {
                const value = aheadValue(draft);
                onChange({
                  ...draft,
                  generateAheadUnit: unit,
                  generateAheadMinutes: value * (unit === "days" ? 1440 : 60),
                });
              }}
              ariaLabel="提前创建单位"
            />
          </div>
        </label>

        {frequency === "weekly" && (
          <div className="form-field recurrence-weekdays form-grid-full">
            <span>执行星期</span>
            <div className="weekday-picker" role="group" aria-label="执行星期">
              {weekdayOptions.map((day) => {
                const selected = draft.recurrenceWeekdays.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    className={selected ? "selected" : ""}
                    aria-pressed={selected}
                    onClick={() => toggleWeekday(draft, day.value, onChange)}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {frequency === "weekly" &&
          draft.recurrenceInterval === 1 &&
          isWorkdayWeekdays(draft.recurrenceWeekdays) && (
            <p className="recurrence-workday-note form-grid-full">
              只在周一至周五生成，周末不会出现在小窗。
            </p>
          )}

        {(frequency === "monthly" || frequency === "quarterly") && (
          <label className="form-field compact-number-field">
            <span>每期日期</span>
            <div className="inline-number-control">
              <input
                type="number"
                min={1}
                max={31}
                value={draft.recurrenceMonthDay}
                onChange={(event) =>
                  onChange({
                    ...draft,
                    recurrenceMonthDay: Math.min(
                      31,
                      Math.max(1, Number(event.target.value) || 1),
                    ),
                  })
                }
                aria-label="每期日期"
              />
              <span>日</span>
            </div>
          </label>
        )}

        <div className="form-field">
          <span>结束条件</span>
          <Select<string>
            value={draft.recurrenceEndAt ? "date" : "never"}
            options={[
              { value: "never", label: "永不结束" },
              { value: "date", label: "指定时间结束" },
            ]}
            onChange={(value) =>
              onChange({
                ...draft,
                recurrenceEndAt:
                  value === "never" ? "" : defaultEndAt(draft.dueAt),
              })
            }
            ariaLabel="循环结束条件"
          />
        </div>

        {draft.recurrenceEndAt && (
          <TaskDateTimeField
            label="结束日期时间"
            value={draft.recurrenceEndAt}
            onChange={(recurrenceEndAt) =>
              onChange({ ...draft, recurrenceEndAt })
            }
          />
        )}
      </div>

      {(frequency === "monthly" || frequency === "quarterly") && (
        <p className="recurrence-month-end-note">短月份自动顺延至月底。</p>
      )}
    </div>
  );
}

function frequencyUnit(frequency: RecurrenceFrequency): string {
  if (frequency === "daily") return "天";
  if (frequency === "weekly") return "周";
  if (frequency === "quarterly") return "季度";
  return "月";
}

function aheadValue(draft: TaskDraft): number {
  return (
    draft.generateAheadMinutes /
    (draft.generateAheadUnit === "days" ? 1440 : 60)
  );
}

function toggleWeekday(
  draft: TaskDraft,
  day: number,
  onChange: (draft: TaskDraft) => void,
) {
  const selected = draft.recurrenceWeekdays.includes(day);
  const weekdays = selected
    ? draft.recurrenceWeekdays.filter((value) => value !== day)
    : [...draft.recurrenceWeekdays, day];
  if (weekdays.length > 0) onChange({ ...draft, recurrenceWeekdays: weekdays });
}

function defaultEndAt(dueAt: string): string {
  const end = new Date(dueAt || Date.now());
  end.setFullYear(end.getFullYear() + 1);
  return new Date(end.getTime() - end.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}
