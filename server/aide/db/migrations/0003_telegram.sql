-- Which Telegram chat a message came from, so an approved reply goes back to exactly that person.
CREATE TABLE telegram_links (
    message_id   INTEGER PRIMARY KEY REFERENCES messages(id),
    chat_id      INTEGER NOT NULL,
    access_hash  INTEGER NOT NULL,
    last_id      INTEGER NOT NULL,   -- the newest message this reply answers
    UNIQUE (chat_id, last_id)
);
