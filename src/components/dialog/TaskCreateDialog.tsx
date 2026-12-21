import { useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { fromDateTimeLocal } from "../../utils/taskDates";
import { normalizeError } from "../../utils/normalizeError";
import type { PresencePhase } from "../../hooks/usePresence";
import type {
  CreateRecurringRuleInput,
  CreateTaskInput,
  TaskList,
} from "../../types/database";
import type { ToastKind } from "../../types/ui";
import type { AppSettings } from "../../types/settings";
import {
  emptyDraft,
  parseTagsInput,
  type TaskDraft,
} from "../../utils/taskHelpers";
import { DialogFooter } from "./DialogFooter";
import { DialogShell } from "./DialogShell";
import { TaskFormFields } from "../task/TaskFormFields";
import { PendingAttachmentSection } from "../detail/TaskAttachmentSection";
import type { PendingTaskAttachment } from "../../services/pendingAttachmentService";

export function TaskCreateDialog({
  lists,
  defaultListId,
  defaultScheduledDate = "",
  defaultReminderMinutes,
  defaultPriority = -1,
  defaultDueDate = "none",
  initialTitle = "",
  presence,
  onClose,
  onSubmit,
  onSubmitRecurring,
  onToast,
}: {
  lists: TaskList[];
  defaultListId: string;
  defaultScheduledDate?: string;
  defaultReminderMinutes: number;
  /** T-10 甲组：设置的默认优先级（-1 = 不预设）。 */
  defaultPriority?: AppSettings["defaultPriority"];
  /** T-10 甲组：设置的默认截止。 */
  defaultDueDate?: AppSettings["defaultDueDate"];
  initialTitle?: string;
  presence: PresencePhase;
  onClose: () => void;
  onSubmit: (
    input: CreateTaskInput,
    attachments: PendingTaskAttachment[],
  ) => Promise<void>;
  onSubmitRecurring: (input: CreateRecurringRuleInput) => Promise<void>;
  onToast: (message: string, type: ToastKind) => void;
}) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<TaskDraft>(() =>
    emptyDraft(defaultListId, defaultReminderMinutes, defaultScheduledDate, {
      priority: defaultPriority,
      dueDate: defaultDueDate,
      title: initialTitle,
    }),
  );
  const [attachments, setAttachments] = useState<PendingTaskAttachment[]>([]);
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (submitting) return;
    setTouched(true);
    setError(null);
    if (!draft.title.trim()) return;
    const dueAt = fromDateTimeLocal(draft.dueAt);
    if (draft.recurrenceFrequency) {
      if (!dueAt) return;
      setSubmitting(true);
      try {
        await onSubmitRecurring({
          title: draft.title,
          note: draft.note.trim() || null,
          priority: draft.priority,
          listId: draft.listId,
          frequency: draft.recurrenceFrequency,
          intervalCount: draft.recurrenceInterval,
          weekdays:
            draft.recurrenceFrequency === "weekly"
              ? draft.recurrenceWeekdays
              : [],
          monthDay:
            draft.recurrenceFrequency === "monthly" ||
            draft.recurrenceFrequency === "quarterly"
              ? draft.recurrenceMonthDay
              : null,
          firstDueAt: dueAt,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          generateAheadMinutes: draft.generateAheadMinutes,
          remindBefore: draft.remindBefore,
          endAt: fromDateTimeLocal(draft.recurrenceEndAt),
        });
      } catch (submitError) {
        setError(normalizeError(submitError));
      } finally {
        setSubmitting(false);
      }
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(
        {
          title: draft.title,
          note: draft.note.trim() || null,
          priority: draft.priority,
          listId: draft.listId,
          scheduledDate: draft.scheduledDate || null,
          dueAt,
          remindBefore: draft.remindBefore,
          repeatRule: null,
          tags: parseTagsInput(draft.tagsInput),
        },
        attachments,
      );
    } catch (submitError) {
      setError(normalizeError(submitError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DialogShell
      title="新建任务"
      subtitle="记下一件事，顺手定好时间"
      icon={Plus}
      variant="drawer"
      presence={presence}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          return;
        }
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          const owningForm = (event.target as HTMLElement).closest("form");
          if (owningForm && owningForm !== formRef.current) return;
          event.preventDefault();
          formRef.current?.requestSubmit();
        }
      }}
      width="520px"
      overlayClassName="task-create-dialog form-dialog"
    >
      <form
        ref={formRef}
        id={formId}
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {error && (
          <div className="dialog-error-msg" role="alert">
            {error}
          </div>
        )}
        <TaskFormFields
          draft={draft}
          lists={lists}
          onChange={setDraft}
          onSubmit={() => formRef.current?.requestSubmit()}
          titleInvalid={touched && !draft.title.trim()}
          dueDateInvalid={
            touched && !!draft.recurrenceFrequency && !draft.dueAt
          }
          layout="create"
        />
      </form>
      {!draft.recurrenceFrequency && (
        <PendingAttachmentSection
          value={attachments}
          onChange={setAttachments}
          disabled={submitting}
          onToast={onToast}
        />
      )}
      <DialogFooter
        form={formId}
        onCancel={onClose}
        submitIcon={Plus}
        submitLabel={draft.recurrenceFrequency ? "创建循环任务" : "创建任务"}
        submitting={submitting}
      />
    </DialogShell>
  );
}
