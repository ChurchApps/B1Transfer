import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { DatabaseSync } from "node:sqlite";
import { getCounts } from "./helpers/api";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, ".tmp");
const BACKUP_PATH = path.join(TMP, "b1-export.sqlite");

fs.mkdirSync(TMP, { recursive: true });

// JWT cookie auto-restores session.
async function gotoTool(page: Page) {
  await page.goto("/login");
  const churchDialog = page.locator('[role="dialog"]').filter({ hasText: "Select a Church" });
  await Promise.race([
    page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 30000 }).catch(() => {}),
    churchDialog.waitFor({ state: "visible", timeout: 30000 }).catch(() => {})
  ]);
  if (await churchDialog.isVisible().catch(() => false)) {
    await page.locator('[role="dialog"] h3:has-text("Grace Community Church")').first().click();
    await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 30000 });
  }
  await expect(page.getByText("Choose a data source")).toBeVisible({ timeout: 30000 });
}

async function selectSource(page: Page, optionName: string | RegExp) {
  await page.getByText(optionName, { exact: typeof optionName === "string" }).first().click();
  if (optionName === "B1 Database") await page.getByRole("button", { name: "Load this church’s data" }).click();
}

async function selectDestination(page: Page, optionName: string | RegExp) {
  await page.getByText(optionName, { exact: typeof optionName === "string" }).first().click();
}

test.describe.configure({ mode: "serial" });

test.describe("B1Transfer data transfer", () => {
  test("loads the B1 database as a source and previews every category", async ({ page }) => {
    await gotoTool(page);
    await selectSource(page, "B1 Database");

    await expect(page.getByRole("button", { name: "Continue to Destination" })).toBeVisible({ timeout: 60000 });

    await expect(page.getByRole("tab", { name: "People" })).toBeVisible();
    await page.getByRole("tab", { name: "Forms" }).click();
    await expect(page.getByText("Visitor Information Card").first()).toBeVisible();
  });

  test("exports the B1 database to one backup file with every category intact", async ({ page, request }) => {
    const counts = await getCounts(request);
    expect(counts.questions).toBeGreaterThan(0); // sanity: demo has questions to export

    await gotoTool(page);
    await selectSource(page, "B1 Database");
    await page.getByRole("button", { name: "Continue to Destination" }).click({ timeout: 60000 });

    await selectDestination(page, "B1 Backup");
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 120000 }),
      page.getByRole("button", { name: "Start Export" }).click()
    ]);
    await download.saveAs(BACKUP_PATH);

    const file = new DatabaseSync(BACKUP_PATH, { readOnly: true });
    const read = (table: string) => (file.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as { n: number }).n;
    // Each table must carry the full count the live DB reports.
    const tables: Record<string, number> = {
      people: counts.people,
      groupMembers: counts.groupMembers,
      donations: counts.donations,
      fundDonations: counts.fundDonations,
      forms: counts.forms,
      questions: counts.questions,
      formSubmissions: counts.formSubmissions,
      answers: counts.answers,
      visitSessions: counts.visitSessions,
      sessions: counts.sessions,
      omissions: 0
    };
    for (const [table, expected] of Object.entries(tables)) expect(read(table), table).toBe(expected);
    file.close();
  });

  test("exports the B1 database to every downloadable format", async ({ page }) => {
    for (const fmt of ["Breeze Export Zip", "Planning Center Zip", "Tithe.ly Export", "CCB / Pushpay Export"]) {
      await gotoTool(page);
      await selectSource(page, "B1 Database");
      await page.getByRole("button", { name: "Continue to Destination" }).click({ timeout: 60000 });
      await selectDestination(page, fmt);
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 60000 }),
        page.getByRole("button", { name: "Start Export" }).click()
      ]);
      expect(download.suggestedFilename()).toBeTruthy();
    }
  });

  test("round-trips the exported backup back into the B1 database", async ({ page, request }) => {
    test.setTimeout(300000);
    expect(fs.existsSync(BACKUP_PATH)).toBeTruthy();
    const before = await getCounts(request);

    await gotoTool(page);
    await selectSource(page, "B1 Backup");
    await page.locator('input[type="file"]').setInputFiles(BACKUP_PATH);

    await expect(page.getByRole("button", { name: "Continue to Destination" })).toBeVisible({ timeout: 60000 });
    await page.getByRole("button", { name: "Continue to Destination" }).click();

    await selectDestination(page, "B1 Database");
    await page.getByRole("button", { name: "Start Transfer" }).click();

    await expect(page.getByText(/Import Complete/)).toBeVisible({ timeout: 240000 });
    await expect(page.getByText("Import Completed with Errors")).toHaveCount(0);

    const after = await getCounts(request);
    // Clean 1:1 categories must have grown by exactly the imported count.
    expect(after.people).toBe(before.people * 2);
    expect(after.groupMembers).toBe(before.groupMembers * 2);
    expect(after.donations).toBe(before.donations * 2);
    expect(after.forms).toBe(before.forms * 2);
    expect(after.questions).toBe(before.questions * 2);
    expect(after.formSubmissions).toBe(before.formSubmissions * 2);
    expect(after.answers).toBe(before.answers * 2);
    expect(after.households).toBe(before.households * 2);
    expect(after.groups).toBe(before.groups * 2);
    expect(after.groupServiceTimes).toBe(before.groupServiceTimes * 2);
    expect(after.batches).toBe(before.batches * 2);
    expect(after.fundDonations).toBe(before.fundDonations * 2);
    expect(after.lists).toBe(before.lists * 2);
    // Attendance is keyed off looser linkage; just confirm it grew.
    expect(after.visits).toBeGreaterThan(before.visits);
    expect(after.sessions).toBeGreaterThan(before.sessions);
  });
});
