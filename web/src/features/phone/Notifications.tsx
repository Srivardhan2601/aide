import { useEffect, useState } from "react";
import { api } from "../../app/api";
import { pushState, turnPushOff, turnPushOn, type PushState } from "../../app/push";
import { Button, Card, Switch } from "../../design/components";

const WHY: Partial<Record<PushState, string>> = {
  blocked: "Notifications are blocked for Aide. Allow them in your browser or phone settings, then come back.",
  "install-first": "On an iPhone, add Aide to your Home Screen first (Share, then Add to Home Screen) and open it from there.",
  unsupported: "This browser can't show Aide's notifications.",
};

/** Notifications for this device only; each phone or laptop switches its own on. */
export function Notifications({ onNote }: { onNote: (text: string) => void }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setState, () => setState("unsupported")); }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try { await work(); } catch (e) { onNote(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  return (
    <Card>
      <h3>Notifications on this device</h3>
      {state && WHY[state] ? <p className="muted small top-gap-sm">{WHY[state]}</p> : state && (
        <>
          <Switch checked={state === "on"} disabled={busy} label="Notify me on this device"
            hint="Replies that need you (who it's for, never the message), a morning summary, and tasks an hour before. Works with Aide closed. Quiet mode lets only urgent ones and exams through."
            onChange={(v) => run(async () => setState(await (v ? turnPushOn() : turnPushOff())))} />
          {state === "on" && (
            <Button size="sm" disabled={busy} onClick={() => run(async () => { await api.pushTest(); onNote("Test sent."); })}>
              Send a test
            </Button>
          )}
        </>
      )}
    </Card>
  );
}
