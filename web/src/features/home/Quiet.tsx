import { useState } from "react";
import { api, type Brief } from "../../app/api";
import { why } from "../../app/ScreenBits";
import { Button, Card, TextField } from "../../design/components";

/** Quiet mode: only urgent messages, and people you name, can notify you. Messages are still drafted. */
export function Quiet({ quiet, onChange }: { quiet: Brief["quiet"]; onChange: (q: Brief["quiet"]) => void }) {
  const [open, setOpen] = useState(false);
  const [allow, setAllow] = useState(quiet.allow.join(", "));
  const [error, setError] = useState<string | null>(null);
  const names = allow.split(",").map((x) => x.trim()).filter(Boolean);
  async function put(until: Date | null) {
    setError(null);
    try { onChange(await api.setQuiet({ until: until?.toISOString() ?? null, allow: names })); setOpen(false); } catch (e) { setError(why(e)); }
  }
  const at = (days: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d; };
  const hour = new Date().getHours();
  return (
    <Card>
      <div className="row-between">
        <div>
          <h3>Quiet mode</h3>
          <p className="muted small">{quiet.active && quiet.until ? `On until ${new Date(quiet.until).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}${quiet.held ? `. ${quiet.held} waiting` : ""}` : "Off. Good for exams and sleep."}</p>
        </div>
        {quiet.active ? <Button size="sm" onClick={() => put(null)}>Turn off</Button> : <Button size="sm" icon="moon" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "Turn on"}</Button>}
      </div>
      {open && !quiet.active && (
        <div className="stack top-gap">
          <TextField label="Always let through (commas between)" placeholder="Mom, Professor" maxLength={300} value={allow} onChange={(e) => setAllow(e.target.value)} />
          <div className="row">
            <Button size="sm" onClick={() => put(new Date(Date.now() + 7_200_000))}>2 hours</Button>
            {hour < 20 && <Button size="sm" onClick={() => put(at(0, 21))}>Until 9 PM</Button>}
            <Button size="sm" onClick={() => put(at(hour < 7 ? 0 : 1, 8))}>Until 8 AM</Button>
          </div>
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </Card>
  );
}
