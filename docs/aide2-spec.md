# Aide 2: spec

Status: approved 2026-12-22 · decisions in §9

## 1. Goal

Aide 1 proved the ideas: drafts in your voice, nothing sent without your OK, study planner, voice.
Aide 2 keeps those and fixes what holds it back:

| Aide 1 problem | Aide 2 answer |
|---|---|
| Only Gmail is real; other apps are mock-ups | Real Telegram + Gmail, Google Calendar |
| Phone works only on home Wi-Fi, after certificate + firewall setup | Works anywhere, no certificate install |
| Setup is a checklist of manual steps (key, certificate, firewall) | One installer + a setup screen that checks and guides each step |
| `app.js` is one 3,600-line file; `main.py` one giant function | Typed components and modules, each with one job |
| Styles grew over time | One design system, designed before it's built |
| Study planner only plans | Quizzes you, tracks weak topics, adapts |

**Non-goals:** multi-user, an app-store app, WhatsApp or Instagram (see §4).

## 2. What carries over unchanged (the "trust core")

These rules are the reason Aide is safe. They move to Aide 2 with their tests, behaviour unchanged:

1. Nothing is sent without your approval (except opt-in auto-send for the safest replies, capped daily).
2. Undo window before any send.
3. Safety floor on every AI draft: rule-based label can only get stricter; drafts that agree to money,
   deadlines or commitments, or leak personal details, are replaced (`guardrails.py`, `classifier.py`).
4. Food: planned in Aide, placed by Claude only after "yes, place it". Never by voice.
5. Voice sending needs a spoken "yes".
6. API keys only from environment variables. Secrets never committed.
7. Other websites can't use Aide (Origin/Host checks).

## 3. Architecture

```
aide/
  server/            Python 3.14, FastAPI
    aide/core/       drafting, safety, classifier, planner (pure logic, no web code)
    aide/channels/   gmail.py, telegram.py: one interface: fetch_new() / send_reply()
    aide/calendar/   Google Calendar sync
    aide/api/        one router per area: approvals, tasks, study, food, voice, settings
    aide/db/         SQLite + migrations (schema versioned, not ad hoc)
    tests/
  web/               React + TypeScript + Vite, installable PWA
    src/design/      tokens + base components (Button, Card, Sheet, ...)
    src/features/    approvals/, home/, study/, tasks/, food/, talk/, settings/
    src/api/         typed client generated from the server's OpenAPI schema
  docs/
```

Decisions:

- **Keep Python + FastAPI.** The proven logic is Python; rewriting it in another language adds risk, not value.
- **React + TypeScript** for the app. Types catch the mistakes a 3,600-line JS file hides.
- **Typed API client generated from OpenAPI**, so the app and server can't silently disagree.
- **Channels share one interface.** Adding an app later = one new file, no changes elsewhere.
- **SQLite stays** (one user, one machine), but with numbered migrations instead of hand edits.

## 4. Features

### 4.1 Real chat apps
- **Telegram: real.** Read and reply to your own chats through Telegram's official user API
  (Telethon, your own `api_id` from my.telegram.org). Same approval queue as Gmail.
  Only one-to-one chats you switch on; no groups, channels, bots or Telegram's own login-code chat.
  A burst of messages is one draft, and answering in Telegram yourself withdraws it.
- **Gmail: real** (carried over).
- **WhatsApp / Instagram: not possible honestly.** Their official APIs are for businesses, not personal
  accounts, and unofficial tools risk getting your account banned. They're removed from the app instead
  of shown as mock-ups.

### 4.2 Google Calendar
- Read your calendar: Aide knows when you're busy, and "when are you free?" replies use real gaps
  instead of the fixed "evenings" text.
- Exams and deadlines found in messages can be added to the calendar, **after you approve each one**.
- Study sessions are planned around classes and events.
- One Google sign-in for Gmail and Calendar, done in Settings, Google (no terminal). The calendar
  permission covers only calendars you own (`calendar.events.owned`); Aide reads the main one.
- Anything that shares your free time always waits for approval, even with auto-send on.
- Events stay in memory: never in the database, backups or Claude prompts (only open times are).

### 4.3 Phone app that works anywhere
- **Tailscale** (free for personal use) puts your phone and laptop on a private network that works on any
  Wi-Fi or mobile data, with a real HTTPS certificate. No home CA, no firewall rules, no McAfee changes.
- Aide still runs only on your laptop; nothing is exposed to the internet. The laptop must be on.
- Security change: requests through Tailscale arrive from `localhost`, so "is local" is no longer enough.
  Tailscale always adds forwarding headers and keeps the address used, so anything forwarded, or not
  addressed to localhost, counts as remote: it needs a device pass and can't use laptop-only settings
  (backup, auto-send, pairing). The laptop itself needs no pass. Tailscale Funnel (public internet) is
  refused. See `server/aide/api/security.py` and `tests/test_phone.py`.
- Installable PWA with notifications and the mic working on the phone.

### 4.4 Smarter study help
- Add notes per subject (paste text or upload a PDF).
- **Quiz mode** (typed or by voice): Claude asks questions from your notes, checks answers, explains misses.
- Weak topics get scored; the planner gives them more time and quizzes them again (spaced repetition).
- Exam countdown on Home uses calendar + plan together.
- Each question keeps the exact line of the notes behind its answer; one that isn't really in the notes is
  dropped. You can overrule any mark. PDFs are read on the laptop; Claude reads scans only if you agree.

## 5. Design system

Designed first, built once:
- Tokens: colour, type scale, spacing, radius, motion; light and dark from the same tokens.
- Mobile-first: every screen designed at 375px, then widened. 44px tap targets.
- A small component set (about 15) that every screen uses; no one-off styles.
- Accessibility built in: contrast checked, keyboard and screen-reader labels on every control.
- Deliverable before coding screens: a design page showing every component in both themes, for Sri to approve.

## 6. Setup and everyday running

Aide 1 setup took a key in Windows settings, a certificate, a firewall rule and McAfee changes.
Aide 2 target: **one installer, then everything else from inside the app.**

- **`install.cmd`**: checks Python, creates the environment, installs packages, builds the app, adds a
  Start-menu shortcut and (optional) starts Aide when you log in. Safe to run again to update.
- **Setup screen** (first run, and Settings → Setup): a checklist that tests each piece live and shows
  the next step only when needed:
  Claude key ✓ · About you ✓ · Gmail ✓ · Google Calendar ✓ · Telegram ✓ · Phone (Tailscale) ✓
- **Status, not guesswork:** a Health panel shows what's connected, the last Gmail/Telegram check, and
  the last error in plain words ("Gmail sign-in expired: Reconnect").
- **Secrets stay out of files the app shares:** the Claude key is still read from the environment;
  Google and Telegram sign-ins live in `server/secrets/` (git-ignored, never in backups).
- **Runs quietly:** no black window to keep open; a small tray/background process with a log file.

## 7. Quality bar ("not vibe coded")

- Every feature starts as a short written plan, then tests, then code.
- Server: pytest; the trust-core tests (§2) move over first and must pass before anything else ships.
- App: type-checked (TypeScript strict), unit tests (Vitest), and end-to-end tests of the key flows
  (approve, undo, quiz) in a real browser (Playwright).
- One command runs all checks; nothing is committed while they fail.
- No file over ~400 lines; each module has one job.

## 8. Build order

Each phase ends with something usable and all checks passing. Aide 1 keeps running until Aide 2 can
replace it.

| Phase | Delivers |
|---|---|
| 0. Foundation ✔ | New folders, server modules, trust core + its tests ported, database migrations, one check command |
| 1. Design system (cricket theme, awaiting approval) | Tokens, components, design page (Sri approves the look) |
| 2. Core app (server ✔, data import ✔, screens ✔, Setup screen ✔, install.cmd ✔; live Gmail test next) | Home, Approvals, Tasks, Settings, Setup screen on the new stack, Gmail working, **your Aide 1 data imported**, `install.cmd`. **Aide 2 replaces Aide 1 here** |
| 3. Phone anywhere ✔ | Tailscale setup, device passes for every device, PWA |
| 4. Google Calendar (built ✔; connect a real account next) | Read schedule, real availability, approved calendar adds |
| 5. Telegram (built ✔; connect a real account next) | Real chats through the shared channel interface |
| 6. Study help (built ✔; try with real notes next) | Notes, quiz mode (typed + voice), weak-topic tracking |
| 7. Carry the rest ✔ | Food, people notes, search, backup, talk mode, and what this list had missed: remind me later, quiet mode, activity and weekly recap, editing rules, learned replies, morning summary and due-soon alerts. **Aide 1 can retire once Gmail works in Aide 2** |

## 9. Decisions (Sri, 2026-12-22)

1. **Telegram:** personal account through the official user API, with your own credentials. ✔
2. **Phone:** Tailscale on laptop and phone. ✔
3. **Aide 1 data:** imported (learned replies, tasks, study plan, people notes, settings). Aide 1's
   database is read, never changed, so you can always go back. ✔
