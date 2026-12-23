// The one place the app talks to the Aide server. Every screen goes through `api`.

export type Bucket = "auto" | "ask" | "never";
export type Approval = {
  id: number; channel: string; from: string; original: string; draft: string; tone: string;
  bucket: Bucket; bucketLabel: string; reason: string; confidence: string; urgent: boolean;
  status: "pending" | "sending" | "sent" | "rejected"; sendAt: string | null; createdAt: string;
  snoozeUntil: string | null; autoSent: boolean;
  /** Approving really sends it. If false (a pasted message), you send it yourself. */
  delivers: boolean;
};
export type Deadline = {
  id: number; title: string; kind: string; kindLabel: string; dueDate: string; dueTime: string | null;
  source: string; sender: string | null; channel: string | null; done: boolean; onCalendar: boolean;
};
export type StudyItem = { minutes: number; done: boolean; subject?: string; at?: string | null; [k: string]: unknown };
export type Brief = {
  date: string; headline: string; pending: number; snoozed: number; urgent: Approval[];
  overdue: Deadline[]; today: Deadline[]; tomorrow: Deadline[]; thisWeek: Deadline[];
  study: StudyItem[]; exams: { title: string; date: string; time: string | null; days: number }[]; quizDue: number; foodOpen: number; handledYesterday: number;
  calendar: { title: string; allDay: boolean; start: string; end: string }[]; problems: { title: string; text: string; where: string }[];
  quiet: { active: boolean; until: string | null; allow: string[]; held: number };
};
export type Stats = { handledToday: number; pending: number; timeSavedMinutes: number; streakDays: number; timeSavedWeek: number[] };
export type Health = { ok: boolean; drafter: string; model: string | null; gmail: boolean; telegram: boolean; undoSeconds: number; laptop: boolean };
export type Profile = { name: string; formOfAddress: string; availability: string; needsConfirming: string[];
  exampleReplies: number; learnedReplies: number };
export type AutoSend = { enabled: boolean; dailyCap: number; sentToday: number };
export type SetupCheck = { id: string; title: string; status: "ok" | "todo" | "later"; detail: string; steps: string[] };
export type Setup = { checks: SetupCheck[]; ready: number; needed: number };
export type PhoneAccess = {
  state: "missing" | "signed_out" | "off" | "on" | "error"; host: string | null; detail: string; url: string | null;
  devices: { id: string; name: string; created: string }[]; problem?: string; problemUrl?: string | null;
};
export type TalkAnswer = { intent: string; say: string; view?: string; action?: string; end?: boolean };
export type VoiceCommand = { cmd: string; instruction?: string; when?: string; confirm: "yes" | "no" | "unknown" };
export type FoodItem = { name: string; qty: number; notes: string };
export type FoodOrder = {
  id: number; request: string; app: "swiggy" | "zomato"; appLabel: string; restaurant: string; items: FoodItem[]; budget: number | null; notes: string;
  status: "planned" | "approved" | "ordered" | "cancelled"; checks: { level: "ok" | "info" | "warn" | "block"; text: string }[]; canApprove: boolean; handoffPrompt: string | null;
};
export type FoodPrefs = { area: string; diet: string; spice: string; budgetCap: number | null; preferredApp: "swiggy" | "zomato"; favorites: string[]; avoid: string[]; notes: string };
export type Person = { name: string; messages: number; last: string | null; channels: string[]; notes: string };
export type ActivityItem = { id: number; channel: string; from: string; status: "sent" | "skipped"; text: string; original: string; at: string; transport: string | null; auto: boolean };
export type LearnedReply = { id: number; from: string; channel: string; message: string; aiDraft: string; reply: string; at: string };
export type Weekly = {
  days: { date: string; handled: number }[]; handled: number; previousWeek: number; received: number; skipped: number; edited: number; timeSavedMinutes: number;
  medianReplyMinutes: number | null; busiestDay: string | null; topPeople: { name: string; channel: string; messages: number }[]; deadlinesDone: number;
};
export type Rules = { auto: string[]; ask: string[]; never: string[]; hardRules: string[] };
export type SearchResults = {
  messages: { id: number; channel: string; from: string; text: string; reply: string; status: string; at: string }[]; deadlines: { id: number; title: string; dueDate: string; done: boolean }[];
  food: { id: number; request: string; status: string }[]; people: { name: string; notes: string }[]; study: { id: number; name: string; examDate: string }[];
};
export type Score = "right" | "partly" | "wrong";
export type StudySession = { id: number; subject: string; topic: string; kind: string; day: string; minutes: number; done: boolean; at?: string | null };
export type StudySubject = {
  id: number; name: string; examDate: string; topics: string[]; minutesPerTopic: number; quizDue: number;
  notes: { id: number; title: string; chars: number }[];
  levels: { topic: string; score: number | null; level: "new" | "weak" | "ok" | "strong"; answers: number }[];
};
export type Study = {
  settings: { dailyMinutes: number }; subjects: StudySubject[]; today: StudySession[]; warnings: string[];
  suggestions: { title: string; dueDate: string }[]; quizReady: boolean;
};
export type QuizQuestion = { id: number; topic: string; question: string };
export type QuizMark = { id: number; score: Score; feedback: string; answer: string; quote: string };
export type TelegramStatus = { app: boolean; connected: boolean; step: "starting" | "qr" | "password" | null; problem: string | null };
export type TelegramChat = { id: string; name: string; on: boolean };
export type GoogleStatus = { client: boolean; waiting: boolean; gmail: boolean; calendar: boolean; problem: string | null };
export type CalendarInfo = { connected: boolean; checked: boolean; hours: { start: string; end: string } };
export type CalendarPreview = { title: string; when: string; allDay: boolean; blocks: boolean; overlaps: string[] };
export type Capture = { kind: "deadline"; deadline: Deadline } | { kind: "food"; order: unknown } | { kind: "note" };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Fired when the server says this device isn't paired; the app then shows the pairing screen. */
export const NEEDS_PAIRING = "aide:needs-pairing";
const CANT_REACH = location.protocol === "https:"
  ? "Can't reach your laptop. Check that it's awake and that Tailscale is connected on this phone."
  : "Can't reach Aide. Is it running on this computer?";

async function call<T>(method: string, path: string, body?: unknown | Blob): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, CANT_REACH);
  }
  if (res.status === 502 || res.status === 504) { // from Tailscale, or from Aide with its own reason
    const own = await res.json().catch(() => null);
    throw new ApiError(res.status, own?.detail ?? "Your laptop is on, but Aide isn't running there.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) dispatchEvent(new Event(NEEDS_PAIRING));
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
  pair: (pin: string) => call<{ paired: true }>("POST", "/pair", { pin }),
  phone: () => call<PhoneAccess>("GET", "/phone"),
  phoneOn: () => call<PhoneAccess>("POST", "/phone/on"),
  phoneOff: () => call<PhoneAccess>("POST", "/phone/off"),
  phoneCode: () => call<{ pin: string; expires: string }>("POST", "/phone/code"),
  removePhone: (id: string) => call<void>("DELETE", `/phone/devices/${id}`),
  talk: (text: string) => call<TalkAnswer>("POST", "/voice/talk", { text: text.slice(0, 500) }),
  voiceCommand: (text: string) => call<VoiceCommand>("POST", "/voice/command", { text: text.slice(0, 500) }),
  later: (id: number, until: Date) => call<Approval>("POST", `/approvals/${id}/snooze`, { until: until.toISOString() }),
  snoozed: () => call<Approval[]>("GET", "/approvals/snoozed"),
  bringBack: (id: number) => call<Approval>("POST", `/approvals/${id}/unsnooze`),
  setQuiet: (q: { until: string | null; allow: string[] }) => call<Brief["quiet"]>("PUT", "/quiet", q),
  food: () => call<FoodOrder[]>("GET", "/food/orders"),
  foodPlan: (text: string) => call<FoodOrder>("POST", "/food/orders", { text }),
  foodEdit: (id: number, p: Partial<Pick<FoodOrder, "app" | "restaurant" | "budget" | "items">>) => call<FoodOrder>("PATCH", `/food/orders/${id}`, p),
  foodDo: (id: number, what: "approve" | "ordered" | "cancel") => call<FoodOrder>("POST", `/food/orders/${id}/${what}`),
  foodPrefs: () => call<FoodPrefs>("GET", "/food/profile"),
  foodSavePrefs: (p: FoodPrefs) => call<FoodPrefs>("PATCH", "/food/profile", p),
  people: () => call<Person[]>("GET", "/people"),
  savePerson: (name: string, notes: string) => call<unknown>("PUT", `/people/${encodeURIComponent(name)}`, { notes }),
  activity: () => call<ActivityItem[]>("GET", "/activity"),
  weekly: () => call<Weekly>("GET", "/weekly"),
  learned: () => call<LearnedReply[]>("GET", "/learned"),
  forget: (id: number) => call<void>("DELETE", `/learned/${id}`),
  rules: () => call<Rules>("GET", "/rules"),
  saveRules: (r: Pick<Rules, "auto" | "ask" | "never">) => call<Rules>("PUT", "/rules", r),
  search: (q: string) => call<SearchResults>("GET", `/search?q=${encodeURIComponent(q)}`),
  restore: (file: Blob) => call<{ safetyCopy: string }>("POST", "/backup/restore", file),
  study: () => call<Study>("GET", "/study"),
  studyAdd: (s: { name: string; examDate: string; topics: string[] }) => call<Study>("POST", "/study/subjects", s),
  studyEdit: (id: number, s: { examDate?: string; topics?: string[] }) => call<Study>("PATCH", `/study/subjects/${id}`, s),
  studyRemove: (id: number) => call<Study>("DELETE", `/study/subjects/${id}`),
  studyMinutes: (dailyMinutes: number) => call<Study>("PUT", "/study/settings", { dailyMinutes }),
  studyTick: (id: number, done: boolean) => call<Study>("PATCH", `/study/sessions/${id}`, { done }),
  studyNote: (id: number, title: string, text: string) => call<Study>("POST", `/study/subjects/${id}/notes`, { title, text }),
  studyPdf: (id: number, file: File, scan: boolean) =>
    call<Study | { scanned: true; pages: number }>("POST", `/study/subjects/${id}/notes/pdf?title=${encodeURIComponent(file.name.slice(0, 200))}&scan=${scan}`, file),
  studyRemoveNote: (id: number) => call<Study>("DELETE", `/study/notes/${id}`),
  studyFindTopics: (id: number) => call<{ topics: string[] }>("POST", `/study/subjects/${id}/find-topics`),
  quizStart: (subjectId: number, topic?: string) => call<{ questions: QuizQuestion[]; note: string | null }>("POST", "/study/quiz/start", { subjectId, topic: topic ?? null }),
  quizAnswer: (questionId: number, answer: string) => call<QuizMark>("POST", "/study/quiz/answer", { questionId, answer }),
  quizRescore: (id: number, score: Score) => call<void>("PATCH", `/study/quiz/answers/${id}`, { score }),
  quizDrop: (id: number) => call<void>("DELETE", `/study/quiz/questions/${id}`),
  telegram: () => call<TelegramStatus>("GET", "/telegram"),
  telegramApp: (apiId: string, apiHash: string) => call<TelegramStatus>("POST", "/telegram/app", { apiId, apiHash }),
  telegramConnect: () => call<TelegramStatus>("POST", "/telegram/connect"),
  telegramPassword: (password: string) => call<TelegramStatus>("POST", "/telegram/password", { password }),
  telegramDisconnect: () => call<TelegramStatus>("POST", "/telegram/disconnect"),
  telegramChats: () => call<TelegramChat[]>("GET", "/telegram/chats"),
  telegramChoose: (id: string, on: boolean) => call<{ id: string; on: boolean }>("PUT", `/telegram/chats/${id}`, { on }),
  google: () => call<GoogleStatus>("GET", "/google"),
  googleClient: (file: Blob) => call<GoogleStatus>("POST", "/google/client", file),
  googleConnect: () => call<GoogleStatus>("POST", "/google/connect"),
  googleCheck: () => call<GoogleStatus>("POST", "/google/check"),
  googleDisconnect: () => call<GoogleStatus>("POST", "/google/disconnect"),
  calendar: () => call<CalendarInfo>("GET", "/calendar"),
  setHours: (h: { start: string; end: string }) => call<CalendarInfo>("PUT", "/calendar/hours", h),
  calendarPreview: (id: number, minutes: number) => call<CalendarPreview>("GET", `/calendar/preview?deadlineId=${id}&minutes=${minutes}`),
  addToCalendar: (deadlineId: number, minutes: number) => call<Deadline>("POST", "/calendar/events", { deadlineId, minutes }),
  pushKey: () => call<{ publicKey: string }>("GET", "/push"),
  pushSubscribe: (s: { endpoint: string; keys: { p256dh: string; auth: string } }) => call<void>("POST", "/push/subscribe", s),
  pushUnsubscribe: (endpoint: string) => call<void>("POST", "/push/unsubscribe", { endpoint }),
  pushTest: () => call<{ sent: number }>("POST", "/push/test"),

  autosend: () => call<AutoSend>("GET", "/autosend"),
  setAutosend: (a: { enabled?: boolean; dailyCap?: number }) => call<AutoSend>("PUT", "/autosend", a),
};
