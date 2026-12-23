import type { Approval, TalkAnswer, VoiceCommand } from "../../app/api";
import type { Later } from "../../app/snooze";

/** Everything the conversation needs from outside, so its rules can be tested without a microphone. */
export type TalkIO = {
  ask(text: string): Promise<TalkAnswer>;
  command(text: string): Promise<VoiceCommand>;
  pending(): Promise<Approval[]>;
  approve(id: number, draft: string): Promise<unknown>;
  revise(id: number, instruction: string): Promise<Approval>;
  skip(id: number): Promise<unknown>;
  snooze(when: string | undefined): Later;
  later(id: number, until: Date): Promise<unknown>;
  say(text: string, view?: string): Promise<void>;
  sending(a: Approval): void;
  changed(): void;
  channel(id: string): string;
};

const HINT = "Say send, change it, later, next, or stop.";
const short = (t: string, n = 450) => { const s = t.replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n)}… The rest is on screen.` : s; };
const sentence = (t: string) => (/[.!?…]$/.test(short(t)) ? short(t) : `${short(t)}.`);

/** Talk to Aide. In "reply" mode it reads each waiting reply and does what you say.
    Sending always takes two steps: "send", then a clear "yes" to "Send this to …?". */
export class TalkSession {
  mode: "talk" | "reply" | "confirm" | "instruct" = "talk";
  queue: Approval[] = [];
  index = 0;
  over = false;
  private hinted = false;

  constructor(private io: TalkIO) {}

  get current(): Approval | undefined { return this.mode === "talk" ? undefined : this.queue[this.index]; }
  private set(mode: TalkSession["mode"]) { this.mode = mode; this.io.changed(); }

  async hear(text: string): Promise<void> {
    if (this.mode === "talk") return this.talk(text);
    const a = this.current;
    if (!a) { this.set("talk"); return this.talk(text); }
    if (this.mode === "instruct") return this.revise(a, text);
    const c = await this.io.command(text);
    if (this.mode === "confirm") {
      if (c.confirm === "yes") return this.send(a);
      if (c.confirm === "no") { this.set("reply"); return this.io.say("Okay, not sent. Send, change, later, or next?"); }
      return this.io.say(`Please say yes to send it to ${a.from}, or no.`);
    }
    switch (c.cmd) {
      case "send": this.set("confirm"); return this.io.say(a.delivers ? `Send this to ${a.from}?` : `Approve this for ${a.from}?`);
      case "edit":
        if (c.instruction) return this.revise(a, c.instruction);
        this.set("instruct");
        return this.io.say("What should I change? For example: make it shorter, or say I'll send it tonight.");
      case "later": {
        const l = this.io.snooze(c.when);
        await this.io.later(a.id, l.until);
        await this.io.say(`Okay, I'll bring it back: ${l.label.toLowerCase()}.`);
        return this.drop();
      }
      case "reject":
        await this.io.skip(a.id);
        await this.io.say(`Dismissed. No reply to ${a.from}.`);
        return this.drop();
      case "next": this.index += 1; return this.read();
      case "repeat": return this.read();
      case "stop": this.over = true; this.set("talk"); return this.io.say(this.left("Okay, stopping."));
      default: return this.io.say(`Sorry, I didn't catch that. ${HINT}`);
    }
  }

  async replies(): Promise<void> {
    this.queue = await this.io.pending();
    this.index = 0;
    this.hinted = false;
    if (!this.queue.length) { this.set("talk"); return this.io.say("No replies are waiting. You're all caught up."); }
    this.set("reply");
    return this.read();
  }

  private async talk(text: string) {
    const r = await this.io.ask(text);
    await this.io.say(r.say, r.view);
    if (r.end) this.over = true;
    if (r.action === "replies") await this.replies();
  }

  private left(before: string) {
    const n = this.queue.length;
    return n ? `${before} ${n} ${n === 1 ? "reply is" : "replies are"} still waiting.` : before;
  }

  private async read() {
    const a = this.queue[this.index];
    if (!a) { this.over = true; this.set("talk"); return this.io.say(this.queue.length ? this.left("That's all for now.") : "That's all your replies. You're caught up!"); }
    this.set("reply");
    const n = this.queue.length;
    const ask = this.hinted ? "Send, change, later, or next?" : HINT;
    this.hinted = true;
    await this.io.say(`${n > 1 ? `Message ${this.index + 1} of ${n}. ` : ""}${a.from}, on ${this.io.channel(a.channel)}: ${sentence(a.original)} My draft: ${sentence(a.draft)} ${ask}`);
  }

  private drop() { this.queue.splice(this.index, 1); return this.read(); }

  private async send(a: Approval) {
    this.set("reply");
    await this.io.approve(a.id, a.draft); // exactly the draft you heard
    this.io.sending(a);
    await this.io.say(a.delivers ? `Sending to ${a.from}. You can undo it on screen for a few seconds.`
      : `Approved. I can't send in ${this.io.channel(a.channel)}, so copy it from Settings, Activity.`);
    return this.drop();
  }

  private async revise(a: Approval, instruction: string) {
    this.set("reply");
    const next = await this.io.revise(a.id, instruction);
    this.queue[this.index] = next;
    this.io.changed();
    return this.io.say(next.draft === a.draft ? "I couldn't make that change. Try: make it shorter, or say, followed by what to add."
      : `New draft: ${sentence(next.draft)} Send it, change it again, or next?`);
  }
}
