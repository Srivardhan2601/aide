import { useState, type FormEvent } from "react";
import { api, type Capture } from "../../api/client";
import { dueText } from "../../app/format";
import type { Actions } from "../../app/useAide";
import { Button, Card, TextField } from "../../design/components";

/** Type it the way you'd say it: "DBMS exam on friday". */
export function QuickAdd({ actions, onAdded }: { actions: Actions; onAdded: () => Promise<void> }) {
  const [text, setText] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    let got: Capture | undefined;
    if (!await actions.run(async () => { got = await api.capture(text.trim()); }) || !got) return;
    if (got.kind === "note") return actions.say("No date found. Try \"DBMS exam on friday\".");
    setText("");
    if (got.kind === "food") return actions.say("Saved as a food order. The Food screen isn't built yet.");
    await onAdded();
    actions.say(`Added: ${got.deadline.title}, ${dueText(got.deadline)}`);
  };
  return (
    <Card>
      <form className="quick-add" onSubmit={submit}>
        <TextField label="Quick add" placeholder="OS assignment due monday 5pm" value={text} maxLength={1000}
          onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="primary" disabled={!text.trim()}>Add</Button>
      </form>
    </Card>
  );
}
