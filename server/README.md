# Aide 2 server

Work in progress on the `aide2` branch. Plan: [../docs/aide2-spec.md](../docs/aide2-spec.md).
Aide 1 (`aide-backend/`, `aide-ui/`) keeps running until Aide 2 replaces it in phase 2.

```
aide/
  config.py        settings, profile and rules files
  core/            pure logic, no web code: drafter, safety checks (classifier, guardrails),
                   deadlines, planner, food, voice
  db/              SQLite connection + numbered migrations (migrations/0001_*.sql ...)
config/            default rules, style profile, food profile
tests/
```

Set up once (from this folder):

```bash
python -m venv .venv
```
```bash
.venv\Scripts\python -m pip install -e ".[dev]"
```

Run every check from the repo root: `.\check.ps1`.

Migrations: add `aide/db/migrations/000N_what_it_does.sql`. It runs once, in order, all-or-nothing;
never edit one that has shipped.
