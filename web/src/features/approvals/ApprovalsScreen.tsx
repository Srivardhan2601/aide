import { useEffect, useRef, useState } from "react";
import { when } from "../../app/format";
import type { Actions, Data } from "../../app/useAide";
import { Avatar, Button, Card, EmptyState, ListRow, Stumps } from "../../design/components";
import { ApprovalCard, SendingReply } from "./ApprovalCard";
import { PasteSheet } from "./PasteSheet";
import { isConnected, nextExam } from "./helpers";

export function ApprovalsScreen({ data, actions }: { data: Data; actions: Actions }) {
  const { pending, sending, snoozed } = data;
  const open = pending.length + sending.length;
  const before = useRef(open);
  const [pasting, setPasting] = useState(false);
  const [cleared, setCleared] = useState(false); // the last one was handled while you were here
  useEffect(() => {
    if (open !== before.current) setCleared(open === 0);
    before.current = open;
  }, [open]);

  return (
    <>
      <header className="screen-head">
        <h1>Approvals</h1>
        <p className="muted">{pending.length ? `${pending.length} waiting for you` : "Nothing is sent without your OK."}</p>
      </header>
      <Button icon="plus" onClick={() => setPasting(true)}>Paste a message</Button>
      {sending.map((a) => <SendingReply key={`${a.id}-${a.sendAt}`} approval={a} actions={actions} />)}
      {pending.map((a, i) => (
        <ApprovalCard key={a.id} approval={a} actions={actions} seam={i === 0} connected={isConnected(a, data.health)}
          examDate={nextExam(data.brief)} />
      ))}
      {open === 0 && (
        <Card>
          {cleared ? (
            <div className="cleared" role="status">
              <Stumps fly />
              <h2>All replies handled</h2>
              <p className="muted">Back to the books.</p>
            </div>
          ) : (
            <EmptyState title="Nothing to review">New messages show up here with a reply ready to check.</EmptyState>
          )}
        </Card>
      )}
      {snoozed.length > 0 && (
        <section className="stack" aria-labelledby="later">
          <h2 id="later">Later</h2>
          <Card>
            {snoozed.map((a) => (
              <ListRow key={a.id} leading={<Avatar name={a.from} />} title={a.from}
                subtitle={`Comes back: ${when(a.snoozeUntil!)}`}
                trailing={<Button size="sm" onClick={() => void actions.bringBack(a.id)}>Bring back</Button>} />
            ))}
          </Card>
        </section>
      )}
      {pasting && <PasteSheet actions={actions} onClose={() => setPasting(false)} />}
    </>
  );
}
