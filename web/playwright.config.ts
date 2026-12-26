// End-to-end tests: the built app and the real server, with a throwaway database and the template drafter.
// First time only: npx playwright install chromium. Or use the Chrome you have: AIDE_E2E_CHANNEL=chrome
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const venv = ["../server/.venv/Scripts/python.exe", "../server/.venv/bin/python"].find((p) => existsSync(p));
const python = process.env.AIDE_PYTHON ?? (venv ? join("..", "server", venv.slice("../server/".length)) : "python");
const data = process.env.AIDE_E2E_DATA ?? (process.env.AIDE_E2E_DATA = join(tmpdir(), `aide-e2e-${Date.now()}`));
const port = Number(process.env.AIDE_E2E_PORT ?? 8123); // not 8000, so it never meets your real Aide

export default defineConfig({
  testDir: "e2e",
  workers: 1, // one server, one queue: the tests take turns
  use: { baseURL: `http://127.0.0.1:${port}`, channel: process.env.AIDE_E2E_CHANNEL },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "laptop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `"${python}" -m aide`,
    url: `http://127.0.0.1:${port}/api/health`,
    env: {
      PYTHONPATH: join("..", "server"), AIDE_DATA_DIR: data, AIDE_DB: join(data, "aide.db"), AIDE_PORT: String(port),
      AIDE_UNDO_SECONDS: "3", AIDE_GMAIL: "off", ANTHROPIC_API_KEY: "", AIDE_CONFIG_DIR: "",
    },
  },
});
