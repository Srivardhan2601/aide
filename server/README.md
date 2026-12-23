# Aide 2 server

Work in progress on the `aide2` branch. Plan: [../docs/aide2-spec.md](../docs/aide2-spec.md).
Aide 1 (`aide-backend/`, `aide-ui/`) keeps running until Aide 2 replaces it.

```
aide/
  config.py        settings; your profile/rules live in data/config (seeded from config/ defaults)
  services.py      what Aide does: take in messages, draft, queue, send, quiet mode, study plan
  core/            pure logic, no web code: drafter, safety checks, deadlines, planner, food, voice
  api/             one router per area (approvals, tasks, study, people, food, voice, settings) + security
  study.py         notes, quizzes and weak topics (core/quiz.py asks Claude, core/recall.py spaces repeats)
  devices.py       paired phones: codes, passes, removal
  channels/google.py    the Google sign-in; channels/calendar.py  busy times, adding events
  channels/telegram.py  your chosen Telegram chats
  tailscale.py     turns phone access on and off
  push.py          notifications
  channels/        where messages come from and replies go (Gmail now, Telegram in phase 5)
  db/              SQLite connection, numbered migrations, store.py (queries)
  import_aide1.py  bring your Aide 1 data over
config/            default rules, style profile, food profile (shipped, in git)
data/              YOUR data: database, settings, backups, sign-ins (git-ignored, never committed)
tests/
```

Install or update (Windows): double-click **`install.cmd`** in the main folder. It checks Python and
Node, sets everything up, builds the app, brings your Aide 1 data over the first time, adds **Aide** and
**Stop Aide** to the Start menu, and starts Aide in the background. Safe to run again after an update.

Aide then runs with no window. Its log is `data/logs/aide.log`.

By hand (development), from this folder:

```bash
python -m venv .venv
```
```bash
.venv\Scripts\python -m pip install -e ".[dev]"
```
```bash
.venv\Scripts\python -m aide.import_aide1
```
```bash
.venv\Scripts\python -m aide
```

`python -m aide.launch` does what the Start-menu shortcut does (start in the background, open the app);
`--stop` stops it.
