import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiHelper } from "@churchapps/apphelper";
import { cents, giving } from "../Giving";
import { preflight } from "../Plan";
import type { ImportDataInterface } from "../ImportHelper";
import getB1Data from "../ImportHelpers/ImportB1DbHelper";
import readB1Sqlite, { asRestored } from "../ImportHelpers/ImportB1SqliteHelper";
import { buildB1Sqlite } from "../ExportHelpers/ExportB1SqliteHelper";
import { runBackupsInProcess } from "./runBackupsInProcess";
import { sampleChurch } from "./sampleData";

runBackupsInProcess();

// What B1 Admin stored for a 10.10 and a 20.20 fund row before it rounded the total.
const DRIFTED = 10.1 + 20.2;

const drifted = () => {
  const data = sampleChurch();
  data.donations[0].amount = DRIFTED;
  data.fundDonations[0].amount = 10.1;
  data.fundDonations[1].amount = 20.2;
  data.donations[1].amount = data.fundDonations[2].amount = 0.1 + 0.2;
  return data;
};
const amounts = (data: ImportDataInterface) => [...data.donations, ...data.fundDonations].map(row => row.amount);
const CLEAN = [30.3, 0.3, 10.1, 20.2, 0.3];

test("a number with floating-point drift counts as its cent value, and a real third decimal does not", () => {
  assert.notEqual(DRIFTED, 30.3);
  assert.equal(cents(DRIFTED), 3030);
  assert.equal(cents(-DRIFTED), -3030);
  assert.equal(cents(100.1 + 200.2), 30030);
  assert.equal(cents(123456789.29), 12345678929);
  for (const invalid of [
    25.333, 1.005, 0.001, NaN, Infinity, 1e21, null, undefined
  ]) assert.ok(Number.isNaN(cents(invalid)), String(invalid));
  // Text comes from a file, where every digit was written on purpose.
  assert.ok(Number.isNaN(cents(String(DRIFTED))));
});

test("gifts with drifted totals load from B1 and from a backup with clean amounts", async () => {
  const source = drifted();
  assert.deepEqual(giving(source).issues, []);
  assert.deepEqual(amounts(asRestored(source)), CLEAN);
  assert.deepEqual(amounts(await readB1Sqlite(await buildB1Sqlite(source, () => {}, "Grace"))), CLEAN);

  const original = { get: ApiHelper.get, configs: ApiHelper.apiConfigs };
  const rows: Record<string, unknown[]> = { "/people": source.people, "/funds": source.funds, "/donationbatches": source.batches, "/donations": source.donations, "/funddonations": source.fundDonations };
  ApiHelper.get = (async (path: string) => rows[path] || []) as typeof ApiHelper.get;
  ApiHelper.apiConfigs = [{ keyName: "GivingApi", url: "", jwt: "", permissions: [{ contentType: "Donations", action: "View" }] }] as typeof ApiHelper.apiConfigs;
  try {
    const data = await getB1Data({ source: true });
    assert.deepEqual(amounts(data), CLEAN);
    assert.deepEqual(giving(data).issues, []);
  } finally {
    ApiHelper.get = original.get;
    ApiHelper.apiConfigs = original.configs;
  }
});

test("a gift that needs correcting is named by what B1 Admin shows, with the reason", () => {
  const church = () => {
    const data = sampleChurch();
    data.people[0].name = { first: "Maria", last: "Lopez", display: "Maria Lopez" };
    return data;
  };
  const issuesFor = (change: (data: ImportDataInterface) => void) => {
    const data = church();
    change(data);
    return preflight(data);
  };
  const maria = "Mar 8, 2026 from Maria Lopez (batch “Sunday”, General)";
  const amount = (value: unknown) => (data: ImportDataInterface) => { data.donations[0].amount = value as number; };
  assert.deepEqual(issuesFor(amount(25.333)), [`Gift of 25.333 on ${maria}: the amount has more than two decimal places`]);
  assert.deepEqual(issuesFor(amount(null)), [`Gift on ${maria}: no amount was entered`]);
  assert.deepEqual(issuesFor(amount("ten")), [`Gift of ten on ${maria}: the amount is not a number`]);
  assert.deepEqual(issuesFor(amount(99)), [`Gift of 99 on ${maria}: the fund amounts do not add up to the gift total`]);
  assert.deepEqual(issuesFor(data => { data.fundDonations[0].amount = 60.055; }), [`Gift of 100.1 on ${maria}: the fund amounts do not add up to the gift total`]);
  assert.deepEqual(issuesFor(data => { data.donations[0].donationDate = "2026-02-31"; }), ["Gift of 100.1 on 2026-02-31 from Maria Lopez (batch “Sunday”, General): the date is not valid"]);
  assert.deepEqual(issuesFor(data => { data.donations[1].batchId = undefined; }), ["Gift of 5 on Mar 8, 2026 from Anonymous (General): the gift needs a batch"]);
});
