import { useState } from "react";
import {
  Avatar, Badge, BallSpinner, Button, Card, Checkbox, EmptyState, IconButton, ListRow, Overs, Scoreboard,
  Segmented, Select, Sheet, SixHit, Stumps, Switch, TextArea, TextField, UndoDelivery,
} from "./components";
import { useTheme, type ThemeChoice } from "./theme";

const SWATCHES = [
  ["--outfield", "Outfield grass", "Main buttons"],
  ["--ball", "Ball", "Accent, urgent, delete"],
  ["--seam", "Seam", "Stitching on the ball"],
  ["--pitch", "Pitch", "The clay strip in Undo"],
  ["--bat", "Willow", "Bat and stump wood"],
  ["--bg", "Whites", "Page background"],
  ["--board", "Scoreboard", "Stats, toasts"],
  ["--board-lit", "Numerals", "Scoreboard highlights"],
] as const;

export function DesignPage() {
  const [theme, setTheme] = useTheme();
  const [autoSend, setAutoSend] = useState(false);
  const [tone, setTone] = useState<"friendly" | "formal" | "short">("friendly");
  const [tasks, setTasks] = useState([true, true, false]);
  const [sheet, setSheet] = useState(false);
  const [draft, setDraft] = useState("Hey Rahul! Yes, I'll send the notes tonight after 9. Good luck tomorrow!");
  // The approve sequence: review -> hit (six) -> sending (undo delivery) -> sent (bails fly)
  const [phase, setPhase] = useState<"review" | "hit" | "sending" | "sent">("review");
  const [handled, setHandled] = useState(12);
  const [drafting, setDrafting] = useState(false);
  const approve = () => {
    setPhase("hit");
    setTimeout(() => setPhase((p) => (p === "hit" ? "sending" : p)), 700);
  };
  const sayChange = () => {
    setDrafting(true);
    setTimeout(() => setDrafting(false), 1600);
  };

  return (
    <div className="ds">
      <header className="ds-hero outfield">
        <div className="ds-hero-top">
          <span className="ds-brand">Aide</span>
          <Segmented<ThemeChoice>
            label="Theme"
            value={theme}
            onChange={setTheme}
            options={[{ value: "light", label: "Day" }, { value: "dark", label: "Night" }, { value: "system", label: "Auto" }]}
          />
        </div>
        <p className="ds-kicker">Good evening</p>
        <h1>Sri Vardhan</h1>
        <p className="ds-hero-sub">3 replies to review · DBMS exam in 2 days</p>
        <Scoreboard
          title="Today"
          scores={[
            { label: "Replies handled", value: String(handled) },
            { label: "Time saved", value: "36", sub: "min" },
            { label: "Unbeaten streak", value: "5", sub: "days" },
          ]}
        />
      </header>

      <main className="ds-main">
        <Section title="A reply to review" note="Tap Approve: the ball is hit for six, then rolls down the pitch while you can still undo.">
          {phase === "sent" ? (
            <Card>
              <div className="ds-cleared">
                <Stumps fly />
                <h3>All replies handled</h3>
                <p className="muted">Sent to Rahul. Back to the books.</p>
                <Button size="sm" icon="undo" onClick={() => setPhase("review")}>Play it again</Button>
              </div>
            </Card>
          ) : phase !== "sending" && (
          <Card seam className={phase === "hit" ? "card-leaving" : ""}>
            <SixHit play={phase === "hit"} />
            <div className="ds-card-head">
              <Avatar name="Rahul Mehta" />
              <div className="ds-card-who">
                <strong>Rahul Mehta</strong>
                <span className="muted ds-small">Telegram · 9:14 PM</span>
              </div>
              <Badge tone="success">High confidence</Badge>
            </div>
            <p className="ds-quote">Bro can you share the DBMS notes before tomorrow?</p>
            <TextArea label="Aide's draft" value={draft} onChange={(e) => setDraft(e.target.value)} disabled={drafting} />
            <div className="ds-actions">
              {drafting && <BallSpinner label="Drafting…" />}
              <Button variant="ghost" icon="clock">Later</Button>
              <Button variant="ghost">Skip</Button>
              <Button icon="mic" onClick={sayChange} disabled={drafting}>Say a change</Button>
              <Button variant="primary" icon="send" onClick={approve} disabled={phase !== "review" || drafting}>Approve</Button>
            </div>
          </Card>
          )}
          {phase === "sending" && (
            <UndoDelivery seconds={5} onUndo={() => setPhase("review")}
              onDone={() => { setPhase("sent"); setHandled((n) => n + 1); }}>
              Sending to Rahul…
            </UndoDelivery>
          )}
        </Section>

        <Section title="Today's study" note="Progress shown as balls in an over: done, current, still to bowl.">
          <Card>
            <div className="ds-row-between">
              <h3>Data Structures</h3>
              <Badge tone="ball" icon="calendar">Exam Thu</Badge>
            </div>
            <Overs label="Study sessions today" done={tasks.filter(Boolean).length} total={6} />
            {["Trees", "Graphs", "Hashing"].map((t, i) => (
              <Checkbox key={t} label={`${t} · 1 hr`} checked={!!tasks[i]}
                onChange={(v) => setTasks((old) => old.map((x, j) => (j === i ? v : x)))} />
            ))}
          </Card>
        </Section>

        <Section title="Colours">
          <div className="ds-swatches">
            {SWATCHES.map(([v, name, use]) => (
              <div key={v} className="ds-swatch">
                <span className="ds-chip" style={{ background: `var(${v})` }} />
                <strong>{name}</strong>
                <span className="muted ds-small">{use}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Type">
          <Card className="ds-type">
            <h1>Almanac serif for headings</h1>
            <h3>Section heading</h3>
            <p>Body text is set in a clean sans for easy reading on a phone, even in long drafts.</p>
            <p className="muted ds-small">Hints and timestamps are smaller and muted.</p>
            <p className="ds-score-sample">147 · 36 MIN · 5 DAYS</p>
          </Card>
        </Section>

        <Section title="Buttons">
          <div className="ds-wrap">
            <Button variant="primary" icon="check">Approve</Button>
            <Button icon="pencil">Edit</Button>
            <Button variant="ghost" icon="undo">Undo</Button>
            <Button variant="danger">Delete</Button>
            <Button variant="primary" disabled>Sending…</Button>
            <Button size="sm" icon="plus">Add</Button>
            <IconButton icon="search" label="Search" />
            <IconButton icon="mic" label="Talk to Aide" />
          </div>
        </Section>

        <Section title="Badges">
          <div className="ds-wrap">
            <Badge tone="success">High confidence</Badge>
            <Badge tone="warn">Ask first</Badge>
            <Badge tone="ball">Urgent</Badge>
            <Badge tone="willow" icon="book">Study</Badge>
            <Badge>Gmail</Badge>
          </div>
        </Section>

        <Section title="Forms">
          <Card className="ds-form">
            <TextField label="What should Aide call you?" defaultValue="Sri" hint="Used in every draft." />
            <TextField label="Telegram phone number" defaultValue="98765" error="That number looks too short." />
            <Select label="Speaking speed" defaultValue="normal"
              options={[{ value: "slow", label: "Slow" }, { value: "normal", label: "Normal" }, { value: "fast", label: "Fast" }]} />
            <Segmented label="Tone" value={tone} onChange={setTone}
              options={[{ value: "friendly", label: "Friendly" }, { value: "formal", label: "Formal" }, { value: "short", label: "Short" }]} />
            <Switch label="Auto-send safe replies" hint="Only simple replies to people you've replied to before."
              checked={autoSend} onChange={setAutoSend} />
            <Button onClick={() => setSheet(true)}>Open a sheet</Button>
          </Card>
        </Section>

        <Section title="Lists and empty states">
          <Card>
            <ListRow leading={<Avatar name="Professor Rao" />} title="Professor Rao" subtitle="Gmail · Please confirm Friday's review" trailing={<Badge tone="warn">Ask</Badge>} />
            <ListRow leading={<Avatar name="Mom" />} title="Mom" subtitle="Telegram · Did you eat?" trailing={<Badge tone="ball">Urgent</Badge>} />
            <ListRow leading={<Avatar name="Study Group" />} title="Study Group" subtitle="Telegram · Meet at 6 in the library?" />
          </Card>
          <Card>
            <EmptyState title="Nothing to review">Every reply is handled. Back to the books.</EmptyState>
          </Card>
        </Section>
      </main>

      <Sheet open={sheet} title="Tell Aide something" onClose={() => setSheet(false)}>
        <div className="ds-form">
          <TextField label="What's up?" placeholder="Remind me to submit the lab record Friday" />
          <Button variant="primary" onClick={() => setSheet(false)}>Add</Button>
        </div>
      </Sheet>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="ds-section">
      <h2>{title}</h2>
      {note && <p className="muted ds-small">{note}</p>}
      <div className="ds-stack">{children}</div>
    </section>
  );
}
