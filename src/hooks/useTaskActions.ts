import { useCallback } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Task } from "../types/database";
import type { ConfirmState, ToastAction, ToastKind } from "../types/ui";
import { useTaskStore } from "../stores/taskStore";

/**
 * 删除确认、回收站恢复、永久删除与清空回收站。
 */
export interface TaskActionsDeps {
  /** 当前视图已派生任务（回收站计数等用途）。 */
  tasks: Task[];
  batchSelectedIds: string[];
  setConfirmState: Dispatch<SetStateAction<ConfirmState | null>>;
  pushToast: (
    message: string,
    type: ToastKind,
    action?: ToastAction | ToastAction[],
  ) => void;
}

export function useTaskActions({
  tasks,
  batchSelectedIds,
  setConfirmState,
  pushToast,
}: TaskActionsDeps) {
  const removeTask = useTaskStore((state) => state.removeTask);
  const restoreTask = useTaskStore((state) => state.restoreTask);
  const permanentDeleteTask = useTaskStore(
    (state) => state.permanentDeleteTask,
  );
  const emptyTrash = useTaskStore((state) => state.emptyTrash);
  const batchRestore = useTaskStore((state) => state.batchRestore);
  const batchPermanentDelete = useTaskStore(
    (state) => state.batchPermanentDelete,
  );

  const deleteTaskNow = useCallback(
    async (task: Task) => {
      try {
        await removeTask(task.id);
        pushToast("任务已移入回收站", "info", {
          label: "撤销",
          onClick: async () => {
            await restoreTask(task.id);
            pushToast("已撤销删除", "success");
          },
        });
      } catch (error) {
        pushToast(`删除失败: ${String(error)}`, "error");
      }
    },
    [pushToast, removeTask, restoreTask],
  );

  const requestDeleteTask = useCallback(
    (task: Task) => {
      setConfirmState({
        title: "确认删除任务",
        body: `删除“${task.title}”？可恢复。`,
        confirmText: "删除",
        danger: true,
        onConfirm: async () => {
          await deleteTaskNow(task);
          setConfirmState(null);
        },
      });
    },
    [deleteTaskNow, setConfirmState],
  );

  const handleRestoreTask = useCallback(
    async (task: Task) => {
      await restoreTask(task.id);
      pushToast(`已恢复"${task.title}"`, "success", {
        label: "撤销",
        onClick: async () => {
          await removeTask(task.id);
          pushToast("已撤销恢复", "info");
        },
      });
    },
    [pushToast, removeTask, restoreTask],
  );

  const requestPermanentDeleteTask = useCallback(
    (task: Task) => {
      setConfirmState({
        title: "永久删除任务",
        body: `永久删除“${task.title}”？此操作不可撤销。`,
        confirmText: "永久删除",
        danger: true,
        onConfirm: async () => {
          await permanentDeleteTask(task.id);
          setConfirmState(null);
          pushToast("任务已永久删除", "info");
        },
      });
    },
    [permanentDeleteTask, pushToast, setConfirmState],
  );

  const requestEmptyTrash = useCallback(() => {
    if (tasks.length === 0) return;
    setConfirmState({
      title: "清空回收站",
      body: `永久删除回收站内 ${tasks.length} 项任务？此操作不可撤销。`,
      confirmText: "清空回收站",
      danger: true,
      onConfirm: async () => {
        const count = await emptyTrash();
        setConfirmState(null);
        pushToast(`已清空 ${count} 项任务`, "info");
      },
    });
  }, [emptyTrash, pushToast, setConfirmState, tasks.length]);

  const handleBatchRestore = useCallback(async () => {
    if (batchSelectedIds.length === 0) return;
    const selectedIds = [...batchSelectedIds];
    await batchRestore();
    pushToast("已恢复选中任务", "success", {
      label: "撤销",
      onClick: async () => {
        for (const id of selectedIds) {
          await useTaskStore.getState().removeTask(id);
        }
        pushToast("已撤销批量恢复", "info");
      },
    });
  }, [batchRestore, batchSelectedIds, pushToast]);

  const requestBatchPermanentDelete = useCallback(() => {
    if (batchSelectedIds.length === 0) return;
    setConfirmState({
      title: "永久删除选中任务",
      body: `永久删除已选 ${batchSelectedIds.length} 项？此操作不可撤销。`,
      confirmText: "永久删除",
      danger: true,
      onConfirm: async () => {
        await batchPermanentDelete();
        setConfirmState(null);
        pushToast("已永久删除选中任务", "info");
      },
    });
  }, [batchPermanentDelete, batchSelectedIds, pushToast, setConfirmState]);

  return {
    deleteTaskNow,
    requestDeleteTask,
    handleRestoreTask,
    requestPermanentDeleteTask,
    requestEmptyTrash,
    handleBatchRestore,
    requestBatchPermanentDelete,
  };
}
