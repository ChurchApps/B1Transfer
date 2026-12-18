// A scheduler can drive the same wizard as an operator. Stop on any ambiguity, never retry a write.
import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import Papa from "papaparse";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";

const [file, action] = process.argv.slice(2);
const { TRANSFER_ORIGIN, TRANSFER_CHURCH_ID, TRANSFER_CHURCH_NAME, TRANSFER_SESSION } = process.env;
if (!file || !TRANSFER_ORIGIN || !TRANSFER_CHURCH_ID || !TRANSFER_SESSION || (action && action !== "--apply")) {
  throw Error("Provide a generated people CSV, TRANSFER_ORIGIN, TRANSFER_CHURCH_ID and TRANSFER_SESSION. Add --apply for writes.");
}
const origin = new URL(TRANSFER_ORIGIN);
if (origin.origin !== TRANSFER_ORIGIN || (origin.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(origin.hostname))) throw Error("Use an HTTPS or local origin");
const bytes = await readFile(file);
const { data, errors } = Papa.parse(bytes.toString(), { header: true, skipEmptyLines: "greedy" });
if (errors.length || !data.length || data.some(row => !/^(planning|rock|breeze|source\d+)-.+/.test(row["Person ID"] || "") || !row["Last Name"] || !row["First Name"])) throw Error("Expected generated records with names and stable source IDs");
const key = createHash("sha256").update(TRANSFER_CHURCH_ID).update(bytes).digest("hex");
const receipt = join(dirname(file), key);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ storageState: TRANSFER_SESSION });
  page.setDefaultTimeout(60000);
  await page.goto(origin.origin + "/login");
  const dialog = page.getByRole("dialog").filter({ hasText: "Select a Church" });
  await dialog.or(page.getByText("Choose a data source")).first().waitFor();
  if (await dialog.isVisible()) {
    if (!TRANSFER_CHURCH_NAME) throw Error("Select a church with TRANSFER_CHURCH_NAME");
    await dialog.getByText(TRANSFER_CHURCH_NAME, { exact: true }).click();
  }
  if (new URL(page.url()).origin !== origin.origin) throw Error("Unexpected sign-in origin");
  await page.getByText("Planning Center Zip", { exact: true }).click();
  await page.locator("input[type=file]").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: bytes });
  await page.getByText("Continue to Destination").waitFor();
  if (await page.getByText(/people have possible matches in this source/).count()) throw Error("Review duplicates in source");
  await page.getByText("Continue to Destination").click();
  await page.getByText("B1 Database", { exact: true }).click();
  const review = page.locator("[data-church-id]");
  await review.waitFor();
  if (await review.getAttribute("data-church-id") !== TRANSFER_CHURCH_ID || Number(await review.getAttribute("data-people")) !== data.length) throw Error("Wrong church or count mismatch");
  if (await page.getByText("Review possible duplicates").count()) throw Error("Review existing matches in the wizard");
  const start = page.getByRole("button", { name: "Start Transfer" });
  if (!(await start.isEnabled())) throw Error("Review validation errors");
  console.log(data.length, "new people ready");
  if (action === "--apply") {
    await writeFile(receipt + ".started", new Date().toISOString(), { flag: "wx", mode: 0o600 });
    await start.click();
    await page.getByText("Import Complete!", { exact: true }).waitFor({ timeout: 600000 });
    await page.getByText("Check database counts").click();
    await page.getByText(/Counts, checked relationships and giving totals agree/).waitFor();
    const result = page.waitForEvent("download");
    await page.getByText("Download count report").click();
    await (await result).saveAs(receipt + ".json");
    console.log("Import checked. Report saved beside the input file.");
  }
} finally { await browser.close(); }
