import { useEffect, useRef, useState } from "react";
import { api, type Approval } from "../../app/api";
import { CHANNEL_LABEL } from "../../app/format";
import { laterOptions } from "../../app/snooze";
import { canListen, canSpeak, hush, listenOnce, speak } from "../../app/speech";
import { Button, Card, Switch, TextField, UndoDelivery } from "../../design/components";
import { Page, why } from "../../app/ScreenBits";
import { TalkSession } from "./session";

type Line = { who: "you" | "aide"; text: string; view?: string };
const VIEW: Record<string, string> = { food: "Food", tasks: "Tasks", study: "Study" };
const TRY = ["What's on today?", "What should I study?", "When's my next exam?", "Go through my replies"];

/** Talk to Aide by voice or typing, and go through your replies hands-free. Food is planned here, never ordered. */
export function Talk({ undoSeconds, startWithReplies }: { undoSeconds: number; startWithReplies: boolean }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [typed, setTyped] = useState("");
  const [aloud, setAloud] = useState(true);
  const [sending, setSending] = useState<{ a: Approval; key: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const live = useRef({ open: true, aloud: true, loop: false, busy: false, cancel: () => {}, exams: [] as Parameters<typeof laterOptions>[0] });
  live.current.aloud = aloud;

  const session = useRef<TalkSession>(null as never);
  session.current ??= new TalkSession({
    ask: api.talk, command: api.voiceCommand, pending: api.pending, approve: api.approve, revise: api.revise, skip: api.skip,
    later: api.later, channel: (c) => CHANNEL_LABEL[c] ?? c,
    snooze: (when) => { const o = laterOptions(live.current.exams); return o.find((x) => x.key === when) ?? o.find((x) => x.key === "tomorrow")!; },
    say: async (text, view) => {
      setLines((l) => [...l, { who: "aide", text, view }]);
      if (live.current.aloud) { setStatus("Speaking…"); await speak(text, () => live.current.open && live.current.aloud); }
    },
    sending: (a) => setSending({ a, key: Date.now() }),
    changed: () => redraw((n) => n + 1),
  });
  const s = session.current;

  async function run(work: () => Promise<void>) {
    const l = live.current;
    if (l.busy) return;
    l.busy = true;
    setBusy(true);
    setStatus("Thinking…");
    s.over = false;
    try { await work(); } catch (e) { l.loop = false; setLines((x) => [...x, { who: "aide", text: `Sorry, that didn't work. ${why(e)}` }]); }
    l.busy = false;
    if (!l.open) return;
    setBusy(false);
    setStatus("");
    if (s.over) l.loop = false;
    if (l.loop) void listen();
  }
  const hear = (text: string) => run(async () => { setLines((l) => [...l, { who: "you", text }]); await s.hear(text); });

  async function listen() {
    const l = live.current;
    if (l.busy) return;
    const turn = listenOnce((t) => setStatus(`“${t}”`));
    if (!turn) return;
    l.loop = true;
    l.cancel = turn.cancel;
    setListening(true);
    setStatus("Listening…");
    let heard = "";
    try { heard = await turn.heard; } catch (e) { setNote(why(e)); }
    if (!l.open) return;
    setListening(false);
    setStatus("");
    if (heard) void hear(heard); else l.loop = false;
  }
  function stopListening() { live.current.loop = false; live.current.cancel(); }

  const started = useRef(false);
  useEffect(() => {
    const l = live.current;
    l.open = true;
    if (!started.current) {
      started.current = true;
      const exams = api.brief().then((b) => { l.exams = b.exams; }).catch(() => {});
      if (startWithReplies) { l.loop = canListen(); void exams.then(() => run(() => s.replies())); }
    }
    return () => { l.open = false; l.loop = false; l.cancel(); hush(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [lines]);

  const a = s.current;
  const press = (text: string, label: string, primary = false) =>
    <Button key={text} size="sm" variant={primary ? "primary" : "secondary"} disabled={busy} onClick={() => { live.current.cancel(); void hear(text); }}>{label}</Button>;

  return (
    <Page eyebrow="Talk" title="On the mic" note={note} clear={() => setNote(null)} back="home">
      {a && (
        <Card seam aria-label="Reply you're on">
          <strong>{a.from}</strong> <span className="muted small">{CHANNEL_LABEL[a.channel] ?? a.channel} · {s.index + 1} of {s.queue.length}</span>
          <blockquote className="original top-gap-sm">{a.original}</blockquote>
          <p className="field-label top-gap-sm">Draft</p>
          <p className="draft">{a.draft}</p>
          <div className="row top-gap">
            {s.mode === "confirm" ? [press("yes", a.delivers ? "Yes, send" : "Yes, approve", true), press("no", "No")]
              : [press("send", a.delivers ? "Send" : "Approve", true), press("change it", "Change"), press("later", "Later"), press("next", "Next"), press("stop", "Stop")]}
          </div>
        </Card>
      )}
      <Card>
        <div className="talk-log" aria-live="polite">
          {lines.length === 0 && <p className="muted">Ask about your day, exams, study or messages. Or say "remind me to submit the lab record on Friday".</p>}
          {lines.map((l, i) => (
            <div key={i} className={`talk-line talk-${l.who}`}>
              <p>{l.text}</p>
              {l.view && VIEW[l.view] && <a href={`#/${l.view}`}>Open {VIEW[l.view]}</a>}
            </div>
          ))}
          <div ref={end} />
        </div>
        <p className="muted small talk-status" role="status">{status || (canListen() ? "Tap Speak and ask." : "Type below. Speaking needs Chrome, Edge or Safari.")}</p>
        <div className="row">
          {canListen() && <Button variant="primary" icon="mic" aria-pressed={listening} disabled={busy} onClick={() => (listening ? stopListening() : void listen())}>{listening ? "Stop" : "Speak"}</Button>}
          {busy && canSpeak() && aloud && <Button variant="ghost" onClick={hush}>Skip</Button>}
        </div>
        {!a && lines.length === 0 && <div className="row top-gap">{TRY.map((t) => <Button key={t} size="sm" disabled={busy} onClick={() => void hear(t)}>{t}</Button>)}</div>}
        <form className="quick-add top-gap" onSubmit={(e) => { e.preventDefault(); const t = typed.trim(); if (t) { setTyped(""); live.current.loop = false; void hear(t); } }}>
          <TextField label="Or type" value={typed} maxLength={500} onChange={(e) => setTyped(e.target.value)} />
          <Button type="submit" disabled={busy || !typed.trim()}>Ask</Button>
        </form>
      </Card>
      {canSpeak() && <Switch label="Answer out loud" checked={aloud} onChange={(v) => { setAloud(v); if (!v) hush(); }} />}
      <p className="muted small">Sending always needs your yes. Food is planned here, never ordered. Speech uses your browser's speech service.</p>
      <div className="toast-dock">
        {sending && (
          <UndoDelivery key={sending.key} seconds={undoSeconds} onDone={() => setSending(null)}
            onUndo={() => { const x = sending; setSending(null); api.undo(x.a.id).then(() => setNote("Undone. It's back in Approvals."), (e) => setNote(why(e))); }}>
            {sending.a.delivers ? `Sending to ${sending.a.from}…` : `Approved for ${sending.a.from}`}
          </UndoDelivery>
        )}
      </div>
    </Page>
  );
}
