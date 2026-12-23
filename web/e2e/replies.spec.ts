import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

type Reply = { id: number; status: string; draft: string };

async function message(request: APIRequestContext, from: string, text = "Pushed the latest changes, check when free."): Promise<Reply> {
  const res = await request.post("/api/messages", { data: { channel: "telegram", from, text } });
  expect(res.status()).toBe(201);
  return res.json();
}
const reply = async (request: APIRequestContext, id: number): Promise<Reply> => (await request.get(`/api/approvals/${id}`)).json();
const card = (page: Page, from: string) => page.getByRole("region", { name: `Reply to ${from}` });

test.beforeEach(async ({ request }) => {
  // Start every test with an empty queue.
  for (const path of ["/api/approvals?status=pending", "/api/approvals/snoozed"])
    for (const a of await (await request.get(path)).json()) await request.post(`/api/approvals/${a.id}/reject`);
});

test("an edited reply is approved, and what you wrote is what goes", async ({ page, request }) => {
  const { id } = await message(request, "Asha");
  await page.goto("/approvals");
  await card(page, "Asha").getByLabel("Aide's draft").fill("Looks good, merging tonight.");
  await card(page, "Asha").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Replying to Asha…")).toBeVisible();
  await expect(page.getByText("All replies handled")).toBeVisible();
  await expect(page.getByText("Saved, not sent: Telegram isn't connected yet")).toBeVisible();
  expect(await reply(request, id)).toMatchObject({ status: "sent", draft: "Looks good, merging tonight." });
});

test("undo stops the reply and brings the card back", async ({ page, request }) => {
  const { id } = await message(request, "Bala");
  await page.goto("/");
  await card(page, "Bala").getByRole("button", { name: "Approve" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card(page, "Bala")).toBeVisible();
  await page.waitForTimeout(3500); // past the undo window: still not sent
  expect((await reply(request, id)).status).toBe("pending");
});

test("skip can be undone, and only then is it final", async ({ page, request }) => {
  const { id } = await message(request, "Charu");
  await page.goto("/approvals");
  await card(page, "Charu").getByRole("button", { name: "Skip" }).click();
  await expect(card(page, "Charu")).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card(page, "Charu")).toBeVisible();
  expect((await reply(request, id)).status).toBe("pending");
  await card(page, "Charu").getByRole("button", { name: "Skip" }).click();
  await expect.poll(async () => (await reply(request, id)).status, { timeout: 9000 }).toBe("rejected");
});

test("later hides a reply until you bring it back", async ({ page, request }) => {
  await message(request, "Divya");
  await page.goto("/approvals");
  await card(page, "Divya").getByRole("button", { name: "Later" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tomorrow morning" }).click();
  await expect(card(page, "Divya")).toBeHidden();
  await page.getByRole("button", { name: "Bring back" }).click();
  await expect(card(page, "Divya")).toBeVisible();
});

test("asking for a change rewrites the draft", async ({ page, request }) => {
  await message(request, "Esha");
  await page.goto("/approvals");
  await card(page, "Esha").getByRole("button", { name: "Change" }).click();
  await page.getByLabel("Or say what to change").fill("say I'll look at it tonight");
  await page.getByRole("button", { name: "Rewrite" }).click();
  await expect(card(page, "Esha").getByLabel("Aide's draft")).toHaveValue(/look at it tonight/i);
});

test("a pasted message gets a draft", async ({ page }) => {
  await page.goto("/approvals");
  await page.getByRole("button", { name: "Paste a message" }).click();
  await page.getByLabel("Who sent it").fill("Gita");
  await page.getByLabel("Their message").fill("Are you coming tomorrow?");
  await page.getByRole("button", { name: "Draft a reply" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(card(page, "Gita").getByLabel("Aide's draft")).not.toHaveValue("");
});

test("your typing survives the background refresh", async ({ page, request }) => {
  await message(request, "Farah");
  await page.goto("/approvals");
  const draft = card(page, "Farah").getByLabel("Aide's draft");
  await draft.fill("Half a thou");
  await page.waitForResponse((r) => r.url().includes("status=pending"), { timeout: 8000 });
  await page.waitForTimeout(300);
  await expect(draft).toHaveValue("Half a thou");
});

test("home: study and deadlines tick off, nothing scrolls sideways", async ({ page, request }) => {
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
  const subject = await (await request.post("/api/study/subjects", { data: { name: "DBMS", examDate: day(3), topics: ["Joins"] } })).json();
  await request.post("/api/deadlines", { data: { title: "Lab record", kind: "assignment", dueDate: day(1), dueTime: "17:00" } });
  await page.goto("/");
  await page.getByText("DBMS: Joins").click();
  await expect(page.getByRole("checkbox", { name: /DBMS: Joins/ })).toBeChecked();
  await page.getByText("Lab record").first().click();
  await expect(page.getByText("Done: Lab record")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const s of subject.subjects) await request.delete(`/api/study/subjects/${s.id}`);
});

test("says so when the server is unreachable", async ({ page }) => {
  await page.route("**/api/**", (r) => r.abort());
  await page.goto("/approvals");
  await expect(page.getByText("Aide isn't answering")).toBeVisible();
  await page.unroute("**/api/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Approvals" })).toBeVisible();
});
