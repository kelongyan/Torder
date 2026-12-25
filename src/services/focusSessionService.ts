import { invoke, isTauri } from "@tauri-apps/api/core";
import type {
  CreateFocusSessionInput,
  FocusSession,
} from "../types/database";

/**
 * C-05 专注会话服务。设备私有数据，浏览器 mock 用内存数组保持双模式形状一致。
 * 会话写入走 INSERT OR IGNORE 幂等（started_at 唯一），重复轮返回 null。
 */

const browserSessions: FocusSession[] = [];

export function createFocusSession(
  input: CreateFocusSessionInput,
): Promise<FocusSession | null> {
  if (!isTauri()) {
    if (browserSessions.some((session) => session.startedAt === input.startedAt)) {
      return Promise.resolve(null);
    }
    const session: FocusSession = {
      id: `browser-focus-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
      durationSec: input.durationSec,
      focusTaskId: input.focusTaskId,
      createdAt: new Date().toISOString(),
    };
    browserSessions.push(session);
    return Promise.resolve(session);
  }

  return invoke<FocusSession | null>("create_focus_session", { input });
}

export function listFocusSessions(days: number): Promise<FocusSession[]> {
  if (!isTauri()) {
    const threshold = new Date();
    threshold.setDate(threshold.getDate() - Math.max(0, days));
    return Promise.resolve(
      browserSessions
        .filter((session) => new Date(session.endedAt) >= threshold)
        .sort(
          (a, b) => new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime(),
        ),
    );
  }

  return invoke<FocusSession[]>("list_focus_sessions", { days });
}
