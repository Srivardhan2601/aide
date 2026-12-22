import { useState, type FormEvent } from "react";
import type { NewSubject } from "../../api/client";
import { isoDay, lines, minutes } from "../../app/format";
import { Button, Select, Sheet, TextArea, TextField } from "../../design/components";

const LENGTHS = [30, 45, 60, 90, 120];

type Props = { subject: Partial<NewSubject>; onClose: () => void; onSave: (s: NewSubject) => void; onDelete?: () => void };

export function SubjectSheet({ subject, onClose, onSave, onDelete }: Props) {
  const [name, setName] = useState(subject.name ?? "");
  const [examDate, setDate] = useState(subject.examDate ?? isoDay(7));
  const [topics, setTopics] = useState((subject.topics ?? []).join("\n"));
  const [length, setLength] = useState(subject.minutesPerTopic ?? 60);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({ name: name.trim(), examDate, topics: lines(topics), minutesPerTopic: length });
  };
  return (
    <Sheet open title={onDelete ? "Edit exam" : "Add an exam"} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <TextField label="Subject" value={name} maxLength={80} placeholder="Operating Systems" onChange={(e) => setName(e.target.value)} />
        <div className="form-pair">
          <TextField label="Exam date" type="date" required value={examDate} onChange={(e) => setDate(e.target.value)} />
          <Select label="Time per topic" value={String(length)} onChange={(e) => setLength(Number(e.target.value))}
            options={[...new Set([...LENGTHS, length])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: minutes(m) }))} />
        </div>
        <TextArea label="Topics, one per line" rows={6} value={topics} placeholder={"Scheduling\nDeadlocks\nPaging"} onChange={(e) => setTopics(e.target.value)} />
        <div className="form-actions">
          {onDelete && <Button variant="ghost" icon="trash" onClick={onDelete}>Remove</Button>}
          <Button type="submit" variant="primary" disabled={!name.trim() || !examDate}>Save</Button>
        </div>
      </form>
    </Sheet>
  );
}
