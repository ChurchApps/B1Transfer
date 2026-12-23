import { amountAt } from "../Giving";
import { UploadHelper, SheetRow } from "../UploadHelper";
import {
  ImportHelper, ImportPersonInterface, ImportHouseholdInterface
  , ImportCampusInterface, ImportServiceInterface, ImportServiceTimeInterface
  , ImportGroupInterface, ImportGroupMemberInterface, ImportGroupServiceTimeInterface
  , ImportVisitInterface, ImportSessionInterface, ImportVisitSessionInterface
  , ImportDonationBatchInterface, ImportFundInterface, ImportDonationInterface
  , ImportFundDonationInterface, ImportDataInterface, ImportFormsInterface
  , ImportQuestionsInterface, ImportFormSubmissions, ImportAnswerInterface
} from "../ImportHelper";
import { ContactInfoInterface, NameInterface } from "..";
import { Locale } from "../Locale";

const readBreezeZip = async (file: File): Promise<ImportDataInterface> => {
  const people: ImportPersonInterface[] = [];
  const households: ImportHouseholdInterface[] = [];
  const campuses: ImportCampusInterface[] = [];
  const services: ImportServiceInterface[] = [];
  const serviceTimes: ImportServiceTimeInterface[] = [];
  const groupServiceTimes: ImportGroupServiceTimeInterface[] = [];
  const groups: ImportGroupInterface[] = [];
  const groupMembers: ImportGroupMemberInterface[] = [];
  const sessions: ImportSessionInterface[] = [];
  const visits: ImportVisitInterface[] = [];
  const visitSessions: ImportVisitSessionInterface[] = [];
  const batches: ImportDonationBatchInterface[] = [];
  const funds: ImportFundInterface[] = [];
  const donations: ImportDonationInterface[] = [];
  const fundDonations: ImportFundDonationInterface[] = [];
  const forms: ImportFormsInterface[] = [];
  const questions: ImportQuestionsInterface[] = [];
  const formSubmissions: ImportFormSubmissions[] = [];
  const answers: ImportAnswerInterface[] = [];

  const zip = await UploadHelper.readZip(file);
  const workbook = (kind: string) => Object.values(zip.files).find(entry => {
    const name = entry.name.split("/").pop().toLowerCase();
    return !entry.dir && !name.startsWith(".") && name.includes(kind) && /\.xlsx?$/.test(name);
  });
  const peopleFile = workbook("people");
  const tagsFile = workbook("tags");
  const givingFile = workbook("giving");
  if (!peopleFile) throw new Error(Locale.label("errors.breezePeople", "The Breeze ZIP is missing its people spreadsheet."));
  loadPeople(await UploadHelper.readXlsx(await peopleFile.async("arraybuffer")), people, households);
  if (tagsFile) loadGroups(await UploadHelper.readXlsx(await tagsFile.async("arraybuffer")), groups, groupMembers);
  if (givingFile) {
    const sheets = await UploadHelper.readXlsx(await givingFile.async("arraybuffer"));
    if (!sheets["Total Contributions"] && sheets["Sheet One"]) sheets["Total Contributions"] = sheets["Sheet One"];
    if (!sheets["Total Contributions"]) throw new Error(Locale.label("errors.breezeGiving", "The Breeze giving spreadsheet is missing Total Contributions."));
    loadDonations(sheets, people, batches, funds, donations, fundDonations);
  }

  return {
    people,
    households,
    campuses,
    services,
    serviceTimes,
    groupServiceTimes,
    groups,
    groupMembers,
    visits,
    sessions,
    visitSessions,
    batches,
    donations,
    funds,
    fundDonations,
    forms,
    questions,
    formSubmissions,
    answers
  } as ImportDataInterface;
};

const loadGroups = (data: Record<string, SheetRow[]>, groups: ImportGroupInterface[], groupMembers: ImportGroupMemberInterface[]) => {
  const xlsGroups = Object.keys(data);
  xlsGroups.forEach((groupName, i) => {
    getOrCreateGroup(groups, { importKey: i.toString(), serviceTimeKey: null, startDate: null, endDate: null, name: groupName } as ImportGroupInterface);
    const members = data[groupName];
    members.forEach((member: SheetRow) => {
      const groupMember = { groupKey: i.toString(), personKey: String(member["Person ID"] ?? ""), groupId: i.toString(), personId: member["Person ID"] } as ImportGroupMemberInterface;
      groupMembers.push(groupMember);
    });
  });
};

const getOrCreateGroup = (groups: ImportGroupInterface[], data: ImportGroupInterface) => {
  let result = groups.find(g => g.importKey === data.importKey);
  if (!result) {
    result = data as ImportGroupInterface;
    result.trackAttendance = false;
    result.parentPickup = false;
    if (result.importKey === "" || result.importKey === undefined || result.importKey === null) result.importKey = data.importKey;
    result.id = data.importKey;
    groups.push(result);
  }
  return result;
};

// The columns of Breeze's "Total Contributions" sheet that the import reads.
interface BreezeGivingRow { Amount?: string, Batch?: string, Date?: string, "Fund(s)"?: string, "Person ID"?: string, "Method ID"?: string, Note?: string }

const loadDonations = (data: Record<string, SheetRow[]>, people: ImportPersonInterface[], batches: ImportDonationBatchInterface[], funds: ImportFundInterface[], donations: ImportDonationInterface[], fundDonations: ImportFundDonationInterface[]) => {
  for (let i = 0; i < data["Total Contributions"].length; i++) {
    const d = data["Total Contributions"][i] as BreezeGivingRow;
    if (d.Amount === undefined) throw new Error(Locale.label("errors.missingAmount", "Missing giving amount at data row {row}", { row: i + 1 }));
    const batch = ImportHelper.getOrCreateBatch(batches, d.Batch, new Date(d.Date));
    const fund = ImportHelper.getOrCreateFund(funds, d["Fund(s)"]);
    const donation = { importKey: (donations.length + 1).toString(), batchKey: batch.importKey, personKey: String(d["Person ID"] ?? ""), personId: d["Person ID"], donationDate: new Date(d.Date).toISOString(), amount: amountAt(d.Amount, i), method: d["Method ID"], notes: d.Note ?? "", fund: fund, fundKey: fund.importKey } as ImportDonationInterface;
    donation.person = people.find(p => p.importKey === donation.personKey);
    const fundDonation = { donationKey: donation.importKey, fundKey: fund.importKey, amount: amountAt(d.Amount, i) } as ImportFundDonationInterface;
    donations.push(donation);
    fundDonations.push(fundDonation);
  }
};

const assignHousehold = (households: ImportHouseholdInterface[], person: ImportPersonInterface) => {
  const key = person.householdId ? "family-" + person.householdId : "single-" + person.importKey;
  if (!households.some(h => h.importKey === key)) households.push({ name: person.name.last || "Unknown", importKey: key });
  person.householdKey = key;
  delete person.householdId;
};

const loadPeople = (data: Record<string, SheetRow[]>, people: ImportPersonInterface[], households: ImportHouseholdInterface[]) => {
  const xlssheets = Object.keys(data);
  for (const rows of Object.values(data)) {
    for (const row of rows) {
      for (const key of Object.keys(row)) row[key] = String(row[key] ?? "");
    }
  }
  xlssheets.forEach(sheet => {
    for (let i = 0; i < data[sheet].length; i++) {
      if (data[sheet][i]["Last Name"] !== undefined || data[sheet][i]["First Name"] !== undefined) {
        const p = {
          importKey: String(data[sheet][i]["Breeze ID"] ?? ""),
          name: { first: data[sheet][i]["First Name"] ?? "", middle: data[sheet][i]["Middle Name"] ?? "", last: data[sheet][i]["Last Name"] ?? "", nick: data[sheet][i]["Nickname"] ?? "", display: `${data[sheet][i]["First Name"] ?? ""} ${data[sheet][i]["Last Name"] ?? ""}` } as NameInterface,
          contactInfo: { address1: data[sheet][i]["Street Address"] ?? "", address2: "", city: data[sheet][i]["City"] ?? "", state: data[sheet][i]["State"] ?? "", zip: data[sheet][i]["Zip"] ?? "", homePhone: data[sheet][i]["Home"] ?? "", mobilePhone: data[sheet][i]["Mobile"] ?? "", workPhone: data[sheet][i]["Work"] ?? "", email: data[sheet][i]["Email"] ?? "" } as ContactInfoInterface,
          membershipStatus: data[sheet][i]["Status"] ?? "",
          gender: data[sheet][i]["Gender"] ?? "",
          birthDate: data[sheet][i]["Birthdate"] ?? "",
          maritalStatus: data[sheet][i]["Marital Status"] ?? "",
          householdId: data[sheet][i]["Family ID"] ?? "",
          householdRole: data[sheet][i]["Family Role"] ?? "",
          userId: String(data[sheet][i]["Breeze ID"] ?? "")
        } as ImportPersonInterface;

        assignHousehold(households, p);
        people.push(p);
      }
    }
  });
};

export default readBreezeZip;
