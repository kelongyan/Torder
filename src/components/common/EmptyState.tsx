import { Plus, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { TaskScope } from "../../types/database";
import { getEmptyCopy } from "../../utils/taskHelpers";

/**
 * F2 · T-12：空工作区引导。搜索无结果时只显示状态提示。
 */
export function EmptyState({
  scope,
  searchQuery,
  onPrimary,
}: {
  scope: TaskScope;
  searchQuery: string;
  /** 主引导动作（如打开新建事项弹窗）；仅非搜索空态展示。 */
  onPrimary?: () => void;
}) {
  const isSearching = searchQuery.trim().length > 0;
  const copy = isSearching
    ? { icon: Search as LucideIcon, title: "无匹配结果", body: "" }
    : getEmptyCopy(scope);
  const Icon = copy.icon;
  const showTitle =
    isSearching || scope.kind !== "view" || scope.view !== "all";
  // 搜索态与回收站/归档等只读视图不引导新建
  const isReadOnlyView =
    scope.kind === "view" &&
    (scope.view === "deleted" || scope.view === "archived");
  const showPrimary = Boolean(onPrimary) && !isSearching && !isReadOnlyView;

  return (
    <div className="task-empty-state">
      <Icon className="task-empty-icon" aria-hidden="true" />
      {showTitle && <h2>{copy.title}</h2>}
      {copy.body && <p>{copy.body}</p>}
      {showPrimary && (
        <button
          type="button"
          className="btn-primary empty-primary-action"
          onClick={onPrimary}
        >
          <Plus aria-hidden="true" className="icon-sm" />
          新建事项
        </button>
      )}
      {/* M2.4 移动端操作提示（仅空态引导场景；CSS 默认隐藏，mobile 显示） */}
      {showPrimary && (
        <p className="empty-hint" aria-hidden="true">
          左滑完成任务 · 右滑查看详情
        </p>
      )}
    </div>
  );
}
