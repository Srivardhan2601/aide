import { useEffect, useRef, useState } from "react";
import { api, type Approval, type Brief } from "../../app/api";
import { CHANNEL_LABEL } from "../../app/format";
import { SpeakField } from "../../app/ScreenBits";
import { laterOptions, type Later } from "../../app/snooze";
import { useLoad } from "../../app/useLoad";
import {
  Avatar, Badge, BallSpinner, Button, Card, EmptyState, Icon, IconButton, ListRow, Select, Sheet, SixHit, Stumps, TextArea,
  TextField, ThirdUmpire, Toast, UndoDelivery,
} from "../../design/components";
import { LoadError } from "../home/Home";

type Leaving = { id: number; kind: "six" | "skip" };
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
type Sending = { id: number; text: string; key: number };
const TONES = [["shorter", "Shorter"], ["warmer", "Warmer"], ["formal", "Formal"]] as const;
const LEAVE_MS = { six: 700, skip: 420 };
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The approval queue. Approve hits a six and starts the undo delivery; Skip leaves the ball alone;
    redrafts go to the third umpire; clearing the queue knocks the bails off. Nothing sends without Approve. */
export function Approvals({ undoSeconds }: { undoSeconds: number }) {
  const q = useLoad(api.pending, true);
  const snoozed = useLoad(api.snoozed, true);
  const [later, setLater] = useState<Approval | null>(null);
  const [exams, setExams] = useState<Brief["exams"]>([]);
  useEffect(() => { api.brief().then((b) => setExams(b.exams)).catch(() => {}); }, []);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [sending, setSending] = useState<Sending | null>(null);
  const [reviewing, setReviewing] = useState<number | null>(null);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [note, setNote] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const list = q.data ?? [];
  const replace = (a: Approval) => q.setData((l) => (l ?? []).map((x) => (x.id === a.id ? a : x)));
  const fail = (e: unknown) => setNote(e instanceof Error ? e.message : String(e));

  function leave(id: number, kind: Leaving["kind"], after?: () => void) {
    setLeaving({ id, kind });
    const t = window.setTimeout(() => {
      q.setData((l) => {
        const next = (l ?? []).filter((x) => x.id !== id);
        if (next.length === 0) setCleared(true);
        return next;
      });
      setLeaving(null);
      after?.();
    }, reducedMotion() ? 0 : LEAVE_MS[kind]);
    timers.current.push(t);
  }

  async function approve(a: Approval) {
    const draft = edits[a.id];
    // Aide can't send in this app: copy the reply (now, while the tap still allows it) for you to paste.
    const copied = !a.delivers && await Promise.resolve(navigator.clipboard?.writeText((draft ?? a.draft).trim()))
      .then(() => !!navigator.clipboard, () => false);
    try {
      await api.approve(a.id, draft !== undefined && draft.trim() !== a.draft ? draft.trim() : undefined);
    } catch (e) { fail(e); void q.reload(); return; }
    setCleared(false);
    setNote(null);
    leave(a.id, "six");
    const app = CHANNEL_LABEL[a.channel] ?? a.channel;
    setSending({ id: a.id, key: Date.now(), text: a.delivers ? `Sending to ${a.from}…`
      : copied ? `Copied. Paste it to ${a.from} in ${app}.` : `Approved. Send it to ${a.from} in ${app} yourself.` });
  }

  async function undo(s: Sending) {
    setSending(null);
    try {
      const back = await api.undo(s.id);
      setCleared(false);
      q.setData((l) => [back, ...(l ?? []).filter((x) => x.id !== back.id)]);
      setNote("Undone. Nothing was sent.");
    } catch (e) { fail(e); }
  }

  async function skip(a: Approval) {
    try { await api.skip(a.id); } catch (e) { fail(e); void q.reload(); return; }
    setNote(`Left alone: no reply to ${a.from}.`);
    leave(a.id, "skip");
  }

  async function putOff(a: Approval, l: Later) {
    setLater(null);
    try { await api.later(a.id, l.until); } catch (e) { fail(e); void q.reload(); return; }
    setNote(`Back ${when(l.until.toISOString())}.`);
    leave(a.id, "skip");
    void snoozed.reload();
  }
  async function bringBack(a: Approval) {
    try { const b = await api.bringBack(a.id); q.setData((l) => [b, ...(l ?? [])]); snoozed.setData((l) => (l ?? []).filter((x) => x.id !== a.id)); } catch (e) { fail(e); }
  }

  async function redo(a: Approval, run: () => Promise<Approval>) {
    setReviewing(a.id);
    try {
      const next = await run();
      setEdits(({ [a.id]: _, ...rest }) => rest);
      replace(next);
    } catch (e) { fail(e); } finally { setReviewing(null); }
  }

  if (q.error && !q.data) return <LoadError message={q.error} onRetry={q.reload} />;
  if (!q.data) return <div className="screen-loading"><BallSpinner label="Fetching the queue…" /></div>;

  return (
    <div className="screen">
      <header className="screen-head row-between">
        <div>
          <p className="eyebrow">Approvals</p>
          <h1>{list.length === 0 ? "All clear" : list.length === 1 ? "1 to review" : `${list.length} to review`}</h1>
        </div>
        <div className="row">
          {list.length > 0 && <a className="icon-btn" href="#/replies" aria-label="Go through replies by voice" title="Go through replies by voice"><Icon name="mic" /></a>}
          <IconButton icon="plus" label="Paste a message" onClick={() => setPasteOpen(true)} />
          <IconButton icon="refresh" label="Refresh" onClick={() => q.reload()} />
        </div>
      </header>

      {list.length === 0 ? (
        <Card className="center">
          <div className="stumps-hero"><Stumps fly={cleared} size={72} /></div>
          <EmptyState icon="ball" title={cleared ? "Bowled! Queue cleared." : "Nothing to review"}>
            New messages show up here with a draft in your voice. Nothing is sent until you approve it.
          </EmptyState>
        </Card>
      ) : (
        <div className="stack">
          {list.map((a) => {
            const busy = reviewing === a.id || leaving?.id === a.id;
            const draft = edits[a.id] ?? a.draft;
            const cls = leaving?.id === a.id ? (leaving.kind === "six" ? "card-leaving" : "card-left-alone") : "";
            return (
              <Card key={a.id} seam={a.urgent} className={`approval ${cls}`} aria-label={`Reply to ${a.from}`}>
                <SixHit play={leaving?.id === a.id && leaving.kind === "six"} />
                <div className="approval-head">
                  <Avatar name={a.from} />
                  <div className="approval-who">
                    <strong>{a.from}</strong>
                    <span className="muted small">{CHANNEL_LABEL[a.channel] ?? a.channel}</span>
                  </div>
                  <div className="row">
                    {a.urgent && <Badge tone="ball">Urgent</Badge>}
                    <Badge tone={a.bucket === "auto" ? "pitch" : a.bucket === "ask" ? "warn" : "neutral"}>{a.bucketLabel}</Badge>
                  </div>
                </div>
                <blockquote className="original">{a.original}</blockquote>
                <ThirdUmpire reviewing={reviewing === a.id}>
                  <TextArea label="Your reply" value={draft} rows={Math.min(8, Math.max(3, draft.split("\n").reduce((n, l) => n + Math.ceil((l.length + 1) / 34), 0)))}
                    disabled={busy} onChange={(e) => setEdits((m) => ({ ...m, [a.id]: e.target.value }))}
                    hint={a.reason || undefined} />
                </ThirdUmpire>
                <div className="tone-row" role="group" aria-label="Redraft">
                  {TONES.map(([t, label]) => (
                    <Button key={t} size="sm" variant="ghost" disabled={busy}
                      onClick={() => redo(a, () => api.tone(a.id, t))}>{label}</Button>
                  ))}
                  <ReviseButton disabled={busy} onRevise={(text) => redo(a, () => api.revise(a.id, text))} />
                </div>
                <div className="approval-actions">
                  <Button variant="ghost" icon="skip" disabled={busy} onClick={() => skip(a)}>Skip</Button>
                  <Button variant="ghost" icon="clock" disabled={busy} onClick={() => setLater(a)}>Later</Button>
                  <Button variant="primary" icon={a.delivers ? "send" : "check"} disabled={busy || !draft.trim()} onClick={() => approve(a)}>
                    {a.delivers ? "Approve" : "Approve and copy"}</Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {(snoozed.data ?? []).length > 0 && (
        <Card>
          <h3>For later</h3>
          {snoozed.data!.map((a) => <ListRow key={a.id} title={a.from} subtitle={`Back ${when(a.snoozeUntil!)}`} trailing={<Button size="sm" onClick={() => bringBack(a)}>Now</Button>} />)}
        </Card>
      )}
      <Sheet open={!!later} title="Remind me" onClose={() => setLater(null)}>
        <div className="stack-sm">{later && laterOptions(exams).map((l) => <Button key={l.key} onClick={() => putOff(later, l)}>{l.label}</Button>)}</div>
      </Sheet>

      <div className="toast-dock">
        {sending ? (
          <UndoDelivery key={sending.key} seconds={undoSeconds} onUndo={() => undo(sending)}
            onDone={() => {
              setSending((s) => (s?.key === sending.key ? null : s));
              timers.current.push(window.setTimeout(() => void q.reload(), 2500)); // back in the list if it couldn't be sent
            }}>
            {sending.text}
          </UndoDelivery>
        ) : note ? (
          <Toast action="OK" onAction={() => setNote(null)}>{note}</Toast>
        ) : null}
      </div>

      <PasteSheet open={pasteOpen} onClose={() => setPasteOpen(false)}
        onAdded={(a) => { setCleared(false); q.setData((l) => [a, ...(l ?? [])]); }} />
    </div>
  );
}

function ReviseButton({ disabled, onRevise }: { disabled: boolean; onRevise: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  return (
    <>
      <Button size="sm" variant="ghost" icon="pencil" disabled={disabled} onClick={() => setOpen(true)}>Change…</Button>
      <Sheet open={open} title="Change this reply" onClose={() => setOpen(false)}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onRevise(text.trim()); setOpen(false); setText(""); } }}>
          <SpeakField label="What should change?" placeholder="e.g. say I'll send it tonight" value={text} maxLength={300} onChange={setText} />
          <Button type="submit" variant="primary" disabled={!text.trim()}>Redraft</Button>
        </form>
      </Sheet>
    </>
  );
}

const CHANNELS = Object.entries(CHANNEL_LABEL).filter(([k]) => k !== "calendar").map(([value, label]) => ({ value, label }));

/** Paste a message from any app; Aide drafts a reply and it joins the queue. */
function PasteSheet({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (a: Approval) => void }) {
  const [channel, setChannel] = useState("whatsapp");
  const [from, setFrom] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      onAdded(await api.paste(channel, from.trim(), text.trim()));
      setFrom(""); setText(""); setError(null);
      onClose();
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); } finally { setBusy(false); }
  }
  return (
    <Sheet open={open} title="Paste a message" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Select label="From which app" options={CHANNELS} value={channel} onChange={(e) => setChannel(e.target.value)} />
        <TextField label="Who sent it" value={from} maxLength={200} onChange={(e) => setFrom(e.target.value)} />
        <TextArea label="Their message" value={text} rows={4} maxLength={10000} error={error ?? undefined}
          onChange={(e) => setText(e.target.value)} />
        {busy ? <BallSpinner label="Drafting your reply…" /> :
          <Button type="submit" variant="primary" disabled={!from.trim() || !text.trim()}>Draft a reply</Button>}
      </form>
    </Sheet>
  );
}
