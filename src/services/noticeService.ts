import { invoke, isTauri } from "@tauri-apps/api/core";

/**
 * 通用桌面系统通知（阶段 D · T-10 乙组）。
 * 发送权威在 Rust（P0-02）：受「系统通知」开关门控；浏览器模式 no-op。
 * 供前端定时触发（每日回顾提醒等非任务类提示）使用。
 */
export async function sendNotice(title: string, body: string): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke("send_notice", { title, body });
  } catch {
    // 通知不可用静默：不影响业务动作本身。
  }
}

/** 设置页诊断入口：保留 Rust 错误，让用户能看见通知发送失败原因。 */
export async function sendNoticeStrict(
  title: string,
  body: string,
): Promise<void> {
  if (!isTauri()) {
    throw new Error("浏览器预览模式不发送系统通知");
  }
  await invoke("send_notice", { title, body });
}
