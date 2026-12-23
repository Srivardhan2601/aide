import { useRef, useState } from "react";
import { api, type StudySubject } from "../../app/api";
import { BallSpinner, Button, IconButton, ListRow, TextArea, TextField } from "../../design/components";
import type { Act } from "./Study";

/** Notes for one subject: paste text or add a PDF. Scanned pages are read by Claude only if you agree. */
export function Notes({ subject, busy, act, onNote }: { subject: StudySubject; busy: boolean; act: Act; onNote: (t: string) => void }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [working, setWorking] = useState<string | null>(null);
  const [scan, setScan] = useState<{ file: File; pages: number } | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function send(file: File, asScan: boolean) {
    setWorking(asScan ? "Claude is reading the pages. This can take a few minutes…" : "Reading the PDF…");
    setScan(null);
    try {
      const r = await api.studyPdf(subject.id, file, asScan);
      if ("scanned" in r) setScan({ file, pages: r.pages });
      else await act(async () => r, `Added ${file.name}.`);
    } catch (e) { onNote(e instanceof Error ? e.message : String(e)); } finally { setWorking(null); }
  }

  return (
    <section>
      <h4>Notes</h4>
      {subject.notes.map((n) => (
        <ListRow key={n.id} title={n.title} subtitle={`About ${Math.max(1, Math.round(n.chars / 6)).toLocaleString()} words`}
          trailing={removing === n.id
            ? <Button size="sm" variant="danger" disabled={busy} onClick={() => act(() => api.studyRemoveNote(n.id), `Removed ${n.title}.`)}>Remove</Button>
            : <IconButton icon="close" label={`Remove ${n.title}`} onClick={() => setRemoving(n.id)} />} />
      ))}
      {scan && (
        <div className="stack-sm top-gap-sm" role="alert">
          <p>{scan.file.name} is scanned or handwritten, so there's no text to copy. Claude can read its {scan.pages} {scan.pages === 1 ? "page" : "pages"}. This uses more of your Claude credit than a quiz.</p>
          <div className="row">
            <Button size="sm" variant="primary" onClick={() => send(scan.file, true)}>Let Claude read it</Button>
            <Button size="sm" variant="ghost" onClick={() => setScan(null)}>Cancel</Button>
          </div>
        </div>
      )}
      <input ref={input} type="file" accept="application/pdf,.pdf" className="visually-hidden" tabIndex={-1} aria-label="PDF of your notes" onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) void send(f, false);
      }} />
      <div className="top-gap-sm">{working ? <BallSpinner label={working} /> : <Button size="sm" icon="plus" disabled={busy} onClick={() => input.current?.click()}>Add a PDF</Button>}</div>
      <form className="stack top-gap" onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => api.studyNote(subject.id, title.trim(), text.trim()), "Notes added.")) { setTitle(""); setText(""); }
      }}>
        <TextField label="Title (optional)" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        <TextArea label="Or paste your notes" rows={4} value={text} onChange={(e) => setText(e.target.value)}
          hint="Kept on your laptop. A quiz sends part of them to Claude to write questions." />
        <Button type="submit" disabled={busy || text.trim().length < 20}>Add notes</Button>
      </form>
    </section>
  );
}
