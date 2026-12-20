import { invoke, isTauri } from "@tauri-apps/api/core";
import type { DatabaseStatus } from "../types/database";

/**
 * A-04：本地数据库状态（路径 / schema 版本 / 清单与任务计数）。
 *
 * 浏览器预览没有 SQLite，返回 null 由调用方降级展示；Tauri 侧直接读取元数据，
 * 不触发任何查询重活。
 */
export function getDatabaseStatus(): Promise<DatabaseStatus | null> {
  if (!isTauri()) return Promise.resolve(null);
  return invoke<DatabaseStatus>("get_database_status");
}
