import { useState } from "react";
import { api } from "../../api/client";
import { Button, Card, Stumps, TextField } from "../../design/components";

/** What a new phone sees first: enter the code shown on the laptop. */
export function Pair({ onPaired }: { onPaired: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await api.pair(pin); onPaired(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); setPin(""); }
    finally { setBusy(false); }
  }
  return (
    <main className="screen">
      <header className="screen-head pair-head">
        <Stumps size={72} />
        <h1>Pair this phone</h1>
      </header>
      <Card>
        <form className="form" onSubmit={submit}>
          <TextField label="6-digit code" value={pin} error={error} inputMode="numeric" autoComplete="one-time-code"
            maxLength={6} hint="On your laptop: Aide, Settings, Phone, then Pair a phone."
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
          <Button type="submit" variant="primary" disabled={busy || pin.length !== 6}>Pair this device</Button>
        </form>
      </Card>
    </main>
  );
}
