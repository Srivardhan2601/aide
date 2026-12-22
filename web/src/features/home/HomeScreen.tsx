import { dueText, greeting, minutes, when } from "../../app/format";
import { Link } from "../../app/route";
import type { Actions, Data } from "../../app/useAide";
import type { Deadline } from "../../api/schema";
import { Badge, Card, Checkbox, EmptyState, Overs, Scoreboard } from "../../design/components";
import { ApprovalCard, SendingReply } from "../approvals/ApprovalCard";
import { isConnected, nextExam } from "../approvals/helpers";

export function HomeHero({ data }: { data: Data }) {
  const { profile, brief, stats } = data;
  return (
    <div className="hero">
      <p className="hero-kicker">{greeting()}</p>
      <h1>{profile.formOfAddress || profile.name || "Welcome"}</h1>
      <p className="hero-sub">{brief.headline}</p>
      <Scoreboard title="Today" scores={[
        { label: "Replies handled", value: String(stats.handledToday) },
        { label: "Time saved", value: String(stats.timeSavedMinutes), sub: "min" },
        { label: "Streak", value: String(stats.streakDays), sub: stats.streakDays === 1 ? "day" : "days" },
      ]} />
    </div>
  );
}

export function HomeScreen({ data, actions }: { data: Data; actions: Actions }) {
  const { pending, sending, brief } = data;
  // Urgent first; otherwise whoever has waited longest.
  const next = pending.find((a) => a.urgent) ?? pending[0];
  return (
    <>
      {brief.quiet.active && brief.quiet.until && (
        <p className="banner" role="status">Quiet mode until {when(brief.quiet.until)}. {brief.quiet.held} waiting.</p>
      )}
      <SetupNudge setup={data.setup} />
      <section className="stack" aria-labelledby="next">
        <div className="section-head">
          <h2 id="next">Next reply</h2>
          {pending.length > 1 && <Link to="/approvals" className="text-link">See all {pending.length}</Link>}
        </div>
        {sending.map((a) => <SendingReply key={`${a.id}-${a.sendAt}`} approval={a} actions={actions} />)}
        {next ? (
          <ApprovalCard key={next.id} approval={next} actions={actions} seam connected={isConnected(next, data.health)}
            examDate={nextExam(brief)} />
        ) : sending.length === 0 && (
          <Card><EmptyState title="Nothing to review">New messages show up here with a reply ready to check.</EmptyState></Card>
        )}
      </section>
      {brief.study.length > 0 && <Study sessions={brief.study} actions={actions} />}
      <ComingUp data={data} actions={actions} />
    </>
  );
}

/** One line until everything is connected; louder when something that worked has stopped. */
function SetupNudge({ setup }: { setup: Data["setup"] }) {
  const broken = [setup.claude, setup.gmail].find((s) => s.state === "problem");
  if (broken) return <p className="banner banner-bad" role="alert">{broken.detail} <Link to="/setup">Fix it in Setup</Link></p>;
  const left = [setup.claude, setup.about].filter((s) => s.state !== "done").length + (setup.gmail.state === "connected" ? 0 : 1);
  if (!left) return null;
  return <p className="banner">{left === 1 ? "1 thing" : `${left} things`} left to set up. <Link to="/setup">Open Setup</Link></p>;
}

function Study({ sessions, actions }: { sessions: Data["brief"]["study"]; actions: Actions }) {
  const left = sessions.filter((s) => !s.done).reduce((n, s) => n + s.minutes, 0);
  return (
    <section className="stack" aria-labelledby="study">
      <div className="section-head">
        <h2 id="study">Today's study</h2>
        <span className="muted">{left ? `${minutes(left)} left` : "All done"}</span>
      </div>
      <Card>
        <Overs label="Study sessions today" done={sessions.filter((s) => s.done).length} total={sessions.length} />
        {sessions.map((s) => (
          <Checkbox key={s.id} checked={s.done} label={`${s.subject}: ${s.topic} · ${minutes(s.minutes)}`}
            onChange={(done) => void actions.tickStudy(s.id, done)} />
        ))}
      </Card>
    </section>
  );
}

function ComingUp({ data: { brief }, actions }: { data: Data; actions: Actions }) {
  const late = new Set(brief.overdue.map((d) => d.id));
  const all: Deadline[] = [...brief.overdue, ...brief.today, ...brief.tomorrow, ...brief.thisWeek];
  return (
    <section className="stack" aria-labelledby="coming">
      <h2 id="coming">Coming up</h2>
      <Card>
        {all.length === 0 && <p className="muted">Nothing due in the next 7 days.</p>}
        {all.map((d) => (
          <div key={d.id} className="due">
            <Checkbox checked={false} label={d.title} onChange={() => void actions.tickDeadline(d)} />
            <span className="due-when">
              {late.has(d.id) ? <Badge tone="ball">Overdue</Badge>
                : d.kind === "exam" && <Badge tone="ball" icon="calendar">Exam</Badge>}
              <span className="muted">{dueText(d)}</span>
            </span>
          </div>
        ))}
      </Card>
    </section>
  );
}
