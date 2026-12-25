import { expect, test } from "@playwright/test";

test.use({ timezoneId: "America/Chicago" });

test("Preview shows the day a gift was given, west of UTC too", async ({ page }) => {
  await page.goto("/");
  await page.getByText("CCB / Pushpay", { exact: true }).click();
  await page.locator('input[type="file"]').last().setInputFiles({
    name: "giving.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Individual ID,First Name,Last Name,Transaction Date,Amount,Fund\n1,Ana,Reyes,3/8/2026,25.00,General\n")
  });
  await page.getByRole("tab", { name: "Donations" }).click();
  await expect(page.getByRole("row", { name: /Ana Reyes/ })).toContainText("Mar 8, 2026");
});

test("Preview counts the members and visits of a church read straight from B1", async ({ page }) => {
  await page.goto("/login");
  const church = page.locator('[role="dialog"] h3:has-text("Grace Community Church")').first();
  await church.or(page.getByText("Choose a data source")).first().waitFor({ timeout: 30000 });
  if (await church.isVisible()) await church.click();
  await page.getByText("B1 Database", { exact: true }).click();
  await page.getByRole("button", { name: /Load this church/ }).click();
  await page.getByRole("tab", { name: "Groups" }).click({ timeout: 60000 });
  await expect(page.getByRole("row", { name: /Elementary \(3-5\)/ }).first()).toContainText(/[1-9]\d* members?/);
  await page.getByRole("tab", { name: "Attendance" }).click();
  await expect(page.getByRole("row", { name: /Sunday Morning Service/ }).first()).toContainText(/[1-9]\d*$/);
});
