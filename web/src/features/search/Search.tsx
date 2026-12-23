import { useEffect, useState } from "react";
import { api, type SearchResults } from "../../app/api";
import { CHANNEL_LABEL, dueLabel } from "../../app/format";
import { Page, SpeakField, why } from "../../app/ScreenBits";
import { Card, EmptyState, ListRow } from "../../design/components";

/** Search messages, replies, tasks, people, study and food. */
export function Search() {
  const [q, setQ] = useState("");
  const [r, setR] = useState<SearchResults | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setR(null); return; }
    let live = true;
    const t = setTimeout(() => { api.search(q.trim()).then((x) => live && setR(x), (e) => live && setNote(why(e))); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const none = r && !r.messages.length && !r.deadlines.length && !r.people.length && !r.study.length && !r.food.length;
  return (
    <Page eyebrow="Search" title="Find anything" note={note} clear={() => setNote(null)} back="home">
      <SpeakField label="Search" value={q} onChange={setQ} maxLength={100} hint="Messages, replies, tasks, people, study and food." />
      {none && <Card><EmptyState icon="search" title="Nothing found">Try fewer letters.</EmptyState></Card>}
      {r && !none && (
        <>
          {r.messages.length > 0 && <Card><h3>Messages</h3>{r.messages.map((m) => (
            <div key={m.id} className="found"><strong>{m.from}</strong> <span className="muted small">{CHANNEL_LABEL[m.channel] ?? m.channel} · {new Date(m.at).toLocaleDateString()}{m.status === "pending" ? " · waiting" : ""}</span>
              <p className="clamp">{m.text}</p>{m.status === "sent" && <p className="muted clamp">You: {m.reply}</p>}</div>
          ))}</Card>}
          {r.deadlines.length > 0 && <Card><h3>Tasks</h3>{r.deadlines.map((d) => <ListRow key={d.id} title={d.title} subtitle={d.done ? "Done" : dueLabel({ dueDate: d.dueDate, dueTime: null })} />)}</Card>}
          {r.people.length > 0 && <Card><h3>People</h3>{r.people.map((p) => <ListRow key={p.name} title={p.name} subtitle={p.notes} />)}</Card>}
          {r.study.length > 0 && <Card><h3>Study</h3>{r.study.map((s) => <ListRow key={s.id} title={<a href="#/study">{s.name}</a>} subtitle={`Exam ${new Date(s.examDate + "T00:00").toLocaleDateString()}`} />)}</Card>}
          {r.food.length > 0 && <Card><h3>Food</h3>{r.food.map((f) => <ListRow key={f.id} title={<a href="#/food">{f.request}</a>} subtitle={f.status} />)}</Card>}
        </>
      )}
    </Page>
  );
}
