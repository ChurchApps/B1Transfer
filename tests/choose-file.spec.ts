import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

const csv = (text: string) => ({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(text) });

test("a file can be corrected, chosen again and swapped for another", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/");
  await page.getByText("Custom CSV / Excel", { exact: true }).click();
  const input = page.locator('input[type="file"][accept*=".csv"]').last();

  await input.setInputFiles(csv("First Name,Last Name\n"));
  await expect(page.getByText(/appears to be empty/)).toBeVisible();
  // Browsers only report a choice that differs from the last one, so nothing may be left chosen.
  await expect(input).toHaveValue("");
  await input.setInputFiles([]);

  await input.setInputFiles(csv("First Name,Last Name\nAna,Reyes\n"));
  await expect(page.getByRole("heading", { name: "Map Your Fields" })).toBeVisible();
  await page.getByRole("button", { name: "Choose another file" }).click();
  await expect(page.getByText(/Drag & drop your/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("a damaged zip among several files is reported", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Breeze", { exact: true }).click();
  await page.locator('input[type="file"]').last().setInputFiles([csv("First Name\nAna\n"), { name: "bad.zip", mimeType: "application/zip", buffer: Buffer.from("not a zip") }]);
  await expect(page.getByText(/Failed to parse file/)).toBeVisible();
});
