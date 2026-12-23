import { useEffect, useState } from "react";
import { api } from "../../app/api";
import { useLoad } from "../../app/useLoad";
import { Badge, Button, Card, ListRow, Segmented, Select, Switch, TextField, Toast } from "../../design/components";
import type { ThemeChoice } from "../../design/theme";
import { Notifications } from "../phone/Notifications";

export function Settings({ theme, setTheme, go }: {
  theme: ThemeChoice; setTheme: (t: ThemeChoice) => void; go: (r: "setup" | "phone" | "google" | "telegram" | "design") => void;
}) {
  const health = useLoad(api.health);
  const profile = useLoad(api.profile);
  const auto = useLoad(api.autosend);
  const [name, setName] = useState("");
  const [avail, setAvail] = useState("");
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (profile.data) { setName(profile.data.formOfAddress); setAvail(profile.data.availability); }
  }, [profile.data]);
  const fail = (e: unknown) => setNote(e instanceof Error ? e.message : String(e));

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    try { profile.setData(await api.saveProfile({ formOfAddress: name.trim(), availability: avail.trim() })); setNote("Saved."); }
    catch (err) { fail(err); }
  }

  const h = health.data;
  return (
    <div className="screen">
      <header className="screen-head">
        <p className="eyebrow">Settings</p>
        <h1>The pavilion</h1>
      </header>

      <Card>
        <h3>Look</h3>
        <div className="top-gap">
          <Segmented label="Theme" value={theme} onChange={setTheme} options={[
            { value: "light", label: "Day" }, { value: "dark", label: "Night" }, { value: "system", label: "Auto" },
          ]} />
        </div>
      </Card>

      <Card>
        <div className="row-between">
          <h3>Setup</h3>
          <Button size="sm" onClick={() => go("setup")}>Open checklist</Button>
        </div>
        {h && (
          <div className="stack-sm top-gap">
            <ListRow title="Drafting" subtitle={h.drafter === "claude" ? `Claude (${h.model})` : "Built-in drafts (no Claude key yet)"}
              trailing={<Badge tone={h.drafter === "claude" ? "success" : "warn"}>{h.drafter === "claude" ? "On" : "Set up"}</Badge>} />
            <ListRow title="Gmail" subtitle={h.gmail ? "Connected" : "Not connected"}
              trailing={<Badge tone={h.gmail ? "success" : "neutral"}>{h.gmail ? "On" : "Off"}</Badge>} />
            <ListRow title="Undo window" subtitle={`${h.undoSeconds} seconds after you approve`} />
          </div>
        )}
        {health.error && <p className="field-error">{health.error}</p>}
      </Card>

      {h?.laptop && (
        <Card>
          <div className="row-between">
            <div><h3>Google</h3><p className="muted small">Gmail and Calendar.</p></div>
            <Button size="sm" onClick={() => go("google")}>Google</Button>
          </div>
        </Card>
      )}

      {h?.laptop && (
        <Card>
          <div className="row-between">
            <div><h3>Telegram</h3><p className="muted small">{h.telegram ? "Connected. Pick which chats." : "Not connected."}</p></div>
            <Button size="sm" onClick={() => go("telegram")}>Telegram</Button>
          </div>
        </Card>
      )}

      {h?.laptop && (
        <Card>
          <div className="row-between">
            <div><h3>Phone</h3><p className="muted small">Use Aide on your phone, anywhere.</p></div>
            <Button size="sm" onClick={() => go("phone")}>Phone</Button>
          </div>
        </Card>
      )}

      <Notifications onNote={setNote} />

      <Card>
        <h3>More</h3>
        <ListRow title={<a href="#/people">People</a>} subtitle="Notes that shape replies to someone" />
        <ListRow title={<a href="#/rules">Rules</a>} subtitle="What waits for you, and what never goes" />
        <ListRow title={<a href="#/activity">Activity</a>} subtitle="Past replies, your week, what Aide learned" />
        {h?.laptop && <ListRow title={<a href="#/backup">Backup</a>} subtitle="Save everything, or bring it back" />}
      </Card>

      <Card>
        <h3>How Aide writes as you</h3>
        {profile.data?.needsConfirming.length ? (
          <p className="muted small">Please confirm these so drafts sound right.</p>
        ) : null}
        <form className="stack top-gap" onSubmit={saveProfile}>
          <TextField label="What people call you" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <TextField label="When you're usually free" value={avail} maxLength={200} onChange={(e) => setAvail(e.target.value)}
            hint="Drafts never promise a time for you either way." />
          <Button type="submit" variant="primary" disabled={!name.trim() || !avail.trim()}>Save</Button>
        </form>
        {profile.data && (
          <p className="muted small top-gap">{profile.data.learnedReplies} replies learned from your edits · {profile.data.exampleReplies} example replies</p>
        )}
      </Card>

      <Card>
        <h3>Auto-send</h3>
        {h && !h.laptop && <p className="muted small top-gap-sm">You can only change this on your laptop.</p>}
        {auto.data && (
          <Switch disabled={!h?.laptop} checked={auto.data.enabled} label="Let Aide send the safest replies"
            hint={`Only "Auto-handle" replies to people you've replied to before, up to ${auto.data.dailyCap} a day, still with the undo window. Sent today: ${auto.data.sentToday}.`}
            onChange={async (v) => { try { auto.setData(await api.setAutosend({ enabled: v })); } catch (e) { fail(e); } }} />
        )}
        {auto.data?.enabled && h?.laptop && (
          <Select label="At most, a day" value={String(auto.data.dailyCap)} options={[...new Set([1, 3, 5, 10, 20, 50, auto.data.dailyCap])].sort((x, y) => x - y).map((n) => ({ value: String(n), label: String(n) }))}
            onChange={async (e) => { try { auto.setData(await api.setAutosend({ dailyCap: Number(e.target.value) })); } catch (err) { fail(err); } }} />
        )}
      </Card>

      <div className="center">
        <Button variant="ghost" size="sm" onClick={() => go("design")}>Design page</Button>
      </div>

      <div className="toast-dock">{note && <Toast action="OK" onAction={() => setNote(null)}>{note}</Toast>}</div>
    </div>
  );
}
