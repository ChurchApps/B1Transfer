import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, ".tmp");
const BACKUP_PATH = path.join(TMP, "sqlite-backup.sqlite");
const OLD_ZIP = path.join(__dirname, "fixtures", "b1-export-last.zip");
const API = process.env.API_BASE || "http://localhost:8084";
const GRACE = "Grace Community Church";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const LONG_NOTE = "Long note. " + "Prayed with the family. ".repeat(40);

fs.mkdirSync(TMP, { recursive: true });
// Signing in to a chosen church needs the form, not the stored session.
test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const call = async (request: APIRequestContext, jwt: string, method: "get" | "post", url: string, data?: unknown) => {
  const res = await request[method](API + url, { headers: { Authorization: `Bearer ${jwt}` }, data });
  expect(res.ok(), `${method} ${url} ${res.status()}`).toBeTruthy();
  return res.json();
};
const login = async (request: APIRequestContext, church: string, email = "demo@b1.church"): Promise<string> => {
  const { userChurches } = await (await request.post(`${API}/membership/users/login`, { data: { email, password: "password" } })).json();
  return userChurches.find((uc: any) => uc.church.name === church).jwt;
};
const newChurch = async (request: APIRequestContext, name: string) => {
  const jwt = await login(request, GRACE);
  await call(request, jwt, "post", "/membership/churches/add", { name, address1: "1 Main", city: "Tulsa", state: "OK", zip: "74101", country: "US", appName: "B1" });
  return login(request, name);
};

async function signIn(page: Page, church: string, email = "demo@b1.church") {
  await page.goto("/login");
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "password");
  await page.click('button[type="submit"]');
  const ready = page.getByText("Choose a data source");
  const choice = page.locator('[role="dialog"] h3').filter({ hasText: church }).first();
  await expect(ready.or(choice)).toBeVisible({ timeout: 30000 });
  if (await choice.isVisible()) await choice.click();
  await expect(ready).toBeVisible({ timeout: 30000 });
}
const choose = (page: Page, option: string) => page.getByText(option, { exact: true }).first().click();
const next = (page: Page) => page.getByRole("button", { name: "Continue to Destination" }).click({ timeout: 90000 });

async function restore(page: Page, church: string, source: string, file: string) {
  await signIn(page, church);
  await choose(page, source);
  await page.locator('input[type="file"]').last().setInputFiles(file);
  await next(page);
  await choose(page, "B1 Database");
  await expect(page.locator("[data-church-id]")).toContainText(church, { timeout: 60000 });
}
async function run(page: Page) {
  await page.getByRole("button", { name: "Start Transfer" }).click();
  await expect(page.getByText(/Import Complete/)).toBeVisible({ timeout: 240000 });
  await expect(page.getByText("Import Completed with Errors")).toHaveCount(0);
  await page.getByRole("button", { name: "Check database counts" }).click();
  await expect(page.getByText("Counts, checked relationships and giving totals agree.")).toBeVisible({ timeout: 60000 });
}

const PATHS: Record<string, string> = {
  people: "/membership/people", households: "/membership/households", groups: "/membership/groups", groupMembers: "/membership/groupmembers", forms: "/membership/forms", formSubmissions: "/membership/formsubmissions",
  answers: "/membership/answers", personFields: "/membership/personfields", lists: "/membership/lists", campuses: "/membership/campuses", services: "/attendance/services", serviceTimes: "/attendance/servicetimes",
  sessions: "/attendance/sessions", visits: "/attendance/visits", visitSessions: "/attendance/visitsessions", funds: "/giving/funds", donationBatches: "/giving/donationbatches", donations: "/giving/donations", fundDonations: "/giving/funddonations",
  campaigns: "/giving/campaigns", pledges: "/giving/pledges", recurringGifts: "/giving/subscriptions"
};
const readChurch = async (request: APIRequestContext, jwt: string) => {
  const data: Record<string, any[]> = {};
  for (const [key, url] of Object.entries(PATHS)) data[key] = await call(request, jwt, "get", url);
  data.notes = [];
  for (let cursor: string | null = ""; cursor !== null;) {
    const page = await call(request, jwt, "get", "/messaging/conversations/notes/feed?section=people&limit=100" + (cursor ? "&before=" + encodeURIComponent(cursor) : ""));
    data.notes.push(...page.notes);
    cursor = page.cursor;
  }
  return data;
};

test("everything in one church, including notes, pledges and photos, arrives in an empty one", async ({ page, request }) => {
  test.setTimeout(600000);
  const grace = await login(request, GRACE);
  const person = (await call(request, grace, "get", "/membership/people")).find((p: any) => p.contactInfo.email && p.contactInfo.address1 && p.birthDate);
  await call(request, grace, "post", "/membership/people", [{ ...person, photo: PNG }]);
  const [fund] = await call(request, grace, "get", "/giving/funds");
  const [campaign] = await call(request, grace, "post", "/giving/campaigns", [{ fundId: fund.id, name: "Roof campaign", description: "New roof", goalAmount: 5000.5, startDate: "2026-01-01", endDate: "2026-12-31", showPublic: true }]);
  await call(request, grace, "post", "/giving/pledges", [{ campaignId: campaign.id, personId: person.id, amount: 250.25 }]);
  const [ordinary, confidential] = await call(request, grace, "post", "/messaging/conversations", ["person", "personConfidential"].map(contentType => ({ contentType, contentId: person.id, title: "Notes", visibility: "hidden", allowAnonymousPosts: false })));
  // More than one page of the notes feed.
  for (let i = 0; i < 105; i++) await call(request, grace, "post", "/messaging/messages", [{ conversationId: ordinary.id, messageType: "comment", content: i ? "Note " + i : LONG_NOTE }]);
  await call(request, grace, "post", "/messaging/messages", [{ conversationId: confidential.id, messageType: "comment", content: "Private matter" }]);
  const before = await readChurch(request, grace);
  expect(before.recurringGifts.length).toBeGreaterThan(0);
  expect(before.notes.length).toBeGreaterThanOrEqual(106);

  await signIn(page, GRACE);
  await choose(page, "B1 Database");
  await page.getByRole("button", { name: "Load this church’s data" }).click();
  await next(page);
  await expect(page.getByText("B1 Export Zip")).toHaveCount(0);
  await choose(page, "B1 Backup");
  await expect(page.getByText("It is not encrypted")).toBeVisible();
  await expect(page.getByTestId("omissions")).toHaveCount(0);
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 180000 }), page.getByRole("button", { name: "Start Export" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^B1Backup-\d{4}-\d\d-\d\d\.sqlite$/);
  await download.saveAs(BACKUP_PATH);
  await expect(page.getByText("Export Complete!")).toBeVisible();
  // Nothing about the church stays in the browser's private storage.
  expect(await page.evaluate(async () => {
    const names: string[] = [];
    for await (const name of (await navigator.storage.getDirectory() as any).keys()) names.push(name);
    return names;
  })).toEqual([]);

  const file = new DatabaseSync(BACKUP_PATH, { readOnly: true });
  expect(file.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  const inFile = (table: string) => (file.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as any).n;
  for (const [table, rows] of Object.entries(before)) expect(inFile(table), table).toBe(rows.length);
  expect(file.prepare("SELECT content FROM notes WHERE content LIKE 'Long note%'").get()).toEqual({ content: LONG_NOTE });
  expect(Buffer.from((file.prepare("SELECT data FROM photos WHERE personId = ?").get(person.id) as any).data).equals(Buffer.from(PNG.split(",")[1], "base64"))).toBeTruthy();
  file.close();

  const writes: string[] = [];
  page.on("request", r => { if (r.method() !== "GET") writes.push(new URL(r.url()).pathname); });
  const jwt = await newChurch(request, "Empty Restore Church");
  const empty = await readChurch(request, jwt);
  await page.context().clearCookies();
  await restore(page, "Empty Restore Church", "B1 Backup", BACKUP_PATH);
  await expect(page.getByTestId("recurring-notice")).toContainText("will not be imported");
  await run(page);
  expect(writes.filter(p => /subscription|customer|gateway|paymentmethod|donate/i.test(p))).toEqual([]);

  const after = await readChurch(request, jwt);
  // The demo church has attendance rows whose session or visit no longer exists. Those have nothing to attach to.
  const ids = (rows: any[]) => new Set(rows.map(r => r.id));
  const [visits, sessions] = [ids(before.visits), ids(before.sessions)];
  before.visitSessions = before.visitSessions.filter(vs => visits.has(vs.visitId) && sessions.has(vs.sessionId));
  for (const key of Object.keys(before)) expect(after[key].length - empty[key].length, key).toBe(key === "recurringGifts" ? 0 : before[key].length);

  const filled = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== "" && v !== undefined));
  // The Api rebuilds the display name from the other parts on every save, and every import files a blank role under Other.
  const profile = (p: any) => JSON.stringify([filled({ ...p.name, display: "" }), filled(p.contactInfo), String(p.birthDate).slice(0, 10), p.gender, p.maritalStatus, p.membershipStatus, p.householdRole || "Other"]);
  expect(after.people.filter(p => !empty.people.some(e => e.id === p.id)).map(profile).sort()).toEqual(before.people.map(profile).sort());
  const copy = after.people.find(p => profile(p) === profile(person));
  const photo = await request.get(API + "/content" + copy.photo);
  expect(photo.ok(), copy.photo).toBeTruthy();
  expect((await photo.body()).equals(Buffer.from(PNG.split(",")[1], "base64"))).toBeTruthy();

  const money = (rows: any[]) => rows.map(d => [String(d.donationDate).slice(0, 10), d.amount, d.method, d.status].join("|")).sort();
  expect(money(after.donations)).toEqual(money(before.donations));
  const days = (rows: any[]) => rows.map(s => String(s.sessionDate).slice(0, 10)).sort();
  expect(days(after.sessions)).toEqual(days(before.sessions));
  const roof = after.campaigns.find(c => c.name === "Roof campaign");
  expect(roof).toMatchObject({ goalAmount: 5000.5, description: "New roof" });
  expect(after.funds.find(f => f.id === roof.fundId).name).toBe(fund.name);
  expect(after.pledges.find(p => p.campaignId === roof.id)).toMatchObject({ personId: copy.id, amount: 250.25 });

  expect(copy.conversationId).toBeTruthy();
  const notes = await call(request, jwt, "get", "/messaging/messages/conversation/" + copy.conversationId);
  expect(notes).toHaveLength(105);
  const long = notes.find((n: any) => n.content.includes("Long note"));
  expect(long.content).toMatch(/^\[Written by Demo User on \d{4}-\d\d-\d\d\]\nLong note/);
  expect(long.content.endsWith(LONG_NOTE)).toBeTruthy();
  expect(after.notes.find(n => n.content.includes("Private matter"))).toMatchObject({ contentId: copy.id, contentType: "personConfidential" });
});

test("a zip from the last B1 zip export still restores into an empty church", async ({ page, request }) => {
  test.setTimeout(300000);
  const jwt = await newChurch(request, "Old Zip Church");
  await restore(page, "Old Zip Church", "B1 Import Zip", OLD_ZIP);
  await run(page);
  const after = await readChurch(request, jwt);
  expect(after.people.map(p => p.name.first).sort()).toEqual(expect.arrayContaining(["Ann", "Ben", "Zoë"]));
  expect(after.donations.map(d => d.amount).sort()).toEqual([100.1, 5]);
  expect(after.fundDonations).toHaveLength(3);
});

test("damaged, newer and unrelated files are refused with a plain reason", async ({ page }) => {
  await signIn(page, GRACE);
  const bytes = fs.readFileSync(BACKUP_PATH);
  const newer = Buffer.from(bytes);
  newer.writeUInt32BE(newer.readUInt32BE(60) + 1, 60);
  const broken = Buffer.from(bytes);
  broken.fill(0xa5, broken.readUInt16BE(16), broken.readUInt16BE(16) + 200);
  for (const [buffer, message] of [[bytes.subarray(0, bytes.length / 2), "damaged or incomplete"], [broken, "damaged or incomplete"], [newer, "made by a newer version"], [Buffer.from("name,email\n"), "not a B1 backup file"]] as [Buffer, string][]) {
    await choose(page, "B1 Backup");
    await page.locator('input[type="file"]').last().setInputFiles({ name: "backup.sqlite", mimeType: "application/octet-stream", buffer });
    await expect(page.getByText(message)).toBeVisible({ timeout: 30000 });
  }
});

test("someone with limited access is told what their backup leaves out", async ({ page }) => {
  await signIn(page, GRACE, "counter@b1.church");
  await choose(page, "B1 Database");
  await page.getByRole("button", { name: "Load this church’s data" }).click();
  await expect(page.getByTestId("omissions")).toContainText("Confidential notes about people", { timeout: 60000 });
  await next(page);
  await choose(page, "B1 Backup");
  await expect(page.getByTestId("omissions")).toContainText("ask someone with full access");
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.getByRole("button", { name: "Start Export" }).click()]);
  const limited = path.join(TMP, "limited.sqlite");
  await download.saveAs(limited);
  const file = new DatabaseSync(limited, { readOnly: true });
  expect(file.prepare("SELECT count(*) AS n FROM notes").get()).toEqual({ n: 0 });
  expect((file.prepare("SELECT count(*) AS n FROM omissions").get() as any).n).toBeGreaterThan(0);
  file.close();
  await page.getByRole("button", { name: "Start Over" }).click();
  await choose(page, "B1 Backup");
  await page.locator('input[type="file"]').last().setInputFiles(limited);
  await expect(page.getByTestId("omissions")).toContainText("made without some of the church's data", { timeout: 60000 });
});
