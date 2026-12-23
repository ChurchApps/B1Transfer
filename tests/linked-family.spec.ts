import { expect, test } from "@playwright/test";
import { graceJwt } from "./helpers/api";

test("a new child joins the chosen B1 household, and a failed import can still be undone", async ({ page, request }) => {
  const headers = { Authorization: "Bearer " + await graceJwt(request) };
  const url = (process.env.API_BASE || "http://localhost:8084") + "/membership/people";
  const last = "Linked" + Date.now();
  const adult = (first: string) => ({ name: { first, last }, contactInfo: { email: first.toLowerCase() + "@" + last.toLowerCase() + ".example" } });
  // Without a household each adult gets their own.
  const [pat, lee] = await (await request.post(url, { headers, data: [adult("Pat"), adult("Lee")] })).json();
  expect(pat.householdId).not.toBe(lee.householdId);

  await page.goto("/login");
  const church = page.locator('[role="dialog"] h3:has-text("Grace Community Church")').first();
  await church.or(page.getByText("Choose a data source")).first().waitFor({ timeout: 30000 });
  if (await church.isVisible()) await church.click();
  await page.getByText("Custom CSV / Excel", { exact: true }).click();
  const csv = ["First Name,Last Name,Email,Household Name,Group", `Pat,${last},${pat.contactInfo.email},${last},Kids`, `Lee,${last},${lee.contactInfo.email},${last},`, `Kim,${last},,${last},Kids`].join("\n");
  await page.locator("input[type=file]").setInputFiles({ name: "family.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: /Confirm Mapping/ }).click();
  await page.getByText("Continue to Destination").click();
  await page.getByText("B1 Database", { exact: true }).click();
  await page.getByText("Review possible duplicates").click();
  await page.getByRole("button", { name: "Link all unique name and contact matches (2)" }).click();

  await expect(page.getByText(`Choose a B1 household for the ${last} family`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Transfer" })).toBeDisabled();
  await page.getByLabel(`B1 household for the ${last} family`).click();
  await page.getByRole("option", { name: new RegExp("Lee " + last) }).click();

  await page.route("**/membership/groups", route => route.request().method() === "POST" ? route.fulfill({ status: 500, body: "{}" }) : route.continue());
  await page.getByRole("button", { name: "Start Transfer" }).click();
  await expect(page.getByText(/Import failed/)).toBeVisible({ timeout: 30000 });

  const family = async () => (await (await request.get(url + "/household/" + lee.householdId, { headers })).json()).map((p: { name: { first: string } }) => p.name.first).sort();
  expect(await family()).toEqual(["Kim", "Lee"]);
  await page.getByRole("button", { name: "Undo Import" }).click();
  await page.getByRole("button", { name: "Delete records" }).click();
  await expect(page.getByText(/Import undone/)).toBeVisible();
  expect(await family()).toEqual(["Lee"]);
});
