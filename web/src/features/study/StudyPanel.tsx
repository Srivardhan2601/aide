import { useState } from "react";
import { api, type NewSubject } from "../../api/client";
import type { Study, Subject } from "../../api/schema";
import { dayName, deadlineDate, isoDay, minutes } from "../../app/format";
import { ConfirmSheet, Loading } from "../../app/ui";
import type { Actions } from "../../app/useAide";
import { useLoad } from "../../app/useLoad";
import { Badge, Button, Card, Checkbox, EmptyState, ListRow, Overs, Select } from "../../design/components";
import { SubjectSheet } from "./SubjectSheet";

const DAILY = [60, 120, 180, 240, 300, 360, 480];
const day = (iso: string) => dayName(deadlineDate({ dueDate: iso, dueTime: null }));

export function StudyPanel({ actions }: { actions: Actions }) {
  const { value: study, error, reload } = useLoad(api.study);
  const [editing, setEditing] = useState<Subject | Partial<NewSubject> | null>(null);
  const [removing, setRemoving] = useState<Subject | null>(null);
  if (!study) return <Loading error={error} onRetry={reload} />;

  const change = async (work: () => Promise<unknown>) => {
    const ok = await actions.run(work);
    await reload();
    return ok;
  };
  const daily = study.settings.dailyMinutes;

  return (
    <>
      <Button icon="plus" variant="primary" onClick={() => setEditing({})}>Add an exam to study for</Button>
      {study.warnings.map((w) => <p key={w} className="banner" role="status">{w}</p>)}
      {study.suggestions.length > 0 && (
        <Card aria-label="Found in your messages">
          {study.suggestions.map((s) => (
            <ListRow key={s.title + s.dueDate} title={s.title} subtitle={`Found in your messages · ${day(s.dueDate)}`}
              trailing={<Button size="sm" onClick={() => setEditing({ name: s.title, examDate: s.dueDate })}>Plan it</Button>} />
          ))}
        </Card>
      )}
      {study.subjects.length === 0 ? (
        <Card><EmptyState icon="book" title="No study plan yet">Add an exam and its topics. Aide spreads them over the days you have, with revision the day before.</EmptyState></Card>
      ) : (
        <>
          <Plan study={study} onTick={(id, done) => void change(() => api.tickStudy(id, done))} />
          <section className="stack" aria-labelledby="exams">
            <h2 id="exams">Exams</h2>
            <Card>
              {study.subjects.map((s) => (
                <ListRow key={s.id} title={s.name} subtitle={`${day(s.examDate)} · ${s.topics.length} ${s.topics.length === 1 ? "topic" : "topics"}`}
                  trailing={<Button size="sm" onClick={() => setEditing(s)}>Edit</Button>} />
              ))}
            </Card>
            <Card>
              <div className="form">
                <Select label="Study time a day" value={String(daily)} onChange={(e) => void change(() => api.studyTime(Number(e.target.value)))}
                  options={[...new Set([...DAILY, daily])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: minutes(m) }))} />
                <Button icon="undo" onClick={() => void change(api.replan)}>Move missed sessions forward</Button>
              </div>
            </Card>
          </section>
        </>
      )}
      {editing && (
        <SubjectSheet subject={editing} onClose={() => setEditing(null)}
          onDelete={"id" in editing ? () => { setRemoving(editing); setEditing(null); } : undefined}
          onSave={async (s) => {
            if (await change(() => ("id" in editing ? api.editSubject(editing.id, s) : api.addSubject(s)))) setEditing(null);
          }} />
      )}
      <ConfirmSheet open={removing !== null} title={`Remove ${removing?.name}?`} action="Remove" onClose={() => setRemoving(null)}
        onConfirm={() => removing && void change(() => api.deleteSubject(removing.id))}>
        Its topics and the sessions you've ticked off go too. This can't be undone.
      </ConfirmSheet>
    </>
  );
}

function Plan({ study, onTick }: { study: Study; onTick: (id: number, done: boolean) => void }) {
  const today = isoDay();
  const ahead = study.sessions.filter((s) => s.day >= today);
  const days = [...new Set(ahead.map((s) => s.day))];
  if (!days.length) return <Card><p className="muted">No sessions left. Add topics to an exam to plan more.</p></Card>;
  return days.map((d) => {
    const items = ahead.filter((s) => s.day === d);
    return (
      <section className="stack" key={d} aria-label={day(d)}>
        <div className="section-head">
          <h2>{day(d)}</h2>
          <span className="muted">{minutes(items.reduce((n, s) => n + s.minutes, 0))}</span>
        </div>
        <Card>
          {d === today && <Overs label="Study sessions today" done={items.filter((s) => s.done).length} total={items.length} />}
          {items.map((s) => (
            <div key={s.id} className="due">
              <Checkbox checked={s.done} label={`${s.subject}: ${s.topic} · ${minutes(s.minutes)}`} onChange={(done) => onTick(s.id, done)} />
              {s.kind === "revision" && <Badge tone="willow">Revision</Badge>}
            </div>
          ))}
        </Card>
      </section>
    );
  });
}
