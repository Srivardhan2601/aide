import type { Brief } from "./api";

export type Later = { key: "hour" | "evening" | "tomorrow" | "exam" | "days"; label: string; until: Date };

/** The "remind me later" choices that make sense right now. */
export function laterOptions(exams: Brief["exams"], now = new Date()): Later[] {
  const day = (add: number, h: number, from = now) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + add, h);
  const out: Later[] = [{ key: "hour", label: "In 1 hour", until: new Date(now.getTime() + 3_600_000) }];
  if (now.getHours() < 18) out.push({ key: "evening", label: "This evening", until: day(0, 19) });
  out.push({ key: "tomorrow", label: "Tomorrow morning", until: day(1, 8) });
  const e = exams[0];
  if (e) out.push({ key: "exam", label: `After ${e.title}`, until: day(1, 8, new Date(e.date + "T00:00")) });
  out.push({ key: "days", label: "In 3 days", until: day(3, 8) });
  return out;
}
