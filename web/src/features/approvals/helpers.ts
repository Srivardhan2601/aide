import type { Approval, Brief, Health } from "../../api/schema";

/** Whether approving really delivers. Gmail is the only real channel until Telegram arrives (phase 5). */
export const isConnected = (a: Approval, health: Health) => a.channel === "gmail" && health.gmail;

/** The next exam within the week, as YYYY-MM-DD. */
export const nextExam = (b: Brief) => [...b.today, ...b.tomorrow, ...b.thisWeek].find((d) => d.kind === "exam")?.dueDate;
