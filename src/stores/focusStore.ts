import { create } from "zustand";
import { createFocusSession } from "../services/focusSessionService";
import { upsertSetting } from "../services/settingsService";

/**
 * 专注模式（T-02 一期）状态机 —— 独立 store，不塞 taskStore：
 * 计时是高频变更，与任务查询耦合会导致无关重渲染。
 *
 * 计时不依赖 setInterval 计数，而是记录 endAt 真实时间戳、读取时现算：
 * 后台节流/窗口隐藏/切标签都不会漂移。paused 时冻结 remainingSec。
 *
 * 持久化（localStorage "torder-focus"）：关窗到托盘后窗口重新可见、
 * 或应用重启后按时间差续算；running 且已过期 → 归 idle（一期不跨进程
 * 补发系统通知，见实现方案书 §3）。
 *
 * 时长粒度为**秒**（2026-09-14 时钟挂件三段编辑起）：durationSec 是唯一
 * 真源，分钟只是 UI 展示单位（设置页滑杆 / 预设药丸按分钟换算写入）。
 * 旧持久化的 durationMin（分钟）在 readPersisted 读入时迁移 ×60。
 *
 * 专注免打扰（阶段 D · T-10 乙组）：开关开启时，状态切换把本轮结束时刻
 * 写入 settings KV `focusDndUntil`（RFC3339），Rust notifier 轮询读取并在
 * 窗口内抑制任务提醒（暂停语义：不标记 reminded_at，结束后下轮补发）。
 */

export type FocusMode = "idle" | "running" | "paused";

export interface FocusState {
  mode: FocusMode;
  /** 一轮专注总时长（秒），运行中修改仅对下一轮生效。 */
  durationSec: number;
  /** running 时的目标结束时刻（epoch ms）；paused/idle 为 null。 */
  endAt: number | null;
  /** paused 时冻结的剩余秒数；running 时由 endAt 现算。 */
  remainingSec: number;
  /** 本轮专注绑定的任务（高亮用），可为 null（无绑定计时）。 */
  focusTaskId: string | null;
  /** 本轮开始时刻（epoch ms），供展示。 */
  startedAt: number | null;
  /** 最近一轮自然结束的时刻；消费方据此触发「结束」动作一次。 */
  lastCompletedAt: number | null;
  /** 当前时间戳——由 UI 层以 1s 间隔调用 tick() 推进，驱动倒计时渲染。 */
  now: number;

  setDuration: (seconds: number) => void;
  setFocusTask: (taskId: string | null) => void;
  start: (taskId?: string | null) => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  /** UI 每秒调用：推进 now，并在 running 到期时幂等完成本轮。 */
  tick: () => void;
  /** 当前剩余秒数（running 由 endAt 现算，其余读冻结值）。 */
  remaining: () => number;
  /** 跨窗口同步：从 localStorage 读取并更新本地 store 状态。 */
  syncFromStorage: () => void;
}

const STORAGE_KEY = "torder-focus";
const DEFAULT_SEC = 25 * 60;
const MIN_SEC = 5 * 60;
const MAX_SEC = 120 * 60;

/** 专注时长边界（秒）——导出给 UI 复用，避免挂件侧再硬编码一份。 */
export const FOCUS_MIN_SEC = MIN_SEC;
export const FOCUS_MAX_SEC = MAX_SEC;
/** 显示用分钟边界（设置页文案/滑杆）：由秒边界派生，不另立第二份真源。 */
export const FOCUS_MIN_MINUTES = MIN_SEC / 60;
export const FOCUS_MAX_MINUTES = MAX_SEC / 60;

interface PersistedFocus {
  /** 含 idle：空闲态也要能落盘 durationSec 这类跨重启偏好。 */
  mode: FocusMode;
  endAt: number | null;
  remainingSec: number;
  durationSec: number;
  focusTaskId: string | null;
  startedAt: number | null;
}

export type { PersistedFocus };

/** 旧版（2026-09-14 前）持久化形态：时长以分钟存储。 */
interface LegacyPersistedFocus {
  durationMin?: number;
}

function readPersisted(): Partial<PersistedFocus> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(
      raw,
    ) as PersistedFocus & LegacyPersistedFocus;
    return {
      mode: parsed.mode,
      endAt: parsed.endAt,
      remainingSec: parsed.remainingSec,
      // durationMin → durationSec 一次性迁移：两个窗口共用同一份
      // localStorage，升级后首次读取即完成，无需独立迁移步骤。
      durationSec:
        parsed.durationSec ??
        (typeof parsed.durationMin === "number"
          ? parsed.durationMin * 60
          : undefined),
      focusTaskId: parsed.focusTaskId,
      startedAt: parsed.startedAt,
    };
  } catch {
    return {};
  }
}

const FOCUS_SYNC_CHANNEL = "torder-focus-sync";

function broadcastFocusChange(): void {
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(FOCUS_SYNC_CHANNEL);
      channel.postMessage({ type: "FOCUS_CHANGED", timestamp: Date.now() });
      channel.close();
    } catch {
      // 忽略 BroadcastChannel 不可用环境
    }
  }
}

function persist(state: PersistedFocus) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        mode: state.mode,
        endAt: state.endAt,
        remainingSec: state.remainingSec,
        durationSec: state.durationSec,
        focusTaskId: state.focusTaskId,
        startedAt: state.startedAt,
      } satisfies PersistedFocus),
    );
  } catch {
    // localStorage 不可用（隐私模式等）时专注照常，仅不跨重启续时。
  }
  broadcastFocusChange();
}

function clampSeconds(seconds: number): number {
  return Math.min(MAX_SEC, Math.max(MIN_SEC, Math.round(seconds)));
}

/** 免打扰用户开关（App 按设置注入）；默认关闭时不写任何 KV。 */
let dndEnabled = false;

function writeDndUntil(until: Date): void {
  void upsertSetting("focusDndUntil", until.toISOString()).catch(() => {
    // 设置 KV 写失败只影响本轮免打扰生效，不影响计时与提醒主链路。
  });
}

/**
 * 免打扰标记唯一写入点：running 写本轮结束时刻，其余状态写当前时刻
 * （立即失效）。时间戳形式可自愈——应用崩溃后标记自然过期，Rust 侧
 * 解析失败/过期一律视为不在免打扰（fail-open）。
 */
function syncDnd(mode: FocusMode, endAt: number | null): void {
  if (!dndEnabled) return;
  writeDndUntil(
    mode === "running" && endAt !== null ? new Date(endAt) : new Date(),
  );
}

/**
 * App 按设置注入开关（阶段 D · T-10 乙组）。专注运行中切换开关立即生效：
 * 开启 → 以当前 endAt 生效；关闭 → 立即解除抑制（此时开关位已为 false，
 * 须绕过 syncDnd 的开关门直写）。
 */
export function setFocusDndEnabled(enabled: boolean): void {
  dndEnabled = enabled;
  const state = useFocusStore.getState();
  if (state.mode !== "running" || state.endAt === null) return;
  writeDndUntil(enabled ? new Date(state.endAt) : new Date());
}

/**
 * C-05：完成一轮专注时落库（设备私有，不进同步）。
 * 只在 tick 的幂等完成分支调用（每轮仅一次）；startedAt 缺失（异常状态）
 * 或 durationSec 非法时不记录。写入失败静默——统计缺失好过打断完成流程。
 */
function recordSession(completed: FocusState, endedAtMs: number): void {
  if (typeof completed.startedAt !== "number" || completed.startedAt <= 0) {
    return;
  }
  const durationSec = clampSeconds(completed.durationSec);
  if (durationSec <= 0) return;
  void createFocusSession({
    startedAt: new Date(completed.startedAt).toISOString(),
    endedAt: new Date(endedAtMs).toISOString(),
    durationSec,
    focusTaskId: completed.focusTaskId,
  }).catch(() => {
    // 统计写入失败不影响计时与通知主链路。
  });
}

/** 启动续算：running 且已过期 → 归 idle（一期不跨进程补发通知）。 */
export function hydrateFocus(
  saved: Partial<PersistedFocus>,
  now: number,
): Partial<FocusState> {
  if (saved.mode === "running" && typeof saved.endAt === "number") {
    if (saved.endAt <= now) {
      return { mode: "idle", endAt: null, remainingSec: 0 };
    }
    return {
      mode: "running",
      endAt: saved.endAt,
      durationSec: saved.durationSec ?? DEFAULT_SEC,
      focusTaskId: saved.focusTaskId ?? null,
      startedAt: saved.startedAt ?? null,
    };
  }
  if (saved.mode === "paused" && typeof saved.remainingSec === "number") {
    return {
      mode: "paused",
      remainingSec: Math.max(0, Math.round(saved.remainingSec)),
      durationSec: saved.durationSec ?? DEFAULT_SEC,
      focusTaskId: saved.focusTaskId ?? null,
      startedAt: saved.startedAt ?? null,
    };
  }
  // idle（或记录缺失）：计时状态归零，但 durationSec 是用户偏好，
  // 照常恢复——"下次默认上次设置的时长"。
  return saved.durationSec ? { durationSec: saved.durationSec } : {};
}

function hydrate(): Partial<FocusState> {
  return hydrateFocus(readPersisted(), Date.now());
}

export const useFocusStore = create<FocusState>()((set, get) => ({
  mode: "idle",
  durationSec: DEFAULT_SEC,
  endAt: null,
  remainingSec: 0,
  focusTaskId: null,
  startedAt: null,
  lastCompletedAt: null,
  now: Date.now(),

  ...hydrate(),

  setDuration: (seconds) => {
    const durationSec = clampSeconds(seconds);
    const state = get();
    if (state.mode !== "idle") return;
    // running/paused 中不改本轮时长：写入仅对下一轮生效（UI 已置灰）。
    set({ durationSec });
    // 时长是跨重启的偏好，必须落盘——否则设置页/时钟挂件改完时长，一重启就丢。
    // persist 内部会广播，跨窗口（主窗 ↔ 时钟挂件）因此自动同步。
    persist({ ...state, durationSec });
  },

  setFocusTask: (taskId) => {
    const state = get();
    if (state.mode === "idle") set({ focusTaskId: taskId });
  },

  start: (taskId) => {
    const state = get();
    const durationSec = clampSeconds(state.durationSec || DEFAULT_SEC);
    const now = Date.now();
    set((current) => {
      const next = {
        mode: "running" as const,
        durationSec,
        endAt: now + durationSec * 1000,
        remainingSec: 0,
        focusTaskId: taskId === undefined ? current.focusTaskId : taskId,
        startedAt: now,
        lastCompletedAt: null,
        now,
      };
      persist(next);
      syncDnd(next.mode, next.endAt);
      return next;
    });
  },

  pause: () => {
    const state = get();
    if (state.mode !== "running" || state.endAt === null) return;
    const remainingSec = Math.max(
      0,
      Math.ceil((state.endAt - Date.now()) / 1000),
    );
    set((current) => {
      const next = {
        mode: "paused" as const,
        endAt: null,
        remainingSec,
        durationSec: current.durationSec,
        focusTaskId: current.focusTaskId,
        startedAt: current.startedAt,
        now: current.now,
      };
      persist(next);
      syncDnd(next.mode, null);
      return next;
    });
  },

  resume: () => {
    const state = get();
    if (state.mode !== "paused" || state.remainingSec <= 0) return;
    const now = Date.now();
    set((current) => {
      const next = {
        mode: "running" as const,
        endAt: now + current.remainingSec * 1000,
        remainingSec: 0,
        durationSec: current.durationSec,
        focusTaskId: current.focusTaskId,
        startedAt: current.startedAt,
        now,
      };
      persist(next);
      syncDnd(next.mode, next.endAt);
      return next;
    });
  },

  reset: () => {
    // 刻意**不**清空整条持久化：durationSec 是用户的偏好设置（"下次默认
    // 上次设置的时长，而不是剩余时间"），跟着 removeItem 一起删掉的话，
    // 用户调过一次 40 分钟，结束本轮就又回到 25。这里只归 idle，保留时长。
    const next = {
      mode: "idle" as const,
      endAt: null,
      remainingSec: 0,
      durationSec: get().durationSec,
      focusTaskId: null,
      startedAt: null,
      now: Date.now(),
    };
    persist(next);
    set(next);
    syncDnd("idle", null);
  },

  remaining: () => {
    const state = get();
    if (state.mode === "running" && state.endAt !== null) {
      return Math.max(0, Math.ceil((state.endAt - Date.now()) / 1000));
    }
    return state.remainingSec;
  },

  tick: () => {
    const state = get();
    const now = Date.now();
    if (
      state.mode === "running" &&
      state.endAt !== null &&
      state.endAt <= now
    ) {
      // 到期：幂等完成本轮（tick 每秒一次，仅首次命中完成）。
      // 同 reset：不清整条持久化，用户设置的 durationSec 要留到下一轮。
      const next = {
        mode: "idle" as const,
        endAt: null,
        remainingSec: 0,
        durationSec: state.durationSec,
        focusTaskId: null,
        startedAt: null,
        lastCompletedAt: now,
        now,
      };
      persist(next);
      set(next);
      syncDnd("idle", null);
      recordSession(state, now);
      return;
    }
    if (state.now !== now) set({ now });
  },

  syncFromStorage: () => {
    const saved = readPersisted();
    const hydrated = hydrateFocus(saved, Date.now());
    set((current) => ({
      mode: hydrated.mode ?? "idle",
      endAt: hydrated.endAt ?? null,
      remainingSec: hydrated.remainingSec ?? 0,
      durationSec: hydrated.durationSec ?? current.durationSec,
      focusTaskId: hydrated.focusTaskId ?? null,
      startedAt: hydrated.startedAt ?? null,
      now: Date.now(),
    }));
  },
}));

// 跨窗口同步监听（主窗口与桌面时钟挂件实时双向同步）
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) {
      useFocusStore.getState().syncFromStorage();
    }
  });

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const syncChannel = new BroadcastChannel(FOCUS_SYNC_CHANNEL);
      syncChannel.onmessage = () => {
        useFocusStore.getState().syncFromStorage();
      };
    } catch {
      // 忽略
    }
  }
}
