import { useRef, useState } from "react";
import { api } from "../../app/api";
import { Page, why } from "../../app/ScreenBits";
import { BallSpinner, Button, Card } from "../../design/components";

/** Save everything to one file, or bring a file back. Laptop only. */
export function Backup() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  async function restore() {
    setBusy(true);
    try { const r = await api.restore(file!); setDone(r.safetyCopy); setFile(null); } catch (e) { setNote(why(e)); } finally { setBusy(false); }
  }
  return (
    <Page eyebrow="Backup" title="The spare kit" note={note} clear={() => setNote(null)} back="settings">
      <Card>
        <h3>Save a copy</h3>
        <p className="muted top-gap-sm">One file with your messages, replies, tasks, study notes, food and settings. It isn't locked, so keep it somewhere private. Sign-ins and paired phones aren't in it.</p>
        <div className="top-gap"><a className="btn btn-primary btn-md" href="/api/backup" download>Download backup</a></div>
      </Card>
      <Card>
        <h3>Bring a copy back</h3>
        <p className="muted top-gap-sm">This replaces what's in Aide now. A safety copy of today's data is saved first.</p>
        <input ref={input} type="file" accept=".json,application/json" className="visually-hidden" tabIndex={-1} aria-label="Backup file"
          onChange={(e) => { setFile(e.target.files?.[0] ?? null); setDone(null); e.target.value = ""; }} />
        {done && <p className="top-gap-sm" role="status">Restored. What was here before is saved on the laptop: server\data\backups\{done}</p>}
        <div className="row top-gap">
          {busy ? <BallSpinner label="Restoring…" /> : file ? (
            <>
              <p>Replace everything with {file.name}?</p>
              <Button variant="danger" onClick={restore}>Replace everything</Button>
              <Button variant="ghost" onClick={() => setFile(null)}>Cancel</Button>
            </>
          ) : <Button onClick={() => input.current?.click()}>Choose a backup file</Button>}
        </div>
      </Card>
    </Page>
  );
}
