import { useEffect, useState, type ReactNode } from "react";
import { api } from "../../api/client";
import type { GmailSetup, SetupStep } from "../../api/schema";
import { when } from "../../app/format";
import { Link } from "../../app/route";
import { ConfirmSheet } from "../../app/ui";
import type { Actions, Data } from "../../app/useAide";
import { useLoad } from "../../app/useLoad";
import { Badge, BallSpinner, Button, Card } from "../../design/components";
import { AboutForm } from "../settings/AboutForm";
import { FileButton } from "./FileButton";

export function SetupScreen({ data, actions }: { data: Data; actions: Actions }) {
  const { setup, profile } = data;
  const { laptop } = data.health;
  return (
    <>
      <header className="screen-head">
        <Link to="/settings" className="text-link">Back to Settings</Link>
        <h1>Setup</h1>
        <p className="muted">Each part is checked live. Do them in any order.</p>
      </header>
      <ClaudeStep setup={setup.claude} />
      <Step title="About you" state={setup.about.state} detail={setup.about.detail}>
        {setup.about.state !== "done" && <AboutForm profile={profile} actions={actions} />}
      </Step>
      <GmailStep gmail={setup.gmail} actions={actions} laptop={laptop} />
      {laptop && <PhoneStep />}
      <Step title="Your Aide 1 data" state={setup.data.state} detail={setup.data.detail}>
        {setup.data.state === "todo" && laptop && (
          <details>
            <summary>How to bring it over</summary>
            <p className="hint">Open a terminal in the <code>server</code> folder and run:</p>
            <p><code>.venv\Scripts\python -m aide.import_aide1</code></p>
          </details>
        )}
      </Step>
    </>
  );
}

const BADGE = {
  done: <Badge tone="success" icon="check">Ready</Badge>,
  todo: <Badge tone="warn">To do</Badge>,
  problem: <Badge tone="ball">Needs fixing</Badge>,
};

function Step({ title, state, detail, children }: { title: string; state: SetupStep["state"]; detail: string; children?: ReactNode }) {
  return (
    <Card aria-label={title}>
      <div className="section-head"><h2>{title}</h2>{BADGE[state]}</div>
      <div className="form">
        <p role="status">{detail}</p>
        {children}
      </div>
    </Card>
  );
}

function ClaudeStep({ setup }: { setup: SetupStep }) {
  const { value: checked, error, reload } = useLoad(api.checkClaude); // a real check with Claude, each time you open Setup
  const [busy, setBusy] = useState(false);
  const now = error ? { state: "problem" as const, detail: error } : checked ?? setup;
  return (
    <Step title="Claude" state={now.state} detail={now.detail}>
      {now.state !== "done" && (
        <details open={now.state === "todo"}>
          <summary>How to add your key</summary>
          <ol className="plain-list">
            <li>Create a key at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a> and copy it.</li>
            <li>In Windows, press Start, type "environment variables" and open <strong>Edit environment variables for your account</strong>.</li>
            <li>Choose New. Name: <code>ANTHROPIC_API_KEY</code>. Value: your key.</li>
            <li>In the Start menu, open <strong>Stop Aide</strong>, then <strong>Aide</strong>.</li>
          </ol>
          <p className="hint">Aide never asks for the key here, and never stores it.</p>
        </details>
      )}
      <div><Button size="sm" disabled={busy} onClick={async () => { setBusy(true); await reload(); setBusy(false); }}>{busy ? "Checking…" : "Check again"}</Button></div>
    </Step>
  );
}

const GMAIL_STATE: Record<GmailSetup["state"], SetupStep["state"]> = {
  connected: "done", needs_file: "todo", needs_signin: "todo", waiting: "todo", problem: "problem",
};

/** Loaded once per visit: it asks Tailscale, which is too slow to do every few seconds. */
function PhoneStep() {
  const { value: p, error } = useLoad(api.phone);
  const n = p?.devices.length ?? 0;
  const ready = p?.state === "on" && n > 0;
  const detail = error ?? (!p ? "Checking…" : ready ? `On, with ${n} paired ${n === 1 ? "phone" : "phones"}.`
    : p.state === "on" ? "On, but no phone is paired yet." : p.detail);
  return (
    <Step title="Phone" state={error ? "problem" : ready ? "done" : "todo"} detail={detail}>
      <div><Link to="/phone" className="btn btn-secondary btn-sm">Open Phone</Link></div>
    </Step>
  );
}

function GmailStep({ gmail, actions, laptop }: { gmail: GmailSetup; actions: Actions; laptop: boolean }) {
  const [asking, setAsking] = useState(false);
  const { refresh } = actions;
  useEffect(() => {
    if (gmail.state !== "waiting") return;
    const t = setInterval(() => void refresh(), 1500); // notice quickly when you've signed in
    return () => clearInterval(t);
  }, [gmail.state, refresh]);

  const signIn = () => void actions.run(api.gmailSignIn);
  const file = (label: string) => (
    <FileButton label={label} onError={actions.say} onFile={(_, data) => void actions.run(() => api.gmailFile(data))} />
  );
  if (!laptop) return (
    <Step title="Gmail" state={GMAIL_STATE[gmail.state]} detail={gmail.detail}>
      <p className="hint">You can connect or disconnect Gmail on your laptop.</p>
    </Step>
  );
  return (
    <Step title="Gmail" state={GMAIL_STATE[gmail.state]} detail={gmail.detail}>
      {gmail.lastCheck && <p className="hint">Last checked {when(gmail.lastCheck)}</p>}
      {gmail.state === "needs_file" && (
        <>
          <ol className="plain-list">
            <li>In <a href="https://console.cloud.google.com" target="_blank" rel="noreferrer">Google Cloud</a>, make a project called Aide and enable the <strong>Gmail API</strong>.</li>
            <li>Set up the consent screen: External, and add your own Gmail address as a test user.</li>
            <li>Under Credentials, create an <strong>OAuth client ID</strong> of type <strong>Desktop app</strong>, then Download JSON.</li>
            <li>Add that file here.</li>
          </ol>
          <div>{file("Add the file")}</div>
        </>
      )}
      {gmail.state === "waiting" && <BallSpinner label="Waiting for Google…" />}
      {(gmail.state === "needs_signin" || gmail.state === "problem") && (
        <>
          <p className="hint">Google will say it hasn't verified this app. That's expected: it's your own. Aide can read mail and send replies, not delete anything.</p>
          <div className="wrap"><Button variant="primary" onClick={signIn}>Sign in to Google</Button>{file("Use a different file")}</div>
        </>
      )}
      {gmail.state === "connected" && <div><Button size="sm" onClick={() => setAsking(true)}>Disconnect</Button></div>}
      <ConfirmSheet open={asking} title="Disconnect Gmail?" action="Disconnect" onClose={() => setAsking(false)} onConfirm={() => void actions.run(api.gmailDisconnect)}>
        Aide stops reading new mail and can't send email replies until you sign in again.
      </ConfirmSheet>
    </Step>
  );
}
