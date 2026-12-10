import type { LucideIcon } from "lucide-react";

export function DialogFooter({
  form,
  onCancel,
  submitIcon: SubmitIcon,
  submitLabel,
  submitting = false,
}: {
  form?: string;
  onCancel: () => void;
  submitIcon?: LucideIcon;
  submitLabel: string;
  submitting?: boolean;
}) {
  return (
    <footer className="dialog-footer">
      <button
        type="button"
        className="btn-secondary"
        disabled={submitting}
        onClick={onCancel}
      >
        取消
      </button>
      <button
        type="submit"
        form={form}
        className="btn-primary"
        disabled={submitting}
        aria-busy={submitting}
      >
        {!submitting && SubmitIcon && (
          <SubmitIcon aria-hidden="true" className="icon-sm" />
        )}
        {submitting ? "处理中..." : submitLabel}
      </button>
    </footer>
  );
}
