import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import readCustomCsv from "../ImportHelpers/ImportCustomCsvHelper";
import { decode } from "../Tables";
import { UploadHelper } from "../UploadHelper";

const name = [{ sourceColumn: "First", targetField: "name.first" }, { sourceColumn: "Last", targetField: "name.last" }];

test("a workbook offers columns that are blank for the first person, and keeps the day of a date", async () => {
  const sheet = XLSX.utils.aoa_to_sheet([["First", "Email", "Born", "Age"], ["Ana", null, new Date(Date.UTC(1990, 4, 2)), 36], [], ["Bo", "bo@example.org", null, 40]], { UTC: true });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "People");
  const zone = process.env.TZ;
  try {
    for (const tz of ["America/Chicago", "Australia/Sydney"]) {
      process.env.TZ = tz;
      const rows = await UploadHelper.readFirstSheet(XLSX.write(workbook, { type: "array", bookType: "xlsx" }));
      assert.deepEqual(rows, [{ First: "Ana", Email: "", Born: "1990-05-02", Age: 36 }, { First: "Bo", Email: "bo@example.org", Born: "", Age: 40 }]);
    }
  } finally { process.env.TZ = zone; }
});

test("one day above 12 settles the date order, and unreadable dates are reported", () => {
  const born = [...name, { sourceColumn: "Born", targetField: "birthDate" }];
  const read = (...dates: string[]) => readCustomCsv(dates.map(Born => ({ First: "Ana", Last: "Reyes", Born })), born);
  assert.deepEqual(read("13/02/2010", "2/3/2011").people.map(p => p.birthDate), ["2010-02-13", "2011-03-02"]);
  assert.deepEqual(read("2/13/2010", "2/3/2011", "").people.map(p => p.birthDate), ["2010-02-13", "2011-02-03", undefined]);
  const unreadable = read("1990", "May 2, 1990");
  assert.deepEqual(unreadable.people.map(p => p.birthDate), [undefined, "1990-05-02"]);
  assert.match(unreadable.notices[0], /^1 birthdays/);
});

test("spaces around a value do not split a group or a family", () => {
  const { groups, households, people } = readCustomCsv([{ First: " Ana ", Last: "Reyes", Group: "Choir ", Family: "Reyes" }, { First: "Bo", Last: "Reyes", Group: "Choir", Family: "Reyes " }], [...name, { sourceColumn: "Group", targetField: "groupName" }, { sourceColumn: "Family", targetField: "householdName" }]);
  assert.deepEqual([groups.length, households.length, people[0].name.first], [1, 1, "Ana"]);
});

test("accents survive in a CSV that is not UTF-8", () => {
  assert.equal(decode(new Uint8Array([0x4a, 0x6f, 0x73, 0xe9])), "José");
  assert.equal(decode(new TextEncoder().encode("José")), "José");
});
