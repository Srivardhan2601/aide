import type { Deadline } from "../../api/schema";

/** Unfinished first, by date; finished ones last, newest first. `today` is YYYY-MM-DD. Empty groups are left out. */
export function groupDeadlines(all: Deadline[], today: string): { name: string; items: Deadline[] }[] {
  const key = (d: Deadline) => `${d.dueDate}T${d.dueTime ?? "99"}`; // no time = by the end of the day
  const open = all.filter((d) => !d.done).sort((a, b) => key(a).localeCompare(key(b)));
  const done = all.filter((d) => d.done).sort((a, b) => key(b).localeCompare(key(a))).slice(0, 20);
  return [
    { name: "Overdue", items: open.filter((d) => d.dueDate < today) },
    { name: "Today", items: open.filter((d) => d.dueDate === today) },
    { name: "Coming up", items: open.filter((d) => d.dueDate > today) },
    { name: "Done", items: done },
  ].filter((g) => g.items.length > 0);
}
