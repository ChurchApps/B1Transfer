import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import readB1Zip from "../ImportHelpers/ImportB1ZipHelper";
import exportToB1Db from "../ExportHelpers/ExportB1DbHelper";
import { ApiHelper } from "..";

// A row the import posted to the Api, as captured by the stubbed ApiHelper.post.
type PostedRow = Record<string, unknown>;

// Issue #1258: a church's own B1 export includes attendance for groups that were later
// deleted, so attendance.csv can reference a groupKey that isn't in groups.csv.
test("a B1 zip with attendance for a deleted group loads and skips those rows", async () => {
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\n1,Donald,Clark\n");
  zip.file("services.csv", "campus,service,time,importKey\nMain,Sunday,9am,1\n");
  zip.file("groups.csv", "importKey,name,serviceTimeKey\n10,Adult Bible Class,1\n");
  zip.file("attendance.csv", "date,serviceTimeKey,groupKey,personKey\n2026-03-08,1,10,1\n2026-03-08,1,99,1\n");
  const data = await zip.generateAsync({ type: "uint8array" });

  const result = await readB1Zip(data as unknown as File);
  assert.equal(result.groups.length, 1);
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].groupKey, "10");
  assert.equal(result.visitSessions.length, 1);
});

// Issue #1263: groupmembers.csv can list memberships for people or groups that aren't in the
// zip (deleted since, or a person row without a last name). Those rows had no ids to post and
// the Api rejects the whole Group Members batch, so they must be skipped when loading.
test("a B1 zip with memberships for missing people or groups loads only the matched ones", async () => {
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\n1,Donald,Clark\n2,NoLast,\n");
  zip.file("groups.csv", "importKey,name\n10,Adult Bible Class\n");
  zip.file("groupmembers.csv", "groupKey,personKey,leader\n10,1,false\n10,2,false\n10,99,false\n99,1,false\n");
  const data = await zip.generateAsync({ type: "uint8array" });

  const result = await readB1Zip(data as unknown as File);
  assert.equal(result.groupMembers.length, 1);
  assert.equal(result.groupMembers[0].groupKey, "10");
  assert.equal(result.groupMembers[0].personKey, "1");
});

// Issue #1268: B1 sessions taken without a service time export with a blank serviceTimeKey, and a
// session whose service time was deleted keeps a key missing from services.csv. Attendance by a
// person who was deleted has a personKey missing from people.csv. The Attendance step crashed on
// these ("null is not an object") instead of restoring the rest of the zip.
test("restoring a B1 zip with sessions for blank or deleted service times and deleted people completes", async () => {
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\n1,Donald,Clark\n");
  zip.file("services.csv", "campus,service,time,importKey\nMain,Sunday,9am,1\n");
  zip.file("groups.csv", "importKey,name,serviceTimeKey\n10,Adult Bible Class,1\n11,Youth,\n");
  zip.file("attendance.csv", "date,serviceTimeKey,groupKey,personKey\n2026-03-08,1,10,1\n2026-03-08,,11,1\n2026-03-15,77,11,1\n2026-03-15,77,11,99\n");
  const data = await zip.generateAsync({ type: "uint8array" });
  const importData = await readB1Zip(data as unknown as File);

  const posted: Record<string, PostedRow[]> = {};
  const originalPost = ApiHelper.post;
  let nextId = 1;
  ApiHelper.post = (async (path: string, body: PostedRow[]) => {
    posted[path] = body;
    return Array.isArray(body) ? body.map(() => ({ id: `id${nextId++}` })) : { id: `id${nextId++}` };
  }) as typeof ApiHelper.post;
  const statuses: Record<string, string> = {};
  try {
    await exportToB1Db(importData, (name, status) => { statuses[name] = status; });
  } finally {
    ApiHelper.post = originalPost;
  }

  assert.equal(statuses["Attendance"], "complete");
  assert.equal(posted["/sessions"].length, 3);
  const unmatched = posted["/sessions"].filter((s) => s.serviceTimeKey !== "1");
  assert.equal(unmatched.length, 2);
  assert.equal(unmatched.every((s) => s.serviceTimeId === undefined), true);
  assert.equal(posted["/visits"].length, 3);
  assert.equal(posted["/visits"].every((v) => v.personId), true);
  assert.equal(posted["/visitsessions"].every((vs) => vs.visitId && vs.sessionId), true);
});

// formSubmissions.csv holds submissionDate as text. Loading turns it into a Date, and a blank or
// unreadable value stays undefined instead of becoming a string or an Invalid Date.
test("a B1 zip loads form submission dates as Dates and leaves blank or bad ones undefined", async () => {
  const zip = new JSZip();
  zip.file("formSubmissions.csv", "importKey,formKey,personKey,contentType,submissionDate\n1,5,1,person,2026-03-08 10:15:00\n2,5,1,person,\n3,5,1,person,not a date\n");
  const data = await zip.generateAsync({ type: "uint8array" });

  const result = await readB1Zip(data as unknown as File);
  assert.equal(result.formSubmissions.length, 3);
  assert.ok(result.formSubmissions[0].submissionDate instanceof Date);
  assert.equal(result.formSubmissions[0].submissionDate.getFullYear(), 2026);
  assert.equal(result.formSubmissions[0].submissionDate.getMonth(), 2);
  assert.equal(result.formSubmissions[0].submissionDate.getDate(), 8);
  assert.equal(result.formSubmissions[1].submissionDate, undefined);
  assert.equal(result.formSubmissions[2].submissionDate, undefined);
});


// Keep the existing matching rules. Only aggregate counts should reach the console.
test("reports skipped people and memberships without logging row data", async t => {
  const warn = t.mock.method(console, "warn", (...args: unknown[]) => void args);
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\n1,Ada,Example\n2,SingleName,\n\n");
  zip.file("groups.csv", "importKey,name\n10,Example\n");
  zip.file("groupmembers.csv", "groupKey,personKey,leader\n10,1,true\n10,2,false\n99,1,false\n\n");
  const result = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  assert.equal(result.people.length, 1);
  assert.equal(result.groupMembers.length, 1);
  assert.deepEqual(warn.mock.calls.map(call => call.arguments), [
    ["B1 ZIP: people.csv rows skipped without a last name:", 1],
    ["B1 ZIP: groupmembers.csv rows skipped without a matching group or person:", 2]
  ]);
});

test("blank lines and empty files do not produce skip warnings", async t => {
  const warn = t.mock.method(console, "warn", (...args: unknown[]) => void args);
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\n1,Ada,Example\n,,\n\n");
  zip.file("groupmembers.csv", "groupKey,personKey,leader\n,,\n\n");
  await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  assert.equal(warn.mock.callCount(), 0);
});

test("skip counts are local to a single import", async t => {
  const warn = t.mock.method(console, "warn", (...args: unknown[]) => void args);
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\n3,Example,\n");
  zip.file("groupmembers.csv", "groupKey,personKey,leader\n,3,true\n");
  const data = await zip.generateAsync({ type: "uint8array" });
  await readB1Zip(data as unknown as File);
  await readB1Zip(data as unknown as File);
  assert.deepEqual(warn.mock.calls.map(call => call.arguments[1]), [1, 1, 1, 1]);
});
