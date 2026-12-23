import { useEffect, useState } from "react";
import { api, type Rules as RulesData } from "../../app/api";
import { Loaded, Page, why } from "../../app/ScreenBits";
import { useLoad } from "../../app/useLoad";
import { Button, Card, TextArea } from "../../design/components";

const KINDS = [["auto", "Auto-handle", "Simple replies. Only these can ever be sent automatically, if you switch that on."],
  ["ask", "Ask first", "Always waits for you."], ["never", "Never", "Aide declines or leaves these alone."]] as const;
const lines = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);

/** Which kinds of message go where. The fixed safety rules are shown but can't be changed. */
export function Rules() {
  const q = useLoad(api.rules);
  const [t, setT] = useState({ auto: "", ask: "", never: "" });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const show = (r: RulesData) => setT({ auto: r.auto.join("\n"), ask: r.ask.join("\n"), never: r.never.join("\n") });
  useEffect(() => { if (q.data) show(q.data); }, [q.data]);
  return (
    <Page eyebrow="Rules" title="Laws of the game" note={note} clear={() => setNote(null)} back="settings">
      <Loaded q={q} label="Reading the rule book…">{(r) => (
        <>
          <form className="stack" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try { q.setData(await api.saveRules({ auto: lines(t.auto), ask: lines(t.ask), never: lines(t.never) })); setNote("Saved. New drafts will follow these."); } catch (err) { setNote(why(err)); } finally { setBusy(false); }
          }}>
            {KINDS.map(([k, label, hint]) => <Card key={k}><TextArea label={label} hint={`${hint} One per line.`} rows={Math.max(3, lines(t[k]).length + 1)} value={t[k]} onChange={(e) => setT({ ...t, [k]: e.target.value })} /></Card>)}
            <Button type="submit" variant="primary" disabled={busy}>Save</Button>
          </form>
          <Card><h3>Always on</h3><p className="muted small top-gap-sm">These can't be switched off.</p><ul className="plain-list">{r.hardRules.map((x) => <li key={x}>{x}</li>)}</ul></Card>
        </>
      )}</Loaded>
    </Page>
  );
}
