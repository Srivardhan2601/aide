"""Notes, quizzes, spaced repetition and weak topics. Claude is faked: no network, no cost."""
import io
import json
from datetime import date, timedelta
from types import SimpleNamespace as NS

import pytest

from aide.core import planner, quiz, recall
from aide.core.drafter import MockDrafter

TODAY = date.today()
EXAM = TODAY + timedelta(days=30)
NOTES = ("Paging divides memory into fixed size frames. A page fault happens when the page is not in main memory.\n\n"
         "Deadlock needs four conditions: mutual exclusion, hold and wait, no preemption and circular wait.")


def q(topic="Paging", question="What is a page fault?", answer="The page isn't in main memory.",
      quote="A page fault happens when the page is not in main memory"):
    return {"topic": topic, "question": question, "answer": answer, "quote": quote}


class FakeClaude(MockDrafter):
    kind, model, use_fallbacks = "claude", "claude-opus-5-6", True

    def __init__(self):
        self.replies, self.calls = [], []
        self.client = NS(beta=NS(messages=NS(create=self.create, stream=self.stream)))

    def say(self, *replies, stop="end_turn"):
        self.replies += [(r if isinstance(r, str) else json.dumps(r), stop) for r in replies]

    def create(self, **kw):
        self.calls.append(kw)
        text, stop = self.replies.pop(0)
        if isinstance(stop, Exception):
            raise stop
        return NS(stop_reason=stop, content=[NS(type="thinking", text=""), NS(type="text", text=text)])

    def stream(self, **kw):
        msg = self.create(**kw)

        class S:
            def __enter__(self):
                return NS(get_final_message=lambda: msg)

            def __exit__(self, *a):
                return False
        return S()

    def prompt(self, i=-1):
        return self.calls[i]["messages"][0]["content"]


@pytest.fixture
def ai(client):
    a = client.app_ref.state.services.drafter = FakeClaude()
    return a


@pytest.fixture
def sub(client):
    r = client.post("/api/study/subjects", json={"name": "OS", "examDate": EXAM.isoformat(), "topics": ["Paging", "Deadlock"]})
    return r.json()["subjects"][0]["id"]


@pytest.fixture
def noted(client, sub):
    assert client.post(f"/api/study/subjects/{sub}/notes", json={"title": "Unit 1", "text": NOTES}).status_code == 201
    return sub


def start(client, sub, **kw):
    return client.post("/api/study/quiz/start", json={"subjectId": sub, **kw})


def reply(client, qid, text="the page is missing"):
    return client.post("/api/study/quiz/answer", json={"questionId": qid, "answer": text}).json()


# ----- spaced repetition -----
def test_right_answers_space_out_and_wrong_ones_come_back():
    days = lambda s: (recall.next_due(s, TODAY, TODAY + timedelta(days=99)) - TODAY).days  # noqa: E731
    assert [days(["right"] * n) for n in (1, 2, 3, 4, 5, 9)] == [1, 3, 7, 16, 35, 35]
    assert days(["right"] * 4 + ["wrong"]) == 1 and days(["wrong", "right"]) == 1 and days(["partly"]) == 2


def test_everything_comes_round_before_the_exam():
    assert recall.next_due(["right"] * 5, TODAY, TODAY + timedelta(days=5)) == TODAY + timedelta(days=4)
    assert recall.next_due(["right"], TODAY, TODAY + timedelta(days=1)) == TODAY + timedelta(days=1)


def test_topic_levels():
    lv = lambda *s: recall.level(list(s))["level"]  # noqa: E731
    assert lv("wrong") == "new" and lv("wrong", "partly") == "weak" and lv("right", "partly") == "ok"
    assert lv("right", "right", "right") == "strong"
    assert lv(*["wrong"] * 10, *["right"] * 10) == "strong"  # old mistakes are forgotten


# ----- notes -----
def test_long_notes_are_split_without_losing_anything():
    text = "\n\n".join(f"Paragraph {i} " + "word " * 60 for i in range(200))
    ps = quiz.parts(text)
    assert len(ps) > 3 and max(map(len, ps)) <= quiz.PART_CHARS
    assert " ".join(" ".join(ps).split()) == " ".join(text.split())
    assert "".join(quiz.parts("x" * 30_000)) == "x" * 30_000


def pdf(text=None):
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
    w = PdfWriter()
    page = w.add_blank_page(400, 400)
    if text:
        font = DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"),
                                 NameObject("/BaseFont"): NameObject("/Helvetica")})
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})})
        s = DecodedStreamObject()
        s.set_data(f"BT /F1 9 Tf 10 300 Td ({text}) Tj ET".encode())
        page[NameObject("/Contents")] = w._add_object(s)
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def test_a_normal_pdf_is_read_on_this_computer(client, sub, ai):
    r = client.post(f"/api/study/subjects/{sub}/notes/pdf?title=Unit 2.pdf", content=pdf("Semaphores are integers used for signalling between processes"))
    [n] = r.json()["subjects"][0]["notes"]
    assert n["title"] == "Unit 2" and ai.calls == []
    assert "Semaphores are integers" in client.get(f"/api/study/notes/{n['id']}").json()["text"]


def test_a_scanned_pdf_asks_before_using_claude(client, sub, ai):
    url = f"/api/study/subjects/{sub}/notes/pdf?title=Scan"
    assert client.post(url, content=pdf()).json() == {"scanned": True, "pages": 1}
    assert ai.calls == []
    ai.say("Typed out notes about threads.")
    assert client.post(url + "&scan=true", content=pdf()).json()["subjects"][0]["notes"][0]["title"] == "Scan"
    assert ai.prompt()[0]["source"]["media_type"] == "application/pdf"
    ai.say("half", stop="max_tokens")  # cut short: say so, don't save half
    r = client.post(url + "&scan=true", content=pdf())
    assert r.status_code == 422 and "too long" in r.json()["detail"]


def test_a_bad_file_is_explained(client, sub):
    r = client.post(f"/api/study/subjects/{sub}/notes/pdf", content=b"not a pdf")
    assert r.status_code == 422 and "really a PDF" in r.json()["detail"]


# ----- making questions -----
def test_a_quiz_from_your_notes(client, noted, ai):
    ai.say({"questions": [q(), q("Deadlock", "Name the deadlock conditions.", "Four things", "hold and wait, no preemption\nand circular wait.")]})
    r = start(client, noted).json()
    assert [x["topic"] for x in r["questions"]] == ["Paging", "Deadlock"]
    assert "answer" not in r["questions"][0] and "quote" not in r["questions"][0]  # no peeking
    kw = ai.calls[0]
    assert kw["model"] == "claude-opus-5-6" and kw["fallbacks"] == "default" and NOTES[:40] in ai.prompt()
    topic = kw["output_config"]["format"]["schema"]["properties"]["questions"]["items"]["properties"]["topic"]
    assert topic["enum"] == ["Paging", "Deadlock", "Other"]


def test_questions_the_notes_dont_back_are_dropped(client, noted, ai):
    ai.say({"questions": [q(quote="Page faults are handled by the TLB in hardware"), q(quote="page"), q(), q(question="what is a PAGE fault")]})
    assert len(start(client, noted).json()["questions"]) == 1


def test_due_questions_come_back_without_paying_again(client, noted, ai):
    ai.say({"questions": [q(question=f"Q{i} about paging?") for i in range(6)]})
    first = start(client, noted).json()["questions"]
    assert start(client, noted).json()["questions"] == first and len(ai.calls) == 1


def test_every_part_of_the_notes_gets_a_turn(client, sub, ai):
    text = "\n\n".join(f"Chapter {i}. " + f"Fact{i} matters here. " * 540 for i in range(4))
    client.post(f"/api/study/subjects/{sub}/notes", json={"text": text})
    seen = set()
    for n in range(2):
        ai.say({"questions": []})
        start(client, sub)
        seen |= {i for i in range(4) if f"Fact{i} matters" in ai.prompt()}
    assert seen == {0, 1, 2, 3}


def test_a_garbled_reply_is_tried_once_more_then_explained(client, noted, ai):
    ai.say("{", stop="schema_enforcement_failed")
    ai.say({"questions": [q()]})
    assert start(client, noted).status_code == 200 and len(ai.calls) == 2
    ai.say("{", "{", stop="max_tokens")
    client.app_ref.state.services.db.conn.execute("DELETE FROM quiz_questions")
    r = start(client, noted)
    assert r.status_code == 422 and "try again" in r.json()["detail"]


def test_offline_still_asks_what_is_due(client, noted, ai):
    import anthropic
    ai.say({"questions": [q()]})
    start(client, noted)
    ai.say("", stop=anthropic.APIConnectionError(request=None))
    r = start(client, noted).json()
    assert len(r["questions"]) == 1 and "internet" in r["note"]


def test_without_a_key_it_says_so(client, noted):
    r = start(client, noted)
    assert r.status_code == 422 and "Claude key" in r.json()["detail"]
    assert client.get("/api/study").json()["quizReady"] is False


# ----- answering -----
def one(client, sub, ai, **kw):
    ai.say({"questions": [q(**kw)]})
    return start(client, sub).json()["questions"][-1]["id"]


def test_marking_sends_only_that_question(client, noted, ai):
    qid = one(client, noted, ai)
    ai.say({"score": "partly", "feedback": "Close: say where the page is missing from."})
    r = reply(client, qid)
    assert r["score"] == "partly" and r["answer"] and r["quote"]
    assert "Deadlock needs four" not in ai.prompt() and "the page is missing" in ai.prompt()


def test_i_dont_know_is_free(client, noted, ai):
    qid = one(client, noted, ai)
    assert reply(client, qid, " ")["score"] == "wrong" and len(ai.calls) == 1


def test_your_mark_beats_claudes(client, noted, ai):
    qid = one(client, noted, ai)
    r = reply(client, qid, "")
    assert client.patch(f"/api/study/quiz/answers/{r['id']}", json={"score": "right"}).status_code == 204
    assert client.get("/api/study").json()["subjects"][0]["levels"][0]["answers"] == 1
    assert client.app_ref.state.services.study._by_topic()[(noted, "Paging")][0]["score"] == "right"


def test_a_bad_question_can_be_dropped(client, noted, ai):
    qid = one(client, noted, ai)
    assert client.delete(f"/api/study/quiz/questions/{qid}").status_code == 204
    assert client.post("/api/study/quiz/answer", json={"questionId": qid}).status_code == 404


# ----- the plan -----
def minutes(client, topic):
    return [s["minutes"] for s in client.get("/api/study").json()["sessions"] if s["topic"] == topic and not s["done"]]


def test_weak_topics_get_more_time_and_go_back_to_normal(client, noted, ai):
    assert minutes(client, "Paging") == [60]
    ids = [one(client, noted, ai, question=f"Paging {i}?") for i in range(2)]
    for i in ids:
        reply(client, i, "")
    assert client.get("/api/study").json()["subjects"][0]["levels"][0]["level"] == "weak"
    assert minutes(client, "Paging") == [90] and minutes(client, "Deadlock") == [60]
    for i in ids * 5:
        ai.say({"score": "right", "feedback": "Yes."})
        reply(client, i)
    assert minutes(client, "Paging") == [60]


def test_a_studied_topic_you_got_wrong_is_gone_over_once(client, noted, ai):
    s = next(x for x in client.get("/api/study").json()["sessions"] if x["topic"] == "Paging")
    client.patch(f"/api/study/sessions/{s['id']}", json={"done": True})
    for i in range(2):
        reply(client, one(client, noted, ai, question=f"Paging {i}?"), "")
    again = planner.REVIEW + "Paging"
    assert minutes(client, again) == [30]
    s = next(x for x in client.get("/api/study").json()["sessions"] if x["topic"] == again)
    client.patch(f"/api/study/sessions/{s['id']}", json={"done": True})
    client.app_ref.state.services.db.conn.execute("UPDATE study_sessions SET day = ? WHERE id = ?", (TODAY.isoformat(), s["id"]))
    client.post("/api/study/replan")
    assert minutes(client, again) == []


def test_home_counts_down_to_exams_once_each(client, sub):
    client.post("/api/deadlines", json={"title": "OS exam", "kind": "exam", "dueDate": EXAM.isoformat(), "dueTime": "10:00"})
    client.post("/api/deadlines", json={"title": "Maths viva", "kind": "exam", "dueDate": EXAM.isoformat()})
    assert [(e["title"], e["days"]) for e in client.get("/api/brief").json()["exams"]] == [("OS exam", 30), ("Maths viva", 30)]


def test_suggested_topics_change_nothing_by_themselves(client, noted, ai):
    ai.say({"topics": [" Virtual  memory ", "Deadlock", ""]})
    assert client.post(f"/api/study/subjects/{noted}/find-topics").json() == {"topics": ["Virtual memory", "Deadlock"]}
    assert client.get("/api/study").json()["subjects"][0]["topics"] == ["Paging", "Deadlock"]


def test_deleting_and_restoring_takes_notes_and_quizzes_along(client, noted, ai):
    reply(client, one(client, noted, ai), "")
    saved = client.get("/api/backup").json()
    client.delete(f"/api/study/subjects/{noted}")
    db = client.app_ref.state.services.db.conn
    count = lambda: [db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("study_notes", "quiz_questions", "quiz_answers")]  # noqa: E731
    assert count() == [0, 0, 0]
    assert client.post("/api/backup/restore", json=saved).status_code == 200 and count() == [1, 1, 1]
