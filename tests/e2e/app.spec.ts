import { expect, test, type Page } from "@playwright/test";
const shot = (p: Page, name: string) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : Promise.resolve());
const signIn = async (p: Page, who = "operations manager") => { await p.goto("/"); await p.getByRole("button", { name: `Continue as ${who}` }).click(); await expect(p.getByRole("heading", { name: "January 2027" })).toBeVisible({ timeout: 30_000 }); };

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ page }) => { page.on("dialog", (d) => d.accept()); page.on("pageerror", (e) => { throw e; }); });

test("reset, then every view shows the month", async ({ page }) => {
  await page.goto("/"); await shot(page, "login"); await signIn(page);
  await page.getByRole("button", { name: "Reset sample data" }).click(); await expect(page.getByText("Sample data reset")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("All required cover in place")).toBeVisible(); await shot(page, "company");
  for (const v of ["Pod", "Brand", "Process", "Employee"]) { await page.getByRole("group", { name: "View" }).getByRole("button", { name: v, exact: true }).click(); await shot(page, "view-" + v.toLowerCase()); }
});

test("only owner away: gap, ranked fix, save, publish", async ({ page }) => {
  await signIn(page); await page.getByRole("button", { name: "Changes", exact: true }).click(); await expect(page.getByText("All relief is away for a week")).toBeVisible(); await shot(page, "changes");
  await page.getByRole("button", { name: /The only owner is away/ }).click();
  await expect(page.getByText("Uncovered work goes from 0 to 3.")).toBeVisible();
  await page.locator(".panel .isgap").first().click(); await expect(page.getByText("Covers all 3 processes.").first()).toBeVisible(); await shot(page, "gap");
  await page.getByRole("button", { name: "Use this fix" }).first().click(); await expect(page.getByText("Nothing is left uncovered.")).toBeVisible();
  await page.getByRole("button", { name: "Save to draft" }).click(); await expect(page.getByText("Draft, version 2")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click(); await page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published, version 2")).toBeVisible();
  await page.getByRole("button", { name: "Versions", exact: true }).click(); await page.getByRole("button", { name: "See what changed" }).first().click(); await expect(page.getByText(/days? changed for/)).toBeVisible(); await shot(page, "versions");
});

test("impossible week: some gaps stay open and publishing needs a reason", async ({ page }) => {
  await signIn(page); await page.getByRole("button", { name: "Changes", exact: true }).click(); await page.getByRole("button", { name: /All relief is away/ }).click();
  await page.getByRole("button", { name: "Fix all gaps" }).first().click(); await expect(page.getByText(/left with no valid fix/)).toBeVisible({ timeout: 40_000 });
  await page.getByRole("button", { name: "‹ All issues" }).click(); await page.locator(".panel .isgap").first().click(); await expect(page.getByText("ruled out")).toBeVisible(); await shot(page, "impossible");
  await page.getByRole("button", { name: "Save to draft" }).click(); await expect(page.getByText("Draft, version 3")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click(); const go = page.getByRole("button", { name: "Publish with accepted issues" });
  await expect(go).toBeDisabled(); await page.getByLabel("Reason for accepting these").fill("Clients agreed to reduced cover this week"); await shot(page, "publish"); await go.click(); await expect(page.getByText("Published, version 3")).toBeVisible();
});

test("manual edit previews its effect", async ({ page }) => {
  await signIn(page); await page.getByRole("button", { name: /^Karan Mehta, .*: Mitti Skincare/ }).nth(3).click(); await page.locator(".panel").getByRole("button", { name: "Public holiday" }).click(); await expect(page.getByText(/New problem: Mitti Skincare/).first()).toBeVisible(); await shot(page, "edit");
  await page.getByRole("button", { name: "Apply" }).click(); await expect(page.getByText(/Uncovered work goes/)).toBeVisible(); await page.getByRole("button", { name: "Discard" }).click();
});

test("generate a new month, add a brand in setup", async ({ page }) => {
  await signIn(page); await page.getByRole("button", { name: "Next month" }).click(); await expect(page.getByText("No roster for February 2027 yet")).toBeVisible(); await shot(page, "empty");
  await page.getByRole("button", { name: "Generate February 2027" }).click(); await expect(page.getByText("Draft, version 1")).toBeVisible({ timeout: 40_000 }); await expect(page.getByText("All required cover in place")).toBeVisible();
  await page.getByRole("button", { name: "Setup", exact: true }).click(); await shot(page, "setup"); await page.getByRole("button", { name: "Add brand" }).click(); await page.getByLabel("Name").fill("Test Brand"); await shot(page, "form"); await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: /^Test Brand/ }).click(); await page.getByRole("button", { name: "Add a process" }).click(); await page.getByRole("button", { name: "Save" }).click(); await expect(page.locator(".work-item")).toHaveCount(1);
  await page.getByRole("button", { name: "Roster", exact: true }).click(); await expect(page.getByText(/Test Brand/).first()).toBeVisible(); await expect(page.getByText(/gaps to fix/)).toBeVisible();
  await page.getByRole("button", { name: "Previous month" }).click(); await expect(page.getByRole("heading", { name: "January 2027" })).toBeVisible(); await expect(page.getByText("All required cover in place")).toBeVisible();
});

test("a pod lead can request leave and nothing else", async ({ page }) => {
  await signIn(page, "pod lead"); await expect(page.getByRole("button", { name: "Plan again" })).toHaveCount(0);
  const r = await page.request.post("/api/generate", { data: { month: "2027-03", from: null } }); expect(r.status()).toBe(403);
  const s = await page.request.post("/api/save", { data: { note: "x", changes: [{ table: "leaves", op: "upsert", row: { id: "l-x", employeeId: "e-aditi-sharma", startDate: "2027-02-02", endDate: "2027-02-02", status: "approved", reason: "" } }] } }); expect(s.status()).toBe(403);
  await page.getByRole("button", { name: "Changes", exact: true }).click(); await page.getByRole("button", { name: "Send request" }).click(); await expect(page.getByText("Waiting").first()).toBeVisible();
});

test("works on a phone, and signed-out requests are refused", async ({ page, playwright, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await signIn(page); await shot(page, "phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const anon = await playwright.request.newContext({ baseURL }); expect((await anon.get("/api/state?month=2027-01")).status()).toBe(401); expect((await anon.get("/api/keepalive")).status()).toBe(401); await anon.dispose();
  await page.getByRole("button", { name: "Reset sample data" }).click(); await expect(page.getByText("Sample data reset")).toBeVisible({ timeout: 30_000 });
});
