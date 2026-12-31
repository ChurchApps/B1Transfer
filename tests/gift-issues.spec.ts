import { expect, test, type Page } from "@playwright/test";

async function openBackupDestination(page: Page) {
  await page.goto("/");
  const church = page.locator('[role="dialog"] h3:has-text("Grace Community Church")').first();
  await church.or(page.getByText("Choose a data source")).first().waitFor({ timeout: 30000 });
  if (await church.isVisible()) await church.click();
  await page.getByText("B1 Database", { exact: true }).click();
  const load = page.getByRole("button", { name: "Load this church’s data" });
  const next = page.getByRole("button", { name: "Continue to Destination" });
  await load.or(next).first().waitFor({ timeout: 60000 });
  if (await load.isVisible()) await load.click();
  await next.click({ timeout: 60000 });
  await page.getByText("B1 Backup", { exact: true }).click();
}

test("a gift that blocks an export is named so it can be found in B1 Admin, and a drifted total does not block", async ({ page }) => {
  let loaded = 0;
  await page.route("**/giving/donations", async route => {
    const response = await route.fetch();
    const gifts: { id: string, amount: number }[] = await response.json();
    // The first gift has a real third decimal. Every other one carries floating-point noise, as B1 Admin once saved totals.
    loaded = gifts.length;
    await route.fulfill({ response, json: gifts.map((gift, i) => ({ ...gift, amount: i ? gift.amount + 4e-15 * gift.amount : 25.333 })) });
  });
  await openBackupDestination(page);

  const alert = page.getByRole("alert").filter({ hasText: "Resolve these issues before transferring" });
  await expect(alert.getByRole("listitem")).toHaveCount(1);
  expect(loaded).toBeGreaterThan(1);
  await expect(alert.getByRole("listitem")).toHaveText(/^Gift of 25\.333 on \w{3} \d{1,2}, \d{4} from .+ \(batch “.+”, .+\): the amount has more than two decimal places$/);
  await expect(alert).toContainText("Correct these gifts in B1 Admin, then start again from Source.");
  await expect(page.getByRole("button", { name: "Start Export" })).toBeDisabled();
});

test("empty gift records are skipped with a notice instead of blocking the export", async ({ page }) => {
  await page.route("**/giving/donations", async route => {
    const response = await route.fetch();
    const empty = (id: string) => ({ id, batchId: null, personId: null, donationDate: null, amount: null, currency: null, method: null, methodDetails: null, notes: null, memo: null, transactionId: null, status: "complete" });
    await route.fulfill({ response, json: [...await response.json(), empty("empty-gift1"), empty("empty-gift2")] });
  });
  await openBackupDestination(page);

  await expect(page.getByText("One file with people, photos")).toBeVisible();
  await expect(page.getByText("no amount was entered")).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: "Skipped 2 empty gift records with no donor, date, amount, fund or batch" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Export" })).toBeEnabled();
});
