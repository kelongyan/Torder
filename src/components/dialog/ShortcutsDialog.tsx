import { Keyboard } from "lucide-react";
import type { PresencePhase } from "../../hooks/usePresence";
import { DialogShell } from "./DialogShell";

export function ShortcutsDialog({
  presence,
  onClose,
}: {
  presence: PresencePhase;
  onClose: () => void;
}) {
  return (
    <DialogShell
      title="快捷键"
      icon={Keyboard}
      presence={presence}
      onClose={onClose}
      width="420px"
    >
      <div className="shortcut-list">
        <ShortcutRow keys="Ctrl+N" label="新建任务" />
        <ShortcutRow keys="Ctrl+Shift+T" label="快速新建" />
        <ShortcutRow keys="Ctrl+Enter" label="提交表单" />
        <ShortcutRow keys="Esc" label="关闭弹窗" />
        <ShortcutRow keys="?" label="快捷键面板" />
        <ShortcutRow keys="B" label="回收站批量选择" />
      </div>
    </DialogShell>
  );
}

function ShortcutRow({ keys, label }: { keys: string; label: string }) {
  return (
    <div className="shortcut-row">
      <kbd>{keys}</kbd>
      <span>{label}</span>
    </div>
  );
}
