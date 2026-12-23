import { useEffect, useRef, useState } from "react";
import { api, type QuizMark, type QuizQuestion, type Score } from "../../app/api";
import { canSpeak, hush, say, useDictation } from "../../app/speech";
import { Badge, BallSpinner, Button, Card, EmptyState, Overs, Segmented, SixHit, Stumps, Switch, TextArea } from "../../design/components";

const RESULT: Record<Score, { title: string; tone: "success" | "warn" | "ball" }> = {
  right: { title: "Six! That's right", tone: "success" }, partly: { title: "A quick single: partly right", tone: "warn" }, wrong: { title: "Bowled", tone: "ball" },
};
const READ = "aide.quiz.read";

/** An over of questions from your notes. Type or speak an answer; Claude marks it and explains what you missed. */
export function Quiz({ subject, topic, onDone }: { subject: { id: number; name: string }; topic?: string; onDone: () => void }) {
  const [qs, setQs] = useState<QuizQuestion[] | null>(null);
  const [i, setI] = useState(0);
  const [text, setText] = useState("");
  const [mark, setMark] = useState<QuizMark | null>(null);
  const [scores, setScores] = useState<Record<number, Score>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [read, setRead] = useState(() => { try { return localStorage.getItem(READ) === "1"; } catch { return false; } });
  const before = useRef("");
  const mic = useDictation((heard) => setText([before.current, heard].filter(Boolean).join(" ")), setProblem);
  const fail = (e: unknown) => setProblem(e instanceof Error ? e.message : String(e));

  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return; // starting a quiz can cost money: never twice
    asked.current = true;
    api.quizStart(subject.id, topic).then((r) => { setQs(r.questions); if (r.note) setProblem(r.note); }, fail);
  }, [subject.id, topic]);
  useEffect(() => hush, []);

  const q = qs?.[i];
  useEffect(() => { if (q && read && !mark) say(q.question); }, [q, read]); // eslint-disable-line react-hooks/exhaustive-deps

  async function check(answer: string) {
    if (!q) return;
    mic.stop();
    setBusy(true);
    setProblem(null);
    try {
      const m = await api.quizAnswer(q.id, answer);
      setMark(m);
      setScores((s) => ({ ...s, [q.id]: m.score }));
      if (read) say(`${RESULT[m.score].title}. ${m.feedback}`);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function overrule(score: Score) {
    if (!q || !mark) return;
    const old = mark;
    setMark({ ...mark, score });
    setScores((s) => ({ ...s, [q.id]: score }));
    try { await api.quizRescore(mark.id, score); } catch (e) { setMark(old); setScores((s) => ({ ...s, [q.id]: old.score })); fail(e); }
  }
  function next() { hush(); setMark(null); setText(""); setProblem(null); setI(i + 1); }
  async function drop() {
    if (!q) return;
    try { await api.quizDrop(q.id); } catch (e) { fail(e); return; }
    hush();
    setScores(({ [q.id]: _, ...rest }) => rest);
    setQs((l) => l!.filter((x) => x.id !== q.id));
    setMark(null); setText("");
  }

  if (!qs) {
    return problem ? (
      <div className="screen">
        <EmptyState icon="book" title="No quiz this time">{problem}</EmptyState>
        <div className="center"><Button onClick={onDone}>Back to study</Button></div>
      </div>
    ) : <div className="screen-loading"><BallSpinner label="Reading your notes and setting the field…" /></div>;
  }

  if (!q) {
    const got = Object.values(scores).filter((s) => s === "right").length, n = Object.keys(scores).length;
    return (
      <div className="screen">
        <Card className="center">
          <div className="stumps-hero"><Stumps size={72} fly={n > 0 && got === n} /></div>
          <EmptyState icon="ball" title={n ? `${got} right out of ${n}` : "End of the over"}>
            {got === n ? "They'll come back later, further and further apart, so they stick." : "The ones you missed come back tomorrow, and weak topics get more time in your plan."}
          </EmptyState>
          <Button variant="primary" onClick={onDone}>Back to study</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="screen">
      <header className="screen-head">
        <p className="eyebrow">{subject.name} · {q.topic}</p>
        <Overs done={i} total={qs.length} label="Questions done" />
      </header>
      <Card seam className="quiz-card">
        <SixHit play={mark?.score === "right"} />
        <h2 className="quiz-question">{q.question}</h2>
        {!mark ? (
          <form className="stack top-gap" onSubmit={(e) => { e.preventDefault(); void check(text.trim()); }}>
            <TextArea label="Your answer" rows={4} maxLength={3000} value={text} disabled={busy}
              hint={mic.supported ? "Voice typing uses your browser's speech service." : undefined} onChange={(e) => setText(e.target.value)} />
            {busy ? <BallSpinner label="Marking…" /> : (
              <div className="row">
                <Button type="submit" variant="primary" disabled={!text.trim()}>Check</Button>
                {mic.supported && (
                  <Button icon="mic" aria-pressed={mic.listening} onClick={() => { if (mic.listening) mic.stop(); else { before.current = text.trim(); setProblem(null); mic.start(); } }}>
                    {mic.listening ? "Stop" : "Speak"}
                  </Button>
                )}
                <Button variant="ghost" onClick={() => check("")}>I don't know</Button>
              </div>
            )}
          </form>
        ) : (
          <div className="stack top-gap" role="status">
            <div className="row"><Stumps size={28} fly={mark.score === "wrong"} /><Badge tone={RESULT[mark.score].tone}>{RESULT[mark.score].title}</Badge></div>
            <p>{mark.feedback}</p>
            <div><p className="field-label">Answer</p><p>{mark.answer}</p></div>
            <blockquote className="original"><span className="muted small">From your notes</span><br />{mark.quote}</blockquote>
            <Button variant="primary" autoFocus onClick={next}>{i + 1 < qs.length ? "Next ball" : "Finish"}</Button>
            <div>
              <p className="muted small">Disagree with the mark? Change it:</p>
              <Segmented label="Change the mark" value={mark.score} onChange={(s) => void overrule(s)}
                options={[{ value: "right", label: "Right" }, { value: "partly", label: "Partly" }, { value: "wrong", label: "Wrong" }]} />
            </div>
          </div>
        )}
        {problem && <p className="field-error top-gap-sm" role="alert">{problem}</p>}
      </Card>
      {canSpeak() && <Switch label="Read questions aloud" checked={read} onChange={(v) => {
        setRead(v);
        if (!v) hush();
        try { localStorage.setItem(READ, v ? "1" : "0"); } catch { /* just not remembered */ }
      }} />}
      <div className="row center">
        <Button size="sm" variant="ghost" disabled={busy} onClick={drop}>Bad question, remove it</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>End quiz</Button>
      </div>
    </div>
  );
}
