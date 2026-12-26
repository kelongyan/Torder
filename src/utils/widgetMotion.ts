/**
 * 便签窗口高度插值缓动曲线（auto 高度 ENABLE_AUTO_HEIGHT_RAF=true 分支使用）。
 * 日期切换滑出相关的 navDirection / leaveClassName 已随四段 Tab 骨架移除。
 */

/** ease-out cubic：先快后慢，窗口高度插值用 */
export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - clamped, 3);
}
