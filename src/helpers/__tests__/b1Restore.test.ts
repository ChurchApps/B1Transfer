import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiHelper } from "@churchapps/apphelper";
import getB1Data from "../ImportHelpers/ImportB1DbHelper";
import exportToB1Db from "../ExportHelpers/ExportB1DbHelper";
import { planFor } from "../Plan";
import type { ImportDataInterface, ImportPersonInterface } from "../ImportHelper";
import { buildB1Sqlite } from "../ExportHelpers/ExportB1SqliteHelper";
import readB1Sqlite from "../ImportHelpers/ImportB1SqliteHelper";
import { runBackupsInProcess } from "./runBackupsInProcess";
import { sampleChurch, SAMPLE_PHOTO } from "./sampleData";

runBackupsInProcess();

type Row = Record<string, unknown>;
const grant = (...names: string[]) => {
  const permissions = names.map(n => ({ contentType: n.split("/")[0], action: n.split("/")[1] }));
  ApiHelper.apiConfigs = (["AttendanceApi", "GivingApi", "MembershipApi", "MessagingApi"] as const).map(keyName => ({ keyName, url: "", jwt: "", permissions })) as typeof ApiHelper.apiConfigs;
};
const EVERYTHING = [
  "People/View", "People/Edit", "People/View Confidential Notes", "Donations/View", "Donations/View Summary", "Group Members/View", "Attendance/View", "Forms/Admin", "Settings/Edit"
];

const withApi = async <T>(get: (path: string) => unknown, post: (path: string, body: Row[]) => unknown, run: () => Promise<T>) => {
  const original = { get: ApiHelper.get, post: ApiHelper.post, configs: ApiHelper.apiConfigs };
  ApiHelper.get = (async (path: string) => get(path)) as typeof ApiHelper.get;
  ApiHelper.post = (async (path: string, body: Row[]) => post(path, body)) as typeof ApiHelper.post;
  try { return await run(); } finally {
    ApiHelper.get = original.get;
    ApiHelper.post = original.post;
    ApiHelper.apiConfigs = original.configs;
  }
};

test("a read for export pages through every note and fetches long ones in full", async () => {
  const long = "x".repeat(400);
  const note = (id: number, content: string) => ({ messageId: "m" + id, conversationId: "c1", contentType: "person", contentId: "p1", displayName: "Jane", timeSent: "2025-01-0" + id + "T00:00:00Z", content });
  const paths: string[] = [];
  const read = (path: string) => {
    paths.push(path);
    if (path.includes("/notes/feed")) return path.includes("before=") ? { notes: [note(1, "First")], cursor: null } : { notes: [note(3, "Third"), note(2, long.slice(0, 300) + "…")], cursor: "2025|m2" };
    if (path === "/messages/conversation/c1") return [{ id: "m1", content: "First" }, { id: "m2", content: long }, { id: "m3", content: "Third" }];
    if (path === "/subscriptions") return [{ id: "sub_1", personId: "p1", customerId: "cus_1", currency: "usd" }];
    if (path === "/customers") return [{ id: "cus_1", provider: "stripe" }];
    if (path === "/subscriptionfunds") return [{ subscriptionId: "sub_1", fundId: "f1", amount: 20 }];
    return [];
  };
  await withApi(read, () => { throw new Error("A read must not write"); }, async () => {
    grant(...EVERYTHING);
    const data = await getB1Data({ source: true });
    assert.deepEqual(data.notes.map(n => n.content), ["First", long, "Third"]);
    assert.deepEqual(data.recurringGifts.map(r => [r.importKey, r.personKey, r.provider]), [["sub_1", "p1", "stripe"]]);
    assert.deepEqual(data.recurringGiftFunds, [{ recurringGiftKey: "sub_1", fundKey: "f1", amount: 20 }]);
    assert.deepEqual(data.omissions, []);
    assert.ok(paths.some(p => p.includes("before=2025%7Cm2")));
  });
});

test("an export lists what the person may not read, and does not ask for it", async () => {
  const paths: string[] = [];
  await withApi(path => { paths.push(path); return []; }, () => [], async () => {
    grant("People/View", "Donations/View Summary");
    const data = await getB1Data({ source: true });
    assert.deepEqual([...data.omissions].sort(), [
      "Attendance", "Confidential notes about people", "Forms and form answers", "Funds, donations, campaigns, pledges and recurring gifts", "Group members", "Lists that use giving, if the church has any", "Notes about people", "Restricted custom fields, if the church has any"
    ]);
    for (const path of ["/donations", "/pledges", "/subscriptions", "/visits", "/groupmembers", "/answers"]) assert.ok(!paths.includes(path), path);
  });
});

const restore = async (data: ImportDataInterface, permissions = EVERYTHING) => {
  const posted: Record<string, Row[]> = {};
  const statuses: Record<string, string> = {};
  let id = 0;
  await withApi(path => (path === "/people" ? posted["/people"].filter(p => p.id).map(p => ({ ...p })) : path === "/personfields" ? [{ id: "field", name: "T-Shirt" }] : []), (path, body) => {
    if (!Array.isArray(body)) return { id: "batch" };
    const saved = body.map(row => ({ ...row, id: (row.id as string) || "new" + ++id }));
    (posted[path] ??= []).push(...saved);
    return saved;
  }, async () => {
    grant(...permissions);
    await exportToB1Db(data, (name, status) => { statuses[name] = status; });
  });
  return { posted, statuses };
};
const reopened = async () => readB1Sqlite(await buildB1Sqlite(sampleChurch(), () => {}));

test("campaigns and pledges are restored against the new funds and people", async () => {
  const { posted } = await restore(await reopened());
  assert.equal(posted["/people"][0].photo, SAMPLE_PHOTO);
  const fund = posted["/funds"].find(f => f.name === "Building");
  assert.equal(posted["/campaigns"][0].fundId, fund.id);
  assert.equal(posted["/pledges"][0].campaignId, posted["/campaigns"][0].id);
  assert.equal(posted["/pledges"][0].personId, posted["/people"][0].id);
  assert.equal(posted["/pledges"][0].amount, 250.25);
});

test("recurring gifts are never sent to the Api, even when the data contains them", async () => {
  const data = await reopened();
  assert.equal(data.recurringGifts.length, 1);
  const { posted } = await restore(data);
  assert.deepEqual(Object.keys(posted).filter(path => /subscription|customer|gateway|payment|donate/i.test(path)), []);
  assert.ok(!JSON.stringify(posted).includes("sub_1"));
});

test("notes keep their order, author and date, and are reachable from the person", async () => {
  const { posted, statuses } = await restore(await reopened());
  const [ordinary, confidential] = posted["/conversations"];
  assert.deepEqual([ordinary.contentType, confidential.contentType], ["person", "personConfidential"]);
  const messages = (thread: Row) => posted["/messages"].filter(m => m.conversationId === thread.id).map(m => m.content);
  assert.deepEqual(messages(ordinary), ["[Written by Jane Doe on 2025-03-04]\nFirst visit\nVery kind", "[Written by Sam Roe on 2025-04-04]\nCalled"]);
  assert.deepEqual(messages(confidential), ["[Written by Jane Doe on 2025-05-04]\nPrivate"]);
  const updated = posted["/people"].filter(p => p.conversationId);
  assert.deepEqual(updated.map(p => [p.id, p.conversationId]), [[posted["/people"][0].id, ordinary.id]]);
  assert.equal(statuses["Notes"], "complete");
});

test("a note restored twice keeps its first author line", async () => {
  const data = await reopened();
  data.notes = [{ personKey: "p1", author: "Importer", timeSent: "2026-01-01T00:00:00Z", content: "[Written by Jane Doe on 2025-03-04]\nHello" }];
  assert.equal((await restore(data)).posted["/messages"][0].content, "[Written by Jane Doe on 2025-03-04]\nHello");
});

test("confidential notes are skipped, and reported, without that permission", async () => {
  const { posted, statuses } = await restore(await reopened(), EVERYTHING.filter(p => p !== "People/View Confidential Notes"));
  assert.ok(!JSON.stringify(posted).includes("Private"));
  assert.match(statuses["Notes"], /skipped: 1 confidential note/);
});

test("notes for someone already in B1 are left out, their pledge follows them", () => {
  const data = sampleChurch();
  const plan = planFor(data, new Map([["p1", { action: "link", existing: { id: "existing", householdId: "home", name: {} } as ImportPersonInterface }]]));
  assert.equal(plan.prepared.notes.length, 0);
  assert.equal(plan.prepared.pledges.length, 1);
  const skipped = planFor(data, new Map([["p1", { action: "skip" }]]));
  assert.deepEqual([skipped.prepared.notes.length, skipped.prepared.pledges.length, skipped.prepared.recurringGifts.length, skipped.prepared.recurringGiftFunds.length], [0, 0, 0, 0]);
});
