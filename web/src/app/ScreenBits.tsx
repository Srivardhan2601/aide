import { useState, type ReactNode } from "react";
import { BallSpinner, IconButton, TextField, Toast } from "../design/components";
import { useDictation } from "./speech";
import type { useLoad } from "./useLoad";
import { LoadError } from "../features/home/Home";

export const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A screen's heading, message bar and back link. */
export function Page({ eyebrow, title, note, clear, back, children }: {
  eyebrow: string; title: string; note?: string | null; clear?: () => void; back?: string; children: ReactNode;
}) {
  return (
    <div className="screen">
      <header className="screen-head"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1></header>
      {children}
      {back && <div className="center"><a href={`#/${back}`}>Back to {back}</a></div>}
      <div className="toast-dock">{note && <Toast action="OK" onAction={clear}>{note}</Toast>}</div>
    </div>
  );
}

/** Loading and error states, then the content. */
export function Loaded<T>({ q, label, children }: { q: ReturnType<typeof useLoad<T>>; label: string; children: (d: T) => ReactNode }) {
  if (q.data) return <>{children(q.data)}</>;
  return q.error ? <LoadError message={q.error} onRetry={q.reload} /> : <div className="screen-loading"><BallSpinner label={label} /></div>;
}

/** A text box you can also speak into. */
export function SpeakField({ label, value, onChange, placeholder, hint, maxLength }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; maxLength?: number;
}) {
  const [problem, setProblem] = useState<string>();
  const [before, setBefore] = useState("");
  const mic = useDictation((t) => onChange([before, t].filter(Boolean).join(" ").slice(0, maxLength)), setProblem);
  return (
    <div className="speak-field">
      <TextField label={label} value={value} placeholder={placeholder} hint={mic.listening ? "Listening…" : hint} error={problem} maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)} />
      {mic.supported && <IconButton icon="mic" label={mic.listening ? "Stop listening" : `Speak: ${label}`} aria-pressed={mic.listening}
        onClick={() => { setProblem(undefined); if (mic.listening) mic.stop(); else { setBefore(value.trim()); mic.start(); } }} />}
    </div>
  );
}
