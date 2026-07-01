export type SuspenseTone = "done" | "red" | "yellow" | "green";

export interface ColorThresholds {
  redDays: number;
  yellowDays: number;
}

export const DEFAULT_THRESHOLDS: ColorThresholds = { redDays: 3, yellowDays: 10 };

export function daysUntil(dueDate: string): number {
  const now = new Date();
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const due = new Date(`${dueDate.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((due - today) / 86400000);
}

export function suspenseTone(
  dueDate: string,
  status: string,
  thresholds: ColorThresholds = DEFAULT_THRESHOLDS,
): SuspenseTone {
  if (status === "complete") return "done";
  const days = daysUntil(dueDate);
  if (days < 0 || days <= thresholds.redDays) return "red";
  if (days <= thresholds.yellowDays) return "yellow";
  return "green";
}

export const TONE_STYLES: Record<
  SuspenseTone,
  { label: string; dot: string; badge: string; row: string }
> = {
  red: {
    label: "Priority / Overdue",
    dot: "bg-red-500",
    badge: "bg-red-100 text-red-700 border border-red-200",
    row: "border-l-4 border-l-red-500",
  },
  yellow: {
    label: "Due soon",
    dot: "bg-amber-500",
    badge: "bg-amber-100 text-amber-700 border border-amber-200",
    row: "border-l-4 border-l-amber-500",
  },
  green: {
    label: "Upcoming",
    dot: "bg-emerald-500",
    badge: "bg-emerald-100 text-emerald-700 border border-emerald-200",
    row: "border-l-4 border-l-emerald-500",
  },
  done: {
    label: "Complete",
    dot: "bg-muted-foreground/40",
    badge: "bg-muted text-muted-foreground border border-border",
    row: "border-l-4 border-l-transparent opacity-60",
  },
};

export function dueLabel(dueDate: string, status: string): string {
  if (status === "complete") return "Completed";
  const days = daysUntil(dueDate);
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return "Due today";
  return `In ${days}d`;
}
