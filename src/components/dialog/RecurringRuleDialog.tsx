import { useState } from "react";
import { Repeat2 } from "lucide-react";
import { fromDateTimeLocal } from "../../utils/taskDates";
import { normalizeError } from "../../utils/normalizeError";
import type { PresencePhase } from "../../hooks/usePresence";
import type {
  CreateRecurringRuleInput,
  RecurrenceFrequency,
  RecurringRule,
  Task,
  TaskList,
  UpdateRecurringRuleInput,
} from "../../types/database";
import {
  createTaskDraft,
  emptyDraft,
  recurringRuleDraft,
  type TaskDraft,
} from "../../utils/taskHelpers";
import { TaskFormFields } from "../task/TaskFormFields";
import { DialogFooter } from "./DialogFooter";
import { DialogShell } from "./DialogShell";

export function RecurringRuleDialog({
  rule,
  sourceTask,
  lists,
  defaultListId,
  presence,
  onClose,
  onCreate,
  onUpdate,
}: {
  rule: RecurringRule | null;
  sourceTask: Task | null;
  lists: TaskList[];
  defaultListId: string;
  presence: PresencePhase;
  onClose: () => void;
  onCreate: (input: CreateRecurringRuleInput) => Promise<void>;
  onUpdate: (input: UpdateRecurringRuleInput) => Promise<void>;
}) {
  const [draft, setDraft] = useState<TaskDraft>(() =>
    buildInitialDraft(rule, sourceTask, lists, defaultListId),
  );
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewDueAt = resolveRecurringPreviewDueAt(rule, draft);

  async function submit() {
    if (submitting) return;
    setTouched(true);
    setError(null);
    const firstDueAt = fromDateTimeLocal(draft.dueAt);
    if (!draft.title.trim() || !draft.recurrenceFrequency || !firstDueAt)
      return;

    const common = {
      title: draft.title.trim(),
      note: draft.note.trim() || null,
      priority: draft.priority,
      listId: draft.listId,
      frequency: draft.recurrenceFrequency,
      intervalCount: draft.recurrenceInterval,
      weekdays:
        draft.recurrenceFrequency === "weekly" ? draft.recurrenceWeekdays : [],
      monthDay:
        draft.recurrenceFrequency === "monthly" ||
        draft.recurrenceFrequency === "quarterly"
          ? draft.recurrenceMonthDay
          : null,
      firstDueAt,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      generateAheadMinutes: draft.generateAheadMinutes,
      remindBefore: draft.remindBefore,
      endAt: fromDateTimeLocal(draft.recurrenceEndAt),
    };

    setSubmitting(true);
    if (rule) {
      try {
        await onUpdate({ id: rule.id, ...common });
      } catch (submitError) {
        setError(normalizeError(submitError));
      } finally {
        setSubmitting(false);
      }
    } else {
      try {
        await onCreate({ sourceTaskId: sourceTask?.id ?? null, ...common });
      } catch (submitError) {
        setError(normalizeError(submitError));
      } finally {
        setSubmitting(false);
      }
    }
  }

  return (
    <DialogShell
      title={
        rule ? "编辑循环任务" : sourceTask ? "设为循环任务" : "新建循环任务"
      }
      icon={Repeat2}
      presence={presence}
      onClose={onClose}
      width="680px"
      overlayClassName="recurring-rule-dialog form-dialog"
    >
      <form
        className="dialog-form recurring-rule-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {error && <div className="dialog-error-msg">{error}</div>}
        <TaskFormFields
          draft={draft}
          lists={lists}
          onChange={setDraft}
          onSubmit={() => void submit()}
          recurrenceRequired
          titleInvalid={touched && !draft.title.trim()}
          compactDateTime
          showTags={false}
          showScheduledDate={false}
          recurrencePreviewDueAt={previewDueAt}
          recurrencePreviewLabel="下次任务"
          recurrencePreviewPaused={Boolean(rule && !rule.enabled)}
        />
        <DialogFooter
          onCancel={onClose}
          submitLabel={rule ? "保存规则" : "创建循环任务"}
          submitting={submitting}
        />
      </form>
    </DialogShell>
  );
}

function resolveRecurringPreviewDueAt(
  rule: RecurringRule | null,
  draft: TaskDraft,
): string | null {
  const firstDueAt = fromDateTimeLocal(draft.dueAt);
  if (!rule || !draft.recurrenceFrequency) return firstDueAt;

  const weekdays =
    draft.recurrenceFrequency === "weekly"
      ? [...draft.recurrenceWeekdays].sort((left, right) => left - right)
      : [];
  const existingWeekdays =
    rule.frequency === "weekly"
      ? [...rule.weekdays].sort((left, right) => left - right)
      : [];
  const monthDay =
    draft.recurrenceFrequency === "monthly" ||
    draft.recurrenceFrequency === "quarterly"
      ? draft.recurrenceMonthDay
      : null;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const scheduleChanged =
    rule.frequency !== draft.recurrenceFrequency ||
    rule.intervalCount !== draft.recurrenceInterval ||
    existingWeekdays.length !== weekdays.length ||
    existingWeekdays.some((day, index) => day !== weekdays[index]) ||
    rule.monthDay !== monthDay ||
    rule.firstDueAt !== firstDueAt ||
    rule.timezone !== timezone;

  return scheduleChanged ? firstDueAt : rule.nextDueAt;
}

function buildInitialDraft(
  rule: RecurringRule | null,
  sourceTask: Task | null,
  lists: TaskList[],
  defaultListId: string,
): TaskDraft {
  if (rule) return recurringRuleDraft(rule);
  const draft = sourceTask
    ? createTaskDraft(sourceTask, lists)
    : emptyDraft(defaultListId);
  const legacyFrequency = sourceTask?.repeatRule;
  const recurrenceFrequency: RecurrenceFrequency =
    legacyFrequency === "daily" ||
    legacyFrequency === "weekly" ||
    legacyFrequency === "monthly" ||
    legacyFrequency === "quarterly"
      ? legacyFrequency
      : "weekly";
  const due = new Date(draft.dueAt || Date.now());
  return {
    ...draft,
    recurrenceFrequency,
    recurrenceWeekdays: [due.getDay()],
    recurrenceMonthDay: due.getDate(),
  };
}
