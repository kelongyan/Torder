import type { FocusSession } from "../types/database";
import { localDateKey } from "../services/taskQuery";

/**
 * C-05 专注统计聚合（纯函数）。口径与 taskStats.ts 一致：注入 todayKey，
 * 不自行取当前时间，调用方（StatsDialog）负责传入派生基准。
 */

export interface FocusDayStat {
  /** 本地日期键（YYYY-MM-DD）。 */
  dateKey: string;
  /** 当日完成的轮数。 */
  sessions: number;
  /** 当日累计专注分钟（向下取整到分钟）。 */
  minutes: number;
}

export interface FocusSummary {
  /** 近 7 天合计轮数。 */
  sessions: number;
  /** 近 7 天合计分钟。 */
  minutes: number;
  /** 近 7 天每日明细，从最早到今天排序（不足 7 天补零）。 */
  days: FocusDayStat[];
}

export function focusSummary(sessions: FocusSession[], todayKey: string): FocusSummary {
  const byDay = new Map<string, { sessions: number; seconds: number }>();
  for (const session of sessions) {
    const dateKey = localDateKey(new Date(session.endedAt));
    const bucket = byDay.get(dateKey) ?? { sessions: 0, seconds: 0 };
    bucket.sessions += 1;
    bucket.seconds += session.durationSec;
    byDay.set(dateKey, bucket);
  }

  const days: FocusDayStat[] = [];
  // 从今天倒推 6 天（含今天共 7 天），再反转为从早到晚。
  const [year, month, day] = todayKey.split("-").map(Number);
  for (let offset = 6; offset >= 0; offset -= 1) {
    const cursor = new Date(year, month - 1, day);
    cursor.setDate(cursor.getDate() - offset);
    const dateKey = localDateKey(cursor);
    const bucket = byDay.get(dateKey);
    days.push({
      dateKey,
      sessions: bucket?.sessions ?? 0,
      minutes: bucket ? Math.floor(bucket.seconds / 60) : 0,
    });
  }

  const totalSessions = days.reduce((sum, day) => sum + day.sessions, 0);
  const totalMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
  return { sessions: totalSessions, minutes: totalMinutes, days };
}
