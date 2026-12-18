import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { graceJwt } from "./helpers/api";
import { cents, compareGiving, giving } from "../src/helpers/Giving";
import { candidates, planFor, verifyRecords } from "../src/helpers/Plan";
import type { ImportDataInterface as Data } from "../src/helpers/ImportHelper";

test("checks every cent by donor even when aggregate totals balance", () => {
  expect(cents("($1,001.05)")).toBe(-100105);
  expect(cents("0.29")).toBe(29);
  for (const invalid of ["12oops", "1,2", "1.234", " ", "NaN", null]) expect(cents(invalid)).toBeNaN();
  const gift = { id: "d", amount: 10, donationDate: "2026-01-01", personId: "a", batchId: "b" };
  const data = { donations: [gift], fundDonations: [{ donationId: "d", fundId: "f", amount: 3 }, { donationId: "d", fundId: "g", amount: 7 }] } as Data;
  const expected = giving(data, true);
  expect(expected.issues).toEqual([]);
  gift.personId = "c";
  const comparison = compareGiving({ totals: {}, issues: [] }, expected, giving(data, true));
  expect(comparison.rows.filter(r => r.difference)).toHaveLength(2);
  data.fundDonations[1].amount = 6.99;
  expect(giving(data, true).issues).toHaveLength(1);
});

test("shared contacts stay separate until reviewed and existing profiles are never queued for creation", () => {
  const person = { importKey: "p", name: { first: "Bob", last: "Gray" }, contactInfo: { email: "family@example.org" } };
  const data = { people: [person], households: [], groupMembers: [], donations: [], fundDonations: [], visits: [], visitSessions: [] } as unknown as Data;
  const other = { ...data.people[0], id: "saved", name: { ...data.people[0].name, first: "Robert", nick: "Bob" } };
  expect(candidates(data.people, [other])[0].matches[0].reasons).toEqual(["email", "name"]);
  expect(planFor(data, new Map()).prepared.people).toHaveLength(1);
  expect(planFor(data, new Map([["p", { action: "link", existing: other }]])).prepared.people).toHaveLength(0);
  expect(verifyRecords(data, { ...data, people: [] })).toHaveLength(1);
});

async function start(page: Page) {
  await page.goto("/login");
  const church = page.locator('[role="dialog"] h3:has-text("Grace Community Church")').first();
  await church.or(page.getByText("Choose a data source")).first().waitFor({ timeout: 30000 });
  if (await church.isVisible()) await church.click();
}

test("CCB people and gifts rehearse locally, and unsupported categories cannot report success", async ({ page }) => {
  await start(page);
  const zip = new JSZip();
  zip.file("people.csv", "Individual ID,First Name,Last Name\n1,Nina,Example");
  zip.file("giving.csv", "Individual ID,Transaction Date,Amount,Fund\n1,2025-01-03,45.29,General");
  await page.getByText("CCB / Pushpay CSV", { exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({ name: "sample.zip", mimeType: "application/zip", buffer: await zip.generateAsync({ type: "nodebuffer" }) });
  await expect(page.getByText(/Giving summary/)).toContainText("45.29");
  await page.getByRole("button", { name: "Test B1 archive" }).click();
  await expect(page.getByText(/Counts and giving agree/)).toBeVisible();
  await page.getByText("Continue to Destination").click();
  await page.getByText("Planning Center Zip", { exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /Donations/ })).toBeDisabled();
  await page.getByText("Start Export").click();
  await expect(page.getByText("Export Complete!")).toBeVisible();
  await expect(page.getByText("Donations", { exact: true })).toHaveCount(0);
});

test("merge fills a blank phone and undo preserves the existing person", async ({ page, request }) => {
  const headers = { Authorization: "Bearer " + await graceJwt(request) };
  const url = (process.env.API_BASE || "http://localhost:8084") + "/membership/people";
  const email = "fixture-" + Date.now() + "@example.org";
  const phone = "214" + Date.now().toString().slice(-7);
  const [created] = await (await request.post(url, { headers, data: [{ name: { first: "Robert", last: "B1Review" }, contactInfo: { email } }] })).json();
  await start(page);
  await page.getByText("Custom CSV / Excel", { exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({ name: "profiles.csv", mimeType: "text/csv", buffer: Buffer.from("First Name,Last Name,Email,Mobile\nBob,B1Review," + email + "," + phone) });
  await page.getByRole("button", { name: /Confirm Mapping/ }).click();
  await page.getByText("Continue to Destination").click();
  await page.getByText("B1 Database", { exact: true }).click();
  await page.getByText("Review possible duplicates").click();
  await page.getByText("Merge blank fields").first().click();
  await expect(page.getByText("Start Transfer")).toBeDisabled();
  await page.getByRole("checkbox", { name: /Apply the reviewed profile updates/ }).check();
  await page.getByText("Start Transfer").click();
  await expect(page.getByText("Import Complete!")).toBeVisible();
  await expect(page.getByText(/Deletes 0 tracked creates/)).toBeVisible();
  const updated = await (await request.get(url + "/" + created.id, { headers })).json();
  expect(updated.name.first).toBe("Robert");
  expect(updated.contactInfo.mobilePhone).toBe(phone);
  await page.getByRole("button", { name: "Undo Import" }).click();
  await page.getByRole("button", { name: "Undo changes" }).click();
  await expect(page.getByText(/Import undone/)).toBeVisible();
  const restored = await (await request.get(url + "/" + created.id, { headers })).json();
  expect(restored.name.first).toBe("Robert");
  expect(restored.contactInfo.mobilePhone).toBeFalsy();
});

test("a split gift reconciles against saved donor, batch and fund links", async ({ page }) => {
  await start(page);
  const archive = new JSZip();
  archive.file("people.csv", "importKey,firstName,lastName,householdName\nabc,Test,SplitDonor,SplitDonor");
  archive.file("donations.csv", "donationKey,date,batch,personKey,amount,fund,fundAmount,currency\ng,2026-01-01,Offering,abc,12.04,General,10.01,USD\ng,2026-01-01,Offering,abc,12.04,Relief,2.03,USD");
  await page.getByText("B1 Import Zip", { exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({ name: "gift.zip", mimeType: "application/zip", buffer: await archive.generateAsync({ type: "nodebuffer" }) });
  await page.getByText("Continue to Destination").click();
  await page.getByText("B1 Database", { exact: true }).click();
  await page.getByText("Start Transfer").click();
  await expect(page.getByText("Import Complete!")).toBeVisible();
  await page.getByText("Check database counts").click();
  await expect(page.getByText(/Counts, checked relationships and giving totals agree/)).toBeVisible();
});
