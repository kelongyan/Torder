import { useRef, useState } from "react";
import {
  CalendarClock,
  Pencil,
  Plus,
  Repeat2,
  SkipForward,
  Sparkles,
  Trash2,
} from "lucide-react";
import { formatTaskDateTime } from "../../utils/taskDates";
import { DEFAULT_LIST_COLOR } from "../../constants/listConfig";
import type { RecurringRule, TaskList } from "../../types/database";
import {
  describeGenerationLead,
  describeRecurringRule,
  getRecurringGenerationInfo,
} from "../../utils/recurringHelpers";

export function RecurringRulesView({
  rules,
  lists,
  loading,
  onCreate,
  onEdit,
  onToggle,
  onSkip,
  onGenerate,
  onGenerateDue,
  onDelete,
}: {
  rules: RecurringRule[];
  lists: TaskList[];
  loading: boolean;
  onCreate: () => void;
  onEdit: (rule: RecurringRule) => void;
  onToggle: (rule: RecurringRule) => void;
  onSkip: (rule: RecurringRule) => void;
  onGenerate: (rule: RecurringRule) => void | Promise<void>;
  /** A-05：手动补齐所有到期实例（可选，未传时不渲染入口）。 */
  onGenerateDue?: () => void | Promise<void>;
  onDelete: (rule: RecurringRule) => void;
}) {
  const [generatingRuleId, setGeneratingRuleId] = useState<string | null>(null);
  const [generatingDue, setGeneratingDue] = useState(false);
  const generatingRef = useRef<string | null>(null);

  async function handleGenerate(rule: RecurringRule) {
    if (generatingRef.current !== null) return;
    generatingRef.current = rule.id;
    setGeneratingRuleId(rule.id);
    try {
      await onGenerate(rule);
    } finally {
      generatingRef.current = null;
      setGeneratingRuleId(null);
    }
  }

  async function handleGenerateDue() {
    if (!onGenerateDue || generatingDue) return;
    setGeneratingDue(true);
    try {
      await onGenerateDue();
    } finally {
      setGeneratingDue(false);
    }
  }

  return (
    <div className="recurring-workspace">
      <div className="recurring-toolbar">
        <div>
          <strong>{rules.length} 条循环规则</strong>
        </div>
        <div className="recurring-toolbar-actions">
          {onGenerateDue && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleGenerateDue()}
              disabled={generatingDue}
              title="立刻生成所有已到生成时间的循环实例"
            >
              <Sparkles aria-hidden="true" className="icon-sm" />
              {generatingDue ? "补齐中..." : "补齐到期实例"}
            </button>
          )}
          <button type="button" className="primary-action" onClick={onCreate}>
            <Plus aria-hidden="true" className="icon-sm" />
            新建循环任务
          </button>
        </div>
      </div>

      {loading ? (
        <div className="recurring-empty" role="status">
          <Repeat2 aria-hidden="true" />
          <span>读取中...</span>
        </div>
      ) : rules.length === 0 ? (
        <div className="recurring-empty">
          <Repeat2 aria-hidden="true" />
          <strong>还没有循环任务</strong>
          <button type="button" className="primary-action" onClick={onCreate}>
            新建循环任务
          </button>
        </div>
      ) : (
        <div className="recurring-rule-list">
          {rules.map((rule) => {
            const list = lists.find((item) => item.id === rule.listId);
            const generation = getRecurringGenerationInfo(rule);
            const nextDueLabel = !rule.nextDueAt
              ? "已结束"
              : generation.state === "invalid"
                ? "时间无效"
                : formatTaskDateTime(rule.nextDueAt);
            const creationLabel = generation.creationAt
              ? formatTaskDateTime(generation.creationAt)
              : null;
            const generationLabel =
              generation.state === "scheduled"
                ? `${creationLabel} 自动生成`
                : generation.state === "due"
                  ? "即将自动生成"
                  : generation.state === "paused"
                    ? "已暂停，恢复后继续"
                    : generation.state === "invalid"
                      ? "生成时间无效"
                      : null;
            const canGenerate =
              rule.enabled &&
              generation.state !== "ended" &&
              generation.state !== "invalid";
            return (
              <article
                key={rule.id}
                className={`recurring-rule-row ${rule.enabled ? "" : "paused"}`}
              >
                <div className="recurring-rule-main">
                  <span
                    className="recurring-list-dot"
                    style={{ background: list?.color ?? DEFAULT_LIST_COLOR }}
                  />
                  <div>
                    <strong>{rule.title}</strong>
                    {rule.note && <span>{rule.note}</span>}
                  </div>
                </div>

                <div className="recurring-rule-schedule">
                  <span>{describeRecurringRule(rule)}</span>
                  <small>
                    {describeGenerationLead(rule.generateAheadMinutes)}
                  </small>
                </div>

                <div className="recurring-rule-next">
                  <CalendarClock aria-hidden="true" className="icon-sm" />
                  <div>
                    <span>下次截止</span>
                    <strong>{nextDueLabel}</strong>
                    {generationLabel && (
                      <div className="recurring-rule-generation">
                        <span
                          className={`recurring-generation-status is-${generation.state}`}
                        >
                          {generationLabel}
                        </span>
                        {canGenerate && (
                          <button
                            type="button"
                            className="recurring-generate-action"
                            onClick={() => void handleGenerate(rule)}
                            disabled={generatingRuleId !== null}
                            aria-busy={generatingRuleId === rule.id}
                            aria-label={`立即生成「${rule.title}」的下一项`}
                            title="立即生成下一次任务"
                          >
                            <Sparkles aria-hidden="true" className="icon-xs" />
                            {generatingRuleId === rule.id
                              ? "生成中..."
                              : "立即生成"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="recurring-rule-list-name">
                  <span>{list?.name ?? "未分类"}</span>
                </div>

                <div className="recurring-rule-actions">
                  <label
                    className="rule-switch"
                    title={rule.enabled ? "暂停" : "恢复"}
                  >
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => onToggle(rule)}
                      aria-label={
                        rule.enabled ? "暂停循环任务" : "恢复循环任务"
                      }
                    />
                    <span />
                  </label>
                  <button
                    type="button"
                    className="icon-button compact"
                    onClick={() => onSkip(rule)}
                    title="跳过下一次"
                    aria-label="跳过下一次"
                    disabled={!rule.nextDueAt}
                  >
                    <SkipForward aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-button compact"
                    onClick={() => onEdit(rule)}
                    title="编辑规则"
                    aria-label="编辑规则"
                  >
                    <Pencil aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-button compact danger"
                    onClick={() => onDelete(rule)}
                    title="删除规则"
                    aria-label="删除规则"
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
