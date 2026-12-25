import { donationRows } from "./DonationRows";
import { UploadHelper } from "..";
import {
  ImportDataInterface
  , ImportHouseholdInterface
} from "../ImportHelper";
import Papa from "papaparse";
import { addPhotos } from "../ZipPhotos";
import { runStep } from "./RunStep";

const generateCCBZip = async (importData: ImportDataInterface, updateProgress: (name: string, status: string) => void) => {

  const runImport = (keyName: string, code: () => void) => runStep(keyName, updateProgress, code);

  const files: { name: string, contents: string | Uint8Array }[] = [];

  const peopleCsv = await exportPeople(importData, runImport);
  files.push({ name: "people.csv", contents: peopleCsv });
  await addPhotos(importData.people, files, updateProgress);

  if (importData.donations.length > 0) {
    const givingCsv = await exportDonations(importData, runImport);
    files.push({ name: "giving.csv", contents: givingCsv });
  }

  await runImport("Compressing", async () => {
    await UploadHelper.zipFiles(files, "CCBExport.zip");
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
        "Individual ID": p.importKey ?? "",
        "Family ID": household?.importKey ?? "",
        "First Name": p.name?.first ?? "",
        "Last Name": p.name?.last ?? "",
        "Middle Name": p.name?.middle ?? "",
        "Nickname": p.name?.nick ?? "",
        "Prefix": p.name?.prefix ?? "",
        "Suffix": p.name?.suffix ?? "",
        "Email": p.contactInfo?.email ?? "",
        "Home Phone": p.contactInfo?.homePhone ?? "",
        "Mobile Phone": p.contactInfo?.mobilePhone ?? "",
        "Work Phone": p.contactInfo?.workPhone ?? "",
        "Mailing Street": p.contactInfo?.address1 ?? "",
        "Mailing Street 2": p.contactInfo?.address2 ?? "",
        "Mailing City": p.contactInfo?.city ?? "",
        "Mailing State": p.contactInfo?.state ?? "",
        "Mailing Zip": p.contactInfo?.zip ?? "",
        "Birthday": p.birthDate ? p.birthDate.toString() : "",
        "Gender": p.gender ?? "",
        "Marital Status": p.maritalStatus ?? "",
        "Family Position": p.householdRole ?? "",
        "Membership Type": p.membershipStatus ?? ""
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
        "Individual ID": donation.personKey ?? donation.person?.id ?? "",
        "Transaction ID": donation.importKey || donation.id || "",
        "Batch Name": batch?.name ?? "",
        "Transaction Date": String(donation.donationDate || batch?.batchDate || ""),
        "Amount": (fundAmount ?? donation.amount)?.toString() ?? "",
        "Fund": fund?.name ?? "",
        "Payment Type": donation.method ?? "",
        "Check Number": donation.methodDetails ?? "",
        "Memo": donation.notes ?? ""
      };
      data.push(row);
    }
  });

  return Papa.unparse(data);
};

export default generateCCBZip;
