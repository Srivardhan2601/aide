import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { Rules } from "../../api/schema";
import { lines } from "../../app/format";
import { Loading } from "../../app/ui";
import type { Actions } from "../../app/useAide";
import { useLoad } from "../../app/useLoad";
import { Button, Card, TextArea } from "../../design/components";

const FIELDS = [
  { key: "auto", label: "Simple enough to handle" }, { key: "ask", label: "Always ask me first" }, { key: "never", label: "Never do" },
] as const;
type Text = Record<(typeof FIELDS)[number]["key"], string>;
const toText = (r: Rules): Text => ({ auto: r.auto.join("\n"), ask: r.ask.join("\n"), never: r.never.join("\n") });

export function RulesSection({ actions }: { actions: Actions }) {
  const { value: rules, error, reload } = useLoad(api.rules);
  const [text, setText] = useState<Text | null>(null);
  useEffect(() => { if (rules) setText(toText(rules)); }, [rules]);
  if (!rules || !text) return <Loading error={error} onRetry={reload} />;
  const saved = toText(rules);
  const changed = FIELDS.some((f) => text[f.key] !== saved[f.key]);
  const save = async () => {
    const ok = await actions.run(() => api.editRules({ auto: lines(text.auto), ask: lines(text.ask), never: lines(text.never) }));
    if (!ok) return; // keep what you typed
    await reload();
    actions.say("Rules saved");
  };
  return (
    <Card>
      <div className="form">
        <p className="muted">These guide how Aide sorts messages. One per line.</p>
        {FIELDS.map((f) => (
          <TextArea key={f.key} label={f.label} rows={6} value={text[f.key]} onChange={(e) => setText({ ...text, [f.key]: e.target.value })} />
        ))}
        {changed && <div className="form-actions"><Button variant="primary" onClick={() => void save()}>Save rules</Button></div>}
        <details>
          <summary>Safety rules that can't be changed</summary>
          <ul className="plain-list">{rules.hardRules.map((r) => <li key={r}>{r}</li>)}</ul>
        </details>
      </div>
    </Card>
  );
}
