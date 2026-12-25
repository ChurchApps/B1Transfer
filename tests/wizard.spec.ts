import { expect, test } from "@playwright/test";
import { localServices } from "../src/helpers/SelfHost";
import { candidates } from "../src/helpers/Plan";
import { reconcile } from "../src/helpers/MigrationReview";
import { detectSource } from "../src/helpers/DetectSource";
import { DataSourceType as Source } from "../src/types";
import JSZip from "jszip";

test("self-hosted endpoints stay on the selected service", () => {
  const services = localServices("/api/", "", "", "https://transfer.example.org");
  expect(services.MembershipApi).toBe("https://transfer.example.org/api/membership");
  expect(services.GoogleAnalyticsTag).toBe("");
  for (const base of ["", "//other.test", "http://other.test", "https://user:pass@other.test", "javascript:alert(1)"]) {
    expect(() => localServices(base, "", "", "https://transfer.example.org")).toThrow();
  }
});

test("recognizes synthetic source formats without guessing mixed archives", async () => {
  for (const [name, source] of [["export.csv", Source.PLANNING_CENTER_ZIP], ["people.xlsx", Source.BREEZE_ZIP], ["people.csv", Source.B1_ZIP]] as const) {
    const zip = new JSZip().file(name, "sample");
    expect(await detectSource(new File([await zip.generateAsync({ type: "arraybuffer" })], "test.zip"))).toBe(source);
  }
  const mixed = new JSZip().file("people.csv", "sample").file("people.xlsx", "sample");
  await expect(detectSource(new File([await mixed.generateAsync({ type: "arraybuffer" })], "test.zip"))).rejects.toThrow();
  expect(await detectSource(new File(["individual_id,first_name,last_name"], "test.csv"))).toBe(Source.TITHELY_CSV);
  expect(await detectSource(new File(["Individual ID,Family ID,Last Name"], "test.csv"))).toBe(Source.CCB_CSV);
  expect(await detectSource(new File(["First,Last"], "test.csv"))).toBe(Source.CUSTOM_CSV);
});

test("review ignores blanks and counts each possible match once", () => {
  const people = [{ importKey: "1", contactInfo: { email: "Test@example.org", mobilePhone: "(555) 222-3333" } }, { importKey: "2" }];
  const matches = candidates(people, [{ importKey: "3", contactInfo: { email: " test@example.org ", mobilePhone: "5552223333" } }]);
  expect(matches.map(m => [m.person.importKey, m.matches.map(o => o.reasons)])).toEqual([["1", [["email", "mobile"]]]]);
  expect(reconcile({ started: "", before: { people: 1 }, selected: { people: 2 } }, { people: 2 })[0].difference).toBe(-1);
});

test("Planning Center families stay distinct through pause, reconciliation and undo", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/login");
  const church = page.locator('[role="dialog"] h3:has-text("Grace Community Church")').first();
  await church.or(page.getByText("Choose a data source")).first().waitFor({ timeout: 30000 });
  if (await church.isVisible()) await church.click();
  await page.locator('input[type=file]').setInputFiles({
    name: "people.csv", mimeType: "text/csv",
    buffer: Buffer.from("Person ID,First Name,Last Name,Household ID,Household Name\n1,Robin,Example,7,Example\n2,Terry,Example,8,Example\n3,Casey,Example,7,Example\n")
  });
  await expect(page.getByText(/Suggested format for people.csv is Planning Center/)).toBeVisible();
  await page.getByRole("button", { name: "Use suggested format" }).click();
  await page.getByRole("button", { name: "Continue to Destination" }).click();
  await page.getByText("B1 Database", { exact: true }).click();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/membership/batches", async route => {
    await pending;
    await route.continue();
  });
  const batch = page.waitForRequest(/\/membership\/batches$/);
  const saves: string[][] = [];
  page.on("request", req => {
    if (req.method() === "POST" && req.url().endsWith("/membership/people")) saves.push(req.postDataJSON().map((p: { householdId: string }) => p.householdId));
  });
  await page.getByRole("button", { name: "Start Transfer" }).click();
  await batch;
  try {
    await page.getByRole("button", { name: "Pause after current step" }).click();
  } finally {
    release();
  }
  await page.getByRole("button", { name: "Resume import" }).click();
  await expect(page.getByText("Import Complete!")).toBeVisible();
  expect(saves).toHaveLength(1);
  expect(saves[0]).toHaveLength(3);
  expect(saves[0][0]).toBeTruthy();
  expect(saves[0][0]).toBe(saves[0][2]);
  expect(saves[0][0]).not.toBe(saves[0][1]);
  await page.getByRole("button", { name: "Check database counts" }).click();
  const table = page.getByRole("table", { name: "Database reconciliation" });
  await expect(table.getByRole("row").filter({ hasText: /^People/ }).getByRole("cell").nth(4)).toHaveText("3");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download count report" }).click();
  expect((await download).suggestedFilename()).toBe("b1-transfer-counts.json");
  await page.getByRole("button", { name: "Undo Import" }).click();
  await page.getByRole("button", { name: "Delete records" }).click();
  await expect(page.getByText(/Import undone/)).toBeVisible();
});
