import { describe, expect, it, vi } from "vitest";
import type { Approval, VoiceCommand } from "../app/api";
import { laterOptions } from "../app/snooze";
import { TalkSession } from "../features/talk/session";

const reply = (id: number, over: Partial<Approval> = {}) => ({ id, from: `Friend ${id}`, channel: "telegram", original: "free today?", draft: "Yes!", delivers: true, ...over }) as Approval;

function setup(queue: Approval[], heard: Record<string, Partial<VoiceCommand>>) {
  const said: string[] = [];
  const io = {
    ask: vi.fn(async () => ({ intent: "replies", say: "Okay.", action: "replies" })),
    command: async (t: string) => ({ cmd: "unknown", confirm: "unknown", ...heard[t] }) as VoiceCommand,
    pending: async () => [...queue],
    approve: vi.fn(async () => ({})), revise: vi.fn(async (id: number) => reply(id, { draft: "Yes, at 5." })), skip: vi.fn(async () => ({})), later: vi.fn(async () => ({})),
    snooze: () => laterOptions([])[0]!, say: async (t: string) => { said.push(t); }, sending: vi.fn(), changed: () => {}, channel: () => "Telegram",
  };
  return { io, said, s: new TalkSession(io) };
}
const H = { send: { cmd: "send" }, yes: { confirm: "yes" }, no: { confirm: "no" }, "make it better": { cmd: "edit", instruction: "make it better" }, change: { cmd: "edit", instruction: "" }, stop: { cmd: "stop" }, next: { cmd: "next" } } as const;

describe("hands-free replies", () => {
  it("sends only after send, then a clear yes", async () => {
    const { io, said, s } = setup([reply(1)], H);
    await s.hear("go through my replies");
    await s.hear("send");
    expect(said.at(-1)).toBe("Send this to Friend 1?");
    for (const t of ["send", "hmm maybe", "mumble"]) await s.hear(t);
    expect(io.approve).not.toHaveBeenCalled();
    await s.hear("yes");
    expect(io.approve).toHaveBeenCalledWith(1, "Yes!"); // exactly what was read out
    expect(io.approve).toHaveBeenCalledTimes(1);
  });

  it("a yes without a question does nothing, and no means no", async () => {
    const { io, s } = setup([reply(1)], H);
    await s.replies();
    await s.hear("yes");
    await s.hear("send");
    await s.hear("no");
    await s.hear("yes");
    expect(io.approve).not.toHaveBeenCalled();
  });

  it("asks again after a change, and sends the new draft", async () => {
    const { io, said, s } = setup([reply(1)], H);
    await s.replies();
    await s.hear("send");
    await s.hear("no");
    await s.hear("change");
    await s.hear("say at five"); // taken as the change itself
    expect(io.revise).toHaveBeenCalledWith(1, "say at five");
    expect(said.at(-1)).toContain("New draft: Yes, at 5.");
    await s.hear("send");
    await s.hear("yes");
    expect(io.approve).toHaveBeenCalledWith(1, "Yes, at 5.");
  });

  it("a failed send keeps the reply where it was", async () => {
    const { io, s } = setup([reply(1), reply(2)], H);
    io.approve.mockRejectedValueOnce(new Error("offline"));
    await s.replies();
    await s.hear("send");
    await expect(s.hear("yes")).rejects.toThrow("offline");
    expect(s.current?.id).toBe(1);
    expect(io.sending).not.toHaveBeenCalled();
  });

  it("never claims to send in an app it can't", async () => {
    const { said, s } = setup([reply(1, { delivers: false })], H);
    await s.replies();
    await s.hear("send");
    await s.hear("yes");
    expect(said.join(" ")).toContain("I can't send in Telegram");
    expect(said.join(" ")).not.toContain("Sending to");
  });

  it("stop leaves the rest waiting", async () => {
    const { said, s } = setup([reply(1), reply(2)], H);
    await s.replies();
    await s.hear("next");
    await s.hear("stop");
    expect(said.at(-1)).toBe("Okay, stopping. 2 replies are still waiting.");
    expect(s.over).toBe(true);
  });
});

describe("remind me later", () => {
  it("offers times that are always ahead", () => {
    for (const h of [6, 12, 17, 18, 23]) {
      const now = new Date(2026, 11, 23, h, 40);
      const o = laterOptions([{ title: "OS exam", date: "2026-12-28", time: null, days: 5 }], now);
      expect(o.every((x) => x.until > now)).toBe(true);
      expect(o.some((x) => x.key === "evening")).toBe(h < 18);
      expect(o.find((x) => x.key === "exam")!.until.getDate()).toBe(29);
    }
  });
});
