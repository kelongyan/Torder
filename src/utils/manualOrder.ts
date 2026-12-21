import type { TaskScope } from "../types/database";

export type SortMode = "smart" | "manual";

const SORT_MODE_KEY = "torder-sort-mode";
const MANUAL_ORDER_KEY = "torder-manual-order";

export type ManualOrders = Record<string, string[]>;

/**
 * B-02：手动排序模式与各视图的手动顺序。
 *
 * 设计取舍：手动顺序是**设备本地的视图偏好**（localStorage），不写数据库、
 * 不进同步——查询语义（fixture 锁定的 smart 排序）保持不变，只在本机列表
 * 渲染时按保存的 id 顺序重排。换设备顺序不同，但任务数据完全一致。
 */
export function readSortMode(): SortMode {
  try {
    return localStorage.getItem(SORT_MODE_KEY) === "manual" ? "manual" : "smart";
  } catch {
    return "smart";
  }
}

export function writeSortMode(mode: SortMode): void {
  try {
    localStorage.setItem(SORT_MODE_KEY, mode);
  } catch {
    // 隐私模式/配额不足时静默降级。
  }
}

export function scopeOrderKey(scope: TaskScope): string {
  return scope.kind === "view" ? `view:${scope.view}` : `list:${scope.listId}`;
}

export function readManualOrders(): ManualOrders {
  try {
    const raw = localStorage.getItem(MANUAL_ORDER_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const orders: ManualOrders = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      const ids = value.filter((id): id is string => typeof id === "string");
      if (ids.length > 0) orders[key] = ids;
    }
    return orders;
  } catch {
    return {};
  }
}

export function writeManualOrders(orders: ManualOrders): void {
  try {
    localStorage.setItem(MANUAL_ORDER_KEY, JSON.stringify(orders));
  } catch {
    // 同上：排序只是便利功能，不阻断主流程。
  }
}

/** 按保存的手动顺序排列；不在顺序表里的任务保持原相对顺序、追加到末尾。 */
export function applyManualOrder<T extends { id: string }>(
  items: T[],
  order: readonly string[] | undefined,
): T[] {
  if (!order || order.length === 0) return items;
  const rank = new Map<string, number>();
  for (const [index, id] of order.entries()) {
    if (!rank.has(id)) rank.set(id, index);
  }
  const known: T[] = [];
  const unknown: T[] = [];
  for (const item of items) {
    (rank.has(item.id) ? known : unknown).push(item);
  }
  known.sort((left, right) => rank.get(left.id)! - rank.get(right.id)!);
  return [...known, ...unknown];
}

/**
 * 规范化顺序表：丢弃已不在当前结果集的 id（去重），并把新出现的 id 依原顺序
 * 追加到末尾。返回的数组只包含 `currentIds`。
 */
export function normalizeOrder(
  currentIds: readonly string[],
  order: readonly string[] | undefined,
): string[] {
  const present = new Set(currentIds);
  const seen = new Set<string>();
  const next: string[] = [];
  for (const id of order ?? []) {
    if (present.has(id) && !seen.has(id)) {
      seen.add(id);
      next.push(id);
    }
  }
  for (const id of currentIds) {
    if (!seen.has(id)) {
      seen.add(id);
      next.push(id);
    }
  }
  return next;
}

/** 同组内把 activeId 移到 overId 的位置；任一不在列表中或相邻相同则返回 null。 */
export function moveWithinOrder(
  order: readonly string[],
  activeId: string,
  overId: string,
): string[] | null {
  const from = order.indexOf(activeId);
  const to = order.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return null;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, activeId);
  return next;
}
