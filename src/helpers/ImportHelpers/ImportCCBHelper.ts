import { amountAt } from "../Giving";
import {
  ImportHelper, ImportPersonInterface, ImportHouseholdInterface
  , ImportCampusInterface, ImportServiceInterface, ImportServiceTimeInterface
  , ImportGroupInterface, ImportGroupMemberInterface, ImportGroupServiceTimeInterface
  , ImportVisitInterface, ImportSessionInterface, ImportVisitSessionInterface
  , ImportDonationBatchInterface, ImportFundInterface, ImportDonationInterface
  , ImportFundDonationInterface, ImportDataInterface, ImportFormsInterface
  , ImportQuestionsInterface, ImportFormSubmissions, ImportAnswerInterface
} from "../ImportHelper";
import Papa from "papaparse";
import { UploadHelper, type CsvRow } from "../UploadHelper";
import { ContactInfoInterface, NameInterface } from "..";
import { Locale } from "../Locale";

// The CCB family id rides on the person only until households are assigned.
type CcbPersonInterface = ImportPersonInterface & { ccbFamilyId?: string };

const getCol = (row: CsvRow, ...candidates: string[]) => {
  for (const c of candidates) {
    if (row[c] !== undefined && row[c] !== null) return row[c];
  }
  return "";
};

const readCCBCsv = async (file: File): Promise<ImportDataInterface> => {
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

  const archive = /\.zip$/i.test(file.name) ? await UploadHelper.readZip(file) : undefined;
  const entries = archive ? ["people.csv", "giving.csv"].filter(name => archive.file(name)) : [file.name];
  for (const name of entries) {
    const text = archive ? await archive.file(name).async("string") : await file.text();
    const parsed = Papa.parse<CsvRow>(text, { header: true, skipEmptyLines: "greedy" });
    if (!parsed.data.length) continue;
    if (parsed.errors.length) throw new Error(Locale.label("errors.malformedFile", "{file} has malformed columns.", { file: name }));
    const columns = Object.keys(parsed.data[0]).map(c => c.toLowerCase());
    if (columns.some(c => ["amount", "total", "transaction date", "coa category"].includes(c))) {
      loadDonations(parsed.data, people, batches, funds, donations, fundDonations);
    } else if (columns.some(c => /^(first|last)[ _]?name$/.test(c))) loadPeople(parsed.data, people, households);
    else throw new Error(Locale.label("errors.ccbExport", "Expected a CCB people or giving export."));
  }

  if (!people.length && !donations.length && !groups.length) throw new Error(Locale.label("errors.noRecords", "No recognized records found."));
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

const assignHousehold = (households: ImportHouseholdInterface[], person: ImportPersonInterface) => {
  const familyId = (person as CcbPersonInterface).ccbFamilyId;
  const householdName: string = person.name.last || "";

  if (familyId) {
    const existing = households.find(h => h.importKey === familyId);
    if (existing) {
      person.householdKey = existing.importKey;
      return;
    }
    households.push({ name: householdName, importKey: familyId } as ImportHouseholdInterface);
    person.householdKey = familyId;
    return;
  }

  households.push({ name: householdName, importKey: "single-" + person.importKey } as ImportHouseholdInterface);
  person.householdKey = households[households.length - 1].importKey;
};

const loadPeople = (data: CsvRow[], people: ImportPersonInterface[], households: ImportHouseholdInterface[]) => {
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const firstName = getCol(row, "First Name", "first_name", "FirstName");
    const lastName = getCol(row, "Last Name", "last_name", "LastName");
    if (!lastName && !firstName) throw new Error(Locale.label("errors.missingPeopleName", "Missing name at people row {row}", { row: i + 1 }));

    const p = {
      importKey: getCol(row, "Individual ID", "individual_id", "ID", "Person ID") || (i + 1).toString(),
      name: {
        first: firstName,
        last: lastName,
        middle: getCol(row, "Middle Name", "middle_name"),
        nick: getCol(row, "Nickname", "Nick Name", "nickname"),
        display: `${firstName} ${lastName}`.trim(),
        title: getCol(row, "Prefix", "Salutation", "prefix"),
        suffix: getCol(row, "Suffix", "suffix")
      } as NameInterface,
      contactInfo: {
        email: getCol(row, "Email", "Primary Email", "email", "E-Mail"),
        homePhone: getCol(row, "Home Phone", "home_phone"),
        mobilePhone: getCol(row, "Mobile Phone", "Cell Phone", "mobile_phone", "cell_phone"),
        workPhone: getCol(row, "Work Phone", "work_phone"),
        address1: getCol(row, "Mailing Street", "Street Address", "Address", "mailing_street"),
        address2: getCol(row, "Mailing Street 2", "Address Line 2", "address2"),
        city: getCol(row, "Mailing City", "City", "city"),
        state: getCol(row, "Mailing State", "State", "state"),
        zip: getCol(row, "Mailing Zip", "Zip", "zip", "Postal Code")
      } as ContactInfoInterface,
      birthDate: getCol(row, "Birthday", "Date of Birth", "Birthdate", "birth_date"),
      gender: getCol(row, "Gender", "gender"),
      maritalStatus: getCol(row, "Marital Status", "marital_status"),
      membershipStatus: getCol(row, "Membership Type", "Member Status", "membership_type", "Status"),
      householdRole: getCol(row, "Family Position", "Family Role", "family_position"),
      householdId: getCol(row, "Family ID", "family_id", "Household ID")
    } as ImportPersonInterface;

    (p as CcbPersonInterface).ccbFamilyId = getCol(row, "Family ID", "family_id", "Household ID");
    assignHousehold(households, p);
    delete (p as CcbPersonInterface).ccbFamilyId;
    people.push(p);
  }
};

const loadDonations = (data: CsvRow[], people: ImportPersonInterface[], batches: ImportDonationBatchInterface[], funds: ImportFundInterface[], donations: ImportDonationInterface[], fundDonations: ImportFundDonationInterface[]) => {
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const amountStr = getCol(row, "Amount", "amount", "Total");
    const amount = amountAt(amountStr, i);

    const dateStr = getCol(row, "Transaction Date", "Date", "date", "Received Date");
    const donationDate = new Date(dateStr || "");
    if (!Number.isFinite(donationDate.getTime())) throw new Error(Locale.label("errors.givingDate", "Invalid giving date at data row {row}", { row: i + 1 }));
    const batchName = getCol(row, "Batch", "batch", "Batch Name") || "CCB Import";
    const fundName = getCol(row, "Fund", "COA Category", "fund", "Fund Name", "Category") || "General";
    const method = getCol(row, "Payment Type", "Method", "method", "Type");
    const checkNumber = getCol(row, "Check Number", "check_number");
    const notes = getCol(row, "Memo", "Note", "Notes", "memo", "notes");
    const personKey = getCol(row, "Individual ID", "Person ID", "individual_id", "Giver ID");

    const batch = ImportHelper.getOrCreateBatch(batches, batchName, donationDate);
    const fund = ImportHelper.getOrCreateFund(funds, fundName);

    const donation = {
      importKey: (donations.length + 1).toString(),
      batchKey: batch.importKey,
      personKey: personKey,
      personId: personKey,
      donationDate: donationDate.toISOString(),
      amount: amount,
      method: method,
      methodDetails: checkNumber,
      notes: notes,
      fund: fund,
      fundKey: fund.importKey
    } as ImportDonationInterface;
    donation.person = people.find(p => p.importKey === donation.personKey);

    const fundDonation = { donationKey: donation.importKey, fundKey: fund.importKey, amount: amount } as ImportFundDonationInterface;
    donations.push(donation);
    fundDonations.push(fundDonation);
  }
};

export default readCCBCsv;
