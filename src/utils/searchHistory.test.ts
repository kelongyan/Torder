import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSearchHistory,
  readSearchHistory,
  recordSearchHistory,
} from "./searchHistory";

/** 内存版 localStorage：测试环境不保证提供。 */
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

describe("searchHistory", () => {
  it("记录去重并前插（重复搜索提到最前）", () => {
    recordSearchHistory("日报");
    recordSearchHistory("周报");
    recordSearchHistory("日报");
    expect(readSearchHistory()).toEqual(["日报", "周报"]);
  });

  it("裁剪空白与空串", () => {
    recordSearchHistory("   ");
    expect(readSearchHistory()).toEqual([]);
    recordSearchHistory("  tag:竞品  ");
    expect(readSearchHistory()).toEqual(["tag:竞品"]);
  });

  it("封顶 8 条，超出丢弃最旧", () => {
    for (let index = 1; index <= 10; index += 1) {
      recordSearchHistory(`q${index}`);
    }
    const history = readSearchHistory();
    expect(history).toHaveLength(8);
    expect(history[0]).toBe("q10");
    expect(history).not.toContain("q1");
  });

  it("非法存储内容回退为空列表", () => {
    localStorage.setItem("torder-search-history", "not-json");
    expect(readSearchHistory()).toEqual([]);
  });

  it("清空返回空列表并落盘", () => {
    recordSearchHistory("日报");
    expect(clearSearchHistory()).toEqual([]);
    expect(readSearchHistory()).toEqual([]);
  });
});
