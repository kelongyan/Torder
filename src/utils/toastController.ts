import type { ToastAction, ToastKind, ToastMessage } from "../types/ui";

export const TOAST_EXIT_MS = 180;

export const TOAST_DURATION_MS = {
  default: 2800,
  error: 5200,
  action: 6000,
} as const;

export function getToastDuration(type: ToastKind, hasActions: boolean): number {
  if (hasActions) return TOAST_DURATION_MS.action;
  return type === "error" ? TOAST_DURATION_MS.error : TOAST_DURATION_MS.default;
}

type TimerHandle = ReturnType<typeof setTimeout>;

export interface ToastTimers {
  setTimeout: (callback: () => void, delayMs: number) => TimerHandle;
  clearTimeout: (handle: TimerHandle) => void;
  now: () => number;
}

const DEFAULT_TIMERS: ToastTimers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle),
  now: () => Date.now(),
};

export interface ToastController {
  pushToast: (
    message: string,
    type: ToastKind,
    action?: ToastAction | ToastAction[],
  ) => number;
  dismissToast: (id?: number) => void;
  pauseToast: (id: number) => void;
  resumeToast: (id: number) => void;
  dispose: () => void;
}

export function createToastController({
  onChange,
  timers = DEFAULT_TIMERS,
}: {
  onChange: (toasts: ToastMessage[]) => void;
  timers?: ToastTimers;
}): ToastController {
  let toasts: ToastMessage[] = [];
  let nextId = 0;
  let autoDismissTimer: TimerHandle | null = null;
  let exitTimer: TimerHandle | null = null;
  let activeId: number | null = null;
  let remainingMs = 0;
  let startedAt = 0;
  let paused = false;

  function clearAutoDismissTimer() {
    if (autoDismissTimer === null) return;
    timers.clearTimeout(autoDismissTimer);
    autoDismissTimer = null;
  }

  function clearExitTimer() {
    if (exitTimer === null) return;
    timers.clearTimeout(exitTimer);
    exitTimer = null;
  }

  function emit(nextToasts: ToastMessage[]) {
    toasts = nextToasts;
    onChange(toasts);
  }

  function scheduleAutoDismiss(id: number, delayMs: number) {
    clearAutoDismissTimer();
    autoDismissTimer = timers.setTimeout(() => {
      autoDismissTimer = null;
      dismissToast(id);
    }, delayMs);
  }

  function pushToast(
    message: string,
    type: ToastKind,
    action?: ToastAction | ToastAction[],
  ) {
    const actions = Array.isArray(action) ? action : action ? [action] : [];
    const durationMs = getToastDuration(type, actions.length > 0);
    const active = toasts.find((toast) => !toast.leaving);
    const reused =
      active !== undefined &&
      active.message === message &&
      active.type === type;

    clearExitTimer();
    clearAutoDismissTimer();

    const nextToast: ToastMessage = reused
      ? {
          ...active,
          actions,
          durationMs,
          leaving: false,
          paused: false,
          pulseKey: (active.pulseKey ?? 0) + 1,
        }
      : {
          id: ++nextId,
          type,
          message,
          actions,
          durationMs,
          leaving: false,
          paused: false,
        };

    activeId = nextToast.id;
    remainingMs = durationMs;
    startedAt = timers.now();
    paused = false;
    emit([nextToast]);
    scheduleAutoDismiss(nextToast.id, durationMs);
    return nextToast.id;
  }

  function dismissToast(id?: number) {
    const targets = toasts.filter(
      (toast) => !toast.leaving && (id === undefined || toast.id === id),
    );
    if (targets.length === 0) return;

    clearAutoDismissTimer();
    activeId = null;
    paused = false;

    const targetIds = new Set(targets.map((toast) => toast.id));
    emit(
      toasts.map((toast) =>
        targetIds.has(toast.id)
          ? { ...toast, leaving: true, paused: false }
          : toast,
      ),
    );

    clearExitTimer();
    exitTimer = timers.setTimeout(() => {
      exitTimer = null;
      emit(toasts.filter((toast) => !targetIds.has(toast.id)));
    }, TOAST_EXIT_MS);
  }

  function pauseToast(id: number) {
    if (activeId !== id || paused || autoDismissTimer === null) return;
    clearAutoDismissTimer();
    remainingMs = Math.max(0, remainingMs - (timers.now() - startedAt));
    paused = true;
    emit(
      toasts.map((toast) =>
        toast.id === id ? { ...toast, paused: true } : toast,
      ),
    );
  }

  function resumeToast(id: number) {
    if (activeId !== id || !paused) return;
    paused = false;
    startedAt = timers.now();
    emit(
      toasts.map((toast) =>
        toast.id === id ? { ...toast, paused: false } : toast,
      ),
    );
    scheduleAutoDismiss(id, remainingMs);
  }

  function dispose() {
    clearAutoDismissTimer();
    clearExitTimer();
    activeId = null;
    paused = false;
  }

  return {
    pushToast,
    dismissToast,
    pauseToast,
    resumeToast,
    dispose,
  };
}
