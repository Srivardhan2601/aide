import type { Deadline } from "./api";

export function fmtMinutes(m: number): string {
  const h = Math.floor(m / 60), mm = m % 60;
  return h && mm ? `${h}h ${mm}m` : h ? `${h}h` : `${mm}m`;
}

/** "Overdue · Mon 21 Dec", "Today 17:00", "Tomorrow", "Fri 25 Dec". */
export function dueLabel(d: Pick<Deadline, "dueDate" | "dueTime">, now = new Date()): string {
  const day = new Date(d.dueDate + "T00:00");
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const date = day.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const when = diff < 0 ? `Overdue · ${date}` : diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : date;
  return d.dueTime ? `${when} ${d.dueTime}` : when;
}

export const CHANNEL_LABEL: Record<string, string> = {
  gmail: "Gmail", outlook: "Outlook", whatsapp: "WhatsApp", instagram: "Instagram", x: "X",
  telegram: "Telegram", slack: "Slack", linkedin: "LinkedIn", calendar: "Calendar",
};
