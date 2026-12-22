import { useState } from "react";
import { api } from "../../api/client";
import type { Quiet } from "../../api/schema";
import { when } from "../../app/format";
import type { Actions } from "../../app/useAide";
import { Button, Card, TextField } from "../../design/components";

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000);
function tomorrowMorning() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 8);
}

export function QuietSection({ quiet, actions }: { quiet: Quiet; actions: Actions }) {
  const saved = quiet.allow.join(", ");
  const [allow, setAllow] = useState(saved);
  const until = (d: Date | null) => void actions.run(() => api.quiet({ until: d && d.toISOString() }));
  return (
    <Card>
      <div className="form">
        {quiet.active && quiet.until ? (
          <div className="section-head">
            <p><strong>On until {when(quiet.until)}.</strong> {quiet.held} {quiet.held === 1 ? "reply" : "replies"} waiting.</p>
            <Button onClick={() => until(null)}>End now</Button>
          </div>
        ) : (
          <>
            <p className="muted">For study time. Aide keeps drafting and counts what's waiting. Urgent messages, and anyone you list below, still stand out.</p>
            <div className="wrap">
              <Button onClick={() => until(inHours(1))}>1 hour</Button>
              <Button onClick={() => until(inHours(3))}>3 hours</Button>
              <Button onClick={() => until(tomorrowMorning())}>Until morning</Button>
            </div>
          </>
        )}
        <TextField label="Always let through" hint="Names, separated by commas" placeholder="Mom, Professor" value={allow} onChange={(e) => setAllow(e.target.value)} />
        {allow !== saved && (
          <div className="form-actions">
            <Button variant="primary" onClick={async () => {
              const names = allow.split(",").map((n) => n.trim()).filter(Boolean);
              if (await actions.run(() => api.quiet({ allow: names }))) { setAllow(names.join(", ")); actions.say("Saved"); }
            }}>Save</Button>
          </div>
        )}
      </div>
    </Card>
  );
}
