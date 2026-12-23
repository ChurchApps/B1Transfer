import { UploadHelper } from "../UploadHelper";
import {
  ImportPersonInterface, ImportHouseholdInterface
  , ImportCampusInterface, ImportServiceInterface, ImportServiceTimeInterface
  , ImportGroupInterface, ImportGroupMemberInterface, ImportGroupServiceTimeInterface
  , ImportVisitInterface, ImportSessionInterface, ImportVisitSessionInterface
  , ImportDonationBatchInterface, ImportFundInterface, ImportDonationInterface
  , ImportFundDonationInterface, ImportDataInterface, ImportFormsInterface
  , ImportQuestionsInterface, ImportFormSubmissions, ImportAnswerInterface
} from "../ImportHelper";
import { ContactInfoInterface, NameInterface } from "..";
import { Locale } from "../Locale";

const readPlanningCenterZip = async (file: File): Promise<ImportDataInterface> => {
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

  const fileExt = file.name.split(".").pop();
  const isZip = fileExt?.toLowerCase() === "zip";
  const zip = isZip ? await UploadHelper.readZip(file) : null;
  const fileNames = isZip ? Object.keys(zip.files) : [];
  const peopleFile = isZip ? fileNames.find(name => /export[^/]*\.csv$/i.test(name)) || fileNames.find(name => name === "people.csv") : file.name;
  if (!peopleFile) throw new Error(Locale.label("errors.missingCsv", "Missing {format} export CSV.", { format: "Planning Center" }));
  const csvString = isZip ? await zip.file(peopleFile).async("string") : await file.text();
  const rows = UploadHelper.readCsvString(csvString) as Record<string, unknown>[];
  loadPeople(rows, people, households);
  return {
    ignoredColumns: ignoredColumns(rows),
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

// Every column that ends up on a B1 profile or household.
const SAVED_COLUMNS = new Set([
  "Person ID",
  "Name Prefix",
  "First Name",
  "Middle Name",
  "Last Name",
  "Name Suffix",
  "Nickname",
  "Birthdate",
  "Anniversary",
  "Gender",
  "Grade",
  "School",
  "Child",
  "Marital Status",
  "Status",
  "Membership",
  "Medical Notes",
  "Home Address Street Line 1",
  "Home Address Street Line 2",
  "Home Address City",
  "Home Address State",
  "Home Address Zip Code",
  "Home",
  "Home Phone Number",
  "Mobile Phone Number",
  "Work Phone Number",
  "Home Email",
  "Household ID",
  "Household Name"
]);

const text = (value: unknown) => String(value ?? "").trim();
const isYes = (value: unknown) => ["true", "yes", "y", "1", "child"].includes(text(value).toLowerCase());

// Columns that hold data B1 will not save. A flag that is off everywhere has nothing to lose.
const ignoredColumns = (rows: Record<string, unknown>[]) => {
  const ignored = new Set<string>();
  for (const row of rows) {
    for (const [column, value] of Object.entries(row)) {
      // A given name that repeats the first name is already saved.
      if (SAVED_COLUMNS.has(column) || (column === "Given Name" && text(value) === text(row["First Name"]))) continue;
      if (column && !["", "false", "no"].includes(text(value).toLowerCase())) ignored.add(column);
    }
  }
  return [...ignored];
};

// "Status" only says whether a profile is active; "Membership" holds Member, Visitor and so on.
const membershipStatus = (row: Record<string, unknown>) => {
  const status = text(row["Status"]);
  return status.toLowerCase() === "inactive" ? status : text(row["Membership"]) || status;
};

// Cells are left unchecked: Planning Center flags such as "Child" come through as text.
const loadPeople = (data: Record<string, unknown>[], people: ImportPersonInterface[], households: ImportHouseholdInterface[]) => {
  const householdKeys = new Map<string, string>();
  for (let i = 0; i < data.length; i++) {
    if (data[i]["Last Name"] !== undefined || data[i]["First Name"] !== undefined) {
      const p = {
        importKey: data[i]["Person ID"] ?? "",
        name: { title: data[i]["Name Prefix"] ?? "", first: data[i]["First Name"] ?? "", middle: data[i]["Middle Name"] ?? "", last: data[i]["Last Name"] ?? "", suffix: data[i]["Name Suffix"] ?? "", nick: data[i]["Nickname"] ?? "", display: `${data[i]["First Name"] ?? ""} ${data[i]["Last Name"] ?? ""}` } as NameInterface,
        birthDate: data[i]["Birthdate"] ?? null,
        anniversary: data[i]["Anniversary"] ?? null,
        gender: data[i]["Gender"] ?? "",
        grade: data[i]["Grade"] ?? "",
        school: data[i]["School"] ?? "",
        child: data[i]["Child"] ?? null,
        householdRole: isYes(data[i]["Child"]) ? "Child" : undefined,
        nametagNotes: text(data[i]["Medical Notes"]),
        maritalStatus: data[i]["Marital Status"] ?? "",
        membershipStatus: membershipStatus(data[i]),
        inactiveReason: data[i]["Inactive Reason"] ?? "",
        inactiveDate: data[i]["Inactive Date"] ?? null,
        servicesUser: data[i]["Services User"] ?? null,
        calendarUser: data[i]["Calendar User"] ?? null,
        checkInsUser: data[i]["Check-Ins User"] ?? null,
        registrationsUser: data[i]["Registrations User"] ?? null,
        givingUser: data[i]["Giving User"] ?? null,
        groupsUser: data[i]["Groups User"] ?? null,
        contactInfo: { address1: data[i]["Home Address Street Line 1"] ?? "", address2: data[i]["Home Address Street Line 2"] ?? "", city: data[i]["Home Address City"] ?? "", state: data[i]["Home Address State"] ?? "", zip: data[i]["Home Address Zip Code"] ?? "", homePhone: data[i]["Home Phone Number"] || data[i]["Home"] || "", mobilePhone: data[i]["Mobile Phone Number"] ?? "", workPhone: data[i]["Work Phone Number"] ?? "", email: data[i]["Home Email"] ?? "", pager: data[i]["Pager Phone Number"] ?? "", fax: data[i]["Fax Phone Number"] ?? "", skype: data[i]["Skype Phone Number"] ?? "", workEmail: data[i]["Work Email"] ?? "" } as ContactInfoInterface,
        householdId: data[i]["Household ID"] ?? null,
        householdName: data[i]["Household Name"] ?? data[i]["Last Name"]
      } as ImportPersonInterface;

      // Distinct families can share a name, and an export may be sorted by person.
      const externalId = String(p.householdId || "").trim();
      let key = externalId && householdKeys.get(externalId);
      if (!key) {
        key = String(households.length + 1);
        if (externalId) householdKeys.set(externalId, key);
        households.push({ name: String(data[i]["Household Name"] || data[i]["Last Name"]), importKey: key } as ImportHouseholdInterface);
      }
      p.householdKey = key;
      delete p.householdId;
      people.push(p);
    }
  }
};

export default readPlanningCenterZip;
