// Dates, times and names, written the way a person would say them.
import type { Deadline } from "../api/schema";

const DAY = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Whole calendar days from `now` to `d` (rounded, so a clock change can't shift it). */
export const daysAway = (d: Date, now = new Date()) => Math.round((midnight(d).getTime() - midnight(now).getTime()) / DAY);

export const clock = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();

export function dayName(d: Date, now = new Date()): string {
  const n = daysAway(d, now);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  if (n > 1 && n < 7) return d.toLocaleDateString("en-IN", { weekday: "long" });
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

export function when(iso: string, now = new Date()): string {
  const d = new Date(iso);
  return daysAway(d, now) === 0 ? clock(d) : `${dayName(d, now)}, ${clock(d)}`;
}

/** A deadline's date is a local day, so it must not be read as midnight UTC. */
export const deadlineDate = (d: Pick<Deadline, "dueDate" | "dueTime">) => new Date(`${d.dueDate}T${d.dueTime ?? "00:00"}`);

export function dueText(d: Pick<Deadline, "dueDate" | "dueTime">, now = new Date()): string {
  const at = deadlineDate(d);
  return dayName(at, now) + (d.dueTime ? `, ${clock(at)}` : "");
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export function minutes(m: number): string {
  const h = Math.floor(m / 60);
  return h && m % 60 ? `${h} hr ${m % 60} min` : h ? `${h} hr` : `${m} min`;
}

export const CHANNELS: Record<string, string> = {
  gmail: "Gmail", outlook: "Outlook", whatsapp: "WhatsApp", instagram: "Instagram", x: "X",
  telegram: "Telegram", slack: "Slack", linkedin: "LinkedIn", calendar: "Calendar",
};
export const channelName = (c: string) => CHANNELS[c] ?? c;

/** A local calendar day as YYYY-MM-DD, `days` from today. */
export function isoDay(days = 0, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

/** "One per line" boxes, and back to a list. */
export const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
