import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";

export const LISTS_CHANGED_EVENT = "lists-changed";

let senderChannel: BroadcastChannel | null = null;
function getSenderChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!senderChannel) senderChannel = new BroadcastChannel(LISTS_CHANGED_EVENT);
  return senderChannel;
}

/**
 * 清单新建/改名/排序/删除后的轻量广播（零业务依赖，避免 listService ↔ taskQuery 循环依赖）。
 * 不发送任务 ID，监听方按需重拉清单与当前可见任务。
 */
export function notifyListsChanged(): void {
  if (isTauri()) {
    void emit(LISTS_CHANGED_EVENT, {}).catch(() => undefined);
    return;
  }
  if (typeof BroadcastChannel === "undefined") return;
  getSenderChannel()?.postMessage({ ts: Date.now() });
}

export function listenListsChanged(handler: () => void): () => void {
  if (isTauri()) {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listen(LISTS_CHANGED_EVENT, () => handler())
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(LISTS_CHANGED_EVENT);
  channel.onmessage = () => handler();
  return () => channel.close();
}
