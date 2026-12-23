import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { backup, BackupConnection } from "../Backup";
import { BackupFile, DAMAGED, NOT_A_BACKUP, TOO_NEW } from "../Backup/BackupFile";
import { ALL_TABLES, FORMAT_VERSION, TABLES } from "../Backup/schema";
import { buildB1Sqlite } from "../ExportHelpers/ExportB1SqliteHelper";
import readB1Sqlite from "../ImportHelpers/ImportB1SqliteHelper";
import { countRows } from "../MigrationReview";
import { giving } from "../Giving";
import { preflight } from "../Plan";
import type { ImportDataInterface } from "../ImportHelper";
import readB1Zip from "../ImportHelpers/ImportB1ZipHelper";
import { sampleChurch, SAMPLE_PHOTO } from "./sampleData";

// The browser runs BackupFile in a worker. Here the same class runs directly.
backup.open = () => {
  const file = BackupFile.start();
  return Object.fromEntries(["create", "insert", "finish", "load", "read", "close"].map(method =>
    [method, async (...args: unknown[]) => (await file as unknown as Record<string, (...a: unknown[]) => unknown>)[method](...args)])) as unknown as BackupConnection;
};

const build = (data = sampleChurch()) => buildB1Sqlite(data, () => {}, "Grace");
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("a B1 backup returns every category with its links, values and photo", async () => {
  const source = sampleChurch();
  const file = await build();
  const result = await readB1Sqlite(file);
  assert.deepEqual(countRows(result), countRows(source));
  assert.ok(Object.values(countRows(source)).every(n => n > 0), "the sample covers every category");
  assert.deepEqual(TABLES.map(t => t.data).sort(), Object.keys(countRows(source)).sort());
  assert.deepEqual(preflight(result), []);
  assert.deepEqual(result.notices, []);
  assert.deepEqual(giving(result), giving(source));

  const { photo, ...person } = result.people[0];
  const { photo: _photo, id: _id, ...expected } = plain(source.people[0]);
  assert.deepEqual(plain(person), expected);
  assert.equal("data:image/png;base64," + Buffer.from(await (await fetch(photo)).arrayBuffer()).toString("base64"), SAMPLE_PHOTO);
  assert.equal(result.people[1].photo, undefined);

  assert.equal(result.groups[0].about, "Line one\nLine \"two\", and more");
  assert.deepEqual(result.groups[0].labelArray, ["Red", "Blue"]);
  assert.equal(result.groups[1].trackAttendance, false);
  assert.deepEqual(result.groupMembers.map(m => [m.groupKey, m.personKey, m.leader]), [["g1", "p2", false], ["g1", "p1", true]]);
  assert.equal((result.visits[0].checkinTime as Date).toISOString(), "2026-03-08T14:55:00.000Z");
  assert.equal((result.sessions[0].sessionDate as Date).toISOString().slice(0, 10), "2026-03-08");
  assert.deepEqual(result.questions[0].choices, [{ value: "r", text: "Red" }]);
  assert.equal(result.questions[1].parentKey, "q1");
  assert.deepEqual(result.lists[0].rules, source.lists[0].rules);
  assert.equal(result.donations[1].personKey, undefined);
  assert.equal(result.donations[0].memo, "Memo");
  for (const key of ["campaigns", "pledges", "recurringGifts", "recurringGiftFunds", "notes"] as const) assert.deepEqual(plain(result[key]), plain(source[key]), key);
});

test("a backup of a backup is the same, including the photo", async () => {
  const first = await readB1Sqlite(await build());
  const second = await readB1Sqlite(await build(first));
  const text = (data: ImportDataInterface) => plain({ ...data, people: data.people.map(p => ({ ...p, photo: !!p.photo })), donations: data.donations.map(d => ({ ...d, person: undefined as unknown })) });
  assert.deepEqual(text(second), text(first));
});

test("what the exporter could not read travels with the backup", async () => {
  const data = sampleChurch();
  data.omissions = ["Confidential notes about people"];
  assert.deepEqual((await readB1Sqlite(await build(data))).omissions, data.omissions);
});

test("damaged and incomplete backups are refused", async () => {
  const bytes = new Uint8Array(await (await build()).arrayBuffer());
  const pageSize = new DataView(bytes.buffer).getUint16(16);
  await assert.rejects(readB1Sqlite(new Blob([])), { message: DAMAGED });
  for (const size of [50, pageSize, bytes.length - pageSize, bytes.length - 1]) await assert.rejects(readB1Sqlite(new Blob([bytes.slice(0, size)])), { message: DAMAGED }, String(size));
  let refused = 0;
  for (let page = 1; page < bytes.length / pageSize; page++) {
    const broken = bytes.slice();
    broken.fill(0xa5, page * pageSize, page * pageSize + 200);
    await readB1Sqlite(new Blob([broken])).then(() => {}, e => { assert.equal(e.message, DAMAGED); refused++; });
  }
  assert.equal(refused, bytes.length / pageSize - 1);
});

test("a backup from a newer version asks for the latest page instead of guessing", async () => {
  const bytes = new Uint8Array(await (await build()).arrayBuffer());
  new DataView(bytes.buffer).setUint32(60, FORMAT_VERSION + 1);
  await assert.rejects(readB1Sqlite(new Blob([bytes])), { message: TOO_NEW });
});

test("other files, including a server's own SQLite database, are not backups", async () => {
  await assert.rejects(readB1Sqlite(new Blob([new Uint8Array(fs.readFileSync("tests/fixtures/b1-export-last.zip"))])), { message: NOT_A_BACKUP });
  const sqlite3 = await sqlite3InitModule();
  const db = new sqlite3.oo1.DB(":memory:");
  db.exec("PRAGMA application_id=0x42315351; PRAGMA user_version=1; CREATE TABLE people (id TEXT)");
  const bytes = sqlite3.capi.sqlite3_js_db_export(db);
  db.close();
  await assert.rejects(readB1Sqlite(new Blob([new Uint8Array(bytes)])), { message: NOT_A_BACKUP });
});

test("rows whose person, group or fund was deleted are reported, and giving totals survive", async () => {
  const data = sampleChurch();
  data.people.pop();
  data.people.splice(1, 1);
  data.funds.pop();
  data.batches.pop();
  const result = await readB1Sqlite(await build(data));
  assert.deepEqual(preflight(result), []);
  assert.equal(giving(result).totals["USD · Total"], 10010);
  assert.equal(result.funds[result.funds.length - 1].name, "Deleted fund 1");
  assert.ok(result.notices.includes("Skipped 1 group memberships with a missing person or group"));
});

test("deploy/backup-format.md describes every table and column", () => {
  const page = fs.readFileSync("deploy/backup-format.md", "utf8");
  for (const table of ALL_TABLES) {
    const row = page.split("\n").find(line => line.startsWith("| `" + table.name + "` |"));
    assert.ok(row, table.name);
    for (const column of Object.keys(table.columns)) assert.ok(row.includes("`" + column + "`"), table.name + "." + column);
  }
});

const OLD_ZIP = "tests/fixtures/b1-export-last.zip";
test("a ZIP from the last B1 ZIP export still loads and converts to a backup without losses", async () => {
  const old = await readB1Zip(new Uint8Array(fs.readFileSync(OLD_ZIP)) as unknown as File);
  const { campaigns: _c, pledges: _p, recurringGifts: _r, recurringGiftFunds: _f, notes: _n, ...expected } = countRows(sampleChurch());
  assert.deepEqual(countRows(old), expected);
  assert.deepEqual(old.notices, []);
  assert.equal(old.people[0].photo, SAMPLE_PHOTO);
  assert.deepEqual(old.fundDonations.map(f => f.amount), [60.05, 40.05, 5]);
  const result = await readB1Sqlite(await build(old));
  const counts = countRows(result);
  for (const [key, count] of Object.entries(expected)) assert.equal(counts[key], count, key);
  assert.deepEqual(giving(result), giving(old));
  assert.ok(result.people[0].photo);
  assert.equal(result.households[0].name, "O'Brien");
});

test("a fund key matching a different fund's database ID still selects the keyed fund", async () => {
  const data = await readB1Zip(new Uint8Array(fs.readFileSync(OLD_ZIP)) as unknown as File);
  data.funds[0].id = "99";
  data.funds[1].id = data.funds[0].importKey;
  data.donations[0].id = "posted";
  const result = await readB1Sqlite(await build(data));
  assert.deepEqual(result.fundDonations.map(f => [result.funds.find(x => x.importKey === f.fundKey).name, f.amount]), [["General", 60.05], ["Building", 40.05], ["General", 5]]);
});
