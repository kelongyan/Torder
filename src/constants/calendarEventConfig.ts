import type { CalendarEventType } from "../types/database";

export const calendarEventTypeCopy: Record<
  CalendarEventType,
  { label: string; color: string }
> = {
  leave: { label: "休假", color: "#2f9e78" },
  trip: { label: "出差", color: "#4b7bd6" },
  other: { label: "其他", color: "#c08a3e" },
};
