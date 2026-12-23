import { useEffect, useRef, useState } from "react";
import { api, type GoogleStatus } from "../../app/api";
import { useLoad } from "../../app/useLoad";
import { Badge, BallSpinner, Button, Card, ListRow, TextField, Toast } from "../../design/components";
import { LoadError } from "../home/Home";

const Out = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>;

/** On the laptop: connect Gmail and Google Calendar with one sign-in. */
export function Google({ back }: { back: () => void }) {
  const q = useLoad(api.google);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const waiting = q.data?.waiting ?? false;

  useEffect(() => { // Google's page is open in another tab: watch for the result
    if (!waiting) return;
    const t = setInterval(() => { api.google().then(q.setData).catch(() => {}); }, 2000);
    return () => clearInterval(t);
  }, [waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(work: () => Promise<GoogleStatus>) {
    setBusy(true);
    try { q.setData(await work()); } catch (e) { setNote(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  if (q.error && !q.data) return <LoadError message={q.error} onRetry={q.reload} />;
  if (!q.data) return <div className="screen-loading"><BallSpinner label="Checking Google…" /></div>;
  const g = q.data;
  const any = g.gmail || g.calendar;
  const row = (title: string, on: boolean, yes: string, no: string) => (
    <ListRow title={title} subtitle={on ? yes : no} trailing={<Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>} />
  );

  return (
    <div className="screen">
      <header className="screen-head">
        <p className="eyebrow">Google</p>
        <h1>{g.gmail && g.calendar ? "Both ends covered" : "Connect Gmail and Calendar"}</h1>
      </header>

      <Card>
        {row("Gmail", g.gmail, "Reads new email. Sends only what you approve.", "Not connected")}
        {row("Google Calendar", g.calendar, "Knows when you're busy. Adds only what you approve.", "Not connected")}
        {g.problem && <p className="field-error top-gap-sm" role="alert">{g.problem}</p>}
        <div className="row top-gap">
          {g.waiting ? <BallSpinner label="Finish on Google's page…" /> : g.client && (
            <Button variant={any && !g.problem ? "secondary" : "primary"} disabled={busy} onClick={() => act(api.googleConnect)}>
              {any ? "Connect again" : "Connect Google"}
            </Button>
          )}
          {g.waiting && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(api.googleConnect)}>Open it again</Button>}
          {any && !g.waiting && <Button variant="ghost" icon="refresh" disabled={busy} onClick={() => act(api.googleCheck)}>Check now</Button>}
          {any && !g.waiting && <Button variant="ghost" disabled={busy} onClick={() => act(api.googleDisconnect)}>Disconnect</Button>}
        </div>
        {g.client && !any && (
          <p className="muted small top-gap-sm">Google will say it hasn't verified this app. That's expected: it's your own private app. Choose Advanced, then continue, and tick every box.</p>
        )}
      </Card>

      <p className="muted small">To write a reply, Aide sends that message to Claude and, if they ask for your time, when you're free. It never sends what's on your calendar.</p>

      {!any && (
        <Card seam={!g.client}>
          <h3>{g.client ? "Your Google Cloud file is saved" : "First, once: your own Google app"}</h3>
          <p className="muted small top-gap-sm">Free, about 10 minutes. Your sign-in stays on this laptop.</p>
          <ol className="steps">
            <li><Out to="https://console.cloud.google.com/projectcreate">Create a project</Out> called Aide, with the Google account you want to connect.</li>
            <li>Press Enable on both: <Out to="https://console.cloud.google.com/apis/library/gmail.googleapis.com">Gmail API</Out> and <Out to="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com">Google Calendar API</Out>.</li>
            <li>Open <Out to="https://console.cloud.google.com/auth/overview">the sign-in page settings</Out> and press Get started. Name: Aide. Audience: External. Use your own email for both contacts.</li>
            <li>Under <Out to="https://console.cloud.google.com/auth/audience">Audience</Out>, press Publish app. You don't need to send it for verification. (If it stays in Testing, Google signs you out every 7 days.)</li>
            <li>Under <Out to="https://console.cloud.google.com/auth/clients">Clients</Out>, create a client of type Desktop app, and download its JSON file.</li>
            <li>Choose that file here. It stays on this laptop.</li>
          </ol>
          <input ref={file} type="file" accept=".json,application/json" className="visually-hidden" aria-label="File from Google Cloud"
            tabIndex={-1} onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void act(() => api.googleClient(f));
            }} />
          <div className="top-gap">
            <Button variant={g.client ? "secondary" : "primary"} disabled={busy} onClick={() => file.current?.click()}>
              {g.client ? "Choose a different file" : "Choose the file"}
            </Button>
          </div>
        </Card>
      )}

      {g.calendar && <Hours onNote={setNote} />}

      <div className="center"><Button variant="ghost" onClick={back}>Back to settings</Button></div>
      <div className="toast-dock">{note && <Toast action="OK" onAction={() => setNote(null)}>{note}</Toast>}</div>
    </div>
  );
}

function Hours({ onNote }: { onNote: (t: string) => void }) {
  const [hours, setHours] = useState<{ start: string; end: string } | null>(null);
  useEffect(() => { api.calendar().then((c) => setHours(c.hours)).catch(() => {}); }, []);
  if (!hours) return null;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try { setHours((await api.setHours(hours!)).hours); onNote("Saved."); } catch (err) { onNote(err instanceof Error ? err.message : String(err)); }
  }
  return (
    <Card>
      <h3>Hours you can be free</h3>
      <p className="muted small top-gap-sm">Aide offers people times, and plans study, only between these.</p>
      <form className="stack top-gap" onSubmit={save}>
        <div className="grid-2">
          <TextField label="From" type="time" value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} />
          <TextField label="Until" type="time" value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} />
        </div>
        <Button type="submit" disabled={!hours.start || !hours.end}>Save</Button>
      </form>
    </Card>
  );
}
