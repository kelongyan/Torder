import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AlertCircle, Plus, Tag, X } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { applyAccentPreference, applyThemePreference } from "../utils/theme";
import { applyUiFont, cacheUiFont, readCachedUiFont } from "../utils/embeddedFonts";
import { saveAppSetting } from "../services/settingsService";
import {
  checkForUpdate,
  dismissUpdatePrompt,
  shouldShowUpdatePrompt,
} from "../services/appService";
import { useTaskStore, viewScope } from "../stores/taskStore";
import { setFocusDndEnabled } from "../stores/focusStore";
import type {
  CreateTaskInput,
  RecurringRule,
  Task,
  TaskList,
  TaskScope,
  TaskLayout,
  UpdateTaskInput,
} from "../types/database";
import {
  defaultAppSettings,
  type AppSettings,
  type SavedTaskView,
  type ThemePreference,
  type UpdateInfo,
} from "../types/settings";
import type { ConfirmState } from "../types/ui";
import {
  buildCounts,
  getScopeTitle,
  pickDefaultListId,
} from "../utils/taskHelpers";

import { Sidebar } from "../components/layout/Sidebar";
import { MobileShell } from "../mobile/MobileShell";
import type { MobileShellProps } from "../mobile/types";
import { MainHeader } from "../components/layout/MainHeader";
import { TaskListView } from "../components/task/TaskListView";
import { TaskBoard } from "../components/task/TaskBoard";
import { TaskCalendar } from "../components/task/TaskCalendar";
import {
  createList,
  deleteList,
  listLists,
  updateList,
} from "../services/listService";
import type { ListOrderPatch } from "../utils/listReorder";
import {
  moveWithinOrder,
  normalizeOrder,
  readManualOrders,
  readSortMode,
  scopeOrderKey,
  writeManualOrders,
  writeSortMode,
  type ManualOrders,
  type SortMode,
} from "../utils/manualOrder";
import { notifyTasksChanged } from "../services/widgetService";
import { TaskDetailPanel } from "../components/detail/TaskDetailPanel";
import {
  attachPendingAttachments,
  type PendingTaskAttachment,
} from "../services/pendingAttachmentService";
import { listRecurringRules } from "../services/recurringService";
import { completeTaskAndEndRecurringSeries } from "../services/taskService";
import { TaskCreateDialog } from "../components/dialog/TaskCreateDialog";
import { RecurringRuleDialog } from "../components/dialog/RecurringRuleDialog";
import { RecurringRulesView } from "../components/recurring/RecurringRulesView";
import { ListDialog } from "../components/dialog/ListDialog";
import { ConfirmDialog } from "../components/dialog/ConfirmDialog";
import { SettingsDialog } from "../components/dialog/SettingsDialog";
import { StatsDialog } from "../components/dialog/StatsDialog";
import { FocusDialog } from "../components/dialog/FocusDialog";
import { ReviewDialog } from "../components/dialog/ReviewDialog";
import { ProjectHeader } from "../components/project/ProjectHeader";
import { SearchResultView } from "../components/search/SearchResultView";
import { TaskSearchDialog } from "../components/search/TaskSearchDialog";
import { searchAllTasks } from "../components/search/searchUtils";
import { TagManagerDialog } from "../components/dialog/TagManagerDialog";
import { notifyFocusFinished } from "../services/focusService";
import { sendNotice } from "../services/noticeService";
import { localDateKey } from "../services/taskQuery";
import { overdueShiftPatches } from "../utils/taskStats";
import { ShortcutsDialog } from "../components/dialog/ShortcutsDialog";
import { ToastHost } from "../components/common/ToastHost";
import { WindowTitleBar } from "../components/layout/WindowTitleBar";
import { SavedViewDialog } from "../components/dialog/SavedViewDialog";
import { BatchEditDialog } from "../components/dialog/BatchEditDialog";
import { UpdateDialog } from "../components/dialog/UpdateDialog";
import packageJson from "../../package.json";

import { useAppInit } from "../hooks/useAppInit";
import { useAppDataLoaders } from "../hooks/useAppDataLoaders";
import { useDialogManager } from "../hooks/useDialogManager";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import { useTaskReminder } from "../hooks/useTaskReminder";
import { usePresence } from "../hooks/usePresence";
import { useSyncLifecycle } from "../hooks/useSyncLifecycle";
import { useToast } from "../hooks/useToast";
import { useTrayQuickAdd } from "../hooks/useTrayQuickAdd";
import { useTrayNavigation } from "../hooks/useTrayNavigation";
import { useSavedViewActions } from "../hooks/useSavedViewActions";
import { useCalendarEventActions } from "../hooks/useCalendarEventActions";
import { useRecurringActions } from "../hooks/useRecurringActions";
import { useTaskActions } from "../hooks/useTaskActions";
import { isMobile } from "../utils/platform";
import { MonthCalendar } from "../components/task/MonthCalendar";
import { WeekCalendar } from "../components/task/WeekCalendar";
import { CalendarEventDialog } from "../components/dialog/CalendarEventDialog";
import type { SyncStatus } from "../types/sync";
import { normalizeError } from "../utils/normalizeError";
import { getTaskCalendarKey } from "../utils/taskDates";

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => {
    finished: Promise<void>;
    ready: Promise<void>;
    updateCallbackDone: Promise<void>;
    skipTransition: () => void;
  };
};

function App() {
  const [lists, setLists] = useState<TaskList[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...defaultAppSettings,
    uiFont: readCachedUiFont(),
  }));
  const [appError, setAppError] = useState<string | null>(null);
  const [autoBackup, setAutoBackup] = useState(false);
  const [syncAutoEnabled, setSyncAutoEnabled] = useState(true);
  const [syncWifiOnly, setSyncWifiOnly] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [recurringViewActive, setRecurringViewActive] = useState(false);
  const [createScheduledDate, setCreateScheduledDate] = useState("");
  const [savedViewDialogOpen, setSavedViewDialogOpen] = useState(false);
  const [editingSavedView, setEditingSavedView] =
    useState<SavedTaskView | null>(null);
  const savedViewPresence = usePresence(savedViewDialogOpen, 280);
  // A-01：批量编辑弹窗（与回收站批量共用 store 里的选择状态）。
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const batchEditPresence = usePresence(batchEditOpen, 280);
  // 阶段 A：专注模式控制面板（T-02）。
  const [focusOpen, setFocusOpen] = useState(false);
  const focusPresence = usePresence(focusOpen, 280);
  // 阶段 C：每日回顾面板（T-04）。
  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewPresence = usePresence(reviewOpen, 280);
  // 阶段 C：标签管理弹窗（T-07 二期）。
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const tagManagerPresence = usePresence(tagManagerOpen, 280);
  // 阶段 D-3：独立全库搜索结果页（T-08）。
  const [searchViewActive, setSearchViewActive] = useState(false);
  const searchReturnQuery = useRef("");
  const [taskSearchOpen, setTaskSearchOpen] = useState(false);
  const taskSearchPresence = usePresence(taskSearchOpen, 280);
  // B-02：手动排序模式与各视图的手动顺序（设备本地偏好，不写库、不同步）。
  const [sortMode, setSortMode] = useState<SortMode>(() => readSortMode());
  const [manualOrders, setManualOrders] = useState<ManualOrders>(() =>
    readManualOrders(),
  );
  const [createTaskInitialTitle, setCreateTaskInitialTitle] = useState("");
  const [pendingUpdate, setPendingUpdate] = useState<{
    info: UpdateInfo;
    open: boolean;
  } | null>(null);

  const dialog = useDialogManager();
  const {
    menuOpen,
    mobileSidebarOpen,
    editingList,
    editingRecurringRule,
    recurringSourceTask,
    editingCalendarEvent,
    eventDialogDefaultDate,
    createPresence,
    listDialogPresence,
    shortcutsPresence,
    settingsPresence,
    statsPresence,
    confirmPresence,
    recurringDialogPresence,
    calendarEventDialogPresence,
    setMenuOpen,
    setMobileSidebarOpen,
    setCreateOpen,
    setListDialogOpen,
    setShortcutsOpen,
    setSettingsOpen,
    setStatsOpen,
    setConfirmState,
    setRecurringDialogOpen,
    setEditingRecurringRule,
    setRecurringSourceTask,
    setCalendarEventDialogOpen,
    openCreateDialog,
    openSettingsDialog,
    openStatsDialog,
    openAddListDialog,
    openEditListDialog,
    openNewRecurringDialog,
    openNewCalendarEvent,
    openEditCalendarEvent,
    openMobileSidebar,
    closeMobileSidebar,
    closeDialogs,
  } = dialog;

  // 稳定引用：useAppDataLoaders 的两个 [onError] effect 依赖它，内联箭头会导致每次渲染全量重拉
  const handleDataLoadError = useCallback(
    (nextError: string) => setAppError(nextError),
    [],
  );

  const {
    calendarEvents,
    setCalendarEvents,
    recurringRules,
    setRecurringRules,
    recurringLoading,
    loadRecurringRules,
  } = useAppDataLoaders(handleDataLoadError);

  const { toasts, pushToast, dismissToast, pauseToast, resumeToast } =
    useToast();
  const requestEndRecurringSeries = useCallback(
    (task: Task) => {
      setConfirmState({
        title: "结束后续循环",
        body: `“${task.title}”已完成。其余待办将取消，之后不再生成新的循环任务。`,
        confirmText: "结束循环",
        danger: true,
        onConfirm: async () => {
          await completeTaskAndEndRecurringSeries(task.id);
          await Promise.all([
            useTaskStore.getState().loadTasks(),
            loadRecurringRules(),
          ]);
          setConfirmState(null);
          notifyTasksChanged("main");
          pushToast("已结束后续循环", "info");
        },
      });
    },
    [loadRecurringRules, pushToast, setConfirmState],
  );
  const offerEndRecurringSeries = useCallback(
    async (task: Task) => {
      if (!task.recurringRuleId) return;
      try {
        const rules = await listRecurringRules();
        const rule = rules.find((item) => item.id === task.recurringRuleId);
        if (!rule?.enabled || !rule.nextDueAt) return;
        pushToast("本次已完成", "success", {
          label: "结束后续循环",
          onClick: () => requestEndRecurringSeries(task),
        });
      } catch {
        // 完成动作已经成功；规则状态读取失败时保持原行为，不打扰用户。
      }
    },
    [pushToast, requestEndRecurringSeries],
  );
  // 阶段 D · T-10 乙组：每日回顾提醒（到点发系统通知 + 本地 toast；
  // 未启动不补发——应用运行中每 30s 检查一次整分匹配，localStorage 节流当日一次）。
  useEffect(() => {
    if (!settings.reviewReminderEnabled) return;
    const lastKey = "torder-review-reminder-date";
    const check = () => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(
        now.getMinutes(),
      ).padStart(2, "0")}`;
      if (hhmm !== settings.reviewReminderTime) return;
      const today = localDateKey(now);
      try {
        if (localStorage.getItem(lastKey) === today) return;
        localStorage.setItem(lastKey, today);
      } catch {
        // 隐私模式等不可用时每次整分都提醒一次（低风险）。
      }
      pushToast("该做每日回顾了", "info");
      void sendNotice("每日回顾", "看一眼今天：完成、逾期与顺延。");
    };
    const timer = window.setInterval(check, 30_000);
    return () => window.clearInterval(timer);
  }, [pushToast, settings.reviewReminderEnabled, settings.reviewReminderTime]);
  // 阶段 A：专注一轮自然结束 —— 本地提示 + Rust 权威系统通知。
  const handleFocusFinished = useCallback(() => {
    pushToast("本轮专注已完成", "success");
    void notifyFocusFinished();
  }, [pushToast]);
  const handleTagChanged = useCallback(
    (affected: number, message: string) => {
      void useTaskStore.getState().loadTasks();
      if (affected > 0) pushToast(message, "success");
    },
    [pushToast],
  );
  const handleReviewShifts = useCallback(
    (count: number) => {
      if (count > 0) pushToast(`已顺延 ${count} 项逾期任务到明天`, "success");
    },
    [pushToast],
  );
  const mobile = isMobile();

  // M3.2 移动端滚动折叠：捕获 .content-panel 滚动，向下隐藏主 header。
  const [mobileHeaderHidden, setMobileHeaderHidden] = useState(false);
  const lastContentScroll = useRef(0);
  useEffect(() => {
    if (!mobile) return;
    const onScrollCapture = () => {
      const panel = document.querySelector<HTMLElement>(".content-panel");
      if (!panel) return;
      const y = panel.scrollTop;
      const delta = y - lastContentScroll.current;
      lastContentScroll.current = y;
      if (y <= 4) {
        setMobileHeaderHidden(false);
        return;
      }
      setMobileHeaderHidden(delta > 6);
    };
    window.addEventListener("scroll", onScrollCapture, true);
    return () => window.removeEventListener("scroll", onScrollCapture, true);
  }, [mobile]);

  useEffect(() => {
    const root = document.documentElement;
    if (!mobile) {
      root.style.removeProperty("--app-viewport-height");
      root.style.removeProperty("--app-viewport-offset-top");
      return;
    }

    const updateViewportVars = () => {
      const viewport = window.visualViewport;
      root.style.setProperty(
        "--app-viewport-height",
        `${viewport?.height ?? window.innerHeight}px`,
      );
      root.style.setProperty(
        "--app-viewport-offset-top",
        `${viewport?.offsetTop ?? 0}px`,
      );
    };

    updateViewportVars();
    window.addEventListener("resize", updateViewportVars);
    window.visualViewport?.addEventListener("resize", updateViewportVars);
    window.visualViewport?.addEventListener("scroll", updateViewportVars);

    return () => {
      window.removeEventListener("resize", updateViewportVars);
      window.visualViewport?.removeEventListener("resize", updateViewportVars);
      window.visualViewport?.removeEventListener("scroll", updateViewportVars);
      root.style.removeProperty("--app-viewport-height");
      root.style.removeProperty("--app-viewport-offset-top");
    };
  }, [mobile]);

  const {
    scope,
    layout,
    searchQuery,
    filter,
    showCompleted,
    allTasks,
    tasks,
    attachmentCounts,
    selectedTaskId,
    batchMode,
    batchSelectedIds,
    loading,
    error,
    setScope,
    setLayout,
    setSearchQuery,
    toggleFilterTag,
    clearFilterTags,
    setShowCompleted,
    addTask,
    saveTask,
    toggleTask,
    patchTask,
    selectTask,
    toggleBatchMode,
    toggleBatchSelected,
    clearBatchSelection,
    clearError,
  } = useTaskStore();

  // 阶段 D · T-10 乙组：逾期自动顺延到明天。规则唯一来源
  // taskStats.overdueShiftPatches（与每日回顾「一键顺延」同一实现）。
  // 每日一次：数据就绪后先写当日标记再逐条顺延，防止 effect 重入；
  // 数据未就绪（loading/空库）不占位，等 30s 间隔重查（兼顾跨日场景）。
  const tasksReady = !loading && allTasks.length > 0;
  useEffect(() => {
    if (!settings.autoPostponeOverdue || !tasksReady) return;
    const lastKey = "torder-auto-postpone-date";
    let cancelled = false;
    const run = async () => {
      const state = useTaskStore.getState();
      if (state.loading || state.allTasks.length === 0) return;
      const today = localDateKey(new Date());
      try {
        if (localStorage.getItem(lastKey) === today) return;
        localStorage.setItem(lastKey, today);
      } catch {
        // 隐私模式等不可用时每次重查都会尝试（无逾期时开销可忽略）。
      }
      const patches = overdueShiftPatches(state.allTasks, today);
      if (patches.length === 0) return;
      let shifted = 0;
      for (const { taskId, patch } of patches) {
        if (cancelled) return;
        try {
          await useTaskStore.getState().patchTask(taskId, patch);
          shifted += 1;
        } catch {
          // 单条失败不阻断其余任务，留待明日或手动回顾兜底。
        }
      }
      if (shifted > 0 && !cancelled) {
        pushToast(`已自动顺延 ${shifted} 项逾期任务到明天`, "info");
      }
    };
    void run();
    const timer = window.setInterval(() => void run(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pushToast, settings.autoPostponeOverdue, tasksReady]);

  const selectedTask = useMemo(
    () =>
      allTasks.find((task) => task.id === selectedTaskId) ??
      tasks.find((task) => task.id === selectedTaskId) ??
      null,
    [allTasks, selectedTaskId, tasks],
  );

  const searchMatchingTasks = useMemo(() => {
    if (!searchViewActive) return [];
    return searchAllTasks(allTasks, searchQuery, filter, showCompleted);
  }, [allTasks, filter, searchQuery, searchViewActive, showCompleted]);

  const currentTitle = useMemo(
    () =>
      searchViewActive
        ? "搜索结果"
        : recurringViewActive
          ? "循环任务"
          : getScopeTitle(scope, lists),
    [lists, recurringViewActive, scope, searchViewActive],
  );
  const counts = useMemo(
    () => buildCounts(allTasks, lists, showCompleted, filter.tags),
    [allTasks, filter.tags, lists, showCompleted],
  );
  /** R04 筛选面板的标签组：取自全部任务，去重后按字典序稳定排列。 */
  const availableTags = useMemo(() => {
    const seen = new Set<string>();
    for (const task of allTasks) {
      if (task.status === "archived") continue;
      for (const tag of task.tags) {
        const value = tag.trim();
        if (value) seen.add(value);
      }
    }
    return [...seen].sort((left, right) =>
      left.localeCompare(right, "zh-Hans-CN"),
    );
  }, [allTasks]);
  // 阶段 D · T-06：当前清单（list scope）与其全量任务（项目头统计口径）。
  const currentList = useMemo(
    () =>
      scope.kind === "list"
        ? (lists.find((item) => item.id === scope.listId) ?? null)
        : null,
    [lists, scope],
  );
  const currentListTasks = useMemo(
    () =>
      currentList
        ? allTasks.filter((task) => task.listId === currentList.id)
        : [],
    [allTasks, currentList],
  );
  const activeSavedViewId = useMemo(
    () =>
      settings.savedViews.find(
        (view) =>
          sameScope(view.scope, scope) &&
          view.query === searchQuery &&
          view.showCompleted === showCompleted &&
          view.layout === layout,
      )?.id ?? null,
    [layout, scope, searchQuery, settings.savedViews, showCompleted],
  );
  const defaultListId = useMemo(() => {
    if (scope.kind === "list") return scope.listId;
    if (lists.some((list) => list.id === settings.defaultListId)) {
      return settings.defaultListId;
    }
    return pickDefaultListId(scope, lists);
  }, [lists, scope, settings.defaultListId]);
  const deletedViewActive =
    !recurringViewActive && scope.kind === "view" && scope.view === "deleted";
  // B-01：归档视图强制列表布局（看板/日历没有归档语义），并隐藏布局切换。
  const archivedViewActive =
    !recurringViewActive && scope.kind === "view" && scope.view === "archived";
  const effectiveLayout =
    deletedViewActive || archivedViewActive ? "list" : layout;
  const scopeKey = useMemo(() => scopeOrderKey(scope), [scope]);
  /**
   * A-01：批量选择/编辑从回收站扩展到列表布局下的普通视图。其他布局没有行选择
   * 面板，隐藏入口，避免进入一个「无法勾选任何任务」的批量状态。
   * 退出批量时同步收起批量编辑弹窗——B 键或头部按钮可能在弹窗打开时触发切换。
   */
  const handleToggleBatchMode = useCallback(() => {
    if (batchMode) setBatchEditOpen(false);
    toggleBatchMode();
  }, [batchMode, toggleBatchMode]);
  const toggleSelectableBatchMode =
    !searchViewActive && !recurringViewActive && effectiveLayout === "list"
      ? handleToggleBatchMode
      : undefined;
  const batchEditEntryActive =
    toggleSelectableBatchMode !== undefined && !deletedViewActive;
  // 清单页头（ProjectHeader）在 list scope 下渲染标题/统计/进度条，主头部标题隐藏，
  // 避免同屏出现两个清单名。渲染条件必须与下方 ProjectHeader 的 JSX 判断保持一致。
  const projectHeaderActive =
    scope.kind === "list" &&
    !searchViewActive &&
    !recurringViewActive &&
    !deletedViewActive &&
    currentList !== null;
  // R3：视图副标题按设计稿映射（今天=日期、计划=接下来 7 天、已完成=最近 30 天）。
  // 原头部 ViewSummary 进度与分组头进度重复且挤压标题，撤掉后由 MainHeader 显示「N 项 · 布局」兜底。
  // D4 今日已完成段：从 allTasks 筛 completedAt 在今天的任务（不动 taskQuery/Rust 查询语义）。
  const completedTodayTasks = useMemo(
    () =>
      allTasks.filter((task) => {
        if (task.status !== "done" || !task.completedAt) return false;
        try {
          return (
            new Date(task.completedAt).toDateString() ===
            new Date().toDateString()
          );
        } catch {
          return false;
        }
      }),
    [allTasks],
  );
  /**
   * F1 · T-07 侧栏标签分组：从在用标签聚合 `{tag, count}`。
   * 只数未删除的任务，按「计数降序 → 名称升序」排，保证顺序稳定不跳动。
   */
  const sidebarTags = useMemo(() => {
    const counter = new Map<string, number>();
    for (const task of allTasks) {
      if (task.deletedAt || task.status === "archived") continue;
      for (const tag of task.tags) {
        counter.set(tag, (counter.get(tag) ?? 0) + 1);
      }
    }
    return [...counter.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [allTasks]);
  const scopeSubtitle = useMemo(() => {
    if (recurringViewActive || scope.kind !== "view") return null;
    if (scope.view === "today") {
      const now = new Date();
      return `${now.getMonth() + 1}月${now.getDate()}日 星期${"日一二三四五六"[now.getDay()]}`;
    }
    if (scope.view === "planned") return "接下来 7 天";
    if (scope.view === "completed") return "最近 30 天";
    return null;
  }, [recurringViewActive, scope]);
  const contentKey = useMemo(
    () =>
      [
        searchViewActive
          ? "search"
          : recurringViewActive
            ? "recurring"
            : effectiveLayout,
        scope.kind,
        scope.kind === "view" ? scope.view : scope.listId,
        showCompleted,
      ].join(":"),
    [
      effectiveLayout,
      recurringViewActive,
      scope,
      searchViewActive,
      showCompleted,
    ],
  );
  const exitSearchResults = useCallback(() => {
    setSearchViewActive(false);
    void setSearchQuery(searchReturnQuery.current);
  }, [setSearchQuery]);

  const handleLayoutChange = useCallback(
    (nextLayout: TaskLayout) => {
      // 离开列表布局后没有行选择面板，退出批量状态（A-01）。
      if (nextLayout !== "list") clearBatchSelection();
      const panel = document.querySelector(".content-motion");
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      if (panel && !reduceMotion) {
        panel.setAttribute("data-layout-entering", "true");
        window.setTimeout(() => {
          setLayout(nextLayout);
          window.requestAnimationFrame(() => {
            panel.removeAttribute("data-layout-entering");
          });
        }, 150);
        return;
      }
      setLayout(nextLayout);
    },
    [clearBatchSelection, setLayout],
  );

  const layoutTransitionRef = useRef(handleLayoutChange);
  useEffect(() => {
    layoutTransitionRef.current = handleLayoutChange;
  }, [handleLayoutChange]);

  const handleLayoutChangeWithTransition = useCallback(
    (nextLayout: TaskLayout) => layoutTransitionRef.current(nextLayout),
    [],
  );

  const openRecurringView = useCallback(() => {
    setRecurringViewActive(true);
    if (searchViewActive) exitSearchResults();
    setMenuOpen(false);
    setMobileSidebarOpen(false);
    selectTask(null);
    clearBatchSelection();
    void loadRecurringRules();
  }, [
    clearBatchSelection,
    exitSearchResults,
    loadRecurringRules,
    searchViewActive,
    selectTask,
    setMenuOpen,
    setMobileSidebarOpen,
  ]);

  const handleOpenSearch = useCallback(
    (queryToSearch: string) => {
      if (!searchViewActive) searchReturnQuery.current = searchQuery;
      void setSearchQuery(queryToSearch);
      setSearchViewActive(true);
      setRecurringViewActive(false);
      setMenuOpen(false);
      setMobileSidebarOpen(false);
      selectTask(null);
      clearBatchSelection();
    },
    [
      clearBatchSelection,
      searchQuery,
      searchViewActive,
      selectTask,
      setMenuOpen,
      setMobileSidebarOpen,
      setSearchQuery,
    ],
  );

  const closeEverything = useCallback(() => {
    closeDialogs();
    setSavedViewDialogOpen(false);
    setRecurringViewActive(false);
    setTaskSearchOpen(false);
    setReviewOpen(false);
    if (searchViewActive) exitSearchResults();
    selectTask(null);
    clearBatchSelection();
    setBatchEditOpen(false);
  }, [
    closeDialogs,
    clearBatchSelection,
    exitSearchResults,
    searchViewActive,
    selectTask,
  ]);

  // M1.5 移动端系统返回：按弹层栈从内到外逐层关闭，返回 false 表示无层可关
  // （此时 WebView 可自行后退/退出）。
  const closeTopLayer = useCallback((): boolean => {
    if (dialog.confirmState) {
      setConfirmState(null);
      return true;
    }
    if (dialog.settingsOpen) {
      // 移动端设置是两级流：先退回分类列表，再退才关整个弹窗。
      if (mobile && dialog.settingsPanel) {
        dialog.setSettingsPanel(null);
        return true;
      }
      setSettingsOpen(false);
      return true;
    }
    if (dialog.statsOpen) {
      setStatsOpen(false);
      return true;
    }
    if (dialog.shortcutsOpen) {
      setShortcutsOpen(false);
      return true;
    }
    if (dialog.createOpen) {
      setCreateOpen(false);
      return true;
    }
    if (dialog.listDialogOpen || dialog.editingList) {
      setListDialogOpen(false);
      dialog.setEditingList(null);
      return true;
    }
    if (dialog.recurringDialogOpen) {
      setRecurringDialogOpen(false);
      return true;
    }
    if (dialog.calendarEventDialogOpen) {
      setCalendarEventDialogOpen(false);
      return true;
    }
    if (savedViewDialogOpen) {
      setSavedViewDialogOpen(false);
      return true;
    }
    if (focusOpen) {
      setFocusOpen(false);
      return true;
    }
    if (reviewOpen) {
      setReviewOpen(false);
      return true;
    }
    if (tagManagerOpen) {
      setTagManagerOpen(false);
      return true;
    }
    if (recurringViewActive) {
      setRecurringViewActive(false);
      return true;
    }
    if (searchViewActive) {
      exitSearchResults();
      return true;
    }
    if (selectedTask) {
      selectTask(null);
      return true;
    }
    if (menuOpen) {
      setMenuOpen(false);
      return true;
    }
    if (mobileSidebarOpen) {
      setMobileSidebarOpen(false);
      return true;
    }
    return false;
  }, [
    menuOpen,
    mobileSidebarOpen,
    recurringViewActive,
    searchViewActive,
    exitSearchResults,
    savedViewDialogOpen,
    focusOpen,
    reviewOpen,
    tagManagerOpen,
    selectedTask,
    selectTask,
    setCalendarEventDialogOpen,
    setConfirmState,
    setCreateOpen,
    setListDialogOpen,
    setMenuOpen,
    setMobileSidebarOpen,
    setRecurringDialogOpen,
    setRecurringViewActive,
    setSavedViewDialogOpen,
    setSettingsOpen,
    setShortcutsOpen,
    setStatsOpen,
    mobile,
    dialog,
  ]);

  // M1.5：每当有弹层新打开，向历史栈推入一帧，让系统返回先走 popstate。
  const layerCount =
    (dialog.confirmState ? 1 : 0) +
    (dialog.settingsOpen ? 1 : 0) +
    // 移动端设置二级面板算独立一层，系统返回才会先退回分类列表
    (mobile && dialog.settingsOpen && dialog.settingsPanel ? 1 : 0) +
    (dialog.statsOpen ? 1 : 0) +
    (dialog.shortcutsOpen ? 1 : 0) +
    (dialog.createOpen ? 1 : 0) +
    (dialog.listDialogOpen || dialog.editingList ? 1 : 0) +
    (dialog.recurringDialogOpen ? 1 : 0) +
    (dialog.calendarEventDialogOpen ? 1 : 0) +
    (savedViewDialogOpen ? 1 : 0) +
    (focusOpen ? 1 : 0) +
    (reviewOpen ? 1 : 0) +
    (tagManagerOpen ? 1 : 0) +
    (recurringViewActive ? 1 : 0) +
    (selectedTask ? 1 : 0) +
    (menuOpen ? 1 : 0) +
    (mobileSidebarOpen ? 1 : 0);
  const prevLayerCount = useRef<number | null>(null);
  useEffect(() => {
    const previous = prevLayerCount.current;
    prevLayerCount.current = layerCount;
    if (previous === null || layerCount <= previous) return;
    window.history.pushState(null, "");
  }, [layerCount]);

  useEffect(() => {
    if (!mobile || !isTauri()) return;
    const onPopState = () => {
      void closeTopLayer();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [closeTopLayer, mobile]);

  const openTaskSearch = useCallback(() => {
    setMenuOpen(false);
    setTaskSearchOpen(true);
  }, [setMenuOpen]);

  useAppInit(
    setSettings,
    setLists,
    setAppError,
    setAutoBackup,
    setSyncAutoEnabled,
    setSyncWifiOnly,
  );
  // 持久化恢复的 scope 可能指向已删除的清单，失效时回退到「全部任务」。
  useEffect(() => {
    if (scope.kind !== "list") return;
    if (lists.some((list) => list.id === scope.listId)) return;
    void setScope(viewScope("all"));
  }, [lists, scope, setScope]);
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void listen("recurring-tasks-generated", () => {
      void Promise.all([
        useTaskStore.getState().loadTasks(),
        loadRecurringRules(),
      ]).catch((error: unknown) =>
        handleDataLoadError(normalizeError(error)),
      );
    }).then((dispose) => {
      unlisten = dispose;
    });
    return () => unlisten?.();
  }, [handleDataLoadError, loadRecurringRules]);
  /**
   * 便签右键入口用的最新回调引用。`openTaskRecurring` 由 useRecurringActions
   * 提供、闭包捕获 `recurringRules`，而下面的事件监听 effect 依赖数组为空
   * （注册一次，避免重订阅打断监听时序）——直接引用会锁死在首帧闭包上。
   * 故用 ref 转一手，同步点见 `openRecurringRef` 的赋值 effect。
   */
  const openRecurringRef = useRef<
    ((task: Task, rules?: RecurringRule[]) => void) | null
  >(null);
  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const unlisteners: Array<() => void> = [];
    void (async () => {
      const nextUnlisteners = await Promise.all([
        // emit 广播全窗口含自身，按 source 自排除避免回环重载
        listen<{ source: string }>("tasks-changed", (event) => {
          if (event.payload.source === "main") return;
          void Promise.all([
            useTaskStore.getState().loadTasks(),
            loadRecurringRules(),
          ]).catch((error: unknown) =>
            handleDataLoadError(normalizeError(error)),
          );
        }),
        listen<{ taskId: string }>("widget-open-task", async (event) => {
          const store = useTaskStore.getState();
          await store.loadTasks();
          store.selectTask(event.payload.taskId);
        }),
        // 便签右键「设为循环任务…／编辑循环规则…」：与上面同构，落到循环弹窗。
        // ⚠️ 闭包陷阱：本 effect 依赖数组为空，直接引用 `openTaskRecurring` 会
        // 锁死在**首帧闭包**——那时 `recurringRules` 还是空数组（规则在另一个
        // effect 里异步加载），`find` 恒为 null，「编辑既有规则」会静默退化成
        // 「新建规则」。故用 ref 取最新回调；规则本身则直接用重拉的返回值，
        // 不依赖 setState 是否已重渲染。
        listen<{ taskId: string }>("widget-open-recurring", async (event) => {
          const taskId = event.payload.taskId;
          const store = useTaskStore.getState();
          const [, rules] = await Promise.all([
            store.loadTasks(),
            loadRecurringRules(),
          ]);
          const task = useTaskStore
            .getState()
            .allTasks.find((row) => row.id === taskId);
          // 任务可能已被删除/被同步移除：静默收手，不弹空弹窗
          if (!task) return;
          openRecurringRef.current?.(task, rules);
        }),
      ]);
      if (cancelled) {
        nextUnlisteners.forEach((dispose) => dispose());
        return;
      }
      unlisteners.push(...nextUnlisteners);
    })();
    return () => {
      cancelled = true;
      unlisteners.forEach((dispose) => dispose());
    };
    // loadRecurringRules 是 useCallback([]) 的稳定引用——列进依赖不会导致重订阅
    // （重订阅会打断监听时序），但能让 lint 的闭包检查满意。
  }, [handleDataLoadError, loadRecurringRules]);
  useEffect(() => {
    // 今天/逾期视图的派生依赖 new Date()，窗口重新可见时重算以修复跨午夜过期
    const rederive = () => useTaskStore.getState().rederive();
    document.addEventListener("visibilitychange", rederive);
    window.addEventListener("focus", rederive);
    return () => {
      document.removeEventListener("visibilitychange", rederive);
      window.removeEventListener("focus", rederive);
    };
  }, []);
  // 稳定引用：useTrayQuickAdd / useKeyboardShortcuts 依赖它，每次渲染新建会重复订阅 IPC
  const openTaskCreateDialog = useCallback(
    (scheduledDate = "", initialTitle = "") => {
      setCreateScheduledDate(scheduledDate);
      setCreateTaskInitialTitle(initialTitle);
      openCreateDialog();
    },
    [openCreateDialog],
  );
  const handleOpenShortcuts = useCallback(
    () => setShortcutsOpen(true),
    [setShortcutsOpen],
  );
  // 托盘「检查更新」：显式用户动作，与设置→关于的手动检查同语义——
  // 不走启动静默检查那套「自然日免打扰」（用户主动点了就要看到结果）。
  const handleFoundUpdate = useCallback((info: UpdateInfo) => {
    setPendingUpdate((current) =>
      current?.open ? current : { info, open: true },
    );
  }, []);
  useTrayQuickAdd(openTaskCreateDialog, setAppError);
  useTrayNavigation({
    openSettingsDialog,
    checkUpdate: checkForUpdate,
    onFoundUpdate: handleFoundUpdate,
    onToast: pushToast,
  });
  useSyncLifecycle({
    setLists,
    setRecurringRules,
    setCalendarEvents,
    setAppError,
    autoSyncEnabled: syncAutoEnabled,
    wifiOnly: syncWifiOnly,
    onStatusChange: setSyncStatus,
  });
  const handleReminder = useCallback(
    (event: { taskId: string; title: string; dueAt: string | null }) => {
      pushToast(`提醒：${event.title}`, "info", [
        {
          label: "10 分钟",
          onClick: async () => {
            await useTaskStore
              .getState()
              .snoozeTask(event.taskId, offsetReminder(new Date(), 10));
            pushToast("已延后 10 分钟", "success");
          },
        },
        {
          label: "1 小时",
          onClick: async () => {
            await useTaskStore
              .getState()
              .snoozeTask(event.taskId, offsetReminder(new Date(), 60));
            pushToast("已延后 1 小时", "success");
          },
        },
        {
          label: "明天",
          onClick: async () => {
            await useTaskStore
              .getState()
              .snoozeTask(event.taskId, tomorrowReminder());
            pushToast("已延后到明天", "success");
          },
        },
        {
          label: "完成",
          onClick: async () => {
            await toggleTask(event.taskId, true);
            pushToast("任务已完成", "success");
            const task = useTaskStore
              .getState()
              .allTasks.find((row) => row.id === event.taskId);
            if (task?.recurringRuleId) {
              await offerEndRecurringSeries(task);
            }
          },
        },
        {
          label: "打开",
          onClick: () => selectTask(event.taskId),
        },
      ]);
    },
    [offerEndRecurringSeries, pushToast, selectTask, toggleTask],
  );
  // P0-02：系统通知由 Rust 后台统一发送并受 notificationsEnabled 门控，
  // 此处仅订阅事件做应用内提示与刷新。
  useTaskReminder(handleReminder);
  useKeyboardShortcuts({
    onOpenCreateDialog: openTaskCreateDialog,
    onOpenShortcuts: handleOpenShortcuts,
    onToggleBatchMode: toggleSelectableBatchMode,
    onOpenSearch: openTaskSearch,
    onEscape: closeEverything,
  });

  useEffect(() => applyThemePreference(settings.theme), [settings.theme]);
  // T-09：强调色与主题同一帧应用，保证切换时无中间态
  useEffect(() => applyAccentPreference(settings.accent), [settings.accent]);
  useEffect(() => {
    if (!document.documentElement.hasAttribute("data-desktop-main")) return;
    applyUiFont(settings.uiFont);
    cacheUiFont(settings.uiFont);
  }, [settings.uiFont]);
  // 专注免打扰开关注入 focusStore：状态切换由 store 写 focusDndUntil KV，
  // Rust notifier 轮询读取抑制；专注运行中切换开关立即生效/解除。
  useEffect(
    () => setFocusDndEnabled(settings.focusDndEnabled),
    [settings.focusDndEnabled],
  );

  useEffect(() => {
    // 移动端无桌面安装包更新机制，跳过启动静默检查
    if (isMobile()) return;
    let cancelled = false;
    // 启动后延迟 3s 再检查：让首屏渲染和任务加载先完成，检查失败也完全静默。
    const timer = window.setTimeout(() => {
      void checkForUpdate()
        .then((info) => {
          if (cancelled || !info.hasUpdate) return;
          if (!shouldShowUpdatePrompt(info.latestVersion)) return;
          handleFoundUpdate(info);
        })
        .catch(() => {
          // 启动静默检查失败不打扰用户，可到设置里手动检查。
        });
    }, 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleFoundUpdate]);

  async function handleSaveList(data: {
    id?: string;
    name: string;
    color: string;
  }) {
    if (data.id) {
      await updateList({
        id: data.id,
        name: data.name,
        color: data.color,
        sortOrder: editingList?.sortOrder ?? 0,
      });
      pushToast("清单修改完成", "success");
    } else {
      await createList({
        name: data.name,
        color: data.color,
        // 显式传末尾位置，保证两种模式下新清单排序行为一致。
        sortOrder:
          lists.reduce((max, list) => Math.max(max, list.sortOrder), -1) + 1,
      });
      pushToast("自定义清单已创建", "success");
    }
    const nextLists = await listLists();
    setLists(nextLists);
    setListDialogOpen(false);
  }

  /** B-08：清单拖拽排序——逐条写 sortOrder，随后以服务端快照回正本地顺序。 */
  async function handleReorderLists(patches: ListOrderPatch[]) {
    if (patches.length === 0) return;
    try {
      for (const patch of patches) {
        const list = lists.find((item) => item.id === patch.id);
        if (!list) continue;
        await updateList({
          id: list.id,
          name: list.name,
          color: list.color,
          sortOrder: patch.sortOrder,
        });
      }
    } catch (error) {
      pushToast(`清单排序失败：${normalizeError(error)}`, "error");
    }
    // 成功或部分失败都以落库结果为准，避免本地顺序与数据库漂移。
    setLists(await listLists());
  }

  function requestDeleteList(listToDelete: TaskList) {
    // 至少保留一个清单：tasks.list_id 非空且外键指向清单，零清单不可表示。
    if (lists.length <= 1) return;
    // 成员任务/循环规则由服务层迁入第一个剩余清单（Rust 事务内迁移，mock 同步迁移）。
    const targetList = [...lists]
      .filter((list) => list.id !== listToDelete.id)
      .sort(
        (left, right) =>
          left.sortOrder !== right.sortOrder
            ? left.sortOrder - right.sortOrder
            : left.createdAt.localeCompare(right.createdAt),
      )[0];
    if (!targetList) return;
    const memberCount = allTasks.filter(
      (task) => task.listId === listToDelete.id,
    ).length;
    setConfirmState({
      title: "确认删除清单",
      body:
        memberCount > 0
          ? `删除“${listToDelete.name}”？其中 ${memberCount} 个任务将移入“${targetList.name}”。`
          : `删除“${listToDelete.name}”？`,
      confirmText: "删除清单",
      danger: true,
      onConfirm: async () => {
        await deleteList(listToDelete.id);
        const nextLists = await listLists();
        setLists(nextLists);
        // 任务已在服务层迁移，重拉任务让派生视图与计数回到一致；
        // 广播 tasks-changed（空日期键 = 保守全量），便签按清单色渲染任务行。
        await useTaskStore.getState().loadTasks();
        notifyTasksChanged("main");
        if (scope.kind === "list" && scope.listId === listToDelete.id) {
          await setScope({ kind: "view", view: "all" });
        }
        setConfirmState(null);
        pushToast("清单已删除", "info");
      },
    });
  }

  async function handleSelectScope(nextScope: TaskScope) {
    setSearchViewActive(false);
    setRecurringViewActive(false);
    setMenuOpen(false);
    setMobileSidebarOpen(false);
    selectTask(null);
    clearBatchSelection();
    if (searchQuery.trim()) await setSearchQuery("");
    await setScope(nextScope);
  }

  // P1-05：已存视图动作已提取到 useSavedViewActions（含打开/保存/删除）。
  const savedViewActions = useSavedViewActions({
    settings,
    editingSavedView,
    setSettings,
    setSavedViewDialogOpen,
    setEditingSavedView,
    setConfirmState,
    pushToast,
    setRecurringViewActive,
    setMenuOpen,
    setMobileSidebarOpen,
  });
  const {
    handleOpenSavedView,
    openCreateSavedViewDialog,
    openEditSavedViewDialog,
    handleSaveSavedView,
    requestDeleteSavedView,
  } = savedViewActions;

  async function handleBoardMove(
    task: Task,
    columnId: "todo" | "doing" | "done",
  ) {
    try {
      if (columnId === "done") {
        await patchTask(task.id, { status: "done" });
      } else if (columnId === "doing") {
        await patchTask(task.id, { status: "todo", priority: 2 });
      } else {
        await patchTask(task.id, {
          status: "todo",
          priority: task.priority === 2 ? 1 : task.priority,
        });
      }
      pushToast("看板状态已更新", "success");
    } catch (error) {
      pushToast(`看板状态更新失败：${normalizeError(error)}`, "error");
    }
  }

  async function handleMoveTaskDate(taskId: string, dateKey: string) {
    const task =
      allTasks.find((item) => item.id === taskId) ??
      tasks.find((item) => item.id === taskId);
    if (!task) {
      pushToast("任务不存在", "error");
      return;
    }
    if (getTaskCalendarKey(task) === dateKey) return;

    try {
      await patchTask(taskId, {
        scheduledDate: dateKey,
        ...(task.dueAt ? { dueAt: mergeTaskDate(task.dueAt, dateKey) } : {}),
      });
      pushToast(task.dueAt ? "日期已调整" : "计划日期已安排", "success");
    } catch (error) {
      pushToast(`调整日期失败：${normalizeError(error)}`, "error");
    }
  }

  async function handleThemeToggle() {
    const nextTheme: ThemePreference =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    await saveAppSetting("theme", nextTheme);
    const applyNextTheme = () => {
      const dark = nextTheme === "dark";
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      setSettings((current) => ({ ...current, theme: nextTheme }));
    };
    const startViewTransition = (document as ViewTransitionDocument)
      .startViewTransition;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (startViewTransition && !reduceMotion) {
      startViewTransition.call(document, () => {
        flushSync(applyNextTheme);
      });
      return;
    }

    applyNextTheme();
  }

  async function handleCreateTask(
    input: CreateTaskInput,
    attachments: PendingTaskAttachment[],
  ) {
    const task = await addTask(input);
    if (attachments.length > 0) {
      const result = await attachPendingAttachments(task.id, attachments);
      if (result.created > 0) {
        pushToast(`已添加 ${result.created} 个附件`, "success");
      }
      if (result.failed > 0) {
        pushToast(`${result.failed} 个附件添加失败`, "error");
        setAppError(result.errors[0] ?? "附件添加失败");
      }
    }
    setCreateOpen(false);
    setCreateScheduledDate("");
    pushToast("任务已创建", "success");
  }

  /**
   * F1 · T-05/T-13 快速新建：不走弹窗、不带附件，建完只提示。
   * 失败要吞掉异常并提示，否则 composer 的 await 会抛到渲染层。
   */
  async function handleQuickCreate(input: CreateTaskInput) {
    try {
      await addTask(input);
      pushToast("事项已创建", "success");
    } catch (error) {
      pushToast(`创建失败：${normalizeError(error)}`, "error");
    }
  }

  // P1-05：循环任务动作已提取到 useRecurringActions（见下方调用点）。
  async function handleToggleTask(task: Task) {
    const completing = task.status !== "done";
    await toggleTask(task.id, completing);
    if (completing && task.recurringRuleId) {
      void offerEndRecurringSeries(task);
    }
  }

  /** B-01：归档 / 取消归档切换（复用 patchTask 的乐观更新与失败回滚）。 */
  async function handleArchiveToggle(task: Task) {
    const archiving = task.status !== "archived";
    try {
      await patchTask(task.id, { status: archiving ? "archived" : "todo" });
      pushToast(archiving ? "任务已归档" : "任务已恢复", "success");
    } catch (error) {
      pushToast(`操作失败：${normalizeError(error)}`, "error");
    }
  }

  async function handleSaveTask(input: UpdateTaskInput) {
    await saveTask(input);
    pushToast("任务已更新", "success");
  }

  /** B-02：手动排序开关（设备本地偏好）。 */
  const handleToggleManualSort = useCallback(() => {
    const next: SortMode = sortMode === "manual" ? "smart" : "manual";
    setSortMode(next);
    writeSortMode(next);
    pushToast(
      next === "manual"
        ? "手动排序已开启：拖动行尾手柄调整顺序，或把任务拖到今天/明天"
        : "已恢复智能排序",
      "info",
    );
  }, [pushToast, sortMode]);

  /** B-02：同日期组内拖拽重排——写入当前视图的手动顺序（localStorage）。 */
  const handleReorderTasks = useCallback(
    (activeId: string, overId: string) => {
      const key = scopeOrderKey(scope);
      const ids = tasks.map((task) => task.id);
      const base = normalizeOrder(ids, manualOrders[key]);
      const next = moveWithinOrder(base, activeId, overId);
      if (!next) return;
      const updated = { ...manualOrders, [key]: next };
      setManualOrders(updated);
      writeManualOrders(updated);
    },
    [manualOrders, scope, tasks],
  );

  const {
    handleCreateRecurring,
    handleUpdateRecurring,
    openTaskRecurring,
    requestDeleteRecurring,
    handleToggleRecurring,
    handleSkipRecurring,
    handleGenerateRecurring,
    handleGenerateDueRecurring,
  } = useRecurringActions({
    recurringRules,
    loadRecurringRules,
    selectTask,
    setCreateOpen,
    setRecurringDialogOpen,
    setEditingRecurringRule,
    setRecurringSourceTask,
    setCreateScheduledDate,
    setConfirmState,
    pushToast,
  });

  // 把最新回调灌进 ref（便签事件监听 effect 依赖数组为空，靠 ref 取最新闭包）
  useEffect(() => {
    openRecurringRef.current = openTaskRecurring;
  }, [openTaskRecurring]);

  // P1-05：日历事件动作已提取到 useCalendarEventActions。
  const { handleSaveCalendarEvent, requestDeleteCalendarEvent } =
    useCalendarEventActions({
      setCalendarEvents,
      setCalendarEventDialogOpen,
      setConfirmState,
      pushToast,
    });

  // P1-05：删除和回收站动作已提取到 useTaskActions。
  const {
    deleteTaskNow,
    requestDeleteTask,
    handleRestoreTask,
    requestPermanentDeleteTask,
    requestEmptyTrash,
    handleBatchRestore,
    requestBatchPermanentDelete,
    handleBatchUpdate,
  } = useTaskActions({
    tasks,
    batchSelectedIds,
    setConfirmState,
    pushToast,
  });

  async function handleShowCompletedChange() {
    await setShowCompleted(!showCompleted);
    setMenuOpen(false);
  }

  const displayError = error ?? appError;

  // M-A：移动壳 props —— 复用桌面同一批闭包动作，保证行为一致。
  const mobileShellProps: MobileShellProps = {
    lists,
    settings,
    calendarEvents,
    recurringRules,
    syncStatus,
    tags: availableTags,
    loading,
    attachmentCounts,
    openSettingsDialog,
    onNewCalendarEvent: openNewCalendarEvent,
    onEditCalendarEvent: openEditCalendarEvent,
    onMoveTaskDate: (taskId, dateKey) => handleMoveTaskDate(taskId, dateKey),
    onToast: (message, kind) => pushToast(message, kind ?? "info"),
    onToggleTask: (task) => void handleToggleTask(task),
    onSaveTask: (input) => handleSaveTask(input),
    onSavePreference: async (key, value) => {
      await saveAppSetting(key, value);
      setSettings((current) => ({ ...current, [key]: value }));
    },
    // 移动端删除：前置确认已由移动端 ConfirmSheet 完成（菜单/详情/滑删），
    // 此处直接走 store 软删除（避免与桌面 requestDeleteTask 的确认框叠加）。
    onDeleteTask: (task) => {
      void useTaskStore.getState().removeTask(task.id);
    },
    onRestoreTask: (task) => void handleRestoreTask(task),
    onPermanentDeleteTask: (task) => void requestPermanentDeleteTask(task),
  };

  return (
    <div
      className={[
        "window-frame",
        mobile ? "mobile" : "",
        `density-${settings.density}`,
        mobileSidebarOpen ? "sidebar-open" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {mobile ? (
        <MobileShell {...mobileShellProps} />
      ) : (
        <>
          <WindowTitleBar />

          <div className="app-shell">
            {mobileSidebarOpen && (
              <button
                type="button"
                className="sidebar-backdrop"
                onClick={closeMobileSidebar}
                aria-label="关闭导航"
              />
            )}
            <Sidebar
              lists={lists}
              scope={scope}
              searchQuery={searchQuery}
              counts={counts}
              savedViews={settings.savedViews}
              activeSavedViewId={activeSavedViewId}
              tags={sidebarTags}
              onOpenTagManager={() => setTagManagerOpen(true)}
              activeTags={filter.tags}
              onTagToggle={(tag) => void toggleFilterTag(tag)}
              onClearTags={() => void clearFilterTags()}
              onScopeChange={(nextScope) => void handleSelectScope(nextScope)}
              onSavedViewOpen={(view) => {
                setSearchViewActive(false);
                void handleOpenSavedView(view);
              }}
              onSavedViewAdd={openCreateSavedViewDialog}
              onSavedViewEdit={openEditSavedViewDialog}
              onSavedViewDelete={requestDeleteSavedView}
              onAddList={openAddListDialog}
              onEditList={openEditListDialog}
              onDeleteList={requestDeleteList}
              onReorderLists={(patches) => void handleReorderLists(patches)}
              recurringActive={recurringViewActive}
              recurringCount={recurringRules.length}
              onOpenRecurring={openRecurringView}
              searchActive={searchViewActive}
              onClose={closeMobileSidebar}
            />

            <main className="main">
              <MainHeader
                title={currentTitle}
                titleHidden={projectHeaderActive}
                headerHidden={mobile && mobileHeaderHidden}
                meta={
                  searchViewActive
                    ? `共找到 ${searchMatchingTasks.length} 项`
                    : scopeSubtitle
                }
                taskCount={
                  searchViewActive ? searchMatchingTasks.length : tasks.length
                }
                layout={effectiveLayout}
                showCompleted={showCompleted}
                batchMode={batchMode}
                onOpenSidebar={openMobileSidebar}
                onOpenCreate={() => openTaskCreateDialog()}
                onOpenSearch={openTaskSearch}
                onLayoutChange={handleLayoutChangeWithTransition}
                onLayoutTransition={handleLayoutChangeWithTransition}
                onThemeToggle={() => void handleThemeToggle()}
                onMenuToggle={() => setMenuOpen((open) => !open)}
                menuOpen={menuOpen}
                onShowCompletedChange={() => void handleShowCompletedChange()}
                manualSort={sortMode === "manual"}
                onToggleManualSort={handleToggleManualSort}
                onOpenSettings={openSettingsDialog}
                onOpenStats={openStatsDialog}
                onOpenFocus={() => setFocusOpen(true)}
                onOpenReview={() => setReviewOpen(true)}
                onToggleBatchMode={toggleSelectableBatchMode}
                syncStatus={syncStatus}
                showLayoutControls={
                  !searchViewActive &&
                  !recurringViewActive &&
                  !archivedViewActive &&
                  !deletedViewActive
                }
              />

              {displayError && (
                <div className="alert-banner" role="alert">
                  <AlertCircle aria-hidden="true" className="icon-sm" />
                  <span>{displayError}</span>
                  <button
                    type="button"
                    onClick={() => {
                      clearError();
                      setAppError(null);
                    }}
                    aria-label="关闭错误"
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
              )}

              {filter.tags.length > 0 &&
                !searchViewActive &&
                !recurringViewActive && (
                  <div className="filter-banner" role="status">
                    <Tag aria-hidden="true" className="icon-sm" />
                    <span>标签筛选：{filter.tags.join("、")}</span>
                    <button
                      type="button"
                      onClick={() => void clearFilterTags()}
                    >
                      清除筛选
                    </button>
                  </div>
                )}

              {projectHeaderActive && currentList && (
                <ProjectHeader list={currentList} tasks={currentListTasks} />
              )}
              <section
                className="content-panel"
                aria-label={`${currentTitle}任务`}
              >
                <div
                  key={contentKey}
                  className={`content-motion content-motion-${effectiveLayout}`}
                >
                  {searchViewActive ? (
                    <SearchResultView
                      query={searchQuery}
                      tasks={searchMatchingTasks}
                      lists={lists}
                      loading={loading}
                      selectedTaskId={selectedTaskId}
                      attachmentCounts={attachmentCounts}
                      onOpenTask={(task) => selectTask(task.id)}
                      onToggleTask={(task) => void handleToggleTask(task)}
                      onDeleteTask={(task) => void deleteTaskNow(task)}
                      onRestoreTask={(task) => void handleRestoreTask(task)}
                      onPermanentDeleteTask={(task) =>
                        void requestPermanentDeleteTask(task)
                      }
                      onExitSearch={exitSearchResults}
                      onOpenCreateDialog={(initialTitle) =>
                        openTaskCreateDialog("", initialTitle)
                      }
                      onSaveAsView={openCreateSavedViewDialog}
                    />
                  ) : recurringViewActive ? (
                    <RecurringRulesView
                      rules={recurringRules}
                      lists={lists}
                      loading={recurringLoading}
                      onCreate={openNewRecurringDialog}
                      onEdit={(rule) => {
                        setEditingRecurringRule(rule);
                        setRecurringSourceTask(null);
                        setRecurringDialogOpen(true);
                      }}
                      onToggle={(rule) => void handleToggleRecurring(rule)}
                      onSkip={(rule) => void handleSkipRecurring(rule)}
                      onGenerate={handleGenerateRecurring}
                      onGenerateDue={() => void handleGenerateDueRecurring()}
                      onDelete={requestDeleteRecurring}
                    />
                  ) : effectiveLayout === "list" ? (
                    <TaskListView
                      tasks={tasks}
                      completedToday={completedTodayTasks}
                      lists={lists}
                      loading={loading}
                      selectedTaskId={selectedTaskId}
                      batchMode={batchMode}
                      batchSelectedIds={batchSelectedIds}
                      searchQuery={searchQuery}
                      scope={scope}
                      trashRetentionDays={settings.trashRetentionDays}
                      trashFiltered={filter.tags.length > 0}
                      attachmentCounts={attachmentCounts}
                      moveCompletedImmediately={
                        settings.moveCompletedImmediately
                      }
                      treeLines={settings.taskTreeLines}
                      manualSort={sortMode === "manual"}
                      manualOrder={manualOrders[scopeKey] ?? []}
                      onReorderTasks={(activeId, overId) =>
                        handleReorderTasks(activeId, overId)
                      }
                      onMoveTaskToDate={(taskId, dateKey) =>
                        void handleMoveTaskDate(taskId, dateKey)
                      }
                      onOpenCreateDialog={() => openTaskCreateDialog()}
                      onOpen={(task) => selectTask(task.id)}
                      onToggle={(task) => void handleToggleTask(task)}
                      onDelete={(task) => void deleteTaskNow(task)}
                      onRestore={(task) => void handleRestoreTask(task)}
                      onPermanentDelete={requestPermanentDeleteTask}
                      onUnarchive={(task) => void handleArchiveToggle(task)}
                      onToggleBatchSelected={toggleBatchSelected}
                      onBatchRestore={() => void handleBatchRestore()}
                      onBatchPermanentDelete={requestBatchPermanentDelete}
                      onExitBatch={clearBatchSelection}
                      onBatchEdit={
                        batchEditEntryActive
                          ? () => setBatchEditOpen(true)
                          : undefined
                      }
                      onEmptyTrash={requestEmptyTrash}
                      onExitTrash={() =>
                        void handleSelectScope({ kind: "view", view: "all" })
                      }
                    />
                  ) : effectiveLayout === "board" ? (
                    <TaskBoard
                      tasks={tasks}
                      lists={lists}
                      searchQuery={searchQuery}
                      selectedTaskId={selectedTaskId}
                      defaultListId={defaultListId}
                      createDefaults={settings}
                      onQuickCreate={handleQuickCreate}
                      onOpen={(task) => selectTask(task.id)}
                      onToggle={(task) => void handleToggleTask(task)}
                      onMove={(task, columnId) =>
                        handleBoardMove(task, columnId)
                      }
                    />
                  ) : effectiveLayout === "month" ? (
                    <MonthCalendar
                      tasks={tasks}
                      lists={lists}
                      events={calendarEvents}
                      showCompleted={showCompleted}
                      onOpenTask={(task) => selectTask(task.id)}
                      onCreateTask={(date) => openTaskCreateDialog(date)}
                      onCreateEvent={openNewCalendarEvent}
                      onEditEvent={openEditCalendarEvent}
                      onMoveTaskDate={handleMoveTaskDate}
                    />
                  ) : effectiveLayout === "week" ? (
                    <WeekCalendar
                      tasks={tasks}
                      events={calendarEvents}
                      showCompleted={showCompleted}
                      onOpenTask={(task) => selectTask(task.id)}
                      onCreateTask={(date) => openTaskCreateDialog(date)}
                      onCreateEvent={openNewCalendarEvent}
                      onEditEvent={openEditCalendarEvent}
                      onMoveTaskDate={handleMoveTaskDate}
                    />
                  ) : (
                    <TaskCalendar
                      tasks={tasks}
                      lists={lists}
                      searchQuery={searchQuery}
                      selectedTaskId={selectedTaskId}
                      onOpen={(task) => selectTask(task.id)}
                      onToggle={(task) => void handleToggleTask(task)}
                      onDelete={(task) => void deleteTaskNow(task)}
                    />
                  )}
                </div>
              </section>
              {!createPresence.rendered &&
                !selectedTask &&
                !recurringViewActive &&
                !deletedViewActive &&
                !mobile && (
                  <button
                    type="button"
                    className="mobile-create-fab"
                    onClick={() => {
                      // M1.4 触感：新建入口 tap（desktop no-op）
                      navigator.vibrate?.(8);
                      openTaskCreateDialog();
                    }}
                    aria-label="新建任务"
                    title="新建任务"
                  >
                    <Plus aria-hidden="true" />
                  </button>
                )}
            </main>

            {/* 任务详情 = 居中弹窗（detail-overlay 遮罩，非模态列已废除） */}
            <TaskDetailPanel
              task={selectedTask}
              lists={lists}
              busy={loading}
              onClose={() => selectTask(null)}
              onSave={handleSaveTask}
              onToggle={(task) => void handleToggleTask(task)}
              onDelete={requestDeleteTask}
              onArchiveToggle={(task) => void handleArchiveToggle(task)}
              onOpenRecurring={openTaskRecurring}
              onOpenTask={selectTask}
              onToast={pushToast}
            />
          </div>
        </>
      )}

      {createPresence.rendered && (
        <TaskCreateDialog
          lists={lists}
          defaultListId={defaultListId}
          defaultScheduledDate={createScheduledDate}
          defaultReminderMinutes={settings.defaultReminderMinutes}
          defaultPriority={settings.defaultPriority}
          defaultDueDate={settings.defaultDueDate}
          initialTitle={createTaskInitialTitle}
          presence={createPresence.phase}
          onClose={() => {
            setCreateOpen(false);
            setCreateScheduledDate("");
            setCreateTaskInitialTitle("");
          }}
          onSubmit={handleCreateTask}
          onSubmitRecurring={handleCreateRecurring}
          onToast={pushToast}
        />
      )}

      {!mobile && taskSearchPresence.rendered && (
        <TaskSearchDialog
          tasks={allTasks}
          lists={lists}
          filter={filter}
          showCompleted={showCompleted}
          initialQuery={searchViewActive ? searchQuery : ""}
          presence={taskSearchPresence.phase}
          onClose={() => setTaskSearchOpen(false)}
          onOpenTask={(task) => selectTask(task.id)}
          onShowAll={handleOpenSearch}
        />
      )}

      {recurringDialogPresence.rendered && (
        <RecurringRuleDialog
          rule={editingRecurringRule}
          sourceTask={recurringSourceTask}
          lists={lists}
          defaultListId={defaultListId}
          presence={recurringDialogPresence.phase}
          onClose={() => setRecurringDialogOpen(false)}
          onCreate={handleCreateRecurring}
          onUpdate={handleUpdateRecurring}
        />
      )}

      {calendarEventDialogPresence.rendered && (
        <CalendarEventDialog
          event={editingCalendarEvent}
          defaultDate={eventDialogDefaultDate}
          presence={calendarEventDialogPresence.phase}
          onClose={() => setCalendarEventDialogOpen(false)}
          onSubmit={(data) => void handleSaveCalendarEvent(data)}
          onDelete={requestDeleteCalendarEvent}
        />
      )}

      {listDialogPresence.rendered && (
        <ListDialog
          initialList={editingList}
          presence={listDialogPresence.phase}
          onClose={() => setListDialogOpen(false)}
          onSubmit={handleSaveList}
        />
      )}

      {/* 移动端无物理键盘入口，不渲染快捷键说明弹窗 */}
      {!isMobile() && shortcutsPresence.rendered && (
        <ShortcutsDialog
          presence={shortcutsPresence.phase}
          onClose={() => setShortcutsOpen(false)}
        />
      )}

      {settingsPresence.rendered && (
        <SettingsDialog
          autoBackup={autoBackup}
          settings={settings}
          lists={lists}
          syncAutoEnabled={syncAutoEnabled}
          syncWifiOnly={syncWifiOnly}
          externalSyncStatus={syncStatus}
          presence={settingsPresence.phase}
          activePanel={dialog.settingsPanel}
          onActivePanelChange={dialog.setSettingsPanel}
          onClose={() => setSettingsOpen(false)}
          onAutoBackupChange={setAutoBackup}
          onSettingsChange={setSettings}
          onSyncAutoEnabledChange={setSyncAutoEnabled}
          onSyncWifiOnlyChange={setSyncWifiOnly}
          onSyncStatusChange={setSyncStatus}
          onToast={pushToast}
          updateInfo={pendingUpdate?.info ?? null}
          onOpenUpdateDialog={handleFoundUpdate}
          onImportComplete={async () => {
            setLists(await listLists());
            await Promise.all([
              loadRecurringRules(),
              useTaskStore.getState().loadTasks(),
            ]);
          }}
        />
      )}

      {statsPresence.rendered && (
        <StatsDialog
          tasks={allTasks}
          lists={lists}
          recurringRules={recurringRules}
          presence={statsPresence.phase}
          onClose={() => setStatsOpen(false)}
        />
      )}

      {focusPresence.rendered && (
        <FocusDialog
          presence={focusPresence.phase}
          onClose={() => setFocusOpen(false)}
          onFinished={handleFocusFinished}
        />
      )}

      {reviewPresence.rendered && (
        <ReviewDialog
          tasks={allTasks}
          presence={reviewPresence.phase}
          onClose={() => setReviewOpen(false)}
          onShiftsApplied={handleReviewShifts}
        />
      )}

      {tagManagerPresence.rendered && (
        <TagManagerDialog
          tags={sidebarTags}
          presence={tagManagerPresence.phase}
          onClose={() => setTagManagerOpen(false)}
          onChanged={handleTagChanged}
        />
      )}

      {savedViewPresence.rendered && (
        <SavedViewDialog
          view={editingSavedView}
          lists={lists}
          currentState={{
            scope,
            query: searchQuery,
            showCompleted,
            layout,
          }}
          presence={savedViewPresence.phase}
          onClose={() => setSavedViewDialogOpen(false)}
          onSubmit={handleSaveSavedView}
        />
      )}

      {batchEditPresence.rendered && (
        <BatchEditDialog
          lists={lists}
          count={batchSelectedIds.length}
          presence={batchEditPresence.phase}
          onClose={() => setBatchEditOpen(false)}
          onSubmit={handleBatchUpdate}
        />
      )}

      {pendingUpdate && (
        <UpdateDialog
          key={pendingUpdate.info.latestVersion}
          open={pendingUpdate.open}
          updateInfo={pendingUpdate.info}
          currentVersion={packageJson.version}
          onClose={() => {
            dismissUpdatePrompt(pendingUpdate.info.latestVersion);
            setPendingUpdate({ ...pendingUpdate, open: false });
          }}
        />
      )}

      <ConfirmDialog
        state={confirmPresence.value as ConfirmState | null}
        presence={confirmPresence.phase}
        onClose={() => setConfirmState(null)}
      />

      <ToastHost
        toasts={toasts}
        onDismiss={dismissToast}
        onPause={pauseToast}
        onResume={resumeToast}
        onActionError={(error) =>
          pushToast(`操作失败：${normalizeError(error)}`, "error")
        }
      />
    </div>
  );
}

function sameScope(left: TaskScope, right: TaskScope): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "view" && right.kind === "view") {
    return left.view === right.view;
  }
  if (left.kind === "list" && right.kind === "list") {
    return left.listId === right.listId;
  }
  return false;
}

function mergeTaskDate(dueAt: string, dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(dueAt);
  date.setFullYear(year, month - 1, day);
  return date.toISOString();
}

function offsetReminder(anchor: Date, minutes: number): string {
  return new Date(anchor.getTime() + minutes * 60_000)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
}

function tomorrowReminder(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export default App;
