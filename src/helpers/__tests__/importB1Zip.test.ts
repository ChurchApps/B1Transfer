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

test("generated donation and batch keys never claim an explicit key from another row", async () => {
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\np,Pat,Lee\n");
  zip.file("donations.csv", [
    "donationKey,personKey,batch,batchName,date,amount,fund,fundAmount",
    ",p,Sunday,,2026-03-08,10,General,10",
    "1,p,1,Monday,2026-03-09,30,General,20",
    "1,p,1,Monday,2026-03-09,30,Building,10"
  ].join("\n"));
  const result = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  assert.deepEqual(result.donations.map(d => d.amount), [10, 30]);
  assert.deepEqual(result.batches.map(b => b.name), ["Sunday", "Monday"]);
  const [first, second] = result.donations;
  assert.notEqual(first.importKey, second.importKey);
  assert.notEqual(first.batchKey, second.batchKey);
  assert.equal(second.importKey, "1");
  assert.equal(second.batchKey, "1");
  assert.equal(second.person, result.people[0]);
  assert.deepEqual(result.fundDonations.map(f => f.donationKey), [first.importKey, "1", "1"]);
});

test("overlapping ZIP reads keep each church's people and gifts together", async () => {
  const makeZip = (key: string) => new JSZip()
    .file("people.csv", "importKey,firstName,lastName\n" + key + ",Pat,Lee\n")
    .file("donations.csv", "personKey,batch,date,amount,fund\n" + key + ",Sunday,2026-03-08,10,General\n")
    .generateAsync({ type: "uint8array" });
  const keys = ["one", "two", "three"];
  const files = await Promise.all(keys.map(makeZip));
  const results = await Promise.all(files.map(f => readB1Zip(f as unknown as File)));
  for (const [i, result] of results.entries()) {
    assert.deepEqual(result.people.map(person => person.importKey), [keys[i]]);
    assert.equal(result.donations[0].person, result.people[0]);
  }
});

test("blank household cells do not group unrelated people or borrow explicit households", async () => {
  const zip = new JSZip();
  zip.file("people.csv", [
    "importKey,firstName,lastName,householdKey,householdName",
    "a,Amy,Lee,,",
    "b,Bob,Doe,,",
    "c,Carol,Ng,7,Ng",
    "d,Dan,Ng,,Ng",
    "e,Eve,Ng,,Ng",
    "f,Fran,Ng,7,Ng"
  ].join("\n"));
  const result = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  const [a, b, c, d, e, f] = result.people;
  assert.ok(!a.householdKey || a.householdKey !== b.householdKey);
  assert.notEqual(c.householdKey, d.householdKey);
  assert.equal(c.householdKey, f.householdKey);
  assert.equal(d.householdKey, e.householdKey);
});

test("two times of one service share a visit but keep separate attendance sessions", async () => {
  const zip = new JSZip();
  zip.file("services.csv", "campus,service,time,importKey\nMain,Sunday,9am,1\nMain,Sunday,11am,2\n");
  zip.file("groups.csv", "importKey,name,serviceTimeKey\n10,Class,1\n10,,2\n");
  zip.file("attendance.csv", "date,serviceTimeKey,groupKey,personKey\n2026-03-08,1,10,A\n2026-03-08,2,10,A\n2026-03-08,1,10,B\n2026-03-15,1,10,A\n");
  const result = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  assert.equal(result.groupServiceTimes.length, 2);
  assert.equal(result.sessions.length, 3);
  assert.equal(result.visits.length, 3);
  assert.deepEqual(result.visitSessions.map(v => [v.visitKey, v.sessionKey]), [["1", "1"], ["1", "2"], ["2", "1"], ["3", "3"]]);
});

test("database exports wait for people and do not carry households into another export", async () => {
  const { default: getB1Data } = await import("../ImportHelpers/ImportB1DbHelper");
  const get = ApiHelper.get;
  const requests: string[] = [];
  let key = "first";
  ApiHelper.get = (async (path: string) => {
    requests.push(path);
    if (path === "/people") {
      await new Promise(resolve => setTimeout(resolve, 10));
      return [{ id: key, householdId: key }];
    }
    if (path === "/donations") return [{ id: "gift", personId: key }];
    return [];
  }) as typeof ApiHelper.get;
  try {
    const first = await getB1Data();
    key = "second";
    const second = await getB1Data();
    assert.deepEqual(first.households.map(h => h.importKey), ["first"]);
    assert.deepEqual(second.households.map(h => h.importKey), ["second"]);
    assert.equal(first.donations[0].person, first.people[0]);
    assert.equal(second.donations[0].person, second.people[0]);
    assert.equal(requests.filter(p => p === "/forms").length, 2);
    assert.equal(requests.filter(p => p === "/householdpickup/first").length, 1);
  } finally {
    ApiHelper.get = get;
  }
});

test("a failed database read rejects instead of returning a partial backup", async () => {
  const { default: getB1Data } = await import("../ImportHelpers/ImportB1DbHelper");
  const get = ApiHelper.get;
  ApiHelper.get = (async (path: string) => {
    if (path === "/people") throw new Error("People failed");
    return [];
  }) as typeof ApiHelper.get;
  try {
    await assert.rejects(getB1Data(), /People failed/);
  } finally {
    ApiHelper.get = get;
  }
});

test("a second ZIP preserves split giving and attendance references without database IDs", async () => {
  const { buildB1ZipFiles } = await import("../ExportHelpers/ExportB1ZipHelper");
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName,householdKey,householdName\np,Lee,Quinn,h,Quinn\n");
  zip.file("groups.csv", "importKey,name\ng,Choir\n");
  zip.file("attendance.csv", "date,groupKey,personKey\n2026-03-08,g,p\n");
  zip.file("donations.csv", "donationKey,personKey,batch,date,amount,fund,fundAmount\nd,p,B,2026-03-08,50,General,35\nd,p,B,2026-03-08,50,Music,15\n");
  const source = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  const copy = new JSZip();
  for (const file of await buildB1ZipFiles(source, () => {})) copy.file(file.name, file.contents);
  const result = await readB1Zip(await copy.generateAsync({ type: "uint8array" }) as unknown as File);
  assert.equal(result.households[0].name, "Quinn");
  assert.equal(result.donations.length, 1);
  assert.deepEqual(result.fundDonations.map(fd => fd.amount), [35, 15]);
  assert.deepEqual(result.funds.map(f => f.name), ["General", "Music"]);
  assert.equal(result.visits[0].personKey, "p");
  assert.equal(result.sessions[0].groupKey, "g");
});

test("a Breeze people-only archive reads a nested spreadsheet without tags or giving", async () => {
  const { DownloadHelper } = await import("../DownloadHelper");
  const { default: readBreezeZip } = await import("../ImportHelpers/ImportBreezeZipHelper");
  const zip = new JSZip();
  zip.file("People/People.xlsx", await DownloadHelper.createXlxs([{ "Breeze ID": "a", "Last Name": "Lee" }]));
  const data = await readBreezeZip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  assert.equal(data.people[0].name.last, "Lee");
  assert.equal(data.groups.length, 0);
  assert.equal(data.donations.length, 0);
});

test("a failed household, pickup, field or list request never silently empties the backup", async () => {
  const { default: getB1Data } = await import("../ImportHelpers/ImportB1DbHelper");
  const get = ApiHelper.get;
  try {
    for (const endpoint of ["/households", "/householdpickup/h", "/personfieldvalues/field/f", "/lists"]) {
      ApiHelper.get = (async (path: string) => {
        if (path === endpoint) throw new Error("HTTP 503");
        if (path === "/people") return [{ id: "p", householdId: "h" }];
        if (path === "/personfields") return [{ id: "f", name: "Field" }];
        return [];
      }) as typeof ApiHelper.get;
      await assert.rejects(getB1Data(), /HTTP 503/, endpoint);
    }
  } finally {
    ApiHelper.get = get;
  }
});

const splitGift = async () => {
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\np,Pat,Lee\n");
  zip.file("donations.csv", [
    "donationKey,personKey,batch,date,amount,fund,fundAmount",
    "d,p,B,2026-04-03,100,General,25",
    "d,p,B,2026-04-03,100,Music,75"
  ].join("\n"));
  return readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
};

test("a fund key matching a different fund's database ID still selects the keyed fund", async () => {
  const { buildB1ZipFiles } = await import("../ExportHelpers/ExportB1ZipHelper");
  const { UploadHelper } = await import("../UploadHelper");
  const data = await splitGift();
  data.funds[0].id = "99";
  data.funds[1].id = data.funds[0].importKey;
  data.donations[0].id = "posted";
  const files = await buildB1ZipFiles(data, () => {});
  const rows = UploadHelper.readCsvString(files.find(f => f.name === "donations.csv").contents as string);
  assert.deepEqual(rows.map(r => [r.fund, r.fundAmount, r.amount]), [["General", "25", "100"], ["Music", "75", "100"]]);
});

test("Breeze, Tithely and CCB giving exports keep every fund allocation without duplicating the total", async () => {
  const { default: breeze } = await import("../ExportHelpers/ExportBreezeZipHelper");
  const { default: tithely } = await import("../ExportHelpers/ExportTithelyHelper");
  const { default: ccb } = await import("../ExportHelpers/ExportCCBHelper");
  const { default: readBreeze } = await import("../ImportHelpers/ImportBreezeZipHelper");
  const { UploadHelper } = await import("../UploadHelper");
  const data = await splitGift();
  const save = UploadHelper.saveBlob;
  let archive: Blob;
  UploadHelper.saveBlob = blob => { archive = blob; };
  try {
    await breeze(data, () => {});
    const roundTrip = await readBreeze(await archive.arrayBuffer() as unknown as File);
    assert.deepEqual(roundTrip.donations.map(d => [d.fund.name, d.amount]), [["General", 25], ["Music", 75]]);

    for (const exportZip of [tithely, ccb]) {
      await exportZip(data, () => {});
      const zip = await JSZip.loadAsync(await archive.arrayBuffer());
      const rows = UploadHelper.readCsvString(await zip.file("giving.csv").async("string"));
      assert.deepEqual(rows.map(r => [r.fund_name ?? r.Fund, r.amount ?? r.Amount]), [["General", "25"], ["Music", "75"]]);
    }
  } finally {
    UploadHelper.saveBlob = save;
  }
});

test("database-ID splits preserve zero amounts and reject incomplete allocations", async () => {
  const { donationRows } = await import("../ExportHelpers/DonationRows");
  const data = await splitGift();
  data.donations[0].id = "gift";
  data.fundDonations.forEach((split, i) => {
    data.funds[i].id = "fund" + i;
    split.donationId = "gift";
    split.donationKey = undefined;
    split.fundId = data.funds[i].id;
    split.fundKey = undefined;
    split.amount = i ? 100 : 0;
  });
  assert.deepEqual([...donationRows(data)].map(r => [r.fund.name, r.fundAmount]), [["General", 0], ["Music", 100]]);
  data.fundDonations[1].amount = undefined;
  assert.throws(() => [...donationRows(data)], /allocation amount for donation gift/);
});

test("a lost create response is not replayed or reported as a completed step", async () => {
  const zip = new JSZip().file("people.csv", "importKey,firstName,lastName\na,Amy,Lee\n");
  const data = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  const post = ApiHelper.post;
  const priorHook = ApiHelper.onRequest;
  const statuses: string[] = [];
  let writes = 0;
  ApiHelper.post = (async (path: string) => {
    if (path === "/people") {
      writes++;
      throw new Error("Lost response");
    }
    return { id: "batch1" };
  }) as typeof ApiHelper.post;
  try {
    const pending = exportToB1Db(data, (name, status) => { if (name === "People") statuses.push(status); });
    await assert.rejects(exportToB1Db(data, () => {}), /already running/);
    await assert.rejects(pending, /Lost response.*batch1/);
    assert.equal(writes, 1);
    assert.equal(statuses.includes("complete"), false);
    assert.equal(statuses[statuses.length - 1], "error");
    assert.equal(ApiHelper.onRequest, priorHook);
  } finally {
    ApiHelper.post = post;
  }
});

test("an incomplete save response stops the import before dependent records are posted", async () => {
  const zip = new JSZip().file("people.csv", "importKey,firstName,lastName,householdName\na,Amy,Lee,Lee\n");
  const data = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  const post = ApiHelper.post;
  const paths: string[] = [];
  ApiHelper.post = (async (path: string) => {
    paths.push(path);
    return path === "/households" ? [] : { id: "batch2" };
  }) as typeof ApiHelper.post;
  try {
    await assert.rejects(exportToB1Db(data, () => {}), /did not confirm.*households/);
    assert.equal(paths.includes("/people"), false);
  } finally {
    ApiHelper.post = post;
  }
});

test("undo retains only unconfirmed rows for a retry, in original insertion order", async () => {
  const { undoB1DbImport } = await import("../ExportHelpers/ExportB1DbHelper");
  const entries = ["one", "two", "three"].map(id => ({ id, endpoint: "/people", apiName: "MembershipApi" as const }));
  const remove = ApiHelper.delete;
  const called: string[] = [];
  ApiHelper.delete = (async (path: string) => {
    called.push(path);
    if (path !== "/people/two") throw new Error("Unavailable");
  }) as typeof ApiHelper.delete;
  try {
    assert.deepEqual(await undoB1DbImport(entries), [entries[0], entries[2]]);
    assert.deepEqual(called, ["/people/three", "/people/two", "/people/one"]);
  } finally {
    ApiHelper.delete = remove;
  }
});

test("custom spreadsheets only combine households when an explicit family value matches", async () => {
  const { default: readCustomCsv } = await import("../ImportHelpers/ImportCustomCsvHelper");
  const data = readCustomCsv(
    ["", "", "  ", "Lee family", "Lee family"].map((family, i) => ({ first: String(i), last: "Lee", family })),
    [
      { sourceColumn: "first", targetField: "name.first" },
      { sourceColumn: "last", targetField: "name.last" },
      { sourceColumn: "family", targetField: "householdName" }
    ]
  );
  assert.deepEqual(data.people.map(p => p.householdKey), ["1", "2", "3", "4", "4"]);
  assert.deepEqual(data.households.map(h => h.name), ["Lee", "Lee", "Lee", "Lee family"]);
});

const formZip = async (submissions: string, answers: string) => {
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\na,Amy,Lee\nb,Ben,Lee\n");
  zip.file("forms.csv", "importKey,name,contentType\nf,Registration,person\n");
  zip.file("questions.csv", "formKey,questionKey,title,fieldType\nf,q,Notes,text\n");
  zip.file("formSubmissions.csv", "importKey,formKey,personKey,contentType\n" + submissions);
  zip.file("answers.csv", "questionKey,formSubmissionKey,value\n" + answers);
  return readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
};

test("an ambiguous submission reference cannot copy an answer to multiple people", async () => {
  await assert.rejects(formZip("1,f,a,person\n2,f,b,person", "q,,Private"), /formSubmissionKey/);
  await assert.rejects(formZip(",f,a,person\n1,f,b,person", "q,1,Private"), /duplicate.*submission/i);
});

test("legacy submission row numbers and repeated answers stay with the right person", async () => {
  const data = await formZip(",f,a,person\n,f,b,person", "q,2,Blue\nq,1,Red\nq,2,Green");
  const post = ApiHelper.post;
  const results: string[][] = [];
  ApiHelper.post = (async (path: string, rows: typeof data.formSubmissions) => {
    if (!Array.isArray(rows)) return { id: "batch" };
    if (path === "/formsubmissions") rows.forEach(r => results.push(r.answers.map(a => a.value)));
    return rows.map((_, i) => ({ id: path + i }));
  }) as typeof ApiHelper.post;
  try {
    await exportToB1Db(data, () => {});
    assert.deepEqual(results, [["Red"], ["Blue", "Green"]]);
  } finally {
    ApiHelper.post = post;
  }
});

test("a B1 ZIP round trip preserves embedded photos and leaves unassigned people separate", async () => {
  const { buildB1ZipFiles } = await import("../ExportHelpers/ExportB1ZipHelper");
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName,photo\na,Amy,Lee,a.png\nb,Ben,Lee,\n");
  zip.file("a.png", new Uint8Array([1, 2]));
  const original = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  const copy = new JSZip();
  for (const file of await buildB1ZipFiles(original, () => {})) copy.file(file.name, file.contents);
  const restored = await readB1Zip(await copy.generateAsync({ type: "uint8array" }) as unknown as File);
  assert.equal(restored.households.length, 0);
  assert.equal(restored.people[0].photo, "data:image/png;base64,AQI=");
  assert.ok(!restored.people[1].photo);
});

test("invalid or repeated household IDs stop an import before assigning people", async () => {
  const post = ApiHelper.post;
  try {
    for (const ids of [["x", "x"], ["x", " "], ["x", {}]]) {
      const zip = new JSZip().file("people.csv", "importKey,firstName,lastName,householdKey,householdName\na,Amy,Lee,h1,Lee\nb,Ben,Lee,h2,Lee\n");
      const data = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
      ApiHelper.post = (async (path: string) => {
        if (path === "/households") return ids.map(id => ({ id }));
        assert.notEqual(path, "/people");
        return { id: "batch" };
      }) as typeof ApiHelper.post;
      await assert.rejects(exportToB1Db(data, () => {}), /did not confirm.*households/);
    }
  } finally {
    ApiHelper.post = post;
  }
});

test("a legacy submission after an orphan keeps its original row number", async () => {
  const data = await formZip(",f,,person\n,f,b,person", "q,1,Private\nq,2,BenAnswer");
  assert.equal(data.formSubmissions.find(fs => fs.personKey === "b")?.importKey, "2");
});

test("a B1 zip lists each skipped person and membership row without its contents", async () => {
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\n1,Ada,Example\n2,SingleName,\n\n");
  zip.file("groups.csv", "importKey,name\n10,Example\n");
  zip.file("groupmembers.csv", "groupKey,personKey,leader\n10,1,true\n10,2,false\n99,1,false\n,1,true\n\n");
  const result = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  assert.equal(result.people.length, 1);
  assert.equal(result.groupMembers.length, 1);
  assert.deepEqual(result.notices, [
    "Skipped people.csv row 3 without a last name",
    "Skipped groupmembers.csv row 3 with a missing person or group",
    "Skipped groupmembers.csv row 4 with a missing person or group",
    "Skipped groupmembers.csv row 5 with a missing person or group"
  ]);
});

test("blank lines in a B1 zip are not reported as skipped", async () => {
  const zip = new JSZip();
  zip.file("people.csv", "importKey,firstName,lastName\n1,Ada,Example\n,,\n\n");
  zip.file("groupmembers.csv", "groupKey,personKey,leader\n,,\n\n");
  const result = await readB1Zip(await zip.generateAsync({ type: "uint8array" }) as unknown as File);
  assert.deepEqual(result.notices, []);
});
