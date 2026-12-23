-- Aide 1's final schema (aide-backend/app/db.py SCHEMA plus its added columns),
-- so Aide 1 data can be imported table by table.

CREATE TABLE messages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    channel     TEXT NOT NULL,
    sender      TEXT NOT NULL,
    text        TEXT NOT NULL,
    received_at TEXT NOT NULL
);

CREATE TABLE approvals (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id  INTEGER NOT NULL REFERENCES messages(id),
    channel     TEXT NOT NULL,
    sender      TEXT NOT NULL,
    original    TEXT NOT NULL,
    draft       TEXT NOT NULL,
    tone        TEXT NOT NULL DEFAULT 'default',
    bucket      TEXT NOT NULL CHECK (bucket IN ('auto', 'ask', 'never')),
    reason      TEXT NOT NULL DEFAULT '',
    confidence  TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
    status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'rejected')),
    send_at     TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
, snooze_until TEXT, auto_sent INTEGER NOT NULL DEFAULT 0, ai_draft TEXT);

CREATE TABLE sent (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    approval_id INTEGER NOT NULL REFERENCES approvals(id),
    channel     TEXT NOT NULL,
    recipient   TEXT NOT NULL,
    text        TEXT NOT NULL,
    transport   TEXT NOT NULL,
    sent_at     TEXT NOT NULL
);

CREATE TABLE learned_examples (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    approval_id INTEGER NOT NULL UNIQUE REFERENCES approvals(id),
    channel     TEXT NOT NULL,
    sender      TEXT NOT NULL,
    group_name  TEXT NOT NULL,
    message     TEXT NOT NULL,
    ai_draft    TEXT NOT NULL,
    reply       TEXT NOT NULL,
    created_at  TEXT NOT NULL
);

CREATE TABLE food_orders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    request     TEXT NOT NULL,             -- what you typed
    app         TEXT NOT NULL CHECK (app IN ('swiggy', 'zomato')),
    restaurant  TEXT NOT NULL DEFAULT '',
    items       TEXT NOT NULL,             -- JSON: [{name, qty, notes}]
    budget      INTEGER,
    notes       TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'approved', 'ordered', 'cancelled')),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE deadlines (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       TEXT NOT NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('exam', 'assignment', 'meeting', 'payment', 'other')),
    due_date    TEXT NOT NULL,             -- local YYYY-MM-DD
    due_time    TEXT,                      -- local HH:MM, optional
    source      TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'message')),
    message_id  INTEGER REFERENCES messages(id),
    sender      TEXT NOT NULL DEFAULT '',
    channel     TEXT NOT NULL DEFAULT '',
    done        INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    UNIQUE (message_id, due_date, kind)
);

CREATE TABLE study_subjects (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    name              TEXT NOT NULL,
    exam_date         TEXT NOT NULL,            -- local YYYY-MM-DD
    topics            TEXT NOT NULL,            -- JSON list of topic names
    minutes_per_topic INTEGER NOT NULL DEFAULT 60,
    created_at        TEXT NOT NULL
);

CREATE TABLE study_sessions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id  INTEGER NOT NULL REFERENCES study_subjects(id) ON DELETE CASCADE,
    subject     TEXT NOT NULL,
    topic       TEXT NOT NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('study', 'revision')),
    day         TEXT NOT NULL,                  -- local YYYY-MM-DD
    minutes     INTEGER NOT NULL,
    done        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE people (
    name        TEXT PRIMARY KEY COLLATE NOCASE,
    notes       TEXT NOT NULL DEFAULT '',
    updated_at  TEXT NOT NULL
);

CREATE TABLE kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE gmail_links (
    message_id     INTEGER PRIMARY KEY REFERENCES messages(id),
    gmail_id       TEXT NOT NULL UNIQUE,
    thread_id      TEXT NOT NULL,
    reply_to       TEXT NOT NULL,   -- address the reply goes to
    subject        TEXT NOT NULL DEFAULT '',
    rfc_message_id TEXT NOT NULL DEFAULT '',  -- Message-ID header, for In-Reply-To
    references_hdr TEXT NOT NULL DEFAULT ''
);

CREATE TABLE daily_stats (
    day      TEXT PRIMARY KEY,          -- local date, YYYY-MM-DD
    handled  INTEGER NOT NULL DEFAULT 0, -- replies sent
    rejected INTEGER NOT NULL DEFAULT 0  -- drafts skipped
);

CREATE INDEX idx_approvals_status ON approvals(status);
