import { api, type SetupCheck } from "../../app/api";
import { useLoad } from "../../app/useLoad";
import { Badge, BallSpinner, Button, Card, Overs } from "../../design/components";
import { LoadError } from "../home/Home";

const STATUS: Record<SetupCheck["status"], { tone: "success" | "warn" | "neutral"; label: string }> = {
  ok: { tone: "success", label: "Ready" }, todo: { tone: "warn", label: "To do" }, later: { tone: "neutral", label: "Coming" },
};

/** Setup: every piece Aide needs, checked live, with the next step for anything not ready. */
export function Setup({ back }: { back: () => void }) {
  const q = useLoad(api.setup);
  if (q.error && !q.data) return <LoadError message={q.error} onRetry={q.reload} />;
  if (!q.data) return <div className="screen-loading"><BallSpinner label="Inspecting the pitch…" /></div>;
  const { checks, ready, needed } = q.data;
  return (
    <div className="screen">
      <header className="screen-head">
        <p className="eyebrow">Setup</p>
        <h1>{ready === needed ? "Ready to play" : `${ready} of ${needed} ready`}</h1>
        <Overs done={ready} total={needed} label="Setup steps ready" />
      </header>
      <div className="stack">
        {checks.map((c) => (
          <Card key={c.id} className={c.status === "later" ? "setup-later" : undefined}>
            <div className="row-between">
              <h3>{c.title}</h3>
              <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
            </div>
            <p className="muted top-gap-sm">{c.detail}</p>
            {c.steps.length > 0 && (
              <ol className="steps">{c.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            )}
          </Card>
        ))}
      </div>
      <div className="row center top-gap">
        <Button icon="refresh" onClick={() => q.reload()}>Check again</Button>
        <Button variant="ghost" onClick={back}>Back to settings</Button>
      </div>
    </div>
  );
}
