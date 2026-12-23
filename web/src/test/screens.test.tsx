import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Approval } from "../app/api";
import { dueLabel } from "../app/format";
import { Approvals } from "../features/approvals/Approvals";
import { Google } from "../features/google/Google";
import { Pair } from "../features/phone/Pair";
import { Phone } from "../features/phone/Phone";
import { Quiz } from "../features/study/Quiz";
import { Telegram } from "../features/telegram/Telegram";
import { Setup } from "../features/setup/Setup";
import { Tasks } from "../features/tasks/Tasks";

const approval = (id: number, over: Partial<Approval> = {}): Approval => ({
  id, channel: "whatsapp", from: `Friend ${id}`, original: "Are you coming tomorrow?", draft: "Yes, see you there!",
  tone: "default", bucket: "ask", bucketLabel: "Ask first", reason: "", confidence: "high", urgent: false,
  status: "pending", sendAt: null, createdAt: "2026-12-22T10:00:00Z", snoozeUntil: null, autoSent: false, delivers: true, ...over,
});

type Call = { method: string; path: string; body: unknown };
let calls: Call[];
let routes: Record<string, (body: unknown) => unknown>;

beforeEach(() => {
  calls = [];
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = url.replace(/^\/api/, "");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const handler = routes[`${method} ${path}`];
    if (!handler) return new Response(JSON.stringify({ detail: "Not found" }), { status: 404 });
    const out = handler(body);
    return out === undefined ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Approvals", () => {
  it("Approve sends only after the click, then offers Undo", async () => {
    routes = {
      "GET /approvals?status=pending": () => [approval(1)],
      "POST /approvals/1/approve": () => approval(1, { status: "sending" }),
    };
    render(<Approvals undoSeconds={5} />);
    await screen.findByText("Friend 1");
    expect(calls.some((c) => c.path.includes("approve"))).toBe(false); // nothing goes on its own
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await screen.findByText("Sending to Friend 1…");
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(calls.find((c) => c.path === "/approvals/1/approve")?.body).toEqual({}); // unedited: server's draft
  });

  it("sends your edited text with the approval", async () => {
    routes = {
      "GET /approvals?status=pending": () => [approval(1)],
      "POST /approvals/1/approve": () => approval(1, { status: "sending" }),
    };
    render(<Approvals undoSeconds={5} />);
    fireEvent.change(await screen.findByLabelText("Your reply"), { target: { value: "Can't make it, sorry!" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await screen.findByText("Sending to Friend 1…");
    expect(calls.find((c) => c.path === "/approvals/1/approve")?.body).toEqual({ draft: "Can't make it, sorry!" });
  });

  it("Undo brings the reply back and nothing is sent", async () => {
    routes = {
      "GET /approvals?status=pending": () => [approval(1)],
      "POST /approvals/1/approve": () => approval(1, { status: "sending" }),
      "POST /approvals/1/undo": () => approval(1),
    };
    render(<Approvals undoSeconds={5} />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await screen.findByText("Undone. Nothing was sent.");
    expect(screen.getByText("Friend 1")).toBeTruthy();
  });

  it("clearing the last reply knocks the bails off", async () => {
    routes = {
      "GET /approvals?status=pending": () => [approval(1)],
      "POST /approvals/1/reject": () => approval(1, { status: "rejected" }),
    };
    const { container } = render(<Approvals undoSeconds={5} />);
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
    await screen.findByText("Bowled! Queue cleared.");
    expect(container.querySelector(".stumps-fly")).not.toBeNull();
  });

  it("a redraft goes to the third umpire, then shows the new draft", async () => {
    let release!: () => void;
    routes = {
      "GET /approvals?status=pending": () => [approval(1)],
      "POST /approvals/1/regenerate": () => approval(1, { draft: "Yes!" }),
    };
    const slow = new Promise<void>((r) => { release = r; });
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("regenerate")) await slow;
      return (real as typeof fetch)(url, init);
    }));
    render(<Approvals undoSeconds={5} />);
    fireEvent.click(await screen.findByRole("button", { name: "Shorter" }));
    await screen.findByText("Third umpire reviewing…");
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => release());
    await waitFor(() => expect((screen.getByLabelText("Your reply") as HTMLTextAreaElement).value).toBe("Yes!"));
    expect(screen.queryByText("Third umpire reviewing…")).toBeNull();
  });

  it("shows the server's reason when an action fails", async () => {
    routes = { "GET /approvals?status=pending": () => [approval(1)] };
    render(<Approvals undoSeconds={5} />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await screen.findByText("Not found");
  });
});

describe("Tasks", () => {
  it("quick add puts a dated task in the list", async () => {
    routes = {
      "GET /deadlines": () => [],
      "POST /capture": () => ({ kind: "deadline", deadline: { id: 3, title: "DBMS exam", kind: "exam", kindLabel: "Exam",
        dueDate: "2026-12-25", dueTime: null, source: "manual", sender: null, channel: null, done: false, onCalendar: false } }),
      "GET /calendar": () => ({ connected: false }),
    };
    render(<Tasks />);
    fireEvent.change(await screen.findByLabelText("Quick add"), { target: { value: "DBMS exam on friday" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Add" })[0]!);
    await screen.findByText("DBMS exam");
  });
});

describe("Things Aide can't send itself", () => {
  it("copies the reply and never claims it was sent", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, userAgent: "test", clipboard: { writeText } });
    routes = {
      "GET /approvals?status=pending": () => [approval(1, { delivers: false })],
      "POST /approvals/1/approve": () => approval(1, { status: "sending" }),
    };
    render(<Approvals undoSeconds={5} />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve and copy" }));
    await screen.findByText("Copied. Paste it to Friend 1 in WhatsApp.");
    expect(writeText).toHaveBeenCalledWith("Yes, see you there!");
    expect(screen.queryByText(/Sending to/)).toBeNull();
  });
});

describe("Google", () => {
  const status = (over = {}) => ({ client: false, waiting: false, gmail: false, calendar: false, problem: null, ...over });

  it("takes the file, then offers Connect", async () => {
    routes = { "GET /google": () => status() };
    const real = globalThis.fetch;
    let sent: unknown;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (!url.endsWith("/google/client")) return (real as typeof fetch)(url, init);
      sent = init?.body;
      return new Response(JSON.stringify(status({ client: true })));
    }));
    render(<Google back={() => {}} />);
    const input = await screen.findByLabelText("File from Google Cloud");
    expect(screen.queryByRole("button", { name: "Connect Google" })).toBeNull();
    const file = new File(["{}"], "client.json");
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByRole("button", { name: "Connect Google" });
    expect(sent).toBe(file);
  });

  it("shows what went wrong", async () => {
    routes = { "GET /google": () => status({ client: true, problem: "You cancelled on Google's page." }) };
    render(<Google back={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toContain("cancelled");
  });
});

describe("Quiz", () => {
  const subject = { id: 1, name: "OS" };
  const mark = { id: 9, score: "wrong", feedback: "You mixed up pages and frames.", answer: "The page isn't in memory.", quote: "A page fault happens when" };
  const go = (over = {}) => {
    routes = {
      "POST /study/quiz/start": () => ({ questions: [{ id: 5, topic: "Paging", question: "What is a page fault?" }], note: null }),
      "POST /study/quiz/answer": () => mark,
      "PATCH /study/quiz/answers/9": () => undefined,
      ...over,
    };
    return render(<StrictMode><Quiz subject={subject} onDone={() => {}} /></StrictMode>);
  };

  it("asks for one quiz only, even when React runs effects twice", async () => {
    go();
    await screen.findByText("What is a page fault?");
    expect(calls.filter((c) => c.path.endsWith("/start"))).toHaveLength(1);
  });

  it("shows the answer only after you try, and lets you overrule the mark", async () => {
    go();
    fireEvent.change(await screen.findByLabelText("Your answer"), { target: { value: "missing frame" } });
    expect(screen.queryByText("The page isn't in memory.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    await screen.findByText("The page isn't in memory.");
    fireEvent.click(screen.getByRole("radio", { name: "Right" }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { score: "right" } }));
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    await screen.findByText("1 right out of 1");
  });

  it("keeps your answer when marking fails", async () => {
    go({ "POST /study/quiz/answer": undefined });
    const box = await screen.findByLabelText("Your answer") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "my long answer" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    await screen.findByRole("alert");
    expect((screen.getByLabelText("Your answer") as HTMLTextAreaElement).value).toBe("my long answer");
  });

  it("speaking adds to what you typed", async () => {
    let rec!: { onresult: (e: unknown) => void; onend: () => void };
    vi.stubGlobal("SpeechRecognition", class { constructor() { rec = this as never; } start() {} stop() { rec.onend(); } abort() {} });
    go();
    const box = await screen.findByLabelText("Your answer") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "It is" } });
    fireEvent.click(screen.getByRole("button", { name: "Speak" }));
    act(() => rec.onresult({ results: [[{ transcript: "a missing" }]] }));
    act(() => rec.onresult({ results: [[{ transcript: "a missing page" }]] }));
    expect(box.value).toBe("It is a missing page");
  });
});

describe("Telegram", () => {
  const status = (over = {}) => ({ app: true, connected: false, step: null, problem: null, ...over });

  it("asks for the two-step password and clears it from the screen", async () => {
    routes = {
      "GET /telegram": () => status({ step: "password" }),
      "POST /telegram/password": () => status({ step: "password", problem: "That password wasn't right. Try again." }),
    };
    render(<Telegram back={() => {}} />);
    const box = await screen.findByLabelText("Your Telegram two-step password") as HTMLInputElement;
    expect(box.type).toBe("password");
    fireEvent.change(box, { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("alert");
    expect(box.value).toBe("");
  });

  it("no chat is on until you switch it on", async () => {
    routes = {
      "GET /telegram": () => status({ connected: true }),
      "GET /telegram/chats": () => [{ id: "1", name: "Riya", on: false }, { id: "2", name: "Mom", on: false }],
      "PUT /telegram/chats/1": () => ({ id: "1", on: true }),
    };
    render(<Telegram back={() => {}} />);
    const riya = await screen.findByRole("switch", { name: "Riya" });
    screen.getByText(/^0 on/);
    fireEvent.click(riya);
    await screen.findByText(/^1 on/);
    expect(screen.getByRole("switch", { name: "Mom" }).getAttribute("aria-checked")).toBe("false");
  });
});

describe("Add to calendar", () => {
  const task = { id: 7, title: "OS exam", kind: "exam", kindLabel: "Exam", dueDate: "2026-12-25", dueTime: "10:00", source: "manual",
    sender: null, channel: null, done: false, onCalendar: false };

  it("shows exactly what will be added, and adds only on Add", async () => {
    routes = {
      "GET /deadlines": () => [task],
      "GET /calendar": () => ({ connected: true }),
      "GET /calendar/preview?deadlineId=7&minutes=180": () => ({ title: "OS exam", when: "Fri 25 Dec, 10 AM to 1 PM", allDay: false, blocks: true, overlaps: ["Christmas"] }),
      "POST /calendar/events": () => ({ ...task, onCalendar: true }),
    };
    render(<Tasks />);
    fireEvent.click(await screen.findByRole("button", { name: "Add OS exam to Google Calendar" }));
    await screen.findByText(/Fri 25 Dec, 10 AM to 1 PM/);
    screen.getByText(/Christmas/);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.click(screen.getAllByRole("button", { name: "Add" }).at(-1)!);
    await screen.findByText("On your calendar: OS exam");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ deadlineId: 7, minutes: 180 });
    expect(screen.queryByRole("button", { name: "Add OS exam to Google Calendar" })).toBeNull();
  });
});

describe("Setup", () => {
  it("lists each check with its next steps", async () => {
    routes = { "GET /setup": () => ({ ready: 1, needed: 2, checks: [
      { id: "claude", title: "Claude key", status: "ok", detail: "Drafting with Claude.", steps: [] },
      { id: "gmail", title: "Gmail", status: "todo", detail: "Off.", steps: ["Sign in to Gmail."] },
      { id: "phone", title: "Phone, anywhere", status: "later", detail: "Phase 3.", steps: [] },
    ] }) };
    render(<Setup back={() => {}} />);
    await screen.findByText("1 of 2 ready");
    expect(screen.getByText("Sign in to Gmail.")).toBeTruthy();
    expect(screen.getByText("Coming")).toBeTruthy();
  });
});

const access = (over = {}) => ({ state: "off", host: "laptop.tail1.ts.net", detail: "Tailscale is ready.", url: null, devices: [], ...over });

describe("Phone", () => {
  it("shows Tailscale's page to approve when turning on needs it", async () => {
    routes = {
      "GET /phone": () => access(),
      "POST /phone/on": () => access({ problem: "Tailscale needs your OK once.", problemUrl: "https://login.tailscale.com/f/serve?node=1" }),
    };
    render(<Phone back={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on phone access" }));
    const link = await screen.findByRole("link", { name: "Open the Tailscale page" });
    expect(link.getAttribute("href")).toBe("https://login.tailscale.com/f/serve?node=1");
    expect(screen.queryByText("Pair a phone")).toBeNull();
  });

  it("shows a pairing code, and removes a phone", async () => {
    let devices = [{ id: "a1", name: "iPhone", created: "2026-12-22T10:00:00Z" }];
    routes = {
      "GET /phone": () => access({ state: "on", url: "https://laptop.tail1.ts.net", devices }),
      "POST /phone/code": () => ({ pin: "012345", expires: "2999-01-01T00:00:00Z" }),
      "DELETE /phone/devices/a1": () => { devices = []; return undefined; },
    };
    render(<Phone back={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Pair a phone" }));
    await screen.findByText("012 345");
    fireEvent.click(screen.getByRole("button", { name: "Remove iPhone" }));
    await screen.findByText("iPhone can't use Aide any more.");
    expect(screen.queryByText("Paired phones")).toBeNull();
  });
});

describe("Pair", () => {
  it("keeps you on the screen after a wrong code, and lets you in after the right one", async () => {
    routes = {}; // no route: the server says no
    const onPaired = vi.fn();
    render(<Pair onPaired={onPaired} />);
    const type = (v: string) => fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: v } });
    type("111111");
    fireEvent.click(screen.getByRole("button", { name: "Pair this device" }));
    await screen.findByRole("alert");
    expect(onPaired).not.toHaveBeenCalled();
    routes = { "POST /pair": () => ({ paired: true }) };
    type("22 22-22");
    fireEvent.click(screen.getByRole("button", { name: "Pair this device" }));
    await waitFor(() => expect(onPaired).toHaveBeenCalled());
    expect(calls.at(-1)?.body).toEqual({ pin: "222222" });
  });
});

describe("dueLabel", () => {
  const now = new Date(2026, 11, 22, 9);
  it("names today, tomorrow and overdue", () => {
    expect(dueLabel({ dueDate: "2026-12-22", dueTime: "17:00" }, now)).toBe("Today 17:00");
    expect(dueLabel({ dueDate: "2026-12-23", dueTime: null }, now)).toBe("Tomorrow");
    expect(dueLabel({ dueDate: "2026-12-20", dueTime: null }, now)).toMatch(/^Overdue/);
  });
});
