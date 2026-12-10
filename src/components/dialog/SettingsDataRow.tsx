import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function SettingsDataRow({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="settings-row settings-data-row">
      <div className="settings-data-row-heading">
        <Icon className="icon-sm" aria-hidden="true" />
        <span className="settings-row-label">{label}</span>
      </div>
      <div className="settings-row-control">{children}</div>
    </div>
  );
}
