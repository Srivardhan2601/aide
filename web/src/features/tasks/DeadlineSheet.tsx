import { useState, type FormEvent } from "react";
import type { NewDeadline } from "../../api/client";
import type { Deadline } from "../../api/schema";
import { isoDay } from "../../app/format";
import { Button, Select, Sheet, TextField } from "../../design/components";

const KINDS: { value: Deadline["kind"]; label: string }[] = [
  { value: "assignment", label: "Assignment" }, { value: "exam", label: "Exam" }, { value: "meeting", label: "Meeting" },
  { value: "payment", label: "Payment" }, { value: "other", label: "Something else" },
];

type Props = { deadline?: Deadline; onClose: () => void; onSave: (d: NewDeadline) => void; onDelete?: () => void };

export function DeadlineSheet({ deadline, onClose, onSave, onDelete }: Props) {
  const [title, setTitle] = useState(deadline?.title ?? "");
  const [kind, setKind] = useState<Deadline["kind"]>(deadline?.kind ?? "assignment");
  const [dueDate, setDate] = useState(deadline?.dueDate ?? isoDay(1));
  const [dueTime, setTime] = useState(deadline?.dueTime ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({ title: title.trim(), kind, dueDate, dueTime: dueTime || null });
  };
  return (
    <Sheet open title={deadline ? "Edit" : "Add something due"} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <TextField label="What" value={title} maxLength={120} placeholder="DBMS lab record" onChange={(e) => setTitle(e.target.value)} />
        <Select label="Kind" value={kind} options={KINDS} onChange={(e) => setKind(e.target.value as Deadline["kind"])} />
        <div className="form-pair">
          <TextField label="Date" type="date" required value={dueDate} onChange={(e) => setDate(e.target.value)} />
          <TextField label="Time (optional)" type="time" value={dueTime} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div className="form-actions">
          {onDelete && <Button variant="ghost" icon="trash" onClick={onDelete}>Remove</Button>}
          <Button type="submit" variant="primary" disabled={!title.trim() || !dueDate}>Save</Button>
        </div>
      </form>
    </Sheet>
  );
}
