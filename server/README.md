# Aide 2 server

Work in progress on the `aide2` branch. Plan: [../docs/aide2-spec.md](../docs/aide2-spec.md).
Aide 1 (`aide-backend/`, `aide-ui/`) keeps running until Aide 2 replaces it.

```
aide/
  config.py        settings; your profile/rules live in data/config (seeded from config/ defaults)
  services.py      what Aide does: take in messages, draft, queue, send, quiet mode, study plan
  core/            pure logic, no web code: drafter, safety checks, deadlines, planner, food, voice
  api/             one router per area (approvals, tasks, study, people, food, voice, settings) + security
  channels/        where messages come from and replies go (Gmail now, Telegram in phase 5)
  db/              SQLite connection, numbered migrations, store.py (queries)
  import_aide1.py  bring your Aide 1 data over
config/            default rules, style profile, food profile (shipped, in git)
data/              YOUR data: database, settings, backups, sign-ins (git-ignored, never committed)
tests/
```

Set up once (from this folder):

```bash
python -m venv .venv
```
```bash
.venv\Scripts\python -m pip install -e ".[dev]"
```

Bring your Aide 1 data over (reads Aide 1 only, never changes it):

```bash
.venv\Scripts\python -m aide.import_aide1
```

Start the server (this computer only, http://127.0.0.1:8000):

```bash
.venv\Scripts\python -m aide
```

Run every check from the repo root: `.\check.ps1`.

Migrations: add `aide/db/migrations/000N_what_it_does.sql`. It runs once, in order, all-or-nothing;
never edit one that has shipped.
