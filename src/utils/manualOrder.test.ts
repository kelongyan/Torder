import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyManualOrder,
  moveWithinOrder,
  normalizeOrder,
  readManualOrders,
  readSortMode,
  scopeOrderKey,
  writeManualOrders,
  writeSortMode,
} from "./manualOrder";

function installStorageStub() {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  });
}

beforeEach(installStorageStub);
afterEach(() => vi.unstubAllGlobals());

describe("manualOrder · 顺序应用", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

  it("按保存顺序排列，未知任务保持原顺序追加末尾", () => {
    expect(applyManualOrder(items, ["c", "a"])).toEqual([
      { id: "c" },
      { id: "a" },
      { id: "b" },
      { id: "d" },
    ]);
  });

  it("空顺序或无顺序时原样返回", () => {
    expect(applyManualOrder(items, [])).toBe(items);
    expect(applyManualOrder(items, undefined)).toBe(items);
  });

  it("重复 id 以首次出现为准", () => {
    expect(applyManualOrder(items, ["b", "b", "a"]).map((i) => i.id)).toEqual([
      "b",
      "a",
      "c",
      "d",
    ]);
  });

  it("规范化丢弃过期 id 并补入新任务", () => {
    expect(normalizeOrder(["a", "b", "c"], ["c", "gone", "a"])).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  it("组内移动：前移/后移/越界/原地", () => {
    expect(moveWithinOrder(["a", "b", "c"], "c", "a")).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(moveWithinOrder(["a", "b", "c"], "a", "b")).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(moveWithinOrder(["a", "b"], "a", "a")).toBeNull();
    expect(moveWithinOrder(["a", "b"], "ghost", "a")).toBeNull();
  });
});

describe("manualOrder · 本地持久化", () => {
  it("排序模式默认 smart，可写入 manual", () => {
    expect(readSortMode()).toBe("smart");
    writeSortMode("manual");
    expect(readSortMode()).toBe("manual");
  });

  it("手动顺序表可读写，非法内容回退空对象", () => {
    writeManualOrders({ "view:all": ["a", "b"], "list:work": ["x"] });
    expect(readManualOrders()).toEqual({
      "view:all": ["a", "b"],
      "list:work": ["x"],
    });
    localStorage.setItem("torder-manual-order", "not-json");
    expect(readManualOrders()).toEqual({});
  });

  it("scope 键与视图/清单一一对应", () => {
    expect(scopeOrderKey({ kind: "view", view: "all" })).toBe("view:all");
    expect(scopeOrderKey({ kind: "list", listId: "work" })).toBe("list:work");
  });
});
