// One reply waiting for you: what they said, what Aide would answer, and what you can do about it.
import { useEffect, useRef, useState } from "react";
import type { Approval } from "../../api/schema";
import { channelName, when } from "../../app/format";
import type { Actions } from "../../app/useAide";
import { Avatar, Badge, Button, Card, SixHit, TextArea, ThirdUmpire, UndoDelivery } from "../../design/components";
import { ChangeSheet, type Change } from "./ChangeSheet";
import { LaterSheet } from "./LaterSheet";

const SIX_MS = 650; // as long as the six in motion.css
const SKIP_MS = 420; // as long as left-alone in motion.css
const CONFIDENCE = { high: "High confidence", medium: "Worth a look", low: "Needs you" } as const;
const TONE = { high: "success", medium: "warn", low: "ball" } as const;

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type Props = { approval: Approval; actions: Actions; connected: boolean; examDate?: string; seam?: boolean };

export function ApprovalCard({ approval: a, actions, connected, examDate, seam }: Props) {
  const [draft, setDraft] = useState(a.draft);
  const [busy, setBusy] = useState<"approving" | "drafting" | "skipping" | null>(null);
  const [sheet, setSheet] = useState<"later" | "change" | null>(null);
  const saved = useRef(a.draft); // the server's version, to tell your typing from its updates
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    // A new draft from the server replaces the text, unless you're in the middle of changing it.
    const before = saved.current;
    saved.current = a.draft;
    setDraft((mine) => (mine === before ? a.draft : mine));
  }, [a.draft]);

  const save = () => {
    if (!draft.trim() || draft === saved.current || busy) return;
    saving.current = actions.save(a.id, draft);
  };

  const approve = async () => {
    setBusy("approving");
    await saving.current;
    await actions.approve(a.id, draft, new Promise((r) => setTimeout(r, reducedMotion() ? 0 : SIX_MS)));
    setBusy(null);
  };

  const skip = async () => {
    setBusy("skipping");
    await new Promise((r) => setTimeout(r, reducedMotion() ? 0 : SKIP_MS)); // left alone, outside off stump
    actions.skip(a);
  };

  const copy = () => navigator.clipboard.writeText(draft).then(
    () => actions.say(`Copied. Paste it in ${channelName(a.channel)}.`),
    () => actions.say("Couldn't copy. Select the text and copy it yourself."),
  );

  const change = async (c: Change) => {
    setSheet(null);
    setBusy("drafting");
    await saving.current;
    if (draft.trim() && draft !== saved.current) await actions.save(a.id, draft); // rewrite your version, not an old one
    saved.current = draft; // so the rewrite is shown when it arrives
    await (c.tone ? actions.tone(a.id, c.tone) : actions.revise(a.id, c.instruction));
    setBusy(null);
  };

  return (
    <Card seam={seam} className={busy === "approving" ? "card-leaving" : busy === "skipping" ? "card-left-alone" : ""} aria-label={`Reply to ${a.from}`}>
      <SixHit play={busy === "approving"} />
      <div className="reply-head">
        <Avatar name={a.from} />
        <div className="reply-who">
          <h3>{a.from}</h3>
          <span className="reply-meta">{channelName(a.channel)} · {when(a.createdAt)}</span>
        </div>
        <div className="reply-badges">
          {a.urgent && <Badge tone="ball">Urgent</Badge>}
          <Badge tone={TONE[a.confidence]}>{CONFIDENCE[a.confidence]}</Badge>
        </div>
      </div>
      <p className="reply-quote">{a.original}</p>
      <ThirdUmpire reviewing={busy === "drafting"}>
        <TextArea label="Aide's draft" value={draft} maxLength={10_000} onChange={(e) => setDraft(e.target.value)} onBlur={save}
          disabled={busy !== null} error={draft.trim() ? undefined : "Write a reply, or skip this one."}
          hint={a.reason || undefined} />
      </ThirdUmpire>
      {!connected && (
        <p className="reply-note">
          {a.channel === "gmail" ? "Gmail isn't connected, so this can't be sent yet. Connect it in Settings, under Setup."
            : `${channelName(a.channel)} isn't connected yet, so approving saves this reply but doesn't send it.`}
        </p>
      )}
      {!connected && a.channel !== "gmail" && (
        <Button size="sm" disabled={busy !== null || !draft.trim()} onClick={() => void copy()}>Copy reply</Button>
      )}
      <div className="reply-actions">
        <Button variant="ghost" icon="clock" disabled={busy !== null} onClick={() => setSheet("later")}>Later</Button>
        <Button variant="ghost" disabled={busy !== null} onClick={() => void skip()}>Skip</Button>
        <Button icon="pencil" disabled={busy !== null || !draft.trim()} onClick={() => setSheet("change")}>Change</Button>
        <Button variant="primary" icon="send" disabled={busy !== null || !draft.trim()} onClick={approve}>Approve</Button>
      </div>
      <LaterSheet open={sheet === "later"} examDate={examDate} onClose={() => setSheet(null)}
        onPick={(until) => { setSheet(null); void actions.later(a, until); }} />
      <ChangeSheet open={sheet === "change"} onClose={() => setSheet(null)} onChange={change} />
    </Card>
  );
}

/** A reply on its way: the undo window, picked up where it was if you reload. */
export function SendingReply({ approval: a, actions }: { approval: Approval; actions: Actions }) {
  const [seconds] = useState(() => Math.max(0, (Date.parse(a.sendAt ?? "") - Date.now()) / 1000) || 0);
  return (
    <UndoDelivery seconds={seconds} onUndo={() => void actions.undo(a.id)} onDone={() => void actions.delivered(a)}>
      {a.autoSent ? "Auto-replying" : "Replying"} to {a.from}…
    </UndoDelivery>
  );
}
