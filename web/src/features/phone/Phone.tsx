import { useEffect, useState } from "react";
import { api, type PhoneAccess } from "../../app/api";
import { useLoad } from "../../app/useLoad";
import { Badge, BallSpinner, Button, Card, IconButton, ListRow, Toast } from "../../design/components";
import { LoadError } from "../home/Home";

type Code = { pin: string; expires: string };

/** On the laptop: turn phone access on, pair a phone, remove one. */
export function Phone({ back }: { back: () => void }) {
  const q = useLoad(api.phone);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<Code | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // While a code is showing, notice when the phone has used it, and hide it once it runs out.
  const paired = q.data?.devices.length ?? 0;
  useEffect(() => {
    if (!code) return;
    const poll = setInterval(() => {
      if (new Date(code.expires).getTime() < Date.now()) { setCode(null); return; }
      api.phone().then((p) => {
        q.setData(p);
        if (p.devices.length > paired) { setCode(null); setNote("Phone paired. It's in the team."); }
      }).catch(() => {});
    }, 3000);
    return () => clearInterval(poll);
  }, [code, paired]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(work: () => Promise<PhoneAccess | void>) {
    setBusy(true);
    try { const p = await work(); if (p) q.setData(p); }
    catch (e) { setNote(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  if (q.error && !q.data) return <LoadError message={q.error} onRetry={q.reload} />;
  if (!q.data) return <div className="screen-loading"><BallSpinner label="Checking Tailscale…" /></div>;
  const p = q.data;
  const on = p.state === "on";

  return (
    <div className="screen">
      <header className="screen-head">
        <p className="eyebrow">Phone</p>
        <h1>{on ? "Away games are on" : "Play away from home"}</h1>
        <p className="muted">Use Aide on your phone from any Wi-Fi or mobile data. It still runs only on this laptop, so the laptop must be on and awake.</p>
      </header>

      <Card seam={!on}>
        <div className="row-between">
          <h3>1. This laptop</h3>
          <Badge tone={on ? "success" : "warn"}>{on ? "On" : "Off"}</Badge>
        </div>
        <p className="muted top-gap-sm">{p.detail}</p>
        {p.state === "missing" && (
          <p className="top-gap-sm">Get Tailscale (free for personal use) from <a href="https://tailscale.com/download" target="_blank" rel="noreferrer">tailscale.com/download</a>, install it and sign in.</p>
        )}
        {p.problem && <p className="field-error top-gap-sm" role="alert">{p.problem}</p>}
        {p.problemUrl && <p className="top-gap-sm"><a href={p.problemUrl} target="_blank" rel="noreferrer">Open the Tailscale page</a></p>}
        {!on && (
          <p className="muted small top-gap-sm">Turning this on gets a security certificate for this laptop's Tailscale name, and certificate names are listed publicly. Only the name is: nobody outside your Tailscale account can open Aide.</p>
        )}
        <div className="row top-gap">
          {on ? <Button disabled={busy} onClick={() => { setCode(null); void act(api.phoneOff); }}>Turn off</Button>
            : p.state === "off" ? <Button variant="primary" disabled={busy} onClick={() => act(api.phoneOn)}>Turn on phone access</Button>
            : <Button icon="refresh" disabled={busy} onClick={() => act(api.phone)}>Check again</Button>}
          {busy && <BallSpinner label="Asking Tailscale…" />}
        </div>
      </Card>

      {on && (
        <Card seam>
          <h3>2. Your phone</h3>
          <ol className="steps">
            <li>Install Tailscale from the App Store or Play Store. Sign in with the same account as this laptop.</li>
            <li>Scan this with the camera, or open <strong className="wrap">{p.url}</strong>. The first time can take a minute.</li>
          </ol>
          <img className="qr" src="/api/phone/qr.svg" alt="QR code for opening Aide on your phone" />
          <ol className="steps" start={3}>
            <li>Enter a pairing code on the phone.</li>
            <li>Add Aide to your home screen from the browser menu. If it asks for a code again there, make a new one.</li>
          </ol>
          <div className="top-gap">
            {code ? (
              <div className="pair-code" role="status">
                <span className="muted small">Type this on your phone</span>
                <strong>{code.pin.slice(0, 3)} {code.pin.slice(3)}</strong>
                <span className="muted small">Works once, until {new Date(code.expires).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
              </div>
            ) : (
              <Button variant="primary" disabled={busy} onClick={() => act(async () => setCode(await api.phoneCode()))}>Pair a phone</Button>
            )}
          </div>
        </Card>
      )}

      {p.devices.length > 0 && (
        <Card>
          <h3>Paired phones</h3>
          {p.devices.map((d) => (
            <ListRow key={d.id} title={d.name} subtitle={`Paired ${new Date(d.created).toLocaleDateString()}`}
              trailing={<IconButton icon="close" label={`Remove ${d.name}`} disabled={busy}
                onClick={() => act(async () => { await api.removePhone(d.id); setNote(`${d.name} can't use Aide any more.`); return api.phone(); })} />} />
          ))}
        </Card>
      )}

      <div className="center"><Button variant="ghost" onClick={back}>Back to settings</Button></div>
      <div className="toast-dock">{note && <Toast action="OK" onAction={() => setNote(null)}>{note}</Toast>}</div>
    </div>
  );
}
