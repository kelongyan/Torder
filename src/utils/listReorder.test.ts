import { describe, expect, it } from "vitest";
import type { TaskList } from "../types/database";
import { planListReorder } from "./listReorder";

function makeList(id: string, sortOrder: number): TaskList {
  return {
    id,
    name: id,
    color: null,
    sortOrder,
    isDefault: false,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
    deletedAt: null,
  };
}

const lists = [
  makeList("work", 0),
  makeList("personal", 1),
  makeList("study", 2),
];

describe("planListReorder", () => {
  it("把第一项拖到末尾：后续项整体前移", () => {
    expect(planListReorder(lists, "work", "study")).toEqual([
      { id: "personal", sortOrder: 0 },
      { id: "study", sortOrder: 1 },
      { id: "work", sortOrder: 2 },
    ]);
  });

  it("把末项拖到最前", () => {
    expect(planListReorder(lists, "study", "work")).toEqual([
      { id: "study", sortOrder: 0 },
      { id: "work", sortOrder: 1 },
      { id: "personal", sortOrder: 2 },
    ]);
  });

  it("相邻交换只产生两条变更", () => {
    expect(planListReorder(lists, "work", "personal")).toEqual([
      { id: "personal", sortOrder: 0 },
      { id: "work", sortOrder: 1 },
    ]);
  });

  it("原地或未知 id 返回空（不写库）", () => {
    expect(planListReorder(lists, "work", "work")).toEqual([]);
    expect(planListReorder(lists, "ghost", "work")).toEqual([]);
    expect(planListReorder(lists, "work", "ghost")).toEqual([]);
  });

  it("序号已有空洞时归一化补平", () => {
    const sparse = [
      makeList("work", 0),
      makeList("personal", 5),
      makeList("study", 9),
    ];
    expect(planListReorder(sparse, "work", "personal")).toEqual([
      { id: "personal", sortOrder: 0 },
      { id: "work", sortOrder: 1 },
      { id: "study", sortOrder: 2 },
    ]);
  });
});
