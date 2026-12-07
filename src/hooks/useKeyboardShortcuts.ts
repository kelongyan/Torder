import { useEffect } from "react";
import { isTypingTarget } from "../utils/taskHelpers";
import { isMobile } from "../utils/platform";
import { toggleSidebarCollapsed } from "./useSidebarCollapsed";

interface KeyboardShortcutsHandlers {
  onOpenCreateDialog: () => void;
  onOpenShortcuts: () => void;
  onToggleBatchMode: () => void;
  onOpenCommandPalette: () => void;
  onOpenSearch: () => void;
  onEscape: () => void;
}

export function useKeyboardShortcuts({
  onOpenCreateDialog,
  onOpenShortcuts,
  onToggleBatchMode,
  onOpenCommandPalette,
  onOpenSearch,
  onEscape,
}: KeyboardShortcutsHandlers) {
  useEffect(() => {
    // 移动端无物理键盘，整组快捷键禁用
    if (isMobile()) return;

    function handleKeydown(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      const typing = isTypingTarget(event.target);

      if (event.ctrlKey && !event.altKey && !event.shiftKey && key === "n") {
        event.preventDefault();
        onOpenCreateDialog();
        return;
      }

      // R2：Ctrl B 折叠/展开侧栏（输入中不响应，避免拦截输入法/加粗）
      if (
        event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        key === "b" &&
        !typing
      ) {
        event.preventDefault();
        toggleSidebarCollapsed();
        return;
      }

      // Ctrl F 打开任务搜索，输入时也可唤起。
      if (event.ctrlKey && !event.altKey && !event.shiftKey && key === "f") {
        event.preventDefault();
        onOpenSearch();
        return;
      }

      // F2 · T-01：Ctrl K 命令面板（输入中不响应，避免拦截编辑操作）
      if (
        event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        key === "k" &&
        !typing
      ) {
        event.preventDefault();
        onOpenCommandPalette();
        return;
      }

      if (typing) return;

      if (event.key === "?") {
        event.preventDefault();
        onOpenShortcuts();
        return;
      }

      // 无修饰的 B 才是批量模式（Ctrl B 已被侧栏折叠占用）
      if (key === "b" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        onToggleBatchMode();
        return;
      }

      if (event.key === "Escape") {
        onEscape();
      }
    }

    document.addEventListener("keydown", handleKeydown);
    return () => document.removeEventListener("keydown", handleKeydown);
  }, [
    onOpenCreateDialog,
    onOpenShortcuts,
    onToggleBatchMode,
    onOpenCommandPalette,
    onOpenSearch,
    onEscape,
  ]);
}
