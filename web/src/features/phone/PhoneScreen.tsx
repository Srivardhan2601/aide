import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { PairingCode, PhoneAccess } from "../../api/schema";
import { clock, dayName } from "../../app/format";
import { Link } from "../../app/route";
import { Loading } from "../../app/ui";
import type { Actions } from "../../app/useAide";
import { useLoad } from "../../app/useLoad";
import { Badge, BallSpinner, Button, Card, IconButton, ListRow } from "../../design/components";

/** On the laptop: turn phone access on, pair a phone, remove one. */
export function PhoneScreen({ actions }: { actions: Actions }) {
  const { value, error, reload } = useLoad(api.phone);
  const [latest, setLatest] = useState<PhoneAccess | null>(null); // the answer to the last button
  const p = latest ?? value;
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<PairingCode | null>(null);

  // While a code is showing, notice when the phone has used it, and hide it once it runs out.
  const paired = p?.devices.length ?? 0;
  useEffect(() => {
    if (!code) return;
    const poll = setInterval(() => {
      if (new Date(code.expires).getTime() < Date.now()) { setCode(null); return; }
      api.phone().then((now) => {
        setLatest(now);
        if (now.devices.length > paired) { setCode(null); actions.say("Phone paired"); }
      }).catch(() => {});
    }, 3000);
    return () => clearInterval(poll);
  }, [code, paired, actions]);

  async function act(work: () => Promise<PhoneAccess | void>) {
    setBusy(true);
    try { const now = await work(); if (now) setLatest(now); }
    catch (e) { actions.say(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  if (!p) return <Loading error={error} onRetry={reload} />;
  const on = p.state === "on";

  return (
    <>
      <header className="screen-head">
        <Link to="/settings" className="text-link">Back to Settings</Link>
        <h1>Phone</h1>
        <p className="muted">Use Aide on your phone from any Wi-Fi or mobile data. It still runs only on this laptop, so the laptop must be on and awake.</p>
      </header>

      <Card seam={!on} className="phone-step">
        <div className="section-head">
          <h2>1. This laptop</h2>
          <Badge tone={on ? "success" : "warn"}>{on ? "On" : "Off"}</Badge>
        </div>
        <p className="muted">{p.detail}</p>
        {p.state === "missing" && (
          <p>Get Tailscale (free for personal use) from <a href="https://tailscale.com/download" target="_blank" rel="noreferrer">tailscale.com/download</a>, install it and sign in.</p>
        )}
        {p.problem && <p className="field-error" role="alert">{p.problem}</p>}
        {p.problemUrl && <p><a href={p.problemUrl} target="_blank" rel="noreferrer">Open the Tailscale page</a></p>}
        {!on && (
          <p className="hint">Turning this on gets a security certificate for this laptop's Tailscale name, and certificate names are listed publicly. Only the name is: nobody outside your Tailscale account can open Aide.</p>
        )}
        <div className="wrap">
          {on ? <Button disabled={busy} onClick={() => { setCode(null); void act(api.phoneOff); }}>Turn off</Button>
            : p.state === "off" ? <Button variant="primary" disabled={busy} onClick={() => act(api.phoneOn)}>Turn on phone access</Button>
            : <Button icon="refresh" disabled={busy} onClick={() => act(api.phone)}>Check again</Button>}
          {busy && <BallSpinner label="Asking Tailscale…" />}
        </div>
      </Card>

      {on && (
        <Card seam className="phone-step">
          <h2>2. Your phone</h2>
          <ol className="plain-list">
            <li>Install Tailscale from the App Store or Play Store. Sign in with the same account as this laptop.</li>
            <li>Scan this with the camera, or open <strong className="address">{p.url}</strong>. The first time can take a minute.</li>
          </ol>
          <img className="qr" src="/api/phone/qr.svg" alt="QR code for opening Aide on your phone" />
          <ol className="plain-list" start={3}>
            <li>Enter a pairing code on the phone.</li>
            <li>Add Aide to your home screen from the browser menu. If it asks for a code again there, make a new one.</li>
          </ol>
          <div>
            {code ? (
              <div className="pair-code" role="status">
                <span className="hint">Type this on your phone</span>
                <strong>{code.pin.slice(0, 3)} {code.pin.slice(3)}</strong>
                <span className="hint">Works once, until {clock(new Date(code.expires))}</span>
              </div>
            ) : (
              <Button variant="primary" disabled={busy} onClick={() => act(async () => setCode(await api.phoneCode()))}>Pair a phone</Button>
            )}
          </div>
        </Card>
      )}

      {p.devices.length > 0 && (
        <Card>
          <h2>Paired phones</h2>
          {p.devices.map((d) => (
            <ListRow key={d.id} title={d.name} subtitle={`Paired ${dayName(new Date(d.created))}`}
              trailing={<IconButton icon="close" label={`Remove ${d.name}`} disabled={busy}
                onClick={() => act(async () => { await api.removePhone(d.id); actions.say(`${d.name} can't use Aide any more.`); return api.phone(); })} />} />
          ))}
        </Card>
      )}
    </>
  );
}
