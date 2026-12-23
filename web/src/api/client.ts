// Every call the app makes to the Aide server. Types come from the server itself (schema.ts).
import type {
  Activity, Approval, AutoSend, Brief, Deadline, Health, Learned, PairingCode, PhoneAccess, Profile, Quiet, Rules, Setup, SetupStep, Stats, Study,
} from "./schema";

export class ApiError extends Error {
  /** `status` is 0 when the server couldn't be reached at all, 401 when this phone isn't paired. */
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const CANT_REACH = location.protocol === "https:" // a phone, through Tailscale
  ? "Can't reach your laptop. Check that it's awake and that Tailscale is connected on this phone."
  : "Can't reach Aide. Is it running on your laptop?";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, CANT_REACH);
  }
  const data = res.status === 204 ? undefined : await res.json().catch(() => null);
  if (!res.ok) {
    // Tailscale answers 502 by itself when the laptop is on but Aide isn't.
    if (res.status === 502 && !data?.detail) throw new ApiError(502, "Your laptop is on, but Aide isn't running there.");
    // FastAPI sends a sentence for our own errors, and a list for badly formed input.
    throw new ApiError(res.status, typeof data?.detail === "string" ? data.detail : `Something went wrong (${res.status}).`);
  }
  return data as T;
}

export type NewDeadline = Pick<Deadline, "title" | "kind" | "dueDate" | "dueTime">;
export type NewSubject = { name: string; examDate: string; topics: string[]; minutesPerTopic: number };

export type Capture = { kind: "deadline"; deadline: Deadline } | { kind: "food" } | { kind: "note" };
export type PushSubscriptionInfo = { endpoint: string; keys: { p256dh: string; auth: string } };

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
  paste: (channel: string, from: string, text: string) => call<Approval>("POST", "/messages", { channel, from, text }),
  capture: (text: string) => call<Capture>("POST", "/capture", { text }),
  activity: () => call<Activity[]>("GET", "/activity?limit=30"),
  brief: () => call<Brief>("GET", "/brief"),
  stats: () => call<Stats>("GET", "/stats"),
  profile: () => call<Profile>("GET", "/profile"),
  health: () => call<Health>("GET", "/health"),
  tickDeadline: (id: number, done: boolean) => call<Deadline>("PATCH", `/deadlines/${id}`, { done }),
  deadlines: () => call<Deadline[]>("GET", "/deadlines?include_done=true"),
  addDeadline: (d: NewDeadline) => call<Deadline>("POST", "/deadlines", d),
  editDeadline: (id: number, d: NewDeadline) => call<Deadline>("PATCH", `/deadlines/${id}`, d),
  deleteDeadline: (id: number) => call<void>("DELETE", `/deadlines/${id}`),
  study: () => call<Study>("GET", "/study"),
  addSubject: (s: NewSubject) => call<Study>("POST", "/study/subjects", s),
  editSubject: (id: number, s: NewSubject) => call<Study>("PATCH", `/study/subjects/${id}`, s),
  deleteSubject: (id: number) => call<Study>("DELETE", `/study/subjects/${id}`),
  studyTime: (dailyMinutes: number) => call<Study>("PUT", "/study/settings", { dailyMinutes }),
  replan: () => call<Study>("POST", "/study/replan"),
  tickStudy: (id: number, done: boolean) => call<Study>("PATCH", `/study/sessions/${id}`, { done }),
  editProfile: (p: { formOfAddress: string; availability: string }) => call<Profile>("PATCH", "/profile", p),
  quiet: (q: { until?: string | null; allow?: string[] }) => call<Quiet>("PUT", "/quiet", q),
  rules: () => call<Rules>("GET", "/rules"),
  editRules: (r: Omit<Rules, "hardRules">) => call<Rules>("PUT", "/rules", r),
  autoSend: () => call<AutoSend>("GET", "/autosend"),
  editAutoSend: (a: { enabled?: boolean; dailyCap?: number }) => call<AutoSend>("PUT", "/autosend", a),
  learned: () => call<Learned[]>("GET", "/learned"),
  forget: (id: number) => call<void>("DELETE", `/learned/${id}`),
  restore: (backup: unknown) => call<{ safetyCopy: string }>("POST", "/backup/restore", backup),
  setup: () => call<Setup>("GET", "/setup"),
  checkClaude: () => call<SetupStep>("POST", "/setup/claude/check"),
  gmailFile: (file: unknown) => call<Setup>("PUT", "/setup/gmail/file", { file }),
  gmailSignIn: () => call<Setup>("POST", "/setup/gmail/signin"),
  gmailDisconnect: () => call<Setup>("POST", "/setup/gmail/disconnect"),
  pair: (pin: string) => call<{ paired: true }>("POST", "/pair", { pin }),
  phone: () => call<PhoneAccess>("GET", "/phone"),
  phoneOn: () => call<PhoneAccess>("POST", "/phone/on"),
  phoneOff: () => call<PhoneAccess>("POST", "/phone/off"),
  phoneCode: () => call<PairingCode>("POST", "/phone/code"),
  removePhone: (id: string) => call<void>("DELETE", `/phone/devices/${id}`),
  pushKey: () => call<{ publicKey: string }>("GET", "/push"),
  pushSubscribe: (s: PushSubscriptionInfo) => call<void>("POST", "/push/subscribe", s),
  pushUnsubscribe: (endpoint: string) => call<void>("POST", "/push/unsubscribe", { endpoint }),
  pushTest: () => call<{ sent: number }>("POST", "/push/test"),
};
