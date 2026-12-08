import { useState } from "react";
import { Download } from "lucide-react";
import type { ToastKind } from "../../types/ui";
import { exportTasks, type ExportFormat } from "../../services/backupService";
import { SettingsDataRow } from "./SettingsDataRow";

const exportFormats: Record<ExportFormat, string> = {
  json: "JSON",
  markdown: "Markdown",
  csv: "CSV",
};

export function SettingsExportRow({
  onToast,
}: {
  onToast: (message: string, type: ToastKind) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("json");

  async function handleExport(format: ExportFormat) {
    setBusy(true);
    try {
      await exportTasks(format);
      onToast(`已导出 ${exportFormats[format]}`, "success");
    } catch (error) {
      onToast(`导出失败: ${String(error)}`, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsDataRow icon={Download} label="导出事项">
      <select
        className="settings-data-select settings-export-format"
        value={exportFormat}
        onChange={(event) =>
          setExportFormat(event.currentTarget.value as ExportFormat)
        }
        aria-label="选择导出格式"
        disabled={busy}
      >
        {Object.entries(exportFormats).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="settings-data-button"
        disabled={busy}
        onClick={() => void handleExport(exportFormat)}
      >
        导出
      </button>
    </SettingsDataRow>
  );
}
