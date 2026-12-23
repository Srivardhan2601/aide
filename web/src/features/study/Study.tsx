import { useState } from "react";
import { api, type Study as StudyData, type StudySubject } from "../../app/api";
import { fmtMinutes } from "../../app/format";
import { useLoad } from "../../app/useLoad";
import { Badge, BallSpinner, Button, Card, Checkbox, EmptyState, Overs, Select, TextArea, TextField, Toast } from "../../design/components";
import { LoadError } from "../home/Home";
import { Notes } from "./Notes";
import { Quiz } from "./Quiz";

const LEVEL = { weak: { tone: "ball", label: "Needs work" }, ok: { tone: "warn", label: "Getting there" }, strong: { tone: "success", label: "Strong" } } as const;
const daysTo = (iso: string) => Math.round((new Date(iso + "T00:00").getTime() - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
const countdown = (n: number) => (n < 0 ? "Exam over" : n === 0 ? "Exam today" : n === 1 ? "Exam tomorrow" : `${n} days to go`);
const lines = (t: string) => t.split(/\n/).map((x) => x.trim()).filter(Boolean);
export type Act = (work: () => Promise<StudyData>, done?: string) => Promise<boolean>;

/** Study: today's sessions, your subjects with what you know and don't, notes, and quizzes. */
export function Study() {
  const q = useLoad(api.study);
  const [quiz, setQuiz] = useState<{ subject: StudySubject; topic?: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act: Act = async (work, done) => {
    setBusy(true);
    try { q.setData(await work()); if (done) setNote(done); return true; }
    catch (e) { setNote(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); }
  };

  if (quiz) return <Quiz subject={quiz.subject} topic={quiz.topic} onDone={() => { setQuiz(null); void q.reload(); }} />;
  if (q.error && !q.data) return <LoadError message={q.error} onRetry={q.reload} />;
  if (!q.data) return <div className="screen-loading"><BallSpinner label="Opening the books…" /></div>;
  const s = q.data;
  const done = s.today.filter((x) => x.done).length;

  return (
    <div className="screen">
      <header className="screen-head">
        <p className="eyebrow">Study</p>
        <h1>Net practice</h1>
      </header>

      {!s.quizReady && s.subjects.length > 0 && <p className="muted small">Quizzes need your Claude key: see Settings, Setup.</p>}
      {s.warnings.map((w) => <p key={w} className="field-error">{w}</p>)}

      {s.today.length > 0 && (
        <Card>
          <div className="row-between"><h3>Today</h3><span className="muted small">{done} of {s.today.length}</span></div>
          <Overs done={done} total={s.today.length} label="Study sessions today" />
          {s.today.map((x) => (
            <Checkbox key={x.id} checked={x.done} label={`${x.subject}: ${x.topic} (${fmtMinutes(x.minutes)}${x.at && !x.done ? `, at ${x.at}` : ""})`}
              onChange={(v) => void act(() => api.studyTick(x.id, v))} />
          ))}
        </Card>
      )}

      {s.subjects.map((x) => (
        <Subject key={x.id} x={x} busy={busy} quizReady={s.quizReady} act={act} onNote={setNote} onQuiz={(topic) => setQuiz({ subject: x, topic })} />
      ))}
      {s.subjects.length === 0 && (
        <Card><EmptyState icon="book" title="No subjects yet">Add one below, then paste your notes or add a PDF. Aide plans your days and quizzes you.</EmptyState></Card>
      )}

      <AddSubject suggestions={s.suggestions} busy={busy} act={act} />

      {s.subjects.length > 0 && (
        <Card>
          <Select label="Study time a day" value={String(s.settings.dailyMinutes)} disabled={busy}
            options={[...new Set([60, 120, 180, 240, 300, 360, 480, s.settings.dailyMinutes])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: fmtMinutes(m) }))}
            onChange={(e) => void act(() => api.studyMinutes(Number(e.target.value)), "Plan updated.")} />
        </Card>
      )}
      <div className="toast-dock">{note && <Toast action="OK" onAction={() => setNote(null)}>{note}</Toast>}</div>
    </div>
  );
}

function Subject({ x, busy, quizReady, act, onNote, onQuiz }: {
  x: StudySubject; busy: boolean; quizReady: boolean; act: Act; onNote: (t: string) => void; onQuiz: (topic?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [topics, setTopics] = useState<string | null>(null);
  const [exam, setExam] = useState(x.examDate);
  const [finding, setFinding] = useState(false);
  const level = (t: string) => x.levels.find((l) => l.topic === t);
  const others = x.levels.filter((l) => !x.topics.includes(l.topic) && l.level !== "new").map((l) => l.topic);
  const days = daysTo(x.examDate);

  async function find() {
    setFinding(true);
    try { setTopics((await api.studyFindTopics(x.id)).topics.join("\n")); }
    catch (e) { onNote(e instanceof Error ? e.message : String(e)); } finally { setFinding(false); }
  }

  return (
    <Card aria-label={x.name}>
      <div className="row-between"><h3>{x.name}</h3><Badge tone={days >= 0 && days <= 3 ? "ball" : "neutral"}>{countdown(days)}</Badge></div>
      {[...x.topics, ...others].length > 0 && (
        <ul className="topic-list">
          {[...x.topics, ...others].map((t) => {
            const l = level(t);
            return (
              <li key={t}>
                <span>{t}</span>
                {l && l.level !== "new" && <Badge tone={LEVEL[l.level].tone}>{LEVEL[l.level].label}</Badge>}
                {l?.level === "weak" && quizReady && <Button size="sm" variant="ghost" onClick={() => onQuiz(t)}>Practise</Button>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="row top-gap">
        {x.notes.length > 0 && <Button variant="primary" icon="ball" disabled={busy || !quizReady} onClick={() => onQuiz()}>Quiz me{x.quizDue ? ` (${x.quizDue} due)` : ""}</Button>}
        <Button variant={x.notes.length ? "ghost" : "primary"} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : x.notes.length ? "Notes and topics" : "Add notes"}</Button>
      </div>

      {open && (
        <div className="stack top-gap">
          <Notes subject={x} busy={busy} act={act} onNote={onNote} />
          <form className="stack" onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => api.studyEdit(x.id, { examDate: exam, ...(topics !== null ? { topics: lines(topics) } : {}) }), "Saved, and your plan is updated.")) setTopics(null);
          }}>
            <TextArea label="Topics, one per line" rows={Math.min(10, Math.max(3, lines(topics ?? x.topics.join("\n")).length + 1))}
              value={topics ?? x.topics.join("\n")} onChange={(e) => setTopics(e.target.value)} />
            {x.notes.length > 0 && quizReady && (finding ? <BallSpinner label="Reading your notes…" />
              : <div><Button size="sm" variant="ghost" onClick={find}>Suggest topics from my notes</Button></div>)}
            <TextField label="Exam date" type="date" value={exam} onChange={(e) => setExam(e.target.value)} />
            <Button type="submit" disabled={busy || !exam || (topics === null && exam === x.examDate)}>Save</Button>
          </form>
          {removing ? (
            <div>
              <p>Remove {x.name}? Its notes, questions and results go too.</p>
              <div className="row top-gap-sm">
                <Button variant="danger" disabled={busy} onClick={() => act(() => api.studyRemove(x.id), `Removed ${x.name}.`)}>Remove</Button>
                <Button variant="ghost" onClick={() => setRemoving(false)}>Keep it</Button>
              </div>
            </div>
          ) : <div><Button size="sm" variant="ghost" onClick={() => setRemoving(true)}>Remove subject</Button></div>}
        </div>
      )}
    </Card>
  );
}

function AddSubject({ suggestions, busy, act }: { suggestions: StudyData["suggestions"]; busy: boolean; act: Act }) {
  const [name, setName] = useState("");
  const [exam, setExam] = useState("");
  const [topics, setTopics] = useState("");
  return (
    <Card>
      <h3>Add a subject</h3>
      {suggestions.length > 0 && (
        <div className="row top-gap-sm">
          <span className="muted small">From your tasks:</span>
          {suggestions.map((g) => <Button key={g.title + g.dueDate} size="sm" onClick={() => { setName(g.title.replace(/\s+exam$/i, "").slice(0, 80)); setExam(g.dueDate); }}>{g.title}</Button>)}
        </div>
      )}
      <form className="stack top-gap" onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => api.studyAdd({ name: name.trim(), examDate: exam, topics: lines(topics) }), `Added ${name.trim()}. Next: add your notes.`)) { setName(""); setExam(""); setTopics(""); }
      }}>
        <TextField label="Subject" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <TextField label="Exam date" type="date" value={exam} onChange={(e) => setExam(e.target.value)} />
        <TextArea label="Topics, one per line (optional)" rows={3} hint="Or leave empty and let Aide suggest them from your notes." value={topics} onChange={(e) => setTopics(e.target.value)} />
        <Button type="submit" variant="primary" icon="plus" disabled={busy || !name.trim() || !exam}>Add subject</Button>
      </form>
    </Card>
  );
}
