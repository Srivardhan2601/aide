import { useState } from "react";
import { api, type Deadline } from "../../app/api";
import { dueLabel } from "../../app/format";
import { useLoad } from "../../app/useLoad";
import { Badge, BallSpinner, Button, Card, Checkbox, EmptyState, IconButton, Select, TextField, Toast } from "../../design/components";
import { AddToCalendar } from "./AddToCalendar";
import { LoadError } from "../home/Home";

const KINDS = [
  { value: "exam", label: "Exam" }, { value: "assignment", label: "Assignment" }, { value: "meeting", label: "Meeting" },
  { value: "payment", label: "Payment" }, { value: "other", label: "Other" },
];
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** Deadlines and exams: tick them off, add one, or type a quick note ("DBMS exam on friday"). */
export function Tasks() {
  const q = useLoad(api.deadlines);
  const calendar = useLoad(api.calendar);
  const [adding, setAdding] = useState<Deadline | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [quick, setQuick] = useState("");
  const [form, setForm] = useState({ title: "", kind: "assignment", dueDate: todayIso(), dueTime: "" });
  const fail = (e: unknown) => setNote(e instanceof Error ? e.message : String(e));
  const put = (d: Deadline) => q.setData((l) => sortByDue([...(l ?? []).filter((x) => x.id !== d.id), d]));

  async function toggle(d: Deadline, done: boolean) {
    q.setData((l) => (l ?? []).map((x) => (x.id === d.id ? { ...x, done } : x)));
    try {
      await api.setDone(d.id, done);
      if (done) {
        q.setData((l) => (l ?? []).filter((x) => x.id !== d.id));
        setNote(`Done: ${d.title}`);
      }
    } catch (e) { fail(e); void q.reload(); }
  }

  async function capture(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await api.capture(quick.trim());
      if (r.kind === "deadline") { put(r.deadline); setNote(`Added: ${r.deadline.title}, ${dueLabel(r.deadline)}`); }
      else if (r.kind === "food") setNote("That's a food order: open it in Food to check the cart.");
      else setNote("No date found in that. Try \"DBMS exam on friday\", or use the form below.");
      if (r.kind !== "note") setQuick("");
    } catch (err) { fail(err); }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      put(await api.addDeadline({ title: form.title.trim(), kind: form.kind, dueDate: form.dueDate, dueTime: form.dueTime || null }));
      setForm((f) => ({ ...f, title: "", dueTime: "" }));
    } catch (err) { fail(err); }
  }

  async function remove(d: Deadline) {
    try { await api.removeDeadline(d.id); q.setData((l) => (l ?? []).filter((x) => x.id !== d.id)); setNote(`Removed: ${d.title}`); }
    catch (e) { fail(e); }
  }

  if (q.error && !q.data) return <LoadError message={q.error} onRetry={q.reload} />;
  if (!q.data) return <div className="screen-loading"><BallSpinner label="Reading the fixture list…" /></div>;
  const list = q.data;

  return (
    <div className="screen">
      <header className="screen-head">
        <p className="eyebrow">Tasks</p>
        <h1>Fixtures</h1>
      </header>

      <Card>
        <form className="quick-add" onSubmit={capture}>
          <TextField label="Quick add" placeholder="e.g. OS assignment due monday 5pm" value={quick} maxLength={1000}
            onChange={(e) => setQuick(e.target.value)} />
          <Button type="submit" variant="primary" disabled={!quick.trim()}>Add</Button>
        </form>
      </Card>

      <Card>
        {list.length === 0 ? (
          <EmptyState icon="calendar" title="No fixtures">Deadlines from your messages land here too.</EmptyState>
        ) : (
          <ul className="task-list">
            {list.map((d) => (
              <li key={d.id} className="task">
                <Checkbox checked={d.done} label={d.title} onChange={(v) => toggle(d, v)} />
                <span className="task-meta">
                  <span className={dueLabel(d).startsWith("Overdue") ? "overdue small" : "muted small"}>{dueLabel(d)}</span>
                  <Badge tone={d.kind === "exam" ? "ball" : "neutral"}>{d.kindLabel}</Badge>
                  {d.onCalendar ? <Badge tone="success" icon="check">Calendar</Badge> : calendar.data?.connected && (
                    <IconButton icon="calendar" label={`Add ${d.title} to Google Calendar`} onClick={() => setAdding(d)} />
                  )}
                  <IconButton icon="close" label={`Remove ${d.title}`} onClick={() => remove(d)} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h3>Add a fixture</h3>
        <form className="stack top-gap" onSubmit={add}>
          <TextField label="What" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <div className="grid-2">
            <Select label="Kind" options={KINDS} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} />
            <TextField label="Date" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </div>
          <TextField label="Time (optional)" type="time" value={form.dueTime} onChange={(e) => setForm({ ...form, dueTime: e.target.value })} />
          <Button type="submit" variant="primary" icon="plus" disabled={!form.title.trim() || !form.dueDate}>Add</Button>
        </form>
      </Card>

      {adding && <AddToCalendar task={adding} onClose={() => setAdding(null)}
        onAdded={(d) => { put(d); setAdding(null); setNote(`On your calendar: ${d.title}`); }} />}
      <div className="toast-dock">{note && <Toast action="OK" onAction={() => setNote(null)}>{note}</Toast>}</div>
    </div>
  );
}

function sortByDue(l: Deadline[]): Deadline[] {
  return [...l].sort((a, b) => (a.dueDate + (a.dueTime ?? "99")).localeCompare(b.dueDate + (b.dueTime ?? "99")));
}
