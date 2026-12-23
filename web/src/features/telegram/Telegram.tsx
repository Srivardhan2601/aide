import { useEffect, useState } from "react";
import { api, type TelegramChat, type TelegramStatus } from "../../app/api";
import { useLoad } from "../../app/useLoad";
import { Badge, BallSpinner, Button, Card, Switch, TextField, Toast } from "../../design/components";
import { LoadError } from "../home/Home";

/** On the laptop: connect Telegram, then switch on the chats Aide may help with. */
export function Telegram({ back }: { back: () => void }) {
  const q = useLoad(api.telegram);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const step = q.data?.step ?? null;

  useEffect(() => { // signing in happens on the phone: watch for it, and fetch a fresh code as they run out
    if (!step) return;
    const t = setInterval(() => { api.telegram().then((s) => { q.setData(s); setTick((n) => n + 1); }).catch(() => {}); }, 2000);
    return () => clearInterval(t);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(work: () => Promise<TelegramStatus>) {
    setBusy(true);
    try { q.setData(await work()); } catch (e) { setNote(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  if (q.error && !q.data) return <LoadError message={q.error} onRetry={q.reload} />;
  if (!q.data) return <div className="screen-loading"><BallSpinner label="Checking Telegram…" /></div>;
  const t = q.data;

  return (
    <div className="screen">
      <header className="screen-head">
        <p className="eyebrow">Telegram</p>
        <h1>{t.connected ? "Your Telegram chats" : "Connect Telegram"}</h1>
      </header>

      <Card>
        <div className="row-between">
          <h3>Connection</h3>
          <Badge tone={t.connected ? "success" : "neutral"}>{t.connected ? "On" : "Off"}</Badge>
        </div>
        <p className="muted small top-gap-sm">Aide drafts only for chats you switch on. Their messages, and a little of what came before, go to Claude. Messages in your other chats are never saved or passed on. Nothing is sent until you approve it.</p>
        {t.problem && <p className="field-error top-gap-sm" role="alert">{t.problem}</p>}

        {step === "starting" && <div className="top-gap"><BallSpinner label="Asking Telegram for a code…" /></div>}
        {step === "qr" && (
          <>
            <ol className="steps">
              <li>On your phone, open Telegram, then Settings, Devices, Link Desktop Device.</li>
              <li>Point it at this code. Use Telegram's own scanner, not the camera app.</li>
            </ol>
            <img className="qr" src={`/api/telegram/qr.svg?n=${tick}`} alt="QR code for linking Aide to Telegram" />
          </>
        )}
        {step === "password" && <Password busy={busy} onSend={(p) => act(() => api.telegramPassword(p))} />}

        <div className="row top-gap">
          {t.app && !step && !t.connected && <Button variant="primary" disabled={busy} onClick={() => act(api.telegramConnect)}>Connect Telegram</Button>}
          {step && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(api.telegramConnect)}>Start again</Button>}
          {t.connected && <Button disabled={busy} onClick={() => act(api.telegramDisconnect)}>Disconnect</Button>}
        </div>
      </Card>

      {!t.connected && !step && <AppKeys saved={t.app} busy={busy} onSave={(id, hash) => act(() => api.telegramApp(id, hash))} />}
      {t.connected && <Chats onNote={setNote} />}

      <div className="center"><Button variant="ghost" onClick={back}>Back to settings</Button></div>
      <div className="toast-dock">{note && <Toast action="OK" onAction={() => setNote(null)}>{note}</Toast>}</div>
    </div>
  );
}

function Password({ busy, onSend }: { busy: boolean; onSend: (p: string) => void }) {
  const [p, setP] = useState("");
  return (
    <form className="stack top-gap" onSubmit={(e) => { e.preventDefault(); onSend(p); setP(""); }}>
      <TextField label="Your Telegram two-step password" type="password" autoComplete="off" value={p}
        hint="Sent to Telegram once to finish signing in. Aide doesn't keep it." onChange={(e) => setP(e.target.value)} />
      <Button type="submit" variant="primary" disabled={busy || !p}>Continue</Button>
    </form>
  );
}

function AppKeys({ saved, busy, onSave }: { saved: boolean; busy: boolean; onSave: (id: string, hash: string) => void }) {
  const [id, setId] = useState("");
  const [hash, setHash] = useState("");
  return (
    <Card seam={!saved}>
      <h3>{saved ? "Your app id is saved" : "First, once: your own app id"}</h3>
      <ol className="steps">
        <li>Open <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer">my.telegram.org</a> and sign in with your phone number. Telegram sends the code to your Telegram app.</li>
        <li>Choose API development tools. App title: Aide. Short name: any 5 to 32 letters. Platform: Desktop. The rest can stay empty.</li>
        <li>Copy the api_id and api_hash here. Don't share them, or that code, with anyone.</li>
      </ol>
      <p className="muted small top-gap-sm">If the site only says ERROR, turn off any VPN and try another browser.</p>
      <form className="stack top-gap" onSubmit={(e) => { e.preventDefault(); onSave(id.trim(), hash.trim()); setHash(""); }}>
        <TextField label="api_id" inputMode="numeric" autoComplete="off" value={id} onChange={(e) => setId(e.target.value)} />
        <TextField label="api_hash" type="password" autoComplete="off" value={hash} onChange={(e) => setHash(e.target.value)} />
        <Button type="submit" variant={saved ? "secondary" : "primary"}
          disabled={busy || !/^\d{4,12}$/.test(id.trim()) || !/^[0-9a-f]{32}$/i.test(hash.trim())}>{saved ? "Replace" : "Save"}</Button>
      </form>
    </Card>
  );
}

function Chats({ onNote }: { onNote: (t: string) => void }) {
  const q = useLoad(api.telegramChats);
  const [find, setFind] = useState("");
  const [saving, setSaving] = useState<string | null>(null);

  async function choose(c: TelegramChat, on: boolean) {
    setSaving(c.id);
    try {
      await api.telegramChoose(c.id, on);
      q.setData((l) => (l ?? []).map((x) => (x.id === c.id ? { ...x, on } : x)));
    } catch (e) { onNote(e instanceof Error ? e.message : String(e)); } finally { setSaving(null); }
  }

  const all = q.data ?? [];
  const shown = all.filter((c) => c.name.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <Card>
      <h3>Chats Aide helps with</h3>
      <p className="muted small top-gap-sm">{all.filter((c) => c.on).length} on. Aide drafts from here on, plus anything you haven't read yet. Groups and bots aren't included.</p>
      {!q.data ? (q.error ? <p className="field-error" role="alert">{q.error}</p> : <div className="top-gap"><BallSpinner label="Fetching your chats…" /></div>) : (
        <div className="top-gap">
          {all.length > 8 && <TextField label="Find" value={find} onChange={(e) => setFind(e.target.value)} />}
          {shown.map((c) => <Switch key={c.id} label={c.name} checked={c.on} disabled={saving !== null} onChange={(v) => choose(c, v)} />)}
          {shown.length === 0 && <p className="muted">No chats found.</p>}
        </div>
      )}
      {q.error && <Button size="sm" icon="refresh" onClick={() => q.reload()}>Try again</Button>}
    </Card>
  );
}
