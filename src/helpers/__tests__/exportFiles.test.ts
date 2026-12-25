import { test } from "node:test";
import assert from "node:assert/strict";
import readPlatform from "../ImportHelpers/ImportPlatformHelper";
import generateCCBZip from "../ExportHelpers/ExportCCBHelper";
import generatePeopleZip from "../ExportHelpers/ExportPlanningCenterZipHelper";
import generateTithelyZip from "../ExportHelpers/ExportTithelyHelper";
import type { ImportDataInterface } from "../ImportHelper";
import { UploadHelper } from "../UploadHelper";
import { DataSourceType } from "../../types";

const church = {
  people: [{ importKey: "1", householdKey: "7", name: { first: "Kim", last: "Example" }, contactInfo: { address1: "1 Main St", address2: "Apt 4", city: "Tulsa" }, nametagNotes: "Peanuts" }],
  households: [{ importKey: "7", name: "Example" }],
  groups: [{ importKey: "a", name: "Choir" }, { importKey: "b", name: "New Group" }],
  groupMembers: [{ groupKey: "a", personKey: "1" }],
  batches: [{ importKey: "x", name: "Sunday", batchDate: "2026-03-08" }],
  funds: [{ importKey: "f", name: "General" }],
  donations: [{ importKey: "g", batchKey: "x", personKey: "1", fundKey: "f", donationDate: "2026-03-08", amount: 25, method: "Check", methodDetails: "1042" }],
  fundDonations: [{ donationKey: "g", fundKey: "f", amount: 25 }]
} as unknown as ImportDataInterface;

const roundTrip = async (generate: typeof generateCCBZip, source: DataSourceType) => {
  const { saveBlob } = UploadHelper;
  let saved: Blob;
  UploadHelper.saveBlob = blob => { saved = blob; };
  try { await generate(structuredClone(church), () => {}); } finally { UploadHelper.saveBlob = saveBlob; }
  return readPlatform(new File([saved], "export.zip"), source);
};

test("name tag notes, which can hold an allergy, go into the people file", async () => {
  assert.equal((await roundTrip(generatePeopleZip, DataSourceType.PLANNING_CENTER_ZIP)).people[0].nametagNotes, "Peanuts");
});

test("check numbers and groups without members survive", async () => {
  const { donations, groups, groupMembers } = await roundTrip(generateTithelyZip, DataSourceType.TITHELY_CSV);
  assert.equal(donations[0].methodDetails, "1042");
  assert.deepEqual([groups.map(g => g.name), groupMembers.length], [["Choir", "New Group"], 1]);
});

test("the second address line survives", async () => {
  assert.equal((await roundTrip(generateCCBZip, DataSourceType.CCB_CSV)).people[0].contactInfo.address2, "Apt 4");
});
