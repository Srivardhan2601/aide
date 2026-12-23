import { useState } from "react";
import { api } from "../../api/client";
import { ConfirmSheet, Loading } from "../../app/ui";
import type { Actions } from "../../app/useAide";
import { useLoad } from "../../app/useLoad";
import { Card, Select, Switch } from "../../design/components";

export function AutoSendSection({ actions, laptop }: { actions: Actions; laptop: boolean }) {
  const { value: a, error, reload } = useLoad(api.autoSend);
  const [asking, setAsking] = useState(false);
  if (!a) return <Loading error={error} onRetry={reload} />;
  const save = async (change: Parameters<typeof api.editAutoSend>[0]) => {
    await actions.run(() => api.editAutoSend(change));
    await reload();
  };
  return (
    <Card>
      <Switch label="Send simple replies without asking" checked={a.enabled} disabled={!laptop} onChange={(on) => (on ? setAsking(true) : void save({ enabled: false }))}
        hint={laptop ? "Only high-confidence, non-urgent replies to people you've replied to before." : "You can only change this on your laptop."} />
      {a.enabled && laptop && (
        <Select label="At most, per day" value={String(a.dailyCap)} hint={`${a.sentToday} sent today`}
          options={[...new Set([5, 10, 20, 50, a.dailyCap])].sort((x, y) => x - y).map((n) => ({ value: String(n), label: String(n) }))}
          onChange={(e) => void save({ dailyCap: Number(e.target.value) })} />
      )}
      <ConfirmSheet open={asking} title="Send without asking?" action="Turn it on" onClose={() => setAsking(false)} onConfirm={() => void save({ enabled: true })}>
        Aide will send some replies without your OK. You get at least a minute to undo each one. Money, deadlines, plans and emotional messages always wait for you.
      </ConfirmSheet>
    </Card>
  );
}
