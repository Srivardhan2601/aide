// Generated from the server's OpenAPI schema by `python -m aide.export_types`. Don't edit by hand.

export type Activity = {
  id: number;
  channel: string;
  from: string;
  status: "sent" | "skipped";
  text: string;
  original: string;
  at: string;
  transport: string | null;
  edited: boolean;
  learned: boolean;
  auto: boolean;
};

export type Approval = {
  id: number;
  messageId: number;
  channel: string;
  from: string;
  original: string;
  draft: string;
  tone: string;
  bucket: "auto" | "ask" | "never";
  bucketLabel: string;
  reason: string;
  confidence: "high" | "medium" | "low";
  status: "pending" | "sending" | "sent" | "rejected";
  sendAt: string | null;
  createdAt: string;
  updatedAt: string;
  snoozeUntil: string | null;
  autoSent: boolean;
  urgent: boolean;
};

export type AutoSend = {
  enabled: boolean;
  dailyCap: number;
  sentToday: number;
};

export type Brief = {
  date: string;
  headline: string;
  pending: number;
  snoozed: number;
  urgent: Approval[];
  overdue: Deadline[];
  today: Deadline[];
  tomorrow: Deadline[];
  thisWeek: Deadline[];
  study: StudySession[];
  foodOpen: number;
  handledYesterday: number;
  quiet: Quiet;
};

export type Deadline = {
  id: number;
  title: string;
  kind: "exam" | "assignment" | "meeting" | "payment" | "other";
  kindLabel: string;
  dueDate: string;
  dueTime: string | null;
  source: string;
  sender: string | null;
  channel: string | null;
  done: boolean;
};

export type Device = {
  id: string;
  name: string;
  created: string;
};

export type ExamSuggestion = {
  title: string;
  dueDate: string;
};

export type GmailSetup = {
  state: "needs_file" | "needs_signin" | "waiting" | "connected" | "problem";
  detail: string;
  lastCheck: string | null;
};

export type Health = {
  ok: boolean;
  app: string;
  pid: number;
  drafter: string;
  model: string | null;
  gmail: boolean;
  undoSeconds: number;
  laptop: boolean;
};

export type Learned = {
  id: number;
  from: string;
  channel: string;
  group: string;
  message: string;
  aiDraft: string;
  reply: string;
  at: string;
};

export type PairingCode = {
  pin: string;
  expires: string;
};

export type PhoneAccess = {
  state: "missing" | "signed_out" | "off" | "on" | "error";
  host: string | null;
  detail: string;
  url: string | null;
  devices: Device[];
  problem?: string;
  problemUrl?: string | null;
};

export type Profile = {
  name: string;
  formOfAddress: string;
  availability: string;
  needsConfirming: string[];
  exampleReplies: number;
  learnedReplies: number;
};

export type Quiet = {
  active: boolean;
  until: string | null;
  started: string | null;
  allow: string[];
  held: number;
};

export type Rules = {
  auto: string[];
  ask: string[];
  never: string[];
  hardRules: string[];
};

export type Setup = {
  claude: SetupStep;
  about: SetupStep;
  gmail: GmailSetup;
  data: SetupStep;
};

export type SetupStep = {
  state: "done" | "todo" | "problem";
  detail: string;
};

export type Stats = {
  handledToday: number;
  pending: number;
  timeSavedMinutes: number;
  streakDays: number;
  timeSavedWeek: number[];
};

export type Study = {
  settings: StudySettings;
  subjects: Subject[];
  sessions: StudySession[];
  today: StudySession[];
  warnings: string[];
  suggestions: ExamSuggestion[];
};

export type StudySession = {
  id: number;
  subjectId: number;
  subject: string;
  topic: string;
  kind: string;
  day: string;
  minutes: number;
  done: boolean;
};

export type StudySettings = {
  dailyMinutes: number;
};

export type Subject = {
  id: number;
  name: string;
  examDate: string;
  topics: string[];
  minutesPerTopic: number;
};
