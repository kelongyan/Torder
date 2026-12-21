import type { TaskList } from "../types/database";

export interface ListOrderPatch {
  id: string;
  sortOrder: number;
}

/**
 * B-08：把 activeId 拖到 overId 位置后，计算需要写库的 sortOrder。
 *
 * 顺序归一为 0..n-1（Rust 端按 `sort_order ASC, created_at ASC` 读取，
 * 平铺序号足够，不必保留历史空洞）；只返回真正变化的项。
 */
export function planListReorder(
  lists: TaskList[],
  activeId: string,
  overId: string,
): ListOrderPatch[] {
  const ids = lists.map((list) => list.id);
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return [];

  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, activeId);

  const byId = new Map(lists.map((list) => [list.id, list]));
  const patches: ListOrderPatch[] = [];
  next.forEach((id, index) => {
    const list = byId.get(id);
    if (list && list.sortOrder !== index) {
      patches.push({ id, sortOrder: index });
    }
  });
  return patches;
}
