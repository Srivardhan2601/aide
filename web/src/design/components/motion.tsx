// Cricket motion. Each effect carries meaning, not just decoration:
//   BallSpinner  - Claude is working (a spinning ball, seam and all)
//   SixHit       - a reply was approved: the ball is hit out of the card
//   UndoDelivery - the undo window, as a ball rolling down the pitch to the stumps
//   Stumps       - the queue is clear: the bails fly off
//   ScoreFlip    - a number changed: it flips like an old ground scoreboard
//   ThirdUmpire  - a draft is being redone: the TV umpire's replay lines scan over it
//   .card-left-alone (CSS) - a reply was skipped: the card is left alone, ducking away under the ball
// All of it is switched off by prefers-reduced-motion (see motion.css).
import { useEffect, useRef, type ReactNode } from "react";

export function CricketBall({ size = 18 }: { size?: number }) {
  return <span className="cball" style={{ width: size, height: size }} aria-hidden="true" />;
}

export function BallSpinner({ label = "Working…" }: { label?: string }) {
  return (
    <span className="ball-spinner" role="status">
      <CricketBall size={20} />
      <span>{label}</span>
    </span>
  );
}

/** Render while `play` is true (e.g. right after Approve). Position it inside a `position: relative` box. */
export function SixHit({ play }: { play: boolean }) {
  if (!play) return null;
  return (
    <span className="six-hit" aria-hidden="true">
      <CricketBall size={22} />
    </span>
  );
}

/** The undo window as a delivery: the ball rolls from the bowler to the stumps in `seconds`.
    Undo stops it; when it reaches the stumps, `onDone` fires (the reply goes). */
export function UndoDelivery({
  seconds,
  children,
  onUndo,
  onDone,
}: { seconds: number; children: ReactNode; onUndo: () => void; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => done.current(), seconds * 1000);
    return () => clearTimeout(t);
  }, [seconds]);
  return (
    <div className="toast undo-delivery" role="status">
      <div className="undo-text">
        <span>{children}</span>
        <span className="pitch-strip" aria-hidden="true" style={{ ["--dur" as string]: `${seconds}s` }}>
          <span className="pitch-roll"><CricketBall size={12} /></span>
          <span className="pitch-stumps" />
        </span>
      </div>
      <button type="button" className="toast-action" onClick={onUndo}>Undo</button>
    </div>
  );
}

/** Three stumps and two bails. With `fly`, the bails pop off (play it once, when the last item is cleared). */
export function Stumps({ fly, size = 56 }: { fly?: boolean; size?: number }) {
  return (
    <svg className={fly ? "stumps stumps-fly" : "stumps"} width={size} height={size} viewBox="0 0 56 56" aria-hidden="true">
      <rect className="bail bail-l" x="13" y="12" width="14" height="4" rx="2" />
      <rect className="bail bail-r" x="29" y="12" width="14" height="4" rx="2" />
      <g className="stump-set">
        <rect x="14" y="17" width="5" height="33" rx="2.5" />
        <rect x="25.5" y="17" width="5" height="33" rx="2.5" />
        <rect x="37" y="17" width="5" height="33" rx="2.5" />
      </g>
    </svg>
  );
}

/** A value that flips in when it changes (keyed by the value, so each new number animates once). */
export function ScoreFlip({ value }: { value: string }) {
  return (
    <span className="score-flip" key={value}>
      {value}
    </span>
  );
}

/** While `reviewing`, the draft underneath is covered by the TV umpire's replay: scan lines and a
    "Third umpire" label. The text stays readable to screen readers; the status line says what's happening. */
export function ThirdUmpire({ reviewing, label = "Third umpire reviewing…", children }: {
  reviewing: boolean; label?: string; children: ReactNode;
}) {
  return (
    <div className={reviewing ? "third-umpire reviewing" : "third-umpire"} aria-busy={reviewing}>
      {children}
      {reviewing && (
        <div className="tu-overlay">
          <span className="tu-label" role="status"><CricketBall size={12} />{label}</span>
        </div>
      )}
    </div>
  );
}
