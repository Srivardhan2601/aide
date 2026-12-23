-- Tasks you've added to Google Calendar. The id is chosen before asking Google, so a retry can't add it twice.
ALTER TABLE deadlines ADD COLUMN calendar_id TEXT;
ALTER TABLE deadlines ADD COLUMN on_calendar INTEGER NOT NULL DEFAULT 0;
