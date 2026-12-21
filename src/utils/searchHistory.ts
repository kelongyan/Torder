/**
 * B-06：最近搜索历史。设备私有，存 localStorage，不进设置同步。
 * 只在「已提交」的搜索上记录（查看全部结果 / 打开某条结果），
 * 避免逐字输入把历史刷成噪声。
 */
const SEARCH_HISTORY_KEY = "torder-search-history";
const MAX_SEARCH_HISTORY = 8;

export function readSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .slice(0, MAX_SEARCH_HISTORY);
  } catch {
    return [];
  }
}

/** 记录一次搜索：去重、前插、封顶，返回新列表。 */
export function recordSearchHistory(query: string): string[] {
  const entry = query.trim();
  if (!entry) return readSearchHistory();
  const next = [
    entry,
    ...readSearchHistory().filter((item) => item !== entry),
  ].slice(0, MAX_SEARCH_HISTORY);
  writeSearchHistory(next);
  return next;
}

export function clearSearchHistory(): string[] {
  writeSearchHistory([]);
  return [];
}

function writeSearchHistory(entries: string[]): void {
  try {
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(entries));
  } catch {
    // 隐私模式/配额不足时静默降级：历史只是便利功能。
  }
}
