import { test, expect, type Page } from "@playwright/test";
import JSZip from "jszip";
import { graceJwt } from "./helpers/api";

// The same test server under its other loopback name, which the app has to treat as a different server.
const API = process.env.API_BASE || "http://localhost:8084";
const OTHER = new URL(API);
OTHER.hostname = OTHER.hostname === "localhost" ? "127.0.0.1" : "localhost";
const ADDRESS = OTHER.origin;

const signIn = async (page: Page) => {
  const form = page.getByTestId("b1-sign-in");
  await form.locator('input[type="email"]').fill("demo@b1.church");
  await form.locator('input[type="password"]').fill("password");
  await form.locator('button[type="submit"]').click();
  const church = page.locator('[role="dialog"] h3', { hasText: "Grace Community Church" }).first();
  await church.or(page.getByTestId("b1-connected")).first().waitFor();
  if (await church.isVisible()) await church.click();
  await expect(page.getByTestId("b1-connected")).toBeVisible();
};

test.use({ storageState: { cookies: [], origins: [] } });

test("a church moves from one server to another", async ({ page }) => {
  test.setTimeout(300000);
  await page.goto("/");
  await page.getByText("B1 Database", { exact: true }).click();
  await page.getByLabel(/Another server|My own server/).click();
  await page.getByLabel("API address").fill(ADDRESS + "/health");
  await page.getByRole("button", { name: "Connect" }).click();
  await signIn(page);
  await expect(page.getByTestId("b1-connected")).toContainText(OTHER.host);
  const read = page.waitForRequest(r => r.url().startsWith(ADDRESS) && r.url().endsWith("/membership/people"));
  await page.getByRole("button", { name: "Load this church’s data" }).click();
  await read;
  await page.getByRole("button", { name: "Continue to Destination" }).click({ timeout: 60000 });

  await page.getByText("B1 Database", { exact: true }).click();
  await expect(page.getByText(/This data came from Grace Community Church/)).toBeVisible();
  await page.getByLabel(/This server|Hosted B1/).first().click();
  await signIn(page);
  const saves: string[] = [];
  page.on("request", r => { if (r.method() === "POST" && r.url().endsWith("/membership/people")) saves.push(new URL(r.url()).origin); });
  await page.getByRole("button", { name: "Start Transfer" }).click({ timeout: 60000 });
  await expect(page.getByText("Import Complete!")).toBeVisible({ timeout: 240000 });
  expect(new Set(saves)).toEqual(new Set([new URL(API).origin]));
});

test("an address without a B1 server is refused before any password is asked for", async ({ page, baseURL }) => {
  await page.goto("/");
  await page.getByText("B1 Database", { exact: true }).click();
  await page.getByLabel(/Another server|My own server/).click();
  for (const [address, message] of [["not an address", /Enter the address/], ["http://127.0.0.1:9", /Could not reach/], [baseURL!, /not a B1 API/]] as const) {
    await page.getByLabel("API address").fill(address);
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByTestId("b1-sign-in")).toHaveCount(0);
  }
});

test("several exports chosen together import with their photos and donors", async ({ page, request }) => {
  const last = "Photo" + Date.now();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await page.goto("/");
  await page.getByText("Realm", { exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles([
    { name: "Individual List.csv", mimeType: "text/csv", buffer: Buffer.from(`Individual Id,First Name,Last Name,Family Id,Family Position\n1,Pat,${last},5,Head\n2,Kim,${last},5,Child`) },
    { name: "Detailed Giving.csv", mimeType: "text/csv", buffer: Buffer.from("Individual Id,Date,Amount,Fund\n1,1/4/2026,$20.00,General") },
    { name: "photos.zip", mimeType: "application/zip", buffer: await new JSZip().file("2.png", png).generateAsync({ type: "nodebuffer" }) }
  ]);
  await expect(page.getByText(/Giving summary/)).toContainText("20.00");
  await page.getByRole("button", { name: "Continue to Destination" }).click();
  await page.getByText("B1 Database", { exact: true }).click();
  await signIn(page);
  await page.getByRole("button", { name: "Start Transfer" }).click({ timeout: 60000 });
  await expect(page.getByText("Import Complete!")).toBeVisible({ timeout: 120000 });
  const headers = { Authorization: "Bearer " + await graceJwt(request) };
  const family = (await (await request.get(API + "/membership/people", { headers })).json()).filter((p: { name: { last: string } }) => p.name.last === last);
  expect(family).toHaveLength(2);
  expect(family[0].householdId).toBe(family[1].householdId);
  const kim = family.find((p: { name: { first: string } }) => p.name.first === "Kim");
  expect((await (await request.get(`${API}/content${kim.photo}`)).body()).equals(png)).toBeTruthy();
});
