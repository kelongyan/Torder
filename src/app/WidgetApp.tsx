import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  LogicalPosition,
  LogicalSize,
  availableMonitors,
  currentMonitor,
  getCurrentWindow,
} from "@tauri-apps/api/window";
import { WidgetPinTop } from "../components/widget/WidgetPin";
import { WidgetResizeHandles } from "../components/widget/WidgetResizeHandles";
import { WidgetSeriesPrompt } from "../components/widget/WidgetSeriesPrompt";
import { WidgetTaskItem } from "../components/widget/WidgetTaskItem";
import { WidgetHeader } from "../components/widget/WidgetHeader";
import { WidgetSegmentTabs } from "../components/widget/WidgetSegmentTabs";
import { WidgetTaskGroup } from "../components/widget/WidgetTaskGroup";
import { WidgetComposer } from "../components/widget/WidgetComposer";
import {
  WidgetItemMenu,
  type WidgetItemMenuAction,
} from "../components/widget/WidgetItemMenu";
import { listLists } from "../services/listService";
import { listenListsChanged } from "../services/listChangeNotifier";
import { loadAppSettings } from "../services/settingsService";
import {
  completeTaskAndEndRecurringSeries,
  createTask,
  deleteTask,
  queryWidgetTasks,
  setTaskCompleted,
  updateTask,
  type WidgetTabId,
} from "../services/taskService";
import { listRecurringRules } from "../services/recurringService";
import { localDateKey, shiftDateKey } from "../services/taskQuery";
import {
  applyWidgetLock,
  getWidgetSettings,
  notifyTasksChanged,
  openTaskInMainWindow,
  openTaskRecurringInMainWindow,
  patchWidgetSettings,
  type TasksChangedPayload,
  type WidgetSettings,
} from "../services/widgetService";
import {
  applyWidgetAppearance,
  defaultWidgetAppearance,
  listenWidgetGlassPreview,
  listenWidgetSettings,
  type NoteThemeId,
  type WidgetAppearance,
} from "../services/widgetAppearance";
import type { CreateTaskInput, Task, TaskList } from "../types/database";
import { defaultAppSettings } from "../types/settings";
import type { CreateTaskDefaults } from "../utils/taskHelpers";
import { buildUpdateTaskInput } from "../utils/taskUpdate";
import {
  WIDGET_COLLAPSED_LISTS_STORAGE_KEY,
  groupWidgetTasksByList,
  isTaskInWidgetTab,
  normalizeCollapsedListIds,
  readWidgetLocalPref,
  widgetEmptyText,
  writeWidgetLocalPref,
  formatDateHeadline,
  formatDateCaption,
  formatWeekdayLabel,
} from "../utils/widgetView";
import { applyThemePreference } from "../utils/theme";
import { loadSignatureFont } from "../utils/embeddedFonts";
import {
  ENABLE_AUTO_HEIGHT_RAF,
  clampWidgetHeight,
  clampWidgetWidth,
  WIDGET_DEFAULT_WIDTH,
  type WidgetSizeMode,
} from "../services/widgetLayout";
import { easeOutCubic } from "../utils/widgetMotion";

const CLOSE_ANIMATION_MS = 360;
const GEOMETRY_FLUSH_MS = 300;
const WINDOW_SIZE_ANIM_MS = 140;
const REFRESH_DEBOUNCE_MS = 100;
const LISTS_REFRESH_DEBOUNCE_MS = 150;
const WIDGET_TODO_LIMIT = 300;
const WIDGET_DONE_LIMIT = 200;

interface WidgetSeriesPromptState {
  requestId: number;
  task: Task;
  initialMode: "offer" | "confirm";
  completesCurrentTask: boolean;
}

type HeightAnimState = {
  raf: number | null;
  writeInFlight: boolean;
  startedAt: number;
  lastHeight: number;
  targetHeight: number;
  start: { x: number; topY: number; height: number; width: number; targetY: number };
};

const prefersReducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 物理发丝线宽（1/dpr 设备像素）：写入 --note-px，描边在分数缩放下保持锐利。 */
function applyHairlinePx(dpr: number): void {
  document.documentElement.style.setProperty(
    "--note-px",
    `${(1 / Math.max(dpr, 0.1)).toFixed(3)}px`,
  );
}

function readInitialCollapsed(): string[] {
  const raw = readWidgetLocalPref(WIDGET_COLLAPSED_LISTS_STORAGE_KEY);
  if (!raw) return [];
  try {
    return normalizeCollapsedListIds(JSON.parse(raw));
  } catch {
    return [];
  }
}

function tabLimitFor(tab: WidgetTabId): number {
  if (tab === "done") return WIDGET_DONE_LIMIT;
  if (tab === "todo" || tab === "important") return WIDGET_TODO_LIMIT;
  return 500;
}

export function WidgetApp() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [lists, setLists] = useState<TaskList[]>([]);
  const [anchorDate, setAnchorDate] = useState<string | null>(null);
  const [todayKey, setTodayKey] = useState(() => localDateKey(new Date()));
  const [defaultListId, setDefaultListId] = useState("work");
  const [createDefaults, setCreateDefaults] = useState<CreateTaskDefaults>({
    defaultPriority: defaultAppSettings.defaultPriority,
    defaultDueDate: defaultAppSettings.defaultDueDate,
    defaultReminderMinutes: defaultAppSettings.defaultReminderMinutes,
  });
  const [naturalLanguageEnabled, setNaturalLanguageEnabled] = useState(true);
  const [activeTab, setActiveTab] = useState<WidgetTabId>("todo");
  const [collapsedListIds, setCollapsedListIds] =
    useState<string[]>(readInitialCollapsed);
  const [noteDots, setNoteDots] = useState(defaultWidgetAppearance.noteDots);
  const [noteTheme, setNoteTheme] = useState<NoteThemeId>(
    defaultWidgetAppearance.noteTheme,
  );
  const [signature, setSignature] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [closing, setClosing] = useState(false);
  const [dblEdit, setDblEdit] = useState(true);

  const appearanceRef = useRef<WidgetAppearance | null>(null);
  const moveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingGeometry = useRef<{
    position: { x: number; y: number } | null;
    size: { width: number; height: number } | null;
  }>({ position: null, size: null });
  const userActiveRef = useRef(false);
  const savedPositionRef = useRef<{ x: number; y: number } | null>(null);
  const writeChain = useRef<Promise<unknown>>(Promise.resolve());

  const stageRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [naturalHeight, setNaturalHeight] = useState(0);
  const [scrollable, setScrollable] = useState(false);

  const [sizeMode, setSizeMode] = useState<WidgetSizeMode | null>(null);
  const sizeModeRef = useRef<WidgetSizeMode | null>(null);
  const [locked, setLocked] = useState(false);
  const lockedRef = useRef(false);

  const [itemMenu, setItemMenu] = useState<{
    taskId: string;
    x: number;
    y: number;
  } | null>(null);
  const [seriesPrompt, setSeriesPrompt] =
    useState<WidgetSeriesPromptState | null>(null);
  const seriesPromptCounter = useRef(0);
  const dismissSeriesPrompt = useCallback(() => setSeriesPrompt(null), []);

  const prevRectsRef = useRef<Map<string, { el: HTMLElement; rect: DOMRect }>>(
    new Map(),
  );
  const flipEnabledRef = useRef(false);
  const heightAnimRef = useRef<HeightAnimState | null>(null);

  // 当前查询上下文（供事件回调取最新值，防闭包过期）
  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  const displayedDateKey = anchorDate ?? todayKey;
  const displayedDateKeyRef = useRef(displayedDateKey);
  useEffect(() => {
    displayedDateKeyRef.current = displayedDateKey;
  }, [displayedDateKey]);

  const requestSeqRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);
  const listsRefreshTimerRef = useRef<number | null>(null);

  const refreshCurrentViewNow = useCallback(async (showErrorState = true) => {
    const tab = activeTabRef.current;
    const dateKey = displayedDateKeyRef.current;
    const seq = ++requestSeqRef.current;
    try {
      const batch = await queryWidgetTasks(tab, dateKey, tabLimitFor(tab));
      if (seq !== requestSeqRef.current) return;
      setTasks(batch.tasks);
      setHasMore(batch.hasMore);
      setFailed(false);
    } catch {
      if (seq !== requestSeqRef.current || !showErrorState) return;
      setFailed(true);
    }
  }, []);

  const scheduleRefreshCurrentView = useCallback(() => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refreshCurrentViewNow(false);
    }, REFRESH_DEBOUNCE_MS);
  }, [refreshCurrentViewNow]);

  useEffect(
    () => () => {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
      if (listsRefreshTimerRef.current !== null) {
        window.clearTimeout(listsRefreshTimerRef.current);
      }
    },
    [],
  );

  const enqueueSettings = useCallback((task: () => Promise<unknown>) => {
    writeChain.current = writeChain.current.then(task).catch(() => undefined);
  }, []);

  const flushGeometry = useCallback(() => {
    const pending = pendingGeometry.current;
    if (!pending.position && !pending.size) return;
    pendingGeometry.current = { position: null, size: null };
    enqueueSettings(async () => {
      const scale = await getCurrentWindow().scaleFactor();
      const patch: Partial<WidgetSettings> = {};
      if (pending.position) {
        patch.x = Math.round(pending.position.x / scale);
        patch.y = Math.round(pending.position.y / scale);
      }
      if (pending.size) {
        patch.w = Math.round(pending.size.width / scale);
        patch.h = Math.round(pending.size.height / scale);
      }
      await patchWidgetSettings(patch);
    });
  }, [enqueueSettings]);

  const scheduleGeometryFlush = useCallback(() => {
    if (moveTimer.current) clearTimeout(moveTimer.current);
    moveTimer.current = setTimeout(() => {
      moveTimer.current = null;
      flushGeometry();
    }, GEOMETRY_FLUSH_MS);
  }, [flushGeometry]);

  const handleResizeStart = useCallback(() => {
    if (sizeModeRef.current === "manual") return;
    sizeModeRef.current = "manual";
    setSizeMode("manual");
  }, []);

  /** 固定便签：位置/尺寸锁定与 Win+D 豁免全部由 Rust set_widget_locked FFI 管理，禁止前端 setResizable。 */
  const handleToggleLock = useCallback(async () => {
    const nextLocked = !lockedRef.current;
    setLocked(nextLocked);
    lockedRef.current = nextLocked;
    let patch: Partial<WidgetSettings> = { locked: nextLocked };
    if (nextLocked) {
      if (sizeModeRef.current !== "manual") {
        sizeModeRef.current = "manual";
        setSizeMode("manual");
      }
      if (isTauri()) {
        try {
          const win = getCurrentWindow();
          const scale = await win.scaleFactor();
          const [innerSize, outerPos] = await Promise.all([
            win.innerSize(),
            win.outerPosition(),
          ]);
          patch = {
            ...patch,
            w: clampWidgetWidth(Math.round(innerSize.width / scale)),
            h: clampWidgetHeight(Math.round(innerSize.height / scale)),
            x: Math.round(outerPos.x / scale),
            y: Math.round(outerPos.y / scale),
          };
        } catch {
          // 窗口尚未就绪时只写锁定标志
        }
      }
    }
    await patchWidgetSettings(patch);
    applyWidgetLock(nextLocked);
  }, []);

  // 初始化：主题、外观、设置、默认 Tab 与清单并行加载；ready 后再由 Rust 显示窗口。
  useEffect(() => {
    let cancelled = false;
    let disposeTheme: (() => void) | null = null;
    // 签名标题字面（Ariana Violeta）按需加载，避免首帧后字形闪换。
    loadSignatureFont();
    // 物理发丝线宽：描边用 1 设备像素（1/dpr），分数缩放下不再摊成半透明糊线。
    if (isTauri()) {
      getCurrentWindow()
        .scaleFactor()
        .then((scale) => applyHairlinePx(scale || 1))
        .catch(() => undefined);
    } else {
      applyHairlinePx(window.devicePixelRatio || 1);
    }
    void (async () => {
      const settings = await loadAppSettings();
      if (cancelled) return;
      disposeTheme = applyThemePreference(settings.theme);
      setDefaultListId(settings.defaultListId);
      setCreateDefaults({
        defaultPriority: settings.defaultPriority,
        defaultDueDate: settings.defaultDueDate,
        defaultReminderMinutes: settings.defaultReminderMinutes,
      });
      setNaturalLanguageEnabled(settings.quickAddNaturalLanguage);

      const widgetSettings = await getWidgetSettings();
      if (cancelled) return;
      if (widgetSettings.x !== null && widgetSettings.y !== null) {
        savedPositionRef.current = { x: widgetSettings.x, y: widgetSettings.y };
      }
      appearanceRef.current = widgetSettings;
      applyWidgetAppearance(widgetSettings);
      setNoteDots(widgetSettings.noteDots);
      setNoteTheme(widgetSettings.noteTheme);
      setDblEdit(widgetSettings.noteDblEdit);
      setSignature(widgetSettings.noteSignature);
      setAnchorDate(widgetSettings.anchorDate);
      const initialTab = widgetSettings.noteDefaultTab;
      activeTabRef.current = initialTab;
      setActiveTab(initialTab);

      const isLocked = widgetSettings.locked === true;
      setLocked(isLocked);
      lockedRef.current = isLocked;
      applyWidgetLock(isLocked);

      const restoredMode: WidgetSizeMode =
        widgetSettings.h !== null ? "manual" : "auto";
      sizeModeRef.current = restoredMode;
      setSizeMode(restoredMode);
      const initialDate = widgetSettings.anchorDate ?? localDateKey(new Date());
      displayedDateKeyRef.current = initialDate;

      const [batch, listRows] = await Promise.all([
        queryWidgetTasks(initialTab, initialDate, tabLimitFor(initialTab)),
        listLists(),
      ]);
      if (cancelled) return;
      setTasks(batch.tasks);
      setHasMore(batch.hasMore);
      setLists(listRows);
    })()
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (cancelled) return;
        requestAnimationFrame(() => {
          window.setTimeout(() => {
            void invoke("widget_frontend_ready").catch(() => undefined);
          }, 0);
        });
      });
    return () => {
      cancelled = true;
      disposeTheme?.();
    };
  }, []);

  // 跨窗口事件：任务变更、循环生成、同步完成、清单变更
  useEffect(() => {
    let disposed = false;
    let unlistenLists: (() => void) | null = null;

    unlistenLists = listenListsChanged(() => {
      if (listsRefreshTimerRef.current !== null) {
        window.clearTimeout(listsRefreshTimerRef.current);
      }
      listsRefreshTimerRef.current = window.setTimeout(() => {
        listsRefreshTimerRef.current = null;
        void listLists().then(setLists).catch(() => undefined);
        void refreshCurrentViewNow(false);
      }, LISTS_REFRESH_DEBOUNCE_MS);
    });

    let disposeTauriEvents: (() => void) | null = null;
    if (isTauri()) {
      void (async () => {
        const unlisteners = await Promise.all([
          listen<TasksChangedPayload>("tasks-changed", (event) => {
            const payload = event.payload;
            if (payload.source === "widget") return;
            const currentTab = activeTabRef.current;
            if (currentTab === "today") {
              const currentDate = displayedDateKeyRef.current;
              if (
                payload.affectedDateKeys.length !== 0 &&
                !payload.affectedDateKeys.includes(currentDate)
              ) {
                return;
              }
            }
            // 跨日期 Tab（todo/done/important）收到任何非自身变更都刷新当前视图
            scheduleRefreshCurrentView();
          }),
          listen("recurring-tasks-generated", () => {
            scheduleRefreshCurrentView();
          }),
          listen("sync-completed", () => {
            scheduleRefreshCurrentView();
            void listLists().then(setLists).catch(() => undefined);
          }),
        ]);
        if (disposed) {
          unlisteners.forEach((un) => un());
        } else {
          disposeTauriEvents = () => unlisteners.forEach((un) => un());
        }
      })();
    }

    return () => {
      disposed = true;
      unlistenLists?.();
      disposeTauriEvents?.();
    };
  }, [refreshCurrentViewNow, scheduleRefreshCurrentView]);

  // 外观与行为设置广播（含运行中切换 noteDefaultTab 不强行切当前 Tab）
  useEffect(() => {
    const unlisten = listenWidgetSettings((settings) => {
      appearanceRef.current = settings;
      applyWidgetAppearance(settings);
      setDblEdit(settings.noteDblEdit);
      setNoteDots(settings.noteDots);
      setNoteTheme(settings.noteTheme);
      setSignature(settings.noteSignature);

      const anySettings = settings as Partial<WidgetSettings>;
      if (
        typeof anySettings.locked === "boolean" &&
        anySettings.locked !== lockedRef.current
      ) {
        setLocked(anySettings.locked);
        lockedRef.current = anySettings.locked;
        applyWidgetLock(anySettings.locked);
      }

      const nextMode: WidgetSizeMode | null =
        anySettings.h === undefined
          ? sizeModeRef.current
          : anySettings.h === null
            ? "auto"
            : "manual";
      if (anySettings.h !== undefined && nextMode !== sizeModeRef.current) {
        sizeModeRef.current = nextMode;
        setSizeMode(nextMode);
      }
      if (
        isTauri() &&
        (anySettings.w !== undefined || anySettings.h !== undefined)
      ) {
        const explicitWidth =
          typeof anySettings.w === "number"
            ? clampWidgetWidth(anySettings.w)
            : null;
        const targetWidth =
          anySettings.w === null && nextMode === "auto"
            ? WIDGET_DEFAULT_WIDTH
            : explicitWidth;
        if (targetWidth !== null) {
          void (async () => {
            try {
              const win = getCurrentWindow();
              const scale = await win.scaleFactor();
              const size = await win.outerSize();
              if (Math.abs(size.width / scale - targetWidth) < 1) return;
              await win.setSize(new LogicalSize(targetWidth, size.height / scale));
            } catch {
              // 窗口未就绪或正在关闭
            }
          })();
        }
      }
    });
    const unlistenPreview = listenWidgetGlassPreview((preview) => {
      applyWidgetAppearance({
        ...(appearanceRef.current ?? preview),
        noteGlassOpacity: preview.noteGlassOpacity,
        noteRadius: preview.noteRadius,
      });
    });
    return () => {
      unlisten();
      unlistenPreview();
    };
  }, []);

  // 跨午夜与前台恢复（focus / visibilitychange）：对齐 AGENTS §7 重算「今天」
  const anchorDateRef = useRef(anchorDate);
  useEffect(() => {
    anchorDateRef.current = anchorDate;
  }, [anchorDate]);

  useEffect(() => {
    let refreshingForeground = false;
    const syncForeground = async () => {
      if (refreshingForeground) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      refreshingForeground = true;
      try {
        const nextToday = localDateKey(new Date());
        setTodayKey(nextToday);
        if (anchorDateRef.current === null) {
          displayedDateKeyRef.current = nextToday;
        }
        const settings = await loadAppSettings();
        setNaturalLanguageEnabled(settings.quickAddNaturalLanguage);
        setDefaultListId(settings.defaultListId);
        setCreateDefaults({
          defaultPriority: settings.defaultPriority,
          defaultDueDate: settings.defaultDueDate,
          defaultReminderMinutes: settings.defaultReminderMinutes,
        });
        await refreshCurrentViewNow(false);
      } catch {
        // 前台刷新失败静默，保留当前已显示数据
      } finally {
        refreshingForeground = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void syncForeground();
    };
    const timer = window.setInterval(() => {
      const next = localDateKey(new Date());
      setTodayKey((prev) => (prev === next ? prev : next));
      if (anchorDateRef.current === null) {
        displayedDateKeyRef.current = next;
        scheduleRefreshCurrentView();
      }
    }, 60_000);
    window.addEventListener("focus", syncForeground);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", syncForeground);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshCurrentViewNow, scheduleRefreshCurrentView]);

  // 切 Tab 或切日期时立即拉取对应集合
  const skipInitialViewRefreshRef = useRef(true);
  useEffect(() => {
    if (skipInitialViewRefreshRef.current) {
      skipInitialViewRefreshRef.current = false;
      return;
    }
    void refreshCurrentViewNow();
  }, [activeTab, displayedDateKey, refreshCurrentViewNow]);

  // 原生拖拽按下窗口 3s 续命标记（防止程序化移动污染 x/y）
  const activeRenewRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!isTauri()) return;
    let expireTimer: ReturnType<typeof setTimeout> | null = null;
    const renew = () => {
      if (expireTimer) clearTimeout(expireTimer);
      userActiveRef.current = true;
      expireTimer = setTimeout(() => {
        expireTimer = null;
        userActiveRef.current = false;
      }, 3000);
    };
    activeRenewRef.current = renew;
    const markActive = () => renew();
    window.addEventListener("pointerdown", markActive);
    return () => {
      window.removeEventListener("pointerdown", markActive);
      if (expireTimer) clearTimeout(expireTimer);
      activeRenewRef.current = null;
    };
  }, []);

  // 开机位置对账：DPI 稳定后 1.5s / onScaleChanged 时把窗口拉回合法显示器内存档坐标
  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    let unlistenScale: (() => void) | null = null;
    let scaleTimer: ReturnType<typeof setTimeout> | null = null;
    const win = getCurrentWindow();
    const reconcile = async () => {
      if (cancelled || userActiveRef.current) return;
      const saved = savedPositionRef.current;
      if (!saved) return;
      try {
        const monitors = await availableMonitors();
        const inside = monitors.some((monitor) => {
          const left = monitor.position.x / monitor.scaleFactor;
          const top = monitor.position.y / monitor.scaleFactor;
          const right = left + monitor.size.width / monitor.scaleFactor;
          const bottom = top + monitor.size.height / monitor.scaleFactor;
          return (
            saved.x >= left && saved.y >= top && saved.x < right && saved.y < bottom
          );
        });
        if (!inside) return;
        const scale = await win.scaleFactor();
        const pos = await win.outerPosition();
        if (
          Math.abs(pos.x / scale - saved.x) > 2 ||
          Math.abs(pos.y / scale - saved.y) > 2
        ) {
          await win.setPosition(new LogicalPosition(saved.x, saved.y));
        }
      } catch {
        // 忽略窗口销毁瞬态异常
      }
    };
    const initialTimer = setTimeout(() => void reconcile(), 1500);
    void win
      .onScaleChanged((event) => {
        applyHairlinePx(event.payload.scaleFactor || 1);
        if (scaleTimer) clearTimeout(scaleTimer);
        scaleTimer = setTimeout(() => void reconcile(), 300);
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenScale = fn;
      });
    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      if (scaleTimer) clearTimeout(scaleTimer);
      unlistenScale?.();
    };
  }, []);

  // 拖动/拉伸后的几何记忆（manual 才落尺寸，auto 尺寸绝不落盘）
  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    let unlistenMove: (() => void) | null = null;
    let unlistenResize: (() => void) | null = null;
    const currentWindow = getCurrentWindow();
    void (async () => {
      const nextUnlisteners = await Promise.all([
        currentWindow.onMoved((event) => {
          if (!userActiveRef.current) return;
          activeRenewRef.current?.();
          pendingGeometry.current.position = {
            x: event.payload.x,
            y: event.payload.y,
          };
          scheduleGeometryFlush();
        }),
        currentWindow.onResized((event) => {
          if (sizeModeRef.current !== "manual") return;
          pendingGeometry.current.size = {
            width: event.payload.width,
            height: event.payload.height,
          };
          scheduleGeometryFlush();
        }),
      ]);
      if (cancelled) {
        nextUnlisteners.forEach((un) => un());
        return;
      }
      [unlistenMove, unlistenResize] = nextUnlisteners;
    })();
    const flushOnUnload = () => flushGeometry();
    window.addEventListener("beforeunload", flushOnUnload);
    return () => {
      cancelled = true;
      unlistenMove?.();
      unlistenResize?.();
      if (moveTimer.current) clearTimeout(moveTimer.current);
      window.removeEventListener("beforeunload", flushOnUnload);
    };
  }, [flushGeometry, scheduleGeometryFlush]);

  // 自然高度测量：直接累加各流内块真实 offsetHeight（固定顶区 + 内容高 + 固定底区）
  useEffect(() => {
    const shell = shellRef.current;
    const list = listRef.current;
    const inner = list?.querySelector<HTMLElement>(".widget-list-inner") ?? null;
    if (!shell || !list || !inner) return;
    const measure = () => {
      const style = window.getComputedStyle(shell);
      const paddingY =
        (Number.parseFloat(style.paddingTop) || 0) +
        (Number.parseFloat(style.paddingBottom) || 0);
      const offsetH = (selector: string) =>
        shell.querySelector<HTMLElement>(selector)?.offsetHeight ?? 0;
      const next =
        paddingY +
        offsetH(".widget-header") +
        offsetH(".widget-tabs-wrap") +
        inner.offsetHeight +
        offsetH(".widget-series-prompt") +
        offsetH(".widget-composer");
      setNaturalHeight((prev) => (Math.abs(prev - next) < 1 ? prev : next));
      setScrollable(inner.offsetHeight > list.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    observer.observe(list);
    shell
      .querySelectorAll<HTMLElement>(
        ".widget-header, .widget-tabs-wrap, .widget-composer, .widget-series-prompt",
      )
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [
    activeTab,
    collapsedListIds,
    failed,
    seriesPrompt,
    lists.length,
    sizeMode,
    hasMore,
    signature,
  ]);

  // auto 高度重设窗口：固定顶边（除非超出屏幕工作区底部），Acrylic 全程保持开启
  useEffect(() => {
    if (!isTauri()) return;
    const running = heightAnimRef.current;
    if (running?.raf != null) {
      cancelAnimationFrame(running.raf);
      running.raf = null;
    }
    if (closing || naturalHeight === 0 || sizeMode !== "auto" || locked) return;
    const targetHeight = clampWidgetHeight(naturalHeight);

    void (async () => {
      try {
        const win = getCurrentWindow();
        const scale = await win.scaleFactor();
        const [pos, size] = await Promise.all([win.outerPosition(), win.outerSize()]);
        const startY = pos.y / scale;
        let targetY = startY;
        try {
          const monitor = await currentMonitor();
          if (monitor) {
            const workTop = monitor.workArea.position.y / monitor.scaleFactor;
            const workBottom =
              workTop + monitor.workArea.size.height / monitor.scaleFactor;
            if (startY + targetHeight > workBottom - 8) {
              targetY = Math.max(workTop + 8, workBottom - 8 - targetHeight);
            }
          }
        } catch {
          // 读显示器失败时只调高度
        }
        const startHeight = size.height / scale;
        const width = clampWidgetWidth(size.width / scale);
        const posX = pos.x / scale;

        if (
          !ENABLE_AUTO_HEIGHT_RAF ||
          prefersReducedMotion() ||
          Math.abs(startHeight - targetHeight) < 1
        ) {
          if (Math.abs(startHeight - targetHeight) >= 1) {
            await win.setSize(new LogicalSize(width, targetHeight));
          }
          if (Math.abs(targetY - startY) >= 1) {
            await win.setPosition(new LogicalPosition(posX, targetY));
          }
          return;
        }

        const existing = heightAnimRef.current;
        if (existing?.raf != null) {
          existing.targetHeight = targetHeight;
          existing.startedAt = performance.now();
          existing.start = {
            ...existing.start,
            height: existing.lastHeight,
            targetY,
          };
          return;
        }
        const nextState: HeightAnimState = {
          raf: null,
          writeInFlight: false,
          startedAt: performance.now(),
          lastHeight: startHeight,
          targetHeight,
          start: { x: posX, topY: startY, height: startHeight, width, targetY },
        };
        heightAnimRef.current = nextState;
        const step = () => {
          const a = heightAnimRef.current;
          if (a !== nextState || a.raf === null) return;
          const t = (performance.now() - a.startedAt) / WINDOW_SIZE_ANIM_MS;
          const k = easeOutCubic(Math.min(1, t));
          const height = a.start.height + (a.targetHeight - a.start.height) * k;
          const y = a.start.topY + (a.start.targetY - a.start.topY) * k;
          a.lastHeight = height;
          if (!a.writeInFlight) {
            a.writeInFlight = true;
            const calls: Promise<unknown>[] = [
              win.setSize(new LogicalSize(a.start.width, height)),
            ];
            if (Math.abs(y - a.start.topY) >= 1) {
              calls.push(win.setPosition(new LogicalPosition(a.start.x, y)));
            }
            void Promise.all(calls)
              .catch(() => undefined)
              .finally(() => {
                a.writeInFlight = false;
              });
          }
          if (t < 1) {
            a.raf = requestAnimationFrame(step);
          } else {
            a.raf = null;
          }
        };
        nextState.raf = requestAnimationFrame(step);
      } catch {
        // 窗口尚未就绪时静默，下次 naturalHeight 变化重试
      }
    })();
  }, [naturalHeight, closing, sizeMode, locked]);

  // 派生当前 Tab 分组（本地乐观更新后立即重过滤，勾选即刻移出当前 Tab）
  const groups = useMemo(
    () =>
      groupWidgetTasksByList(
        tasks,
        lists,
        new Set(collapsedListIds),
        activeTab,
        displayedDateKey,
        new Date(),
      ),
    [tasks, lists, collapsedListIds, activeTab, displayedDateKey],
  );
  const visibleCount = useMemo(
    () => groups.reduce((sum, group) => sum + group.tasks.length, 0),
    [groups],
  );

  // FLIP：只对 [data-task-id] 条目本身做位移过渡，不动祖先 transform
  useLayoutEffect(() => {
    const inner =
      listRef.current?.querySelector<HTMLElement>(".widget-list-inner") ?? null;
    if (!inner) return;
    const current = new Map<string, { el: HTMLElement; rect: DOMRect }>();
    for (const el of inner.querySelectorAll<HTMLElement>("[data-task-id]")) {
      const id = el.dataset.taskId;
      if (id) current.set(id, { el, rect: el.getBoundingClientRect() });
    }
    if (flipEnabledRef.current) {
      flipEnabledRef.current = false;
      if (!prefersReducedMotion()) {
        for (const [id, entry] of current) {
          const prev = prevRectsRef.current.get(id);
          if (!prev) continue;
          const dx = prev.rect.left - entry.rect.left;
          const dy = prev.rect.top - entry.rect.top;
          if (Math.abs(dx) < 2 && Math.abs(dy) < 2) continue;
          entry.el.animate(
            [
              { transform: `translate(${dx}px, ${dy}px)` },
              { transform: "translate(0, 0)" },
            ],
            { duration: 240, easing: "cubic-bezier(0.25, 0.8, 0.25, 1)" },
          );
        }
      }
    }
    prevRectsRef.current = current;
  }, [groups]);

  const handleClose = useCallback(() => {
    if (!isTauri()) return;
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => {
      void invoke("hide_widget_window").catch(() => undefined);
      setClosing(false);
    }, CLOSE_ANIMATION_MS);
  }, [closing]);

  const handleCloseRef = useRef(handleClose);
  useEffect(() => {
    handleCloseRef.current = handleClose;
  }, [handleClose]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    void (async () => {
      const next = await Promise.all([
        listen("widget-shown", () => {
          void refreshCurrentViewNow(false);
          if (prefersReducedMotion()) return;
          shellRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: 240,
            easing: "ease-out",
          });
        }),
        listen("widget-hide-request", () => {
          handleCloseRef.current();
        }),
      ]);
      if (disposed) {
        next.forEach((un) => un());
        return;
      }
      unlisteners.push(...next);
    })();
    return () => {
      disposed = true;
      unlisteners.forEach((un) => un());
    };
  }, [refreshCurrentViewNow]);

  function handleTabChange(next: WidgetTabId) {
    setItemMenu(null);
    setSeriesPrompt(null);
    flipEnabledRef.current = false;
    setActiveTab(next);
    activeTabRef.current = next;
  }

  function toggleGroupCollapse(groupKey: string) {
    setCollapsedListIds((prev) => {
      const set = new Set(prev);
      if (set.has(groupKey)) set.delete(groupKey);
      else set.add(groupKey);
      const next = [...set];
      writeWidgetLocalPref(WIDGET_COLLAPSED_LISTS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  function handleGoView(listId: string) {
    setCollapsedListIds((prev) => {
      const next = prev.filter((key) => key !== listId);
      writeWidgetLocalPref(WIDGET_COLLAPSED_LISTS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
    handleTabChange("todo");
  }

  function changeAnchorDate(nextAnchor: string | null) {
    setSeriesPrompt(null);
    const normalized =
      nextAnchor === localDateKey(new Date()) ? null : nextAnchor;
    setAnchorDate(normalized);
    const target = normalized ?? localDateKey(new Date());
    displayedDateKeyRef.current = target;
    enqueueSettings(() => patchWidgetSettings({ anchorDate: normalized }));
  }

  function navigateBy(delta: number) {
    changeAnchorDate(shiftDateKey(displayedDateKey, delta));
  }

  async function handleToggle(task: Task) {
    const completed = task.status !== "done";
    setSeriesPrompt(null);
    setBusyTaskId(task.id);
    flipEnabledRef.current = true;
    setTasks((prev) =>
      prev.map((row) =>
        row.id === task.id
          ? {
              ...row,
              status: completed ? "done" : "todo",
              completedAt: completed ? new Date().toISOString() : null,
            }
          : row,
      ),
    );
    try {
      const updated = await setTaskCompleted(task.id, completed);
      setTasks((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      notifyTasksChanged("widget");
      if (completed && task.recurringRuleId) {
        void offerEndRecurringSeries(task);
      }
    } catch {
      await refreshCurrentViewNow(false);
    } finally {
      setBusyTaskId(null);
    }
  }

  function openSeriesPrompt(
    task: Task,
    initialMode: WidgetSeriesPromptState["initialMode"],
    completesCurrentTask: boolean,
  ) {
    seriesPromptCounter.current += 1;
    setSeriesPrompt({
      requestId: seriesPromptCounter.current,
      task,
      initialMode,
      completesCurrentTask,
    });
  }

  async function offerEndRecurringSeries(task: Task) {
    if (!task.recurringRuleId) return;
    try {
      const rules = await listRecurringRules();
      const rule = rules.find((item) => item.id === task.recurringRuleId);
      if (!rule?.enabled || !rule.nextDueAt) return;
      openSeriesPrompt(task, "offer", false);
    } catch {
      // 完成主流程已成功；规则读取失败不打扰用户
    }
  }

  async function handleEndRecurringSeries(taskId: string) {
    await completeTaskAndEndRecurringSeries(taskId);
    await refreshCurrentViewNow(false);
    notifyTasksChanged("widget");
  }

  async function handleRename(task: Task, title: string) {
    setBusyTaskId(task.id);
    setTasks((prev) =>
      prev.map((row) => (row.id === task.id ? { ...row, title } : row)),
    );
    try {
      const updated = await updateTask(
        buildUpdateTaskInput(task, { title }),
      );
      setTasks((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      notifyTasksChanged("widget");
    } catch {
      await refreshCurrentViewNow(false);
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleCreate(input: CreateTaskInput): Promise<Task> {
    const created = await createTask(input);
    await refreshCurrentViewNow(false);
    // 新建落在当前可见范围时自动展开目标组，保证「建完即见」。
    const visibleInTab = isTaskInWidgetTab(
      created,
      activeTabRef.current,
      displayedDateKeyRef.current,
      new Date(),
    );
    if (visibleInTab && created.listId) {
      setCollapsedListIds((prev) => {
        if (!prev.includes(created.listId)) return prev;
        const next = prev.filter((id) => id !== created.listId);
        writeWidgetLocalPref(
          WIDGET_COLLAPSED_LISTS_STORAGE_KEY,
          JSON.stringify(next),
        );
        return next;
      });
    }
    notifyTasksChanged("widget");
    return created;
  }

  async function handleDelete(task: Task) {
    setItemMenu(null);
    setSeriesPrompt(null);
    flipEnabledRef.current = true;
    setTasks((prev) => prev.filter((row) => row.id !== task.id));
    try {
      await deleteTask(task.id);
      notifyTasksChanged("widget");
    } catch {
      await refreshCurrentViewNow(false);
    }
  }

  function handleItemContextMenu(
    task: Task,
    event: React.MouseEvent<HTMLElement>,
  ) {
    setSeriesPrompt(null);
    setItemMenu({ taskId: task.id, x: event.clientX, y: event.clientY });
  }

  function handleItemMenuAction(action: WidgetItemMenuAction) {
    const target = itemMenu
      ? (tasks.find((task) => task.id === itemMenu.taskId) ?? null)
      : null;
    setItemMenu(null);
    if (!target) return;
    if (action === "detail") {
      openTaskInMainWindow(target.id);
    } else if (action === "recurring") {
      openTaskRecurringInMainWindow(target.id);
    } else if (action === "delete") {
      void handleDelete(target);
    } else {
      openSeriesPrompt(target, "confirm", target.status !== "done");
    }
  }

  useEffect(() => {
    if (!itemMenu) return;
    const close = (event: FocusEvent) => {
      // 严格只在窗口本身触发 blur 时关闭；子元素焦点切换与无头浏览器模拟点击引发的
      // document.hasFocus() 短暂 false 都不关闭菜单。
      if (event.target === window) setItemMenu(null);
    };
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, [itemMenu]);

  const itemMenuTask = itemMenu
    ? (tasks.find((task) => task.id === itemMenu.taskId) ?? null)
    : null;
  const showDateNav = activeTab === "today";
  const hasSignature = signature.trim().length > 0;
  const titleText =
    signature.trim() ||
    (activeTab === "today"
      ? formatDateHeadline(displayedDateKey, todayKey)
      : "Cherish Now");
  const dateCaption =
    activeTab === "today"
      ? formatDateCaption(displayedDateKey, todayKey, hasSignature)
      : undefined;
  const titleHint =
    activeTab === "today"
      ? `${formatWeekdayLabel(displayedDateKey)} · ${displayedDateKey}`
      : undefined;

  const renderTaskItem = (task: Task) => (
    <WidgetTaskItem
      key={task.id}
      task={task}
      busy={busyTaskId === task.id}
      editable={dblEdit}
      onToggle={() => void handleToggle(task)}
      onRename={(title) => void handleRename(task, title)}
      onDelete={() => void handleDelete(task)}
      onOpenDetail={() => openTaskInMainWindow(task.id)}
      onContextMenu={(event) => handleItemContextMenu(task, event)}
    />
  );

  return (
    <div
      ref={stageRef}
      className={[
        "widget-stage",
        closing ? "is-closing" : "",
        locked ? "is-locked" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-tauri-drag-region={locked ? "false" : "deep"}
      data-widget-tab={activeTab}
      onContextMenu={(event) => event.preventDefault()}
    >
      {noteTheme === "sky" && <WidgetPinTop />}
      {!locked && <WidgetResizeHandles onResizeStart={handleResizeStart} />}

      <div className="widget-shell" ref={shellRef}>
        <WidgetHeader
          title={titleText}
          titleHint={titleHint}
          dateCaption={dateCaption}
          showDateNav={showDateNav}
          isAnchored={anchorDate !== null}
          locked={locked}
          onPrev={() => navigateBy(-1)}
          onNext={() => navigateBy(1)}
          onBackToToday={() => changeAnchorDate(null)}
          onToggleLock={() => void handleToggleLock()}
          onClose={handleClose}
        />
        <WidgetSegmentTabs active={activeTab} onChange={handleTabChange} />

        <div
          className="widget-body"
          role="tabpanel"
          id="widget-panel"
          aria-labelledby={`widget-tab-${activeTab}`}
        >
          <div
            className={`widget-list ${scrollable ? "is-scrollable" : ""}`.trim()}
            data-tauri-drag-region="false"
            ref={listRef}
          >
            <div
              key={activeTab}
              className="widget-list-inner"
            >
              {failed ? (
                <button
                  type="button"
                  className="widget-empty widget-empty-retry"
                  onClick={() => void refreshCurrentViewNow()}
                >
                  加载失败，点击重试
                </button>
              ) : visibleCount === 0 ? (
                <p className="widget-empty">
                  {widgetEmptyText(activeTab, displayedDateKey === todayKey)}
                </p>
              ) : (
                <>
                  {groups.map((group) => (
                    <WidgetTaskGroup
                      key={group.key}
                      group={group}
                      showDots={noteDots}
                      onToggleCollapse={toggleGroupCollapse}
                    >
                      {group.tasks.map(renderTaskItem)}
                    </WidgetTaskGroup>
                  ))}
                  {activeTab === "done" && hasMore && (
                    <button
                      type="button"
                      className="widget-more-link"
                      onClick={() => {
                        if (isTauri()) {
                          void invoke("show_main_window").catch(() => undefined);
                        }
                      }}
                    >
                      在主窗查看全部已完成
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
          {seriesPrompt && (
            <WidgetSeriesPrompt
              key={seriesPrompt.requestId}
              initialMode={seriesPrompt.initialMode}
              completesCurrentTask={seriesPrompt.completesCurrentTask}
              onConfirm={() => handleEndRecurringSeries(seriesPrompt.task.id)}
              onDismiss={dismissSeriesPrompt}
            />
          )}
        </div>

        <WidgetComposer
          lists={lists}
          defaultListId={defaultListId}
          targetDateKey={displayedDateKey}
          todayKey={todayKey}
          activeTab={activeTab}
          createDefaults={createDefaults}
          naturalLanguageEnabled={naturalLanguageEnabled}
          noteDots={noteDots}
          externalMenuOpen={itemMenu !== null}
          onCreate={handleCreate}
          onGoView={handleGoView}
          onCloseItemMenu={() => setItemMenu(null)}
        />
      </div>

      {itemMenu && itemMenuTask && (
        <WidgetItemMenu
          x={itemMenu.x}
          y={itemMenu.y}
          hasRecurringRule={itemMenuTask.recurringRuleId !== null}
          completed={itemMenuTask.status === "done"}
          onAction={handleItemMenuAction}
          onClose={() => setItemMenu(null)}
        />
      )}
    </div>
  );
}
