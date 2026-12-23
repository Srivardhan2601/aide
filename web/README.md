# Aide 2 app

React + TypeScript. Built files are served by the Aide server.

```
src/api/        calls to the server; schema.ts is generated from it (don't edit)
src/app/        shell, tabs, live state (useAide), wording for dates
src/features/   one folder per screen: home, approvals, tasks, study, settings, setup, phone
public/         the installable app: icons, manifest, notifications (sw.js)
src/design/     colours, components and motion; see them all at /design
e2e/            tests that drive the real app and server in a browser
```

Build it (once, and after changes), then start the server and open http://127.0.0.1:8000:

```bash
npm install
npm run build
```

While working on it: `npm run dev` (http://localhost:5173, needs the server running).

Checks: `npm run check` (types and unit tests). In a real browser, with a throwaway database:
`npx playwright install chromium` once, then `npm run e2e`.

After changing `server/aide/api/schemas.py`, run `python -m aide.export_types` in `server/`.
