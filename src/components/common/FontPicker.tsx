import type { UiFontPreference } from "../../utils/embeddedFonts";
import { Select, type SelectOption } from "./Select";

export function FontPicker<T extends UiFontPreference>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: SelectOption<T>[];
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div className="settings-row">
      <span className="settings-row-label">{label}</span>
      <div className="settings-row-control">
        <Select
          className="font-picker-select"
          ariaLabel={label}
          value={value}
          options={options}
          disabled={disabled}
          onChange={onChange}
        />
      </div>
    </div>
  );
}
