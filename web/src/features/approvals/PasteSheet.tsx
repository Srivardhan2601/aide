import { useState, type FormEvent } from "react";
import { api } from "../../api/client";
import { CHANNELS } from "../../app/format";
import type { Actions } from "../../app/useAide";
import { BallSpinner, Button, Select, Sheet, TextArea, TextField } from "../../design/components";

const APPS = Object.entries(CHANNELS).filter(([value]) => value !== "calendar").map(([value, label]) => ({ value, label }));

/** Paste a message from an app Aide can't read yet; a drafted reply joins the list. */
export function PasteSheet({ actions, onClose }: { actions: Actions; onClose: () => void }) {
  const [channel, setChannel] = useState("whatsapp");
  const [from, setFrom] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await actions.run(() => api.paste(channel, from.trim(), text.trim()));
    setBusy(false);
    if (ok) onClose(); // otherwise keep what you pasted
  };
  return (
    <Sheet open title="Paste a message" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Select label="From which app" options={APPS} value={channel} onChange={(e) => setChannel(e.target.value)} />
        <TextField label="Who sent it" value={from} maxLength={200} onChange={(e) => setFrom(e.target.value)} />
        <TextArea label="Their message" value={text} rows={4} maxLength={10_000} onChange={(e) => setText(e.target.value)} />
        <div className="form-actions">
          {busy ? <BallSpinner label="Drafting your reply…" />
            : <Button type="submit" variant="primary" disabled={!from.trim() || !text.trim()}>Draft a reply</Button>}
        </div>
      </form>
    </Sheet>
  );
}
