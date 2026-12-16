import { donationRows } from "./DonationRows";
import { UploadHelper, PersonHelper, PersonInterface, DownloadHelper } from "..";
import { ArrayHelper } from "@churchapps/apphelper";
import {
  ImportHelper
  , ImportGroupServiceTimeInterface
  , ImportDataInterface
  , ImportHouseholdInterface
} from "../ImportHelper";
import { runStep, compressZip } from "./RunStep";

const generateBreezeZip = async (importData: ImportDataInterface, updateProgress: (name: string, status: string) => void) => {

  const runImport = (keyName: string, code: () => void) => runStep(keyName, updateProgress, code);

  const files: { name: string, contents: string | Uint8Array }[] = [];

  await exportCampuses(importData, runImport);

  const peopleFileName = `people-${new Date().toISOString().split("T")[0]}.xlsx`;
  const peopleData = await exportPeople(importData, runImport);
  const peopleXlxsBuffer = await DownloadHelper.createXlxs(peopleData);
  files.push({ name: peopleFileName, contents: peopleXlxsBuffer });

  await exportPhotos(importData.people, files, runImport);

  const groupsFileName = `events-${new Date().toISOString().split("T")[0]}.xlsx`;
  const eventData = await exportGroups(importData, runImport);
  const eventXlxsBuffer = await DownloadHelper.createXlxs(eventData);
  files.push({ name: groupsFileName, contents: eventXlxsBuffer });

  const donationsFileName = `giving-${new Date().toISOString().split("T")[0]}.xlsx`;
  const dontationData = await exportDonations(importData, runImport);
  const donationXlxsBuffer = await DownloadHelper.createXlxs(dontationData, "Total Contributions");
  files.push({ name: donationsFileName, contents: donationXlxsBuffer });

  await exportAttendance(importData, runImport);

  await exportForms(importData, runImport);

  await runStep("Compressing", updateProgress, () => compressZip(files, "BreezeExport.zip"));

};
const exportCampuses = async (_importData: ImportDataInterface, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const data: Record<string, unknown>[] = [];
  await runImport("Campuses/Services/Times", async () => {
  });
  return data;
};

const exportPeople = async (importData: ImportDataInterface, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const { people } = importData;
  const tmpHouseholds: ImportHouseholdInterface[] = [...importData.households];
  const data: Record<string, unknown>[] = [];
  await runImport("People", async () => {
    people.forEach((p) => {
      const household = tmpHouseholds.find(h => p.householdKey === h.importKey);
      const birthday = ImportHelper.toDateOnly(p.birthDate);
      const row = {
        "Breeze ID": p.importKey,
        "First Name": p.name.first,
        "Last Name": p.name.last,
        "Middle Name": p.name.middle,
        Nickname: p.name.nick,
        "Maiden Name": "",
        Gender: p.gender,
        Status: p.membershipStatus,
        "Marital Status": p.maritalStatus,
        Birthdate: p.birthDate,
        "Birthdate Month/Day": birthday ? birthday.slice(5).replace("-", "/") : "",
        Age: birthday ? PersonHelper.calculateAge(new Date(birthday + "T00:00:00")) : "",
        Family: household?.name ?? "",
        "Family Role": p.householdRole,
        School: p.school,
        "Graduation Year": p.graduationDate,
        Grade: p.grade,
        Employer: p.employer,
        Mobile: p.contactInfo.mobilePhone,
        Home: p.contactInfo.homePhone,
        Work: p.contactInfo.workPhone,
        Campus: "",
        Email: p.contactInfo.email,
        "Street Address": p.contactInfo.address1,
        City: p.contactInfo.city,
        State: p.contactInfo.state,
        Zip: p.contactInfo.zip,
        "Added Date": ""
      };
      data.push(row);
    });
  });
  return data;

};

const exportGroups = async (importData : ImportDataInterface, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const { groups, groupServiceTimes } = importData;
  const data: Record<string, unknown>[] = [];
  await runImport("Groups", async () => {
    groups.forEach((g) => {
      let serviceTimeIds: string[] = [];
      const gst: ImportGroupServiceTimeInterface[] = ArrayHelper.getAll(groupServiceTimes, "groupId", g.id);
      if (gst.length === 0) serviceTimeIds = [""];
      else gst.forEach((time) => time?.serviceTimeId ? serviceTimeIds.push(time?.serviceTimeId?.toString()) : null );
      serviceTimeIds.forEach((_serviceTimeId) => {
        const row = { "Event ID": g.importKey, "Instance ID": g.id, Name: g.name, "Start Date": g.startDate, "End Date": g.endDate };
        data.push(row);
      });
    });
  });
  await runImport("Group Service Times", async () => {
  });

  await runImport("Group Members", async () => {
  });

  return data;
};

const exportDonations = async (importData : ImportDataInterface, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const data: Record<string, unknown>[] = [];

  await runImport("Funds", async () => {
  });

  await runImport("Donation Batches", async () => {
  });

  await runImport("Donations", async () => {
    for (const { donation, batch, fund, fundAmount } of donationRows(importData)) {
      const row = {
        Date: donation.donationDate || batch?.batchDate || "",
        Batch: batch?.name || donation.batchKey || "",
        "Payment ID": "",
        "Person ID": donation.person?.id || donation.personKey || donation.personId,
        "First Name": donation.person?.name.first,
        "Last Name": donation.person?.name.last,
        Amount: fundAmount ?? donation.amount,
        "Fund(s)": fund?.name,
        "Method ID": donation.method,
        "Account Number": "",
        "Check Number": "",
        Card: donation.methodDetails,
        Note: donation.notes
      };
      data.push(row);
    }
  });

  await runImport("Donation Funds", async () => {
  });
  return data;
};

const exportAttendance = async (_importData : ImportDataInterface, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  await runImport("Attendance", async () => {
  });
};

const exportForms = async (_importData : ImportDataInterface, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  await runImport("Forms", async () => {
  });
  await runImport("Questions", async () => {
  });
  await runImport("Answers", async () => {
  });
  await runImport("Form Submissions", async () => {
  });
};

const exportPhotos = async (people: PersonInterface[], files: { name: string, contents: string | Uint8Array }[], runImport: (keyName: string, code: () => void) => Promise<void>) => {
  await runImport("Photos", async () => {
    const result: Promise<void>[] = [];
    people.forEach((p) => {
      if (p.photoUpdated !== undefined && p.id && p.photo) result.push(UploadHelper.downloadImageBytes(files, p.id + ".png", p.photo));
    });
    await Promise.all(result);
  });
};

export default generateBreezeZip;
