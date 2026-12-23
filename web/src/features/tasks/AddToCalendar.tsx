import { useEffect, useState } from "react";
import { api, type CalendarPreview, type Deadline } from "../../app/api";
import { BallSpinner, Button, Select, Sheet } from "../../design/components";

const LENGTHS = [30, 60, 90, 120, 180, 240].map((m) => ({ value: String(m), label: m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? "" : "s"}` }));

/** Shows exactly what will go on the calendar. Nothing is added until you press Add. */
export function AddToCalendar({ task, onClose, onAdded }: { task: Deadline; onClose: () => void; onAdded: (d: Deadline) => void }) {
  const [minutes, setMinutes] = useState(task.kind === "exam" ? 180 : 60);
  const [preview, setPreview] = useState<CalendarPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  useEffect(() => {
    let live = true;
    setPreview(null);
    api.calendarPreview(task.id, minutes).then((p) => live && setPreview(p), (e) => live && fail(e));
    return () => { live = false; };
  }, [task.id, minutes]);

  async function add() {
    setBusy(true);
    setError(null);
    try { onAdded(await api.addToCalendar(task.id, minutes)); } catch (e) { fail(e); setBusy(false); }
  }

  return (
    <Sheet open title="Add to Google Calendar?" onClose={onClose}>
      <div className="stack">
        {preview ? (
          <div className="original">
            <strong>{preview.title}</strong><br />{preview.when}<br />
            <span className="muted small">{preview.blocks ? "Shows you as busy." : "Doesn't mark you as busy."} Nobody is invited.</span>
          </div>
        ) : !error && <BallSpinner label="Checking your calendar…" />}
        {preview && preview.overlaps.length > 0 && <p className="small">Already on your calendar then: {preview.overlaps.join(", ")}.</p>}
        {task.dueTime && <Select label="How long" options={LENGTHS} value={String(minutes)} disabled={busy} onChange={(e) => setMinutes(Number(e.target.value))} />}
        {error && <p className="field-error" role="alert">{error}</p>}
        <Button variant="primary" icon="calendar" disabled={busy || !preview} onClick={add}>Add</Button>
      </div>
    </Sheet>
  );
}
