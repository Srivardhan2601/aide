import { describe, expect, it } from "vitest";
import type { Deadline } from "../api/schema";
import { isoDay, lines } from "../app/format";
import { groupDeadlines } from "../features/tasks/groups";

const d = (title: string, dueDate: string, more: Partial<Deadline> = {}): Deadline => ({
  id: 0, title, dueDate, dueTime: null, kind: "other", kindLabel: "Task", source: "manual", sender: null, channel: null, done: false, ...more,
});

describe("groupDeadlines", () => {
  it("sorts by when things are due and keeps finished ones last", () => {
    const groups = groupDeadlines([
      d("later", "2026-12-30"), d("done", "2026-12-20", { done: true }), d("late", "2026-12-21"),
      d("any time", "2026-12-22"), d("morning", "2026-12-22", { dueTime: "09:00" }),
    ], "2026-12-22");
    expect(groups.map((g) => [g.name, g.items.map((i) => i.title)])).toEqual([
      ["Overdue", ["late"]], ["Today", ["morning", "any time"]], ["Coming up", ["later"]], ["Done", ["done"]],
    ]);
  });
  it("leaves out empty groups", () => expect(groupDeadlines([], "2026-12-22")).toEqual([]));
});

it("isoDay crosses months and stays on the local day", () => {
  expect(isoDay(1, new Date(2026, 11, 31, 23, 59))).toBe("2027-01-01");
});
it("lines drops blanks", () => expect(lines(" a \n\n b\n")).toEqual(["a", "b"]));
