import { useState } from "react";
import { api } from "../../api/client";
import type { Deadline } from "../../api/schema";
import { channelName, dueText, isoDay } from "../../app/format";
import { Loading } from "../../app/ui";
import type { Actions } from "../../app/useAide";
import { useLoad } from "../../app/useLoad";
import { Badge, Button, Card, Checkbox, EmptyState, IconButton, Segmented } from "../../design/components";
import { StudyPanel } from "../study/StudyPanel";
import { DeadlineSheet } from "./DeadlineSheet";
import { QuickAdd } from "./QuickAdd";
import { groupDeadlines } from "./groups";

export function TasksScreen({ actions }: { actions: Actions }) {
  const [view, setView] = useState<"due" | "study">("due");
  return (
    <>
      <header className="screen-head screen-head-row">
        <h1>Tasks</h1>
        <Segmented label="Show" value={view} onChange={setView} options={[{ value: "due", label: "Due" }, { value: "study", label: "Study plan" }]} />
      </header>
      {view === "due" ? <DuePanel actions={actions} /> : <StudyPanel actions={actions} />}
    </>
  );
}

function DuePanel({ actions }: { actions: Actions }) {
  const { value, error, reload } = useLoad(api.deadlines);
  const [editing, setEditing] = useState<Deadline | "new" | null>(null);
  if (!value) return <Loading error={error} onRetry={reload} />;

  const change = async (work: () => Promise<unknown>) => {
    const ok = await actions.run(work);
    await reload();
    return ok;
  };
  const tick = (d: Deadline, done: boolean) => void change(() => api.tickDeadline(d.id, done));
  const remove = async (d: Deadline) => {
    setEditing(null);
    const { title, kind, dueDate, dueTime } = d;
    if (await change(() => api.deleteDeadline(d.id)))
      actions.say(`Removed: ${d.title}`, () => void change(() => api.addDeadline({ title, kind, dueDate, dueTime })));
  };
  const groups = groupDeadlines(value, isoDay());

  return (
    <>
      <QuickAdd actions={actions} onAdded={reload} />
      <Button icon="plus" onClick={() => setEditing("new")}>Add something due</Button>
      {groups.length === 0 && (
        <Card><EmptyState icon="calendar" title="Nothing due">Exams and deadlines in your messages show up here on their own.</EmptyState></Card>
      )}
      {groups.map((g) => (
        <section className="stack" key={g.name} aria-label={g.name}>
          <h2>{g.name}</h2>
          <Card>
            {g.items.map((d) => (
              <div key={d.id} className="due">
                <Checkbox checked={d.done} label={d.title} onChange={(done) => tick(d, done)} />
                <span className="due-when">
                  {d.kind !== "other" && <Badge tone={d.kind === "exam" ? "ball" : "neutral"}>{d.kindLabel}</Badge>}
                  <span className="muted">{dueText(d)}{d.sender && ` · from ${d.sender}${d.channel ? ` on ${channelName(d.channel)}` : ""}`}</span>
                  <IconButton icon="pencil" label={`Edit ${d.title}`} onClick={() => setEditing(d)} />
                </span>
              </div>
            ))}
          </Card>
        </section>
      ))}
      {editing && (
        <DeadlineSheet key={editing === "new" ? "new" : editing.id} deadline={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)} onDelete={editing === "new" ? undefined : () => void remove(editing)}
          onSave={async (d) => {
            if (await change(() => (editing === "new" ? api.addDeadline(d) : api.editDeadline(editing.id, d)))) setEditing(null);
          }} />
      )}
    </>
  );
}
