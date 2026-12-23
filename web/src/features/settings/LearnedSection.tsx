import { api } from "../../api/client";
import { Loading } from "../../app/ui";
import type { Actions } from "../../app/useAide";
import { useLoad } from "../../app/useLoad";
import { Button, Card } from "../../design/components";

export function LearnedSection({ actions }: { actions: Actions }) {
  const { value, error, reload } = useLoad(api.learned);
  if (!value) return <Loading error={error} onRetry={reload} />;
  return (
    <Card>
      <p className="muted">When you change a draft, Aide remembers your version and writes more like you.</p>
      {value.length === 0 && <p className="muted">Nothing learned yet.</p>}
      {value.map((l) => (
        <div key={l.id} className="learned">
          <div>
            <p className="reply-meta">{l.from}: {l.message}</p>
            <p>{l.reply}</p>
          </div>
          <Button size="sm" aria-label={`Forget the reply to ${l.from}`} onClick={async () => { await actions.run(() => api.forget(l.id)); await reload(); }}>Forget</Button>
        </div>
      ))}
    </Card>
  );
}
