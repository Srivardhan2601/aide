import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { pushState, turnPushOff, turnPushOn, type PushState } from "../../app/push";
import type { Actions } from "../../app/useAide";
import { Button, Card, Switch } from "../../design/components";

const WHY: Partial<Record<PushState, string>> = {
  blocked: "Notifications are blocked for Aide. Allow them in your browser or phone settings, then come back.",
  "install-first": "On an iPhone, add Aide to your Home Screen first (Share, then Add to Home Screen) and open it from there.",
  unsupported: "This browser can't show Aide's notifications.",
};

/** Notifications for this device only; each phone or laptop switches its own on. */
export function Notifications({ actions }: { actions: Actions }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setState, () => setState("unsupported")); }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try { await work(); } catch (e) { actions.say(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  return (
    <Card>
      {state && WHY[state] ? <p className="muted">{WHY[state]}</p> : state && (
        <>
          <Switch checked={state === "on"} disabled={busy} label="Tell this device when a reply needs me"
            hint="Works with Aide closed. Shows who it's for, never the message. Quiet mode lets only urgent ones through."
            onChange={(v) => run(async () => setState(await (v ? turnPushOn() : turnPushOff())))} />
          {state === "on" && (
            <Button size="sm" disabled={busy} onClick={() => run(async () => { await api.pushTest(); actions.say("Test sent."); })}>
              Send a test
            </Button>
          )}
        </>
      )}
    </Card>
  );
}
