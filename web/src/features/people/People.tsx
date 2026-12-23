import { useState } from "react";
import { api, type Person } from "../../app/api";
import { CHANNEL_LABEL } from "../../app/format";
import { Loaded, Page, why } from "../../app/ScreenBits";
import { useLoad } from "../../app/useLoad";
import { Avatar, Button, Card, EmptyState, IconButton, ListRow, Sheet, TextArea, TextField } from "../../design/components";

/** Notes about people: Claude reads them when drafting a reply to that person. */
export function People() {
  const q = useLoad(api.people);
  const [find, setFind] = useState("");
  const [who, setWho] = useState<Person | null>(null);
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  return (
    <Page eyebrow="People" title="The team sheet" note={note} clear={() => setNote(null)} back="settings">
      <p className="muted">Add a line about someone, like "my cousin, likes jokes" or "be formal". It shapes your drafts to them, so it goes to Claude with their messages.</p>
      <Loaded q={q} label="Finding everyone…">{(all) => {
        const shown = all.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase()));
        return (
          <Card>
            {all.length > 6 && <TextField label="Find" value={find} onChange={(e) => setFind(e.target.value)} />}
            {shown.map((p) => (
              <ListRow key={p.name} leading={<Avatar name={p.name} />} title={p.name}
                subtitle={p.notes || `${p.messages} ${p.messages === 1 ? "message" : "messages"}, ${p.channels.map((c) => CHANNEL_LABEL[c] ?? c).join(", ")}`}
                trailing={<IconButton icon="pencil" label={`Notes about ${p.name}`} onClick={() => { setWho(p); setText(p.notes); }} />} />
            ))}
            {shown.length === 0 && <EmptyState icon="chat" title="Nobody here yet">People appear once they've messaged you.</EmptyState>}
          </Card>
        );
      }}</Loaded>
      <Sheet open={!!who} title={who?.name ?? ""} onClose={() => setWho(null)}>
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault();
          try { await api.savePerson(who!.name, text.trim()); q.setData((l) => (l ?? []).map((p) => (p.name === who!.name ? { ...p, notes: text.trim() } : p))); setWho(null); setNote("Saved."); }
          catch (err) { setNote(why(err)); }
        }}>
          <TextArea label="Your notes" rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" variant="primary">Save</Button>
        </form>
      </Sheet>
    </Page>
  );
}
