import { useCallback, useEffect, useRef, useState } from "react";
import type { ToastAction, ToastKind, ToastMessage } from "../types/ui";
import {
  createToastController,
  type ToastController,
} from "../utils/toastController";

export function useToast() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const controllerRef = useRef<ToastController | null>(null);

  const getController = useCallback(() => {
    controllerRef.current ??= createToastController({ onChange: setToasts });
    return controllerRef.current;
  }, []);

  useEffect(
    () => () => {
      controllerRef.current?.dispose();
      controllerRef.current = null;
    },
    [],
  );

  const dismissToast = useCallback(
    (id?: number) => getController().dismissToast(id),
    [getController],
  );

  const pauseToast = useCallback(
    (id: number) => getController().pauseToast(id),
    [getController],
  );

  const resumeToast = useCallback(
    (id: number) => getController().resumeToast(id),
    [getController],
  );

  const pushToast = useCallback(
    (message: string, type: ToastKind, action?: ToastAction | ToastAction[]) =>
      getController().pushToast(message, type, action),
    [getController],
  );

  return {
    toasts,
    pushToast,
    dismissToast,
    pauseToast,
    resumeToast,
  };
}
