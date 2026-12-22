// Every call the app makes to the Aide server. Types come from the server itself (schema.ts).
import type { Activity, Approval, Brief, Deadline, Health, Profile, Stats } from "./schema";

export class ApiError extends Error {
  /** `status` is 0 when the server couldn't be reached at all. */
  constructor(readonly status: number, message: string) {
    super(message);
  }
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
    throw new ApiError(0, "Can't reach Aide. Is it running on your laptop?");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // FastAPI sends a sentence for our own errors, and a list for badly formed input.
    throw new ApiError(res.status, typeof data?.detail === "string" ? data.detail : `Something went wrong (${res.status}).`);
  }
  return data as T;
}

export type Tone = "shorter" | "warmer" | "formal";

export const api = {
  pending: () => call<Approval[]>("GET", "/approvals?status=pending"),
  sending: () => call<Approval[]>("GET", "/approvals?status=sending"),
  snoozed: () => call<Approval[]>("GET", "/approvals/snoozed"),
  approval: (id: number) => call<Approval>("GET", `/approvals/${id}`),
  edit: (id: number, draft: string) => call<Approval>("PATCH", `/approvals/${id}`, { draft }),
  approve: (id: number, draft: string) => call<Approval>("POST", `/approvals/${id}/approve`, { draft }),
  undo: (id: number) => call<Approval>("POST", `/approvals/${id}/undo`),
  reject: (id: number) => call<Approval>("POST", `/approvals/${id}/reject`),
  tone: (id: number, tone: Tone) => call<Approval>("POST", `/approvals/${id}/regenerate`, { tone }),
  revise: (id: number, instruction: string) => call<Approval>("POST", `/approvals/${id}/revise`, { instruction }),
  snooze: (id: number, until: Date) => call<Approval>("POST", `/approvals/${id}/snooze`, { until: until.toISOString() }),
  unsnooze: (id: number) => call<Approval>("POST", `/approvals/${id}/unsnooze`),
  activity: () => call<Activity[]>("GET", "/activity?limit=30"),
  brief: () => call<Brief>("GET", "/brief"),
  stats: () => call<Stats>("GET", "/stats"),
  profile: () => call<Profile>("GET", "/profile"),
  health: () => call<Health>("GET", "/health"),
  tickDeadline: (id: number, done: boolean) => call<Deadline>("PATCH", `/deadlines/${id}`, { done }),
  tickStudy: (id: number, done: boolean) => call<unknown>("PATCH", `/study/sessions/${id}`, { done }),
};
