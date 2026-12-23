import { useEffect, useState } from "react";
import { api, type FoodItem, type FoodOrder, type FoodPrefs } from "../../app/api";
import { Loaded, Page, SpeakField, why } from "../../app/ScreenBits";
import { useLoad } from "../../app/useLoad";
import { Badge, Button, Card, EmptyState, ListRow, Segmented, Select, TextArea, TextField } from "../../design/components";

const APPS: { value: "swiggy" | "zomato"; label: string }[] = [{ value: "swiggy", label: "Swiggy" }, { value: "zomato", label: "Zomato" }];
const STATUS = { ordered: "success", cancelled: "neutral", planned: "warn", approved: "pitch" } as const;
const CHECK = { ok: "success", info: "neutral", warn: "warn", block: "ball" } as const;
const CHECK_LABEL = { ok: "OK", info: "Note", warn: "Check", block: "Fix this" } as const;
const commas = (t: string) => t.split(",").map((x) => x.trim()).filter(Boolean);

/** Plan and check a cart here. Claude places it, after showing you the real one and hearing "yes, place it". */
export function Food() {
  const q = useLoad(api.food);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const put = (o: FoodOrder) => q.setData((l) => (l?.some((x) => x.id === o.id) ? l.map((x) => (x.id === o.id ? o : x)) : [o, ...(l ?? [])]));
  async function act(work: () => Promise<FoodOrder>, done?: string) {
    setBusy(true);
    try { put(await work()); if (done) setNote(done); return true; } catch (e) { setNote(why(e)); return false; } finally { setBusy(false); }
  }
  return (
    <Page eyebrow="Food" title="Drinks break" note={note} clear={() => setNote(null)} back="home">
      <Card>
        <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await act(() => api.foodPlan(text.trim()))) setText(""); }}>
          <SpeakField label="What would you like?" value={text} onChange={setText} maxLength={1000} placeholder="2 masala dosa from MTR under 300" />
          <Button type="submit" variant="primary" disabled={busy || !text.trim()}>Plan the cart</Button>
        </form>
        <p className="muted small top-gap-sm">Planning orders nothing. You check the cart, then Claude places it once you say yes there.</p>
      </Card>
      <Loaded q={q} label="Checking the kitchen…">{(all) => {
        const open = all.filter((o) => o.status === "planned" || o.status === "approved"), past = all.filter((o) => !open.includes(o));
        return (
          <>
            {open.map((o) => <Cart key={o.id} o={o} busy={busy} act={act} onNote={setNote} />)}
            {all.length === 0 && <Card><EmptyState icon="ball" title="Nothing on the menu">Your planned carts show up here.</EmptyState></Card>}
            {past.length > 0 && (
              <Card>
                <h3>Before</h3>
                {past.slice(0, 10).map((o) => (
                  <ListRow key={o.id} title={o.items.map((i) => `${i.qty} ${i.name}`).join(", ") || o.request}
                    subtitle={`${o.appLabel}${o.restaurant ? `, ${o.restaurant}` : ""}`}
                    trailing={<div className="row"><Badge tone={STATUS[o.status]}>{o.status}</Badge><Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => api.foodPlan(o.request), "Planned again. Check it above.")}>Again</Button></div>} />
                ))}
              </Card>
            )}
          </>
        );
      }}</Loaded>
      <Prefs onSaved={() => { setNote("Saved."); void q.reload(); }} onNote={setNote} />
    </Page>
  );
}

function Cart({ o, busy, act, onNote }: { o: FoodOrder; busy: boolean; act: (w: () => Promise<FoodOrder>, done?: string) => Promise<boolean>; onNote: (t: string) => void }) {
  const [add, setAdd] = useState("");
  const [place, setPlace] = useState(o.restaurant);
  const [budget, setBudget] = useState(o.budget ? String(o.budget) : "");
  const edit = (p: Parameters<typeof api.foodEdit>[1]) => act(() => api.foodEdit(o.id, p));
  const items = (list: FoodItem[]) => edit({ items: list });
  const qty = (i: number, d: number) => items(o.items.map((x, n) => (n === i ? { ...x, qty: x.qty + d } : x)));

  if (o.status === "approved") {
    const prompt = o.handoffPrompt ?? "";
    return (
      <Card seam>
        <h3>Ready for Claude</h3>
        <p className="top-gap-sm">{o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}{o.restaurant ? `, from ${o.restaurant}` : ""}</p>
        <p className="muted small top-gap-sm">Nothing is ordered yet. In Claude, with the {o.appLabel} connector on, you'll see the real cart and prices. It's placed only when you reply "yes, place it".</p>
        <TextArea label="Instructions for Claude" readOnly rows={5} value={prompt} />
        <div className="row top-gap">
          <a className="btn btn-primary btn-md" target="_blank" rel="noreferrer" href={`https://claude.ai/new?q=${encodeURIComponent(prompt)}`}>Open in Claude</a>
          <Button onClick={() => navigator.clipboard?.writeText(prompt).then(() => onNote("Copied."), () => onNote("Couldn't copy. Select the text instead."))}>Copy</Button>
          <Button disabled={busy} onClick={() => act(() => api.foodDo(o.id, "ordered"), "Marked as ordered.")}>I ordered it</Button>
          <Button variant="ghost" disabled={busy} onClick={() => act(() => api.foodDo(o.id, "cancel"), "Cancelled here. An order already placed has to be cancelled in the app.")}>Cancel</Button>
        </div>
      </Card>
    );
  }
  return (
    <Card seam aria-label="Planned cart">
      <h3>Check this cart</h3>
      <div className="top-gap-sm"><Segmented label="App" value={o.app} options={APPS} onChange={(app) => void edit({ app })} /></div>
      {o.items.map((x, i) => (
        <ListRow key={i} title={x.name} subtitle={x.notes || undefined} trailing={
          <div className="row">
            <Button size="sm" disabled={busy} aria-label={x.qty > 1 ? `One less ${x.name}` : `Remove ${x.name}`} onClick={() => (x.qty > 1 ? qty(i, -1) : items(o.items.filter((_, n) => n !== i)))}>−</Button>
            <strong>{x.qty}</strong>
            <Button size="sm" disabled={busy || x.qty >= 50} aria-label={`One more ${x.name}`} onClick={() => qty(i, 1)}>+</Button>
          </div>} />
      ))}
      <form className="quick-add top-gap-sm" onSubmit={async (e) => { e.preventDefault(); if (await items([...o.items, { name: add.trim(), qty: 1, notes: "" }])) setAdd(""); }}>
        <TextField label="Add a dish" value={add} maxLength={120} onChange={(e) => setAdd(e.target.value)} />
        <Button type="submit" disabled={busy || !add.trim()}>Add</Button>
      </form>
      <div className="grid-2 top-gap-sm">
        <TextField label="Restaurant" value={place} maxLength={120} onChange={(e) => setPlace(e.target.value)} onBlur={() => place.trim() !== o.restaurant && void edit({ restaurant: place })} />
        <TextField label="Budget (₹)" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/\D/g, "").slice(0, 5))}
          onBlur={() => (budget ? Number(budget) : null) !== o.budget && void edit({ budget: budget ? Number(budget) : null })} />
      </div>
      <ul className="check-list">{o.checks.map((c) => <li key={c.text}><Badge tone={CHECK[c.level]}>{CHECK_LABEL[c.level]}</Badge><span>{c.text}</span></li>)}</ul>
      <div className="row top-gap">
        <Button variant="primary" disabled={busy || !o.canApprove} onClick={() => act(() => api.foodDo(o.id, "approve"))}>Approve this cart</Button>
        <Button variant="ghost" disabled={busy} onClick={() => act(() => api.foodDo(o.id, "cancel"), "Cancelled.")}>Cancel</Button>
      </div>
    </Card>
  );
}

function Prefs({ onSaved, onNote }: { onSaved: () => void; onNote: (t: string) => void }) {
  const [p, setP] = useState<FoodPrefs | null>(null);
  const [lists, setLists] = useState({ favorites: "", avoid: "", cap: "" });
  const [open, setOpen] = useState(false);
  useEffect(() => { api.foodPrefs().then((x) => { setP(x); setLists({ favorites: x.favorites.join(", "), avoid: x.avoid.join(", "), cap: x.budgetCap ? String(x.budgetCap) : "" }); }, () => {}); }, []);
  if (!p) return null;
  const opts = (l: string[]) => l.map((v) => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1) }));
  return (
    <Card>
      <div className="row-between"><h3>Food preferences</h3><Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "Edit"}</Button></div>
      {!open ? <p className="muted small top-gap-sm">{p.area || "No area set"} · {p.diet} · {p.spice}{p.avoid.length ? ` · avoids ${p.avoid.join(", ")}` : ""}</p> : (
        <form className="stack top-gap" onSubmit={async (e) => {
          e.preventDefault();
          try { setP(await api.foodSavePrefs({ ...p, favorites: commas(lists.favorites), avoid: commas(lists.avoid), budgetCap: lists.cap ? Number(lists.cap) : null })); setOpen(false); onSaved(); }
          catch (err) { onNote(why(err)); }
        }}>
          <TextField label="Area" value={p.area} maxLength={120} hint="Just the locality, never your full address." onChange={(e) => setP({ ...p, area: e.target.value })} />
          <div className="grid-2">
            <Select label="Diet" value={p.diet} options={opts(["no preference", "vegetarian", "eggetarian", "vegan"])} onChange={(e) => setP({ ...p, diet: e.target.value })} />
            <Select label="Spice" value={p.spice} options={opts(["mild", "medium", "spicy"])} onChange={(e) => setP({ ...p, spice: e.target.value })} />
          </div>
          <TextField label="Never include (commas between)" value={lists.avoid} hint="A cart with any of these can't be approved. Always check allergies with the restaurant too." onChange={(e) => setLists({ ...lists, avoid: e.target.value })} />
          <TextField label="Favourites" value={lists.favorites} onChange={(e) => setLists({ ...lists, favorites: e.target.value })} />
          <TextField label="Usual budget (₹)" inputMode="numeric" value={lists.cap} onChange={(e) => setLists({ ...lists, cap: e.target.value.replace(/\D/g, "").slice(0, 5) })} />
          <Select label="Usual app" value={p.preferredApp} options={APPS} onChange={(e) => setP({ ...p, preferredApp: e.target.value as "swiggy" })} />
          <Button type="submit" variant="primary">Save</Button>
        </form>
      )}
    </Card>
  );
}
