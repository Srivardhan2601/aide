-- Study help: your notes, quiz questions made from them, and how you answered.
CREATE TABLE study_notes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id  INTEGER NOT NULL REFERENCES study_subjects(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    text        TEXT NOT NULL,
    used        TEXT NOT NULL DEFAULT '[]',  -- how often each part has been quizzed, so every part gets a turn
    created_at  TEXT NOT NULL
);

CREATE TABLE quiz_questions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id  INTEGER NOT NULL REFERENCES study_subjects(id) ON DELETE CASCADE,
    topic       TEXT NOT NULL,
    question    TEXT NOT NULL,
    answer      TEXT NOT NULL,
    quote       TEXT NOT NULL,   -- the words in your notes that back the answer
    due         TEXT NOT NULL,   -- local YYYY-MM-DD: ask from this day on
    created_at  TEXT NOT NULL
);

CREATE TABLE quiz_answers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
    answer      TEXT NOT NULL,
    score       TEXT NOT NULL CHECK (score IN ('right', 'partly', 'wrong')),
    feedback    TEXT NOT NULL DEFAULT '',
    day         TEXT NOT NULL
);
CREATE INDEX quiz_answers_by_question ON quiz_answers(question_id);
