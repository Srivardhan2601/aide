// The one place the app talks to the Aide server. Every screen goes through `api`.

export type Bucket = "auto" | "ask" | "never";
export type Approval = {
  id: number; channel: string; from: string; original: string; draft: string; tone: string;
  bucket: Bucket; bucketLabel: string; reason: string; confidence: string; urgent: boolean;
  status: "pending" | "sending" | "sent" | "rejected"; sendAt: string | null; createdAt: string;
  snoozeUntil: string | null; autoSent: boolean;
};
export type Deadline = {
  id: number; title: string; kind: string; kindLabel: string; dueDate: string; dueTime: string | null;
  source: string; sender: string | null; channel: string | null; done: boolean;
};
export type StudyItem = { minutes: number; done: boolean; subject?: string; [k: string]: unknown };
export type Brief = {
  date: string; headline: string; pending: number; snoozed: number; urgent: Approval[];
  overdue: Deadline[]; today: Deadline[]; tomorrow: Deadline[]; thisWeek: Deadline[];
  study: StudyItem[]; foodOpen: number; handledYesterday: number;
  quiet: { active: boolean; until: string | null; allow: string[] };
};
export type Stats = { handledToday: number; pending: number; timeSavedMinutes: number; streakDays: number; timeSavedWeek: number[] };
export type Health = { ok: boolean; drafter: string; model: string | null; gmail: boolean; undoSeconds: number };
export type Profile = { name: string; formOfAddress: string; availability: string; needsConfirming: string[];
  exampleReplies: number; learnedReplies: number };
export type AutoSend = { enabled: boolean; dailyCap: number; sentToday: number };
export type SetupCheck = { id: string; title: string; status: "ok" | "todo" | "later"; detail: string; steps: string[] };
export type Setup = { checks: SetupCheck[]; ready: number; needed: number };
export type Capture = { kind: "deadline"; deadline: Deadline } | { kind: "food"; order: unknown } | { kind: "note" };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach Aide. Is it running on this computer?");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const d = data?.detail;
    const msg = typeof d === "string" ? d : Array.isArray(d) ? d.map((e) => e.msg).join("; ") : `Error ${res.status}`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export const api = {
  health: () => call<Health>("GET", "/health"),
  brief: () => call<Brief>("GET", "/brief"),
  stats: () => call<Stats>("GET", "/stats"),
  setup: () => call<Setup>("GET", "/setup"),

  pending: () => call<Approval[]>("GET", "/approvals?status=pending"),
  approve: (id: number, draft?: string) => call<Approval>("POST", `/approvals/${id}/approve`, draft ? { draft } : {}),
  undo: (id: number) => call<Approval>("POST", `/approvals/${id}/undo`),
  skip: (id: number) => call<Approval>("POST", `/approvals/${id}/reject`),
  edit: (id: number, draft: string) => call<Approval>("PATCH", `/approvals/${id}`, { draft }),
  tone: (id: number, tone: "shorter" | "warmer" | "formal") => call<Approval>("POST", `/approvals/${id}/regenerate`, { tone }),
  revise: (id: number, instruction: string) => call<Approval>("POST", `/approvals/${id}/revise`, { instruction }),
  paste: (channel: string, from: string, text: string) => call<Approval>("POST", "/messages", { channel, from, text }),

  deadlines: () => call<Deadline[]>("GET", "/deadlines"),
  addDeadline: (d: { title: string; kind: string; dueDate: string; dueTime?: string | null }) =>
    call<Deadline>("POST", "/deadlines", d),
  setDone: (id: number, done: boolean) => call<Deadline>("PATCH", `/deadlines/${id}`, { done }),
  removeDeadline: (id: number) => call<void>("DELETE", `/deadlines/${id}`),
  capture: (text: string) => call<Capture>("POST", "/capture", { text }),

  profile: () => call<Profile>("GET", "/profile"),
  saveProfile: (p: { formOfAddress?: string; availability?: string }) => call<Profile>("PATCH", "/profile", p),
  autosend: () => call<AutoSend>("GET", "/autosend"),
  setAutosend: (a: { enabled?: boolean; dailyCap?: number }) => call<AutoSend>("PUT", "/autosend", a),
};
