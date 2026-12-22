import { useState } from "react";
import type { Tone } from "../../api/client";
import { Button, Sheet, TextField } from "../../design/components";

export type Change = { tone: Tone } | { tone?: undefined; instruction: string };

const TONES: { tone: Tone; label: string }[] = [
  { tone: "shorter", label: "Shorter" }, { tone: "warmer", label: "Warmer" }, { tone: "formal", label: "More formal" },
];

type Props = { open: boolean; onClose: () => void; onChange: (c: Change) => void };

/** Ask Aide to rewrite the draft: a quick tone, or in your own words. */
export function ChangeSheet({ open, onClose, onChange }: Props) {
  const [text, setText] = useState("");
  const instruction = text.trim();
  return (
    <Sheet open={open} title="Change the draft" onClose={onClose}>
      <form className="change" onSubmit={(e) => {
        e.preventDefault();
        if (!instruction) return;
        setText("");
        onChange({ instruction });
      }}>
        <div className="change-tones">
          {TONES.map((t) => <Button key={t.tone} onClick={() => onChange({ tone: t.tone })}>{t.label}</Button>)}
        </div>
        <TextField label="Or say what to change" placeholder="Say I'll send it tonight" maxLength={300}
          value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="primary" disabled={!instruction}>Rewrite</Button>
      </form>
    </Sheet>
  );
}
