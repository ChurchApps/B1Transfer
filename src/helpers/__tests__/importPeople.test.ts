import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import readPlatform from "../ImportHelpers/ImportPlatformHelper";
import { DataSourceType } from "../../types";
import readCustomCsv from "../ImportHelpers/ImportCustomCsvHelper";
import { ImportHelper } from "../ImportHelper";
import { countRows } from "../MigrationReview";

const readPeopleZip = (file: File) => readPlatform(file, DataSourceType.PLANNING_CENTER_ZIP);
const read = async (csv: string) => {
  const zip = new JSZip();
  zip.file("people.csv", csv);
  const data = await zip.generateAsync({ type: "uint8array" });
  return readPeopleZip(Object.assign(data, { name: "export.zip" }) as unknown as File);
};

test("a people export keeps child status, medical notes, membership and home phone", async () => {
  const { people } = await read([
    "Person ID,First Name,Last Name,Child,Status,Membership,Medical Notes,Home Phone Number,Household ID",
    "1,Pat,Example,FALSE,active,Member,,555-0100,7",
    "2,Kim,Example,TRUE,active,,Peanut allergy,,7",
    "3,Lee,Example,,inactive,Member,,,8"
  ].join("\n"));
  assert.deepEqual(people.map(p => ImportHelper.toHouseholdRole(p.householdRole)), ["Other", "Child", "Other"]);
  assert.deepEqual(people.map(p => p.membershipStatus), ["Member", "active", "inactive"]);
  assert.equal(people[1].nametagNotes, "Peanut allergy");
  assert.equal(people[0].contactInfo.homePhone, "555-0100");
});

test("a plain CSV keeps columns that are blank for the first person", async () => {
  const csv = "Person ID,First Name,Last Name,Medical Notes,Work Email\n1,Pat,Example,,\n2,Kim,Example,Peanut allergy,kim@example.com\n";
  const data = await readPeopleZip(new File([csv], "people.csv"));
  assert.equal(data.people[1].nametagNotes, "Peanut allergy");
  assert.deepEqual(data.ignoredColumns, ["Work Email"]);
});

test("the older home phone column still loads", async () => {
  const { people } = await read("Person ID,First Name,Last Name,Home\n1,Pat,Example,555-0101\n");
  assert.equal(people[0].contactInfo.homePhone, "555-0101");
});

test("only columns with data that B1 cannot save are reported, and never counted as records", async () => {
  const data = await read([
    "Person ID,First Name,Given Name,Last Name,School,Work Email,Pager Phone Number,Giving User,Background Check Note",
    "1,Pat,Pat,Example,Central,pat@example.com,,false,",
    "2,Kim,Kim,Example,,,,false,On file"
  ].join("\n"));
  assert.deepEqual(data.ignoredColumns, ["Work Email", "Background Check Note"]);
  assert.equal("ignoredColumns" in countRows(data), false);
});

test("a spreadsheet can map household role, grade and name tag notes", () => {
  const { people } = readCustomCsv([{ First: "Kim", Last: "Example", Role: "Daughter", Grade: "3", Allergies: "Peanuts" }], [
    { sourceColumn: "First", targetField: "name.first" },
    { sourceColumn: "Last", targetField: "name.last" },
    { sourceColumn: "Role", targetField: "householdRole" },
    { sourceColumn: "Grade", targetField: "grade" },
    { sourceColumn: "Allergies", targetField: "nametagNotes" }
  ]);
  assert.equal(ImportHelper.toHouseholdRole(people[0].householdRole), "Child");
  assert.equal(people[0].grade, "3");
  assert.equal(people[0].nametagNotes, "Peanuts");
});
