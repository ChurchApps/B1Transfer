import { donationRows } from "./DonationRows";
import { UploadHelper } from "..";
import {
  ImportDataInterface
  , ImportHouseholdInterface
} from "../ImportHelper";
import Papa from "papaparse";
import { addPhotos } from "../ZipPhotos";
import { runStep } from "./RunStep";

const generateTithelyZip = async (importData: ImportDataInterface, updateProgress: (name: string, status: string) => void) => {

  const runImport = (keyName: string, code: () => void) => runStep(keyName, updateProgress, code);

  const files: { name: string, contents: string | Uint8Array }[] = [];

  const peopleCsv = await exportPeople(importData, runImport);
  files.push({ name: "people.csv", contents: peopleCsv });
  await addPhotos(importData.people, files, updateProgress);

  if (importData.donations.length > 0) {
    const givingCsv = await exportDonations(importData, runImport);
    files.push({ name: "giving.csv", contents: givingCsv });
  }

  if (importData.groups.length > 0) {
    const groupsCsv = await exportGroups(importData, runImport);
    files.push({ name: "groups.csv", contents: groupsCsv });
  }

  await runImport("Compressing", async () => {
    await UploadHelper.zipFiles(files, "TithelyExport.zip");
  });
};

const exportPeople = async (importData: ImportDataInterface, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const { people } = importData;
  const tmpHouseholds: ImportHouseholdInterface[] = [...importData.households];
  const data: Record<string, unknown>[] = [];
  await runImport("People", async () => {
    people.forEach((p) => {
      const household = tmpHouseholds.find(h => p.householdKey === h.importKey);
      const row: Record<string, string> = {
        individual_id: p.importKey ?? "",
        first_name: p.name?.first ?? "",
        last_name: p.name?.last ?? "",
        middle_name: p.name?.middle ?? "",
        nickname: p.name?.nick ?? "",
        prefix: p.name?.prefix ?? "",
        suffix: p.name?.suffix ?? "",
        email_address: p.contactInfo?.email ?? "",
        mobile_phone: p.contactInfo?.mobilePhone ?? "",
        home_phone: p.contactInfo?.homePhone ?? "",
        work_phone: p.contactInfo?.workPhone ?? "",
        address_line_1: p.contactInfo?.address1 ?? "",
        address_line_2: p.contactInfo?.address2 ?? "",
        city: p.contactInfo?.city ?? "",
        state: p.contactInfo?.state ?? "",
        zip: p.contactInfo?.zip ?? "",
        birthday: p.birthDate ? p.birthDate.toString() : "",
        gender: p.gender ?? "",
        marital_status: p.maritalStatus ?? "",
        membership_status: p.membershipStatus ?? "",
        family_id: household?.importKey ?? "",
        family_role: p.householdRole ?? ""
      };
      data.push(row);
    });
  });
  return Papa.unparse(data);
};

const exportDonations = async (importData: ImportDataInterface, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const data: Record<string, unknown>[] = [];

  await runImport("Donations", async () => {
    for (const { donation, batch, fund, fundAmount } of donationRows(importData)) {
      const row: Record<string, string> = {
        transaction_id: donation.importKey || donation.id || "",
        date: String(donation.donationDate || batch?.batchDate || ""),
        amount: (fundAmount ?? donation.amount)?.toString() ?? "",
        fund_name: fund?.name ?? "",
        payment_method: donation.method ?? "",
        check_number: donation.methodDetails ?? "",
        notes: donation.notes ?? "",
        batch_name: batch?.name ?? "",
        individual_id: donation.personKey ?? donation.person?.id ?? ""
      };
      data.push(row);
    }
  });

  return Papa.unparse(data);
};

const exportGroups = async (importData: ImportDataInterface, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const { groups, groupMembers } = importData;
  const data: Record<string, unknown>[] = [];

  await runImport("Groups", async () => {
    const members = new Map<string, string[]>();
    for (const member of groupMembers) {
      const key = member.groupKey || member.groupId;
      if (!members.has(key)) members.set(key, []);
      members.get(key).push(member.personKey || member.personId);
    }
    // A group without members still gets a row, so it is not lost.
    for (const group of groups) for (const id of members.get(group.importKey || group.id) || [""]) data.push({ group_name: group.name, individual_id: id });
  });

  return Papa.unparse(data);
};

export default generateTithelyZip;
