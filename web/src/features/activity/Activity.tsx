import { useState } from "react";
import { api } from "../../app/api";
import { CHANNEL_LABEL, fmtMinutes } from "../../app/format";
import { Loaded, Page, why } from "../../app/ScreenBits";
import { useLoad } from "../../app/useLoad";
import { Badge, Button, Card, EmptyState, IconButton, ListRow, Scoreboard, Segmented } from "../../design/components";

const day = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** What happened to each reply, the last seven days, and what Aide has learned from your edits. */
export function Activity() {
  const [tab, setTab] = useState<"replies" | "week" | "learned">("replies");
  const [note, setNote] = useState<string | null>(null);
  return (
    <Page eyebrow="Activity" title="The scorebook" note={note} clear={() => setNote(null)} back="settings">
      <Segmented label="Show" value={tab} onChange={setTab} options={[{ value: "replies", label: "Replies" }, { value: "week", label: "Your week" }, { value: "learned", label: "Learned" }]} />
      {tab === "replies" ? <Replies onNote={setNote} /> : tab === "week" ? <Week /> : <Learned onNote={setNote} />}
    </Page>
  );
}

function Replies({ onNote }: { onNote: (t: string) => void }) {
  const q = useLoad(api.activity);
  return <Loaded q={q} label="Opening the scorebook…">{(all) => all.length === 0 ? <Card><EmptyState icon="list" title="No replies yet" /></Card> : (
    <div className="stack">{all.map((r) => {
      const really = r.transport === "gmail" || r.transport === "telegram";
      return (
        <Card key={r.id}>
          <div className="row-between">
            <div><strong>{r.from}</strong> <span className="muted small">{CHANNEL_LABEL[r.channel] ?? r.channel} · {day(r.at)}</span></div>
            <Badge tone={r.status === "skipped" ? "neutral" : really ? "success" : "warn"}>{r.status === "skipped" ? "Not sent" : really ? (r.auto ? "Sent automatically" : "Sent") : "For you to send"}</Badge>
          </div>
          <p className="muted small top-gap-sm clamp">{r.original}</p>
          {r.status === "sent" && <blockquote className="original top-gap-sm">{r.text}</blockquote>}
          {r.status === "sent" && !really && <div className="top-gap-sm"><Button size="sm" onClick={() => navigator.clipboard?.writeText(r.text).then(() => onNote("Copied."), () => onNote("Couldn't copy."))}>Copy</Button></div>}
        </Card>
      );
    })}</div>
  )}</Loaded>;
}

function Week() {
  const q = useLoad(api.weekly);
  return <Loaded q={q} label="Adding up the week…">{(w) => {
    const top = Math.max(1, ...w.days.map((d) => d.handled)), diff = w.handled - w.previousWeek;
    const name = (iso: string, long = false) => new Date(iso + "T00:00").toLocaleDateString([], { weekday: long ? "long" : "short" });
    return (
      <>
        <Scoreboard title="Last seven days" scores={[
          { label: "Handled", value: String(w.handled), sub: diff ? `${diff > 0 ? "+" : ""}${diff} on last week` : undefined },
          { label: "Received", value: String(w.received) }, { label: "Time saved", value: fmtMinutes(w.timeSavedMinutes) }, { label: "Tasks done", value: String(w.deadlinesDone) },
        ]} />
        <Card>
          <h3>Replies each day</h3>
          <ol className="day-bars">{w.days.map((d) => (
            <li key={d.date}><span className="small">{d.handled}</span><span className="bar" style={{ height: `${(d.handled / top) * 72}px` }} /><span className="muted small">{name(d.date)}</span></li>
          ))}</ol>
          {w.busiestDay && <p className="muted small">Busiest: {name(w.busiestDay, true)}.{w.medianReplyMinutes !== null ? ` You usually replied within ${fmtMinutes(Math.max(1, w.medianReplyMinutes))}.` : ""}</p>}
        </Card>
        {w.topPeople.length > 0 && <Card><h3>Most messages from</h3>{w.topPeople.map((p) => <ListRow key={p.name + p.channel} title={p.name} subtitle={CHANNEL_LABEL[p.channel] ?? p.channel} trailing={<span>{p.messages}</span>} />)}</Card>}
      </>
    );
  }}</Loaded>;
}

function Learned({ onNote }: { onNote: (t: string) => void }) {
  const q = useLoad(api.learned);
  return (
    <>
      <p className="muted">When you change a draft before approving, Aide keeps your version as an example of how you write. The latest eight go to Claude with each draft. Remove any that don't sound like you, or that hold something private.</p>
      <Loaded q={q} label="Checking the nets…">{(all) => all.length === 0 ? <Card><EmptyState icon="pencil" title="Nothing learned yet">Edit a draft before you approve it.</EmptyState></Card> : (
        <div className="stack">{all.map((l) => (
          <Card key={l.id}>
            <div className="row-between"><strong>{l.from}</strong>
              <IconButton icon="close" label={`Forget the reply to ${l.from}`} onClick={() => api.forget(l.id).then(() => { q.setData((x) => (x ?? []).filter((y) => y.id !== l.id)); onNote("Forgotten."); }, (e) => onNote(why(e)))} /></div>
            <p className="muted small">Aide wrote: {l.aiDraft}</p>
            <p className="top-gap-sm">You sent: {l.reply}</p>
          </Card>
        ))}</div>
      )}</Loaded>
    </>
  );
}
