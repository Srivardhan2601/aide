import { expect, test } from "@playwright/test";

const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };

test("a deadline can be added, edited, finished and removed", async ({ page, request }) => {
  for (const d of await (await request.get("/api/deadlines?include_done=true")).json()) await request.delete(`/api/deadlines/${d.id}`);
  await page.goto("/tasks");
  await expect(page.getByText("Nothing due")).toBeVisible();
  await page.getByRole("button", { name: "Add something due" }).click();
  await page.getByLabel("What").fill("Lab record");
  await page.getByLabel("Date").fill(day(2));
  await page.getByRole("button", { name: "Save" }).click();
  const coming = page.getByRole("region", { name: "Coming up" });
  await expect(coming.getByText("Lab record")).toBeVisible();

  // The same thing, typed the way you'd say it.
  await page.getByLabel("Quick add").fill("no date here");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(/No date found/)).toBeVisible();
  await page.getByLabel("Quick add").fill("OS assignment due tomorrow 5pm");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(/^Added: .*Tomorrow/)).toBeVisible();
  for (const d of await (await request.get("/api/deadlines")).json()) if (d.title !== "Lab record") await request.delete(`/api/deadlines/${d.id}`);
  await page.reload();

  await page.getByRole("button", { name: "Edit Lab record" }).click();
  await page.getByLabel("What").fill("DBMS lab record");
  await page.getByLabel("Time (optional)").fill("17:00");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(coming.getByText(/5:00\sPM/)).toBeVisible();

  await coming.getByText("DBMS lab record").click();
  await expect(page.getByRole("region", { name: "Done" }).getByText("DBMS lab record")).toBeVisible();

  await page.getByRole("button", { name: "Edit DBMS lab record" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Nothing due")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("DBMS lab record").first()).toBeVisible();
});

test("an exam becomes a study plan, and removing it asks first", async ({ page }) => {
  await page.goto("/tasks");
  await page.getByRole("radio", { name: "Study plan" }).click();
  await page.getByRole("button", { name: "Add an exam to study for" }).click();
  await page.getByLabel("Subject").fill("Operating Systems");
  await page.getByLabel("Exam date").fill(day(4));
  await page.getByLabel("Topics, one per line").fill("Scheduling\nDeadlocks\n");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText("Operating Systems: Scheduling").click();
  await expect(page.getByRole("checkbox", { name: /Operating Systems: Scheduling/ })).toBeChecked();
  const exams = page.getByRole("region", { name: "Exams" });
  await exams.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("dialog", { name: "Remove Operating Systems?" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No study plan yet")).toBeVisible();
});

test("settings are saved and still there after a reload", async ({ page, request }) => {
  await request.patch("/api/profile", { data: { formOfAddress: "Boss" } }); // the phone run may have saved "Sri" already
  await page.goto("/settings");
  await page.getByLabel("What should Aide call you?").fill("Sri");
  await page.getByRole("region", { name: "About you" }).getByRole("button", { name: /save/i }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  const rules = page.getByRole("region", { name: "Rules" });
  await rules.getByLabel("Always ask me first").fill("money\n\nplans");
  await rules.getByRole("button", { name: "Save rules" }).click();
  await expect(page.getByText("Rules saved")).toBeVisible();

  await page.getByRole("button", { name: "3 hours" }).click();
  await expect(page.getByText(/On until/)).toBeVisible();
  await page.getByRole("button", { name: "End now" }).click();
  await expect(page.getByRole("button", { name: "3 hours" })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("What should Aide call you?")).toHaveValue("Sri");
  await expect(rules.getByLabel("Always ask me first")).toHaveValue("money\nplans");
  expect((await (await request.get("/api/rules")).json()).hardRules.length).toBeGreaterThan(0);
});

test("auto-send is off, and turning it on asks first", async ({ page, request }) => {
  await page.goto("/settings");
  const toggle = page.getByRole("switch", { name: "Send simple replies without asking" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect((await (await request.get("/api/autosend")).json()).enabled).toBe(false);
  await toggle.click();
  await page.getByRole("button", { name: "Turn it on" }).click();
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
});

test("a backup downloads and restores", async ({ page }) => {
  await page.goto("/settings");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download a backup" }).click();
  const file = await (await download).path();
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from("not json") });
  await expect(page.getByText("That file couldn't be read")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(file);
  const reloaded = page.waitForEvent("load");
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await reloaded;
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("setup says what's missing and refuses the wrong Google file", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Open Setup" }).click();
  await expect(page.getByRole("region", { name: "Claude" }).getByText("No Claude key yet")).toBeVisible();
  const file = page.getByRole("region", { name: "Gmail" }).locator('input[type="file"]');
  const google = { client_id: "a", client_secret: "b", auth_uri: "https://accounts.google.com/o/oauth2/auth", token_uri: "https://oauth2.googleapis.com/token" };
  const upload = (data: unknown) => file.setInputFiles({ name: "c.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
  await upload({ web: google });
  await expect(page.getByText("That file is for a web app")).toBeVisible();
  await upload({ installed: google });
  await expect(page.getByRole("button", { name: "Sign in to Google" })).toBeVisible();
});

test("phone access says what's missing", async ({ page }) => {
  // Say Tailscale is missing, so this passes on a laptop that has it.
  await page.route("**/api/phone", async (route) => {
    const now = await (await route.fetch()).json();
    await route.fulfill({ json: { ...now, state: "missing", host: null, detail: "Tailscale isn't installed on this laptop." } });
  });
  await page.goto("/settings");
  await page.getByRole("link", { name: "Open Phone" }).click();
  await expect(page.getByText("Tailscale isn't installed on this laptop.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pair a phone" })).toBeHidden();
});

for (const path of ["/tasks", "/settings", "/setup", "/phone"])
  test(`${path} fits the screen`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle").catch(() => {});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
