import { ChevronRight } from "lucide-react";

/**
 * 粘性分组头：折叠箭头 + 标题 + 分隔线，右侧完成进度（线性条 + done/total）。
 * 滚动时悬挂在内容区顶部（由 .section-header 的 sticky + 毛玻璃底承载）。
 */
export function SectionHeader({
  label,
  progress,
  tone,
}: {
  label: string;
  progress?: { done: number; total: number };
  /** R4：逾期等警示组用红色标题（设计稿 .group--alert）。 */
  tone?: "danger";
}) {
  return (
    <div
      className={`section-header ${tone === "danger" ? "section-header--danger" : ""}`}
    >
      <span className="section-header-chevron" aria-hidden="true">
        <ChevronRight />
      </span>
      <span className="section-header-label">{label}</span>
      <span className="section-header-rule" aria-hidden="true" />
      {progress && <SectionProgress {...progress} />}
    </div>
  );
}

export function SectionProgress({
  done,
  total,
}: {
  done: number;
  total: number;
}) {
  const ratio = total > 0 ? Math.min(1, done / total) : 0;

  return (
    <span className="section-progress" title={`已完成 ${done}/${total}`}>
      <span
        className="section-progress-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-label={`已完成 ${done}/${total}`}
      >
        <span
          className="section-progress-fill"
          style={{ width: `${ratio * 100}%` }}
        />
      </span>
      <span className="section-progress-text" aria-hidden="true">
        {done}/{total}
      </span>
    </span>
  );
}
