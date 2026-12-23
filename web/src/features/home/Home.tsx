import { api, type Deadline } from "../../app/api";
import { useLoad } from "../../app/useLoad";
import { Badge, BallSpinner, Button, Card, EmptyState, Icon, ListRow, Overs, Scoreboard } from "../../design/components";
import { Quiet } from "./Quiet";
import { dueLabel, fmtMinutes } from "../../app/format";

/** Home: the day's scoreboard, what needs you, and what's due. */
export function Home({ go }: { go: (r: "approvals" | "tasks" | "setup" | "study") => void }) {
  const brief = useLoad(api.brief, true);
  const stats = useLoad(api.stats, true);
  if (brief.error) return <LoadError message={brief.error} onRetry={() => { brief.reload(); stats.reload(); }} />;
  if (!brief.data) return <div className="screen-loading"><BallSpinner label="Walking out to bat…" /></div>;
  const b = brief.data;
  const s = stats.data;
  const studyDone = b.study.filter((x) => x.done).length;
  const hm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const due: Deadline[] = [...b.overdue, ...b.today, ...b.tomorrow];

  return (
    <div className="screen">
      <header className="screen-head">
        <p className="eyebrow">{new Date(b.date + "T00:00").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
        <h1>{b.headline}</h1>
        <nav className="row" aria-label="Quick actions">
          <a className="btn btn-secondary btn-sm" href="#/talk"><Icon name="mic" size={16} />Talk</a>
          <a className="btn btn-secondary btn-sm" href="#/search"><Icon name="search" size={16} />Search</a>
          <a className="btn btn-secondary btn-sm" href="#/food">Food{b.foodOpen ? ` (${b.foodOpen})` : ""}</a>
        </nav>
      </header>

      {b.problems.map((p) => (
        <Card key={p.title}><h3>{p.title}</h3><p className="muted top-gap-sm">{p.text} On your laptop: Settings, then {p.where}.</p></Card>
      ))}

      <Scoreboard title="Today's innings" scores={[
        { label: "To review", value: String(b.pending), sub: b.snoozed ? `${b.snoozed} later` : undefined },
        { label: "Handled", value: String(s?.handledToday ?? 0), sub: `${b.handledYesterday} yesterday` },
        { label: "Time saved", value: fmtMinutes(s?.timeSavedMinutes ?? 0) },
        { label: "Streak", value: String(s?.streakDays ?? 0), sub: (s?.streakDays ?? 0) === 1 ? "day" : "days" },
      ]} />

      {b.pending > 0 && (
        <Card seam>
          <div className="row-between">
            <div>
              <h3>{b.pending === 1 ? "1 reply is waiting" : `${b.pending} replies are waiting`}</h3>
              <p className="muted">Nothing goes until you say so.</p>
            </div>
            <Button variant="primary" icon="send" onClick={() => go("approvals")}>Review</Button>
          </div>
          {b.urgent.length > 0 && (
            <div className="stack-sm top-gap">
              {b.urgent.map((a) => (
                <ListRow key={a.id} title={a.from} subtitle={a.original}
                  trailing={<Badge tone="ball">Urgent</Badge>} />
              ))}
            </div>
          )}
        </Card>
      )}

      {(b.exams.length > 0 || b.quizDue > 0) && (
        <Card>
          <div className="row-between">
            <h3>Exams</h3>
            <Button size="sm" onClick={() => go("study")}>{b.quizDue ? `Quiz: ${b.quizDue} due` : "Study"}</Button>
          </div>
          {b.exams.map((e) => (
            <ListRow key={e.title + e.date} title={e.title} subtitle={dueLabel({ dueDate: e.date, dueTime: e.time })}
              trailing={<Badge tone={e.days <= 3 ? "ball" : "neutral"}>{e.days === 0 ? "Today" : e.days === 1 ? "1 day" : `${e.days} days`}</Badge>} />
          ))}
        </Card>
      )}

      {b.calendar.length > 0 && (
        <Card>
          <h3>On your calendar</h3>
          {b.calendar.map((e, i) => (
            <ListRow key={i} title={e.title}
              subtitle={`${e.start.slice(0, 10) <= b.date ? "Today" : "Tomorrow"}, ${e.allDay ? "all day" : `${hm(e.start)} to ${hm(e.end)}`}`} />
          ))}
        </Card>
      )}

      {b.study.length > 0 && (
        <Card>
          <div className="row-between">
            <h3>Study today</h3>
            <span className="muted small">{studyDone} of {b.study.length} sessions</span>
          </div>
          <Overs done={studyDone} total={b.study.length} label="Study sessions today" />
          <ul className="plain-list">
            {b.study.map((x, i) => (
              <li key={i} className={x.done ? "done" : undefined}>
                {x.subject}{x.topic ? ` · ${String(x.topic)}` : ""} <span className="muted">({fmtMinutes(x.minutes)}{x.at && !x.done ? `, fits at ${hm(`${b.date}T${x.at}`)}` : ""})</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <div className="row-between">
          <h3>Coming up</h3>
          <Button variant="ghost" size="sm" onClick={() => go("tasks")}>All tasks</Button>
        </div>
        {due.length === 0 && b.thisWeek.length === 0 ? (
          <EmptyState icon="calendar" title="A clear fixture list">Nothing due this week.</EmptyState>
        ) : (
          <div className="stack-sm">
            {[...due, ...b.thisWeek].slice(0, 6).map((d) => (
              <ListRow key={d.id} title={d.title} subtitle={dueLabel(d)}
                trailing={<Badge tone={d.kind === "exam" ? "ball" : "neutral"}>{d.kindLabel}</Badge>} />
            ))}
          </div>
        )}
      </Card>

      <Quiet quiet={b.quiet} onChange={(quiet) => brief.setData((x) => x && { ...x, quiet })} />
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="screen">
      <EmptyState icon="stumps" title="Rain stopped play">{message}</EmptyState>
      <div className="center"><Button icon="refresh" onClick={onRetry}>Try again</Button></div>
    </div>
  );
}
