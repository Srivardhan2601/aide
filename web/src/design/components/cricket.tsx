// The two cricket-specific pieces: a scoreboard for numbers, and "overs" for progress.
import { ScoreFlip } from "./motion";

export type Score = { label: string; value: string; sub?: string };

/** Numbers that matter today, shown like a ground scoreboard. */
export function Scoreboard({ title, scores }: { title: string; scores: Score[] }) {
  return (
    <section className="scoreboard" aria-label={title}>
      <div className="scoreboard-title">{title}</div>
      <dl className="scoreboard-grid">
        {scores.map((s) => (
          <div key={s.label} className="score">
            <dt>{s.label}</dt>
            <dd>
              <span className="score-value"><ScoreFlip value={s.value} /></span>
              {s.sub && <span className="score-sub">{s.sub}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Progress as balls in an over: done, the current one, and the ones left.
    Works for any total (study sessions today, replies to review); wraps into overs of six. */
export function Overs({ done, total, label }: { done: number; total: number; label: string }) {
  const safeTotal = Math.max(0, Math.floor(total));
  const safeDone = Math.min(Math.max(0, Math.floor(done)), safeTotal);
  const balls = Array.from({ length: safeTotal }, (_, i) =>
    i < safeDone ? "done" : i === safeDone ? "current" : "left",
  );
  const overs: (typeof balls)[] = [];
  for (let i = 0; i < balls.length; i += 6) overs.push(balls.slice(i, i + 6));
  return (
    <div className="overs" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={safeTotal} aria-valuenow={safeDone}
      aria-valuetext={`${safeDone} of ${safeTotal} done`}>
      {overs.map((over, o) => (
        <span key={o} className="over">
          {over.map((state, i) => <span key={i} className={`ball ball-${state}`} />)}
        </span>
      ))}
    </div>
  );
}
