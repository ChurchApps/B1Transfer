import { expect, test } from "@playwright/test";

test("Preview lists columns B1 will not save and notes it will cut", async ({ page }) => {
  await page.goto("/login");
  const church = page.locator('[role="dialog"] h3:has-text("Grace Community Church")').first();
  await church.or(page.getByText("Choose a data source")).first().waitFor({ timeout: 30000 });
  if (await church.isVisible()) await church.click();
  await page.locator("input[type=file]").setInputFiles({
    name: "people.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Person ID,First Name,Last Name,Household ID,Child,Medical Notes,Work Email\n1,Pat,Example,7,FALSE,,pat@example.org\n2,Kim,Example,7,TRUE,Severe peanut allergy,\n3,Lee,Example,7,TRUE,Asthma,\n")
  });
  await page.getByRole("button", { name: "Use suggested format" }).click();
  await expect(page.getByTestId("ignored-columns")).toContainText("Work Email");
  await expect(page.getByTestId("long-notes")).toContainText("1 name tag note is longer than 20 characters");
  await page.getByText("Show what will be saved").click();
  await expect(page.getByTestId("long-notes")).toContainText("Kim Example: “Severe peanut allerg” from “Severe peanut allergy”");
});
