import { useCallback, useEffect, useRef, useState } from "react";
import { Database, FileUp, History, Paperclip, RefreshCw } from "lucide-react";
import type {
  AttachmentDiagnostics,
  CreateTaskInput,
  DatabaseStatus,
  RecurringRule,
  Task,
  TaskList,
} from "../../types/database";
import type { ToastKind } from "../../types/ui";
import { createTask, updateTask } from "../../services/taskService";
import { createList, listLists } from "../../services/listService";
import { createRecurringRule } from "../../services/recurringService";
import {
  importBackupSelection,
  listBackups,
  previewBackupImport,
  type BackupImportPreview,
} from "../../services/backupService";
import { getDatabaseStatus } from "../../services/databaseService";
import {
  cleanupOrphanAttachmentBlobs,
  getAttachmentDiagnostics,
} from "../../services/attachmentService";
import { toLocalDateKey } from "../../utils/taskDates";
import { SettingsBackupSection } from "./SettingsBackupSection";
import { SettingsDataRow } from "./SettingsDataRow";
import { SettingsExportRow } from "./SettingsExportRow";

type ImportKind = "csv" | "markdown" | "json";

interface ImportPreview {
  kind: ImportKind;
  name: string;
  lists: Array<Pick<TaskList, "id" | "name" | "color">>;
  tasks: Array<Partial<Task> & CreateTaskInput>;
  recurringRules: Array<Partial<RecurringRule>>;
}

export function SettingsDataSection({
  autoBackup,
  lists,
  onAutoBackupChange,
  onClose,
  onToast,
  onImported,
}: {
  autoBackup: boolean;
  lists: TaskList[];
  onAutoBackupChange: (enabled: boolean) => void;
  onClose: () => void;
  onToast: (message: string, type: ToastKind) => void;
  onImported: () => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [includeLists, setIncludeLists] = useState(true);
  const [includeTasks, setIncludeTasks] = useState(true);
  const [includeRecurring, setIncludeRecurring] = useState(true);
  const [backupPaths, setBackupPaths] = useState<string[]>([]);
  const [backupPreview, setBackupPreview] =
    useState<BackupImportPreview | null>(null);
  const backupListRequest = useRef(0);
  // A-04：本地数据库只读信息；浏览器预览没有 SQLite，返回 null 走降级文案。
  const [databaseStatus, setDatabaseStatus] = useState<DatabaseStatus | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    void getDatabaseStatus()
      .then((status) => {
        if (!cancelled) setDatabaseStatus(status);
      })
      .catch(() => {
        if (!cancelled) setDatabaseStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // C-03：附件维护（诊断计数 + 孤儿清理）。加载失败降级为 null 文案。
  const [attachmentDiagnostics, setAttachmentDiagnostics] =
    useState<AttachmentDiagnostics | null>(null);
  const [attachmentBusy, setAttachmentBusy] = useState(false);

  const refreshAttachmentDiagnostics = useCallback(() => {
    void getAttachmentDiagnostics()
      .then((diagnostics) => setAttachmentDiagnostics(diagnostics))
      .catch(() => setAttachmentDiagnostics(null));
  }, []);

  useEffect(() => {
    refreshAttachmentDiagnostics();
  }, [refreshAttachmentDiagnostics]);

  const handleCleanupOrphans = useCallback(async () => {
    if (attachmentBusy) return;
    const orphans = attachmentDiagnostics?.orphanCount ?? 0;
    const bytes = attachmentDiagnostics?.orphanBytes ?? 0;
    const confirmMessage =
      orphans > 0
        ? `将删除 ${orphans} 个无引用的附件文件（${formatBytes(bytes)}），删除后无法恢复。继续吗？`
        : "没有可清理的孤儿附件。";
    if (orphans === 0) {
      onToast("没有可清理的孤儿附件", "info");
      return;
    }
    if (!window.confirm(confirmMessage)) return;
    setAttachmentBusy(true);
    try {
      const result = await cleanupOrphanAttachmentBlobs();
      onToast(
        result.blobsRemoved > 0
          ? `已清理 ${result.blobsRemoved} 个孤儿附件（${formatBytes(result.bytesRemoved)}）`
          : "没有可清理的孤儿附件",
        "success",
      );
    } catch (error) {
      onToast(`清理失败：${String(error)}`, "error");
    } finally {
      setAttachmentBusy(false);
      refreshAttachmentDiagnostics();
    }
  }, [attachmentBusy, attachmentDiagnostics, onToast, refreshAttachmentDiagnostics]);

  const loadBackupOptions = useCallback(
    (showToast = false) => {
      const request = ++backupListRequest.current;
      return listBackups()
        .then((backups) => {
          if (request !== backupListRequest.current) return;
          setBackupPaths(backups);
          setBackupPreview((current) =>
            current && backups.includes(current.path) ? current : null,
          );
          if (showToast) onToast("备份列表已刷新", "success");
        })
        .catch((error) => {
          if (request === backupListRequest.current) {
            onToast(`读取备份失败: ${String(error)}`, "error");
          }
        });
    },
    [onToast],
  );

  useEffect(() => {
    void loadBackupOptions();
    return () => {
      backupListRequest.current += 1;
    };
  }, [loadBackupOptions]);

  async function handleFile(file: File) {
    try {
      const text = await file.text();
      const nextPreview = parseImportFile(file.name, text, lists);
      setBackupPreview(null);
      setPreview(nextPreview);
      setIncludeLists(nextPreview.lists.length > 0);
      setIncludeTasks(nextPreview.tasks.length > 0);
      setIncludeRecurring(nextPreview.recurringRules.length > 0);
    } catch (error) {
      onToast(`导入预览失败: ${String(error)}`, "error");
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleBackupPreview(path: string) {
    if (!path) {
      setBackupPreview(null);
      return;
    }
    try {
      const nextPreview = await previewBackupImport(path);
      setPreview(null);
      setBackupPreview(nextPreview);
      setIncludeLists(nextPreview.listCount > 0);
      setIncludeTasks(nextPreview.taskCount > 0);
      setIncludeRecurring(nextPreview.recurringRuleCount > 0);
    } catch (error) {
      onToast(`备份预览失败: ${String(error)}`, "error");
    }
  }

  async function importPreview() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      let importedLists = 0;
      let importedTasks = 0;
      let importedRules = 0;
      let nextLists = await listLists();
      const listIdMap = new Map<string, string>();
      for (const list of nextLists) listIdMap.set(list.id, list.id);

      if (includeLists) {
        for (const list of preview.lists) {
          const existing = nextLists.find((item) => item.name === list.name);
          if (existing) {
            listIdMap.set(list.id, existing.id);
            continue;
          }
          const created = await createList({
            name: list.name,
            color: list.color ?? null,
          });
          listIdMap.set(list.id, created.id);
          importedLists += 1;
          nextLists = await listLists();
        }
      }

      if (includeTasks) {
        for (const task of preview.tasks) {
          const listId = mapListId(task.listId, listIdMap, nextLists);
          const created = await createTask({
            title: task.title,
            note: task.note ?? null,
            priority: task.priority ?? 1,
            listId,
            scheduledDate: task.scheduledDate ?? null,
            dueAt: task.dueAt ?? null,
            remindBefore: task.remindBefore ?? null,
            tags: task.tags ?? [],
            subtasks: task.subtasks ?? [],
          });
          if (task.status && task.status !== "todo") {
            await updateTask({
              id: created.id,
              title: created.title,
              note: created.note,
              status: task.status,
              priority: created.priority,
              listId: created.listId,
              scheduledDate: created.scheduledDate,
              dueAt: created.dueAt,
              sortOrder: created.sortOrder,
              remindBefore: created.remindBefore,
              repeatRule: created.repeatRule,
              subtasks: created.subtasks,
              tags: created.tags,
            });
          }
          importedTasks += 1;
        }
      }

      if (includeRecurring) {
        for (const rule of preview.recurringRules) {
          if (!rule.title || !rule.frequency || !rule.firstDueAt) continue;
          await createRecurringRule({
            sourceTaskId: null,
            title: rule.title,
            note: rule.note ?? null,
            priority: rule.priority ?? 1,
            listId: mapListId(rule.listId, listIdMap, nextLists),
            frequency: rule.frequency,
            intervalCount: rule.intervalCount ?? 1,
            weekdays: rule.weekdays ?? [],
            monthDay: rule.monthDay ?? null,
            firstDueAt: rule.firstDueAt,
            timezone:
              rule.timezone ||
              Intl.DateTimeFormat().resolvedOptions().timeZone ||
              "UTC",
            generateAheadMinutes: rule.generateAheadMinutes ?? 0,
            remindBefore: rule.remindBefore ?? null,
            endAt: rule.endAt ?? null,
          });
          importedRules += 1;
        }
      }

      await onImported();
      setPreview(null);
      onToast(
        `已导入 ${importedLists} 个清单、${importedTasks} 个任务、${importedRules} 条循环规则`,
        "success",
      );
    } catch (error) {
      onToast(`导入失败: ${String(error)}`, "error");
    } finally {
      setBusy(false);
    }
  }

  async function importBackupPreview() {
    if (!backupPreview || busy) return;
    setBusy(true);
    try {
      const result = await importBackupSelection(backupPreview.path, {
        includeLists,
        includeTasks,
        includeRecurringRules: includeRecurring,
      });
      await onImported();
      setBackupPreview(null);
      onToast(
        `已从备份导入 ${result.importedLists} 个清单、${result.importedTasks} 个任务、${result.importedRecurringRules} 条循环规则`,
        "success",
      );
    } catch (error) {
      onToast(`备份导入失败: ${String(error)}`, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SettingsBackupSection
        autoBackup={autoBackup}
        onAutoBackupChange={onAutoBackupChange}
        onBackupCreated={loadBackupOptions}
        onClose={onClose}
        onToast={onToast}
      >
        <SettingsDataRow icon={History} label="恢复本地备份">
          {backupPaths.length > 0 ? (
            <select
              className="settings-data-select"
              value={backupPreview?.path ?? ""}
              onChange={(event) => void handleBackupPreview(event.target.value)}
              disabled={busy}
              aria-label="选择旧备份"
              title={backupPreview?.name}
            >
              <option value="">选择备份</option>
              {backupPaths.map((path) => (
                <option key={path} value={path}>
                  {backupName(path)}
                </option>
              ))}
            </select>
          ) : (
            <span className="settings-row-value">暂无本地备份</span>
          )}
          <button
            type="button"
            className="settings-data-button is-icon-only"
            onClick={() => void loadBackupOptions(true)}
            disabled={busy}
            aria-label="刷新备份列表"
            title="刷新备份列表"
          >
            <RefreshCw aria-hidden="true" className="icon-sm" />
          </button>
        </SettingsDataRow>
        {backupPreview && (
          <ImportPreviewCard
            name={backupPreview.name}
            summary={`${backupPreview.listCount} 个清单 · ${backupPreview.taskCount} 个任务 · ${backupPreview.recurringRuleCount} 条循环规则`}
            picks={[
              {
                label: "清单",
                checked: includeLists,
                disabled: backupPreview.listCount === 0,
                onChange: setIncludeLists,
              },
              {
                label: "任务",
                checked: includeTasks,
                disabled: backupPreview.taskCount === 0,
                onChange: setIncludeTasks,
              },
              {
                label: "循环规则",
                checked: includeRecurring,
                disabled: backupPreview.recurringRuleCount === 0,
                onChange: setIncludeRecurring,
              },
            ]}
            importDisabled={
              busy || (!includeLists && !includeTasks && !includeRecurring)
            }
            onImport={() => void importBackupPreview()}
          />
        )}
      </SettingsBackupSection>

      <section className="settings-section settings-data-section">
        <h3 className="settings-section-title">事项文件</h3>
        <input
          ref={inputRef}
          type="file"
          hidden
          accept=".csv,.md,.markdown,.json,application/json,text/csv,text/markdown"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        <SettingsDataRow icon={FileUp} label="导入事项">
          <button
            type="button"
            className="settings-data-button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            选择文件
          </button>
        </SettingsDataRow>
        {preview && (
          <ImportPreviewCard
            name={preview.name}
            summary={`${preview.lists.length} 个清单 · ${preview.tasks.length} 个任务 · ${preview.recurringRules.length} 条循环规则`}
            picks={[
              {
                label: "清单",
                checked: includeLists,
                disabled: preview.lists.length === 0,
                onChange: setIncludeLists,
              },
              {
                label: "任务",
                checked: includeTasks,
                disabled: preview.tasks.length === 0,
                onChange: setIncludeTasks,
              },
              {
                label: "循环规则",
                checked: includeRecurring,
                disabled: preview.recurringRules.length === 0,
                onChange: setIncludeRecurring,
              },
            ]}
            importDisabled={
              busy || (!includeLists && !includeTasks && !includeRecurring)
            }
            onImport={() => void importPreview()}
          />
        )}
        <SettingsExportRow onToast={onToast} />
      </section>

      <section className="settings-section settings-data-section">
        <h3 className="settings-section-title">本地数据库</h3>
        <SettingsDataRow icon={Database} label="存储位置">
          <span
            className="settings-row-value settings-data-path"
            title={databaseStatus?.databasePath ?? undefined}
          >
            {databaseStatus
              ? databaseStatus.databasePath
              : "浏览器预览模式不提供数据库信息"}
          </span>
        </SettingsDataRow>
        <SettingsDataRow icon={Database} label="数据规模">
          <span className="settings-row-value">
            {databaseStatus
              ? `${databaseStatus.taskCount} 个任务 · ${databaseStatus.listCount} 个清单 · schema v${databaseStatus.schemaVersion}`
              : "—"}
          </span>
        </SettingsDataRow>
        <SettingsDataRow icon={Paperclip} label="附件维护">
          <span className="settings-row-value">
            {attachmentDiagnostics
              ? `${
                  attachmentDiagnostics.orphanCount > 0
                    ? `${attachmentDiagnostics.orphanCount} 个孤儿 · ${formatBytes(attachmentDiagnostics.orphanBytes)}`
                    : "无孤儿附件"
                } · 托管 ${attachmentDiagnostics.managedCount} 个（${formatBytes(
                  attachmentDiagnostics.managedBytes,
                )}）`
              : "浏览器预览模式不提供附件诊断"}
          </span>
          {attachmentDiagnostics && (
            <button
              type="button"
              className="settings-data-button"
              disabled={attachmentBusy || attachmentDiagnostics.orphanCount === 0}
              onClick={() => void handleCleanupOrphans()}
            >
              清理孤儿附件
            </button>
          )}
        </SettingsDataRow>
      </section>
    </>
  );
}

/**
 * 导入预览块：文件名 + 计数 + 三项勾选 + 导入按钮。
 * 文件预览与备份预览原本是两段逐字符重复的 JSX，这里收成一个组件。
 */
function ImportPreviewCard({
  name,
  summary,
  picks,
  importDisabled,
  onImport,
}: {
  name: string;
  summary: string;
  picks: Array<{
    label: string;
    checked: boolean;
    disabled: boolean;
    onChange: (next: boolean) => void;
  }>;
  importDisabled: boolean;
  onImport: () => void;
}) {
  return (
    <div className="settings-import-preview">
      <div className="settings-import-preview-head">
        <span className="settings-row-label" title={name}>
          {name}
        </span>
        <span className="settings-row-value">{summary}</span>
      </div>
      <div className="settings-import-picks">
        {picks.map((pick) => (
          <label key={pick.label} className="settings-import-pick">
            <input
              type="checkbox"
              checked={pick.checked}
              disabled={pick.disabled}
              onChange={(event) => pick.onChange(event.target.checked)}
            />
            {pick.label}
          </label>
        ))}
      </div>
      <button
        type="button"
        className="settings-data-button is-confirm"
        onClick={onImport}
        disabled={importDisabled}
      >
        导入
      </button>
    </div>
  );
}

function backupName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function parseImportFile(
  fileName: string,
  text: string,
  lists: TaskList[],
): ImportPreview {
  const lower = fileName.toLocaleLowerCase("zh-CN");
  if (lower.endsWith(".json")) return parseJsonImport(fileName, text);
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
    return parseMarkdownImport(fileName, text, lists);
  }
  return parseCsvImport(fileName, text, lists);
}

function parseJsonImport(fileName: string, text: string): ImportPreview {
  const payload = JSON.parse(text) as {
    lists?: ImportPreview["lists"];
    tasks?: ImportPreview["tasks"];
    recurringRules?: ImportPreview["recurringRules"];
  };
  return {
    kind: "json",
    name: fileName,
    lists: Array.isArray(payload.lists) ? payload.lists : [],
    tasks: Array.isArray(payload.tasks) ? payload.tasks : [],
    recurringRules: Array.isArray(payload.recurringRules)
      ? payload.recurringRules
      : [],
  };
}

function parseCsvImport(
  fileName: string,
  text: string,
  lists: TaskList[],
): ImportPreview {
  const rows = parseCsv(text);
  const [header = [], ...records] = rows;
  const normalizedHeader = header.map((item) => item.trim());
  const tasks = records
    .map((record) => rowToObject(normalizedHeader, record))
    .filter((row) => row.title)
    .map((row) => ({
      title: row.title,
      note: row.note || null,
      status: isTaskStatus(row.status) ? row.status : "todo",
      priority: parsePriority(row.priority),
      listId: findListId(row.listId || row.list || row.listName, lists),
      scheduledDate: normalizeDateKey(row.scheduledDate),
      dueAt: normalizeDate(row.dueAt),
      remindBefore: parseNullableNumber(row.remindBefore),
      tags: row.tags ? row.tags.split(/[|,，、\s]+/).filter(Boolean) : [],
      subtasks: [],
    }));
  return { kind: "csv", name: fileName, lists: [], tasks, recurringRules: [] };
}

function parseMarkdownImport(
  fileName: string,
  text: string,
  lists: TaskList[],
): ImportPreview {
  let currentListName = "工作";
  const importLists = new Map<string, ImportPreview["lists"][number]>();
  const tasks: ImportPreview["tasks"] = [];
  for (const line of text.split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) {
      currentListName = heading[1].trim();
      if (!lists.some((list) => list.name === currentListName)) {
        importLists.set(currentListName, {
          id: `import-list-${currentListName}`,
          name: currentListName,
          color: null,
        });
      }
      continue;
    }
    const item = line.match(/^-\s+\[( |x|X)\]\s+(.+)$/);
    if (!item) continue;
    tasks.push({
      title: item[2].replace(/·.+$/, "").trim(),
      note: null,
      status: item[1].toLowerCase() === "x" ? "done" : "todo",
      priority: inferPriority(item[2]),
      listId:
        findListId(currentListName, lists) ?? `import-list-${currentListName}`,
      scheduledDate: null,
      dueAt: null,
      remindBefore: null,
      tags: [],
      subtasks: [],
    });
  }
  return {
    kind: "markdown",
    name: fileName,
    lists: [...importLists.values()],
    tasks,
    recurringRules: [],
  };
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (quoted && char === '"' && next === '"') {
      field += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && char === ",") {
      row.push(field);
      field = "";
      continue;
    }
    if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += char;
  }
  row.push(field);
  if (row.some((item) => item.trim())) rows.push(row);
  return rows;
}

function rowToObject(header: string[], row: string[]): Record<string, string> {
  return Object.fromEntries(
    header.map((key, index) => [key, row[index] ?? ""]),
  );
}

function findListId(value: string | null | undefined, lists: TaskList[]) {
  if (!value) return undefined;
  const exact = lists.find((list) => list.id === value || list.name === value);
  return exact?.id ?? value;
}

function mapListId(
  value: string | null | undefined,
  map: Map<string, string>,
  lists: TaskList[],
): string {
  if (!value) return "work";
  return (
    map.get(value) ?? lists.find((list) => list.id === value)?.id ?? "work"
  );
}

function normalizeDate(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeDateKey(value: string | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return toLocalDateKey(normalizeDate(value));
}

function parsePriority(value: string | undefined): 0 | 1 | 2 {
  if (value === "2" || value === "高") return 2;
  if (value === "0" || value === "低") return 0;
  return 1;
}

function inferPriority(text: string): 0 | 1 | 2 {
  if (text.includes("优先级 高")) return 2;
  if (text.includes("优先级 低")) return 0;
  return 1;
}

function parseNullableNumber(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isTaskStatus(value: string | undefined): value is Task["status"] {
  return value === "todo" || value === "done" || value === "archived";
}

/** C-03：字节数的人类可读格式（KB/MB，一位小数以内）。 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
