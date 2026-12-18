import { ApiHelper } from "@churchapps/apphelper";
import type { ApiListType, HouseholdInterface } from "@churchapps/helpers";
import { PersonHelper } from "../PersonHelper";

import {
  ImportPersonInterface, ImportHouseholdInterface
  , ImportCampusInterface, ImportServiceInterface, ImportServiceTimeInterface
  , ImportGroupInterface, ImportGroupMemberInterface, ImportGroupServiceTimeInterface
  , ImportVisitInterface, ImportSessionInterface, ImportVisitSessionInterface
  , ImportDonationBatchInterface, ImportFundInterface, ImportDonationInterface
  , ImportFundDonationInterface, ImportDataInterface, ImportFormsInterface
  , ImportQuestionsInterface, ImportFormSubmissions, ImportAnswerInterface
  , ImportPersonFieldInterface, ImportPersonFieldValueInterface
  , ImportHouseholdPickupInterface, ImportListInterface
} from "../ImportHelper";

// Rows the Api returns for custom person field values, household pickup contacts and saved lists.
interface PersonFieldValueRow { personId?: string, value?: string }
interface HouseholdPickupRow { id?: string, personId?: string, name?: string, photoUrl?: string, relationship?: string, status?: string, notes?: string }
type ListRow = Omit<ImportListInterface, "importKey">;

// Each request made here is a collection read. An empty collection is valid,
// but a missing or malformed result would silently omit data from the backup.
const getRows = async <T>(path: string, api: ApiListType): Promise<T[]> => {
  const rows = await ApiHelper.get(path, api);
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
    throw new Error(`Invalid response from ${api} ${path}. Expected a list of records.`);
  }
  return rows;
};

// The source and destination previews may overlap. Keep all rows local to one read.
const getB1Data = async (): Promise<ImportDataInterface> => {
  let people: ImportPersonInterface[] = [];
  const households: ImportHouseholdInterface[] = [];
  let campuses: ImportCampusInterface[] = [];
  let services: ImportServiceInterface[] = [];
  let serviceTimes: ImportServiceTimeInterface[] = [];
  let groupServiceTimes: ImportGroupServiceTimeInterface[] = [];
  let groups: ImportGroupInterface[] = [];
  let groupMembers: ImportGroupMemberInterface[] = [];
  let sessions: ImportSessionInterface[] = [];
  let visits: ImportVisitInterface[] = [];
  let visitSessions: ImportVisitSessionInterface[] = [];
  let batches: ImportDonationBatchInterface[] = [];
  let funds: ImportFundInterface[] = [];
  let donations: ImportDonationInterface[] = [];
  let fundDonations: ImportFundDonationInterface[] = [];
  let forms: ImportFormsInterface[] = [];
  let questions: ImportQuestionsInterface[] = [];
  let formSubmissions: ImportFormSubmissions[] = [];
  let answers: ImportAnswerInterface[] = [];
  let personFields: ImportPersonFieldInterface[] = [];
  let personFieldValues: ImportPersonFieldValueInterface[] = [];
  let householdPickupPeople: ImportHouseholdPickupInterface[] = [];
  let lists: ImportListInterface[] = [];

  const getCampusServiceTimes = async () => {
    const promises = [];
    promises.push(getRows<ImportCampusInterface>("/campuses", "MembershipApi").then(data => campuses = data));
    promises.push(getRows<ImportServiceInterface>("/services", "AttendanceApi").then(data => services = data));
    promises.push(getRows<ImportServiceTimeInterface>("/servicetimes", "AttendanceApi").then(data => serviceTimes = data));
    await Promise.all(promises);
    campuses.forEach(c => { c.importKey = c.id; });
    services.forEach(s => { s.importKey = s.id; s.campusKey = s.campusId; });
    serviceTimes.forEach(st => { st.importKey = st.id; st.serviceKey = st.serviceId; });
  };

  const getPeople = async () => {
    const [personRows, householdRows] = await Promise.all([
      getRows<ImportPersonInterface>("/people", "MembershipApi"),
      getRows<HouseholdInterface>("/households", "MembershipApi")
    ]);
    people = personRows;
    const householdNames = new Map<string, string>(householdRows.map(h => [h.id, h.name]));
    const seen = new Set<string>();
    people.forEach((p) => {
      p.previousImportKey = p.importKey;
      p.importKey = p.id;
      p.photo = PersonHelper.getPhotoUrl(p);
      p.householdKey = p.householdId;
      p.campusKey = p.campusId;
      if (p.householdId && !seen.has(p.householdId)) {
        seen.add(p.householdId);
        households.push({ importKey: p.householdId, name: householdNames.get(p.householdId) || p.name?.last });
      }
    });
  };

  const getGroups = async () => {
    const promises = [];
    promises.push(getRows<ImportGroupInterface>("/groups", "MembershipApi").then(data => groups = data));
    promises.push(getRows<ImportGroupServiceTimeInterface>("/groupserviceTimes", "AttendanceApi").then(data => groupServiceTimes = data));
    await Promise.all(promises);
    groups.forEach((g) => {
      g.importKey = g.id;
      g.campusKey = g.campusId;
    });
  };

  const getForms = async () => {
    forms = await getRows("/forms", "MembershipApi");
    forms.forEach((f) => {
      f.importKey = f.id;
      f.groupKey = f.groupId;
    });
  };

  const getQuestions = async () => {
    // GET /questions returns nothing without a formId, so fetch per form or every question is silently dropped.
    questions = [];
    const perForm = await Promise.all(forms.map(f => getRows<ImportQuestionsInterface>(`/questions?formId=${f.id}`, "MembershipApi")));
    perForm.forEach((qs: ImportQuestionsInterface[]) => qs.forEach((q) => {
      q.questionKey = q.id;
      q.parentKey = q.parentId;
      questions.push(q);
    }));
  };

  const getFormSubmissions = async () => {
    formSubmissions = await getRows("/formsubmissions", "MembershipApi");
    formSubmissions.forEach((fs) => {
      fs.importKey = fs.id;
      fs.formKey = fs.formId;
      fs.personKey = fs.contentId;
    });
  };

  const getPersonFields = async () => {
    personFields = await getRows("/personfields", "MembershipApi");
    personFields.forEach(f => { f.importKey = f.id; });
    const valueGroups = await Promise.all(personFields.map(f => getRows<PersonFieldValueRow>(`/personfieldvalues/field/${f.id}`, "MembershipApi")));
    personFieldValues = [];
    personFields.forEach((field, i) => {
      valueGroups[i].forEach((v: PersonFieldValueRow) => {
        if (v.value === undefined || v.value === null || v.value === "") return;
        personFieldValues.push({ personKey: v.personId, fieldName: field.name, value: String(v.value) });
      });
    });
  };

  // Pickup contacts are only served per household, so fetch a few households at a time.
  const PICKUP_CONCURRENCY = 8;
  const getHouseholdPickups = async () => {
    householdPickupPeople = [];
    const keys = households.map(h => h.importKey);
    for (let i = 0; i < keys.length; i += PICKUP_CONCURRENCY) {
      const slice = keys.slice(i, i + PICKUP_CONCURRENCY);
      const perHousehold = await Promise.all(slice.map(k => getRows<HouseholdPickupRow>(`/householdpickup/${k}`, "MembershipApi")));
      perHousehold.forEach((rows: HouseholdPickupRow[], j) => {
        rows.forEach((r) => {
          householdPickupPeople.push({
            importKey: r.id,
            householdKey: slice[j],
            personKey: r.personId || undefined,
            name: r.name,
            photoUrl: r.photoUrl || undefined,
            relationship: r.relationship || undefined,
            status: r.status,
            notes: r.notes || undefined
          });
        });
      });
    }
  };

  const getLists = async () => {
    const rows: ListRow[] = await getRows("/lists", "MembershipApi");
    lists = rows.map((l) => ({
      importKey: l.id,
      id: l.id,
      name: l.name,
      category: l.category,
      scope: l.scope,
      householdInclusion: l.householdInclusion,
      autoRefresh: l.autoRefresh,
      notifyOnChange: l.notifyOnChange,
      rules: l.rules,
      actions: l.actions,
      conditions: l.conditions
    }));
  };

  const getAnswers = async () => {
    answers = await getRows("/answers", "MembershipApi");
  };

  const getGroupMembers = async () => {
    groupMembers = await getRows("/groupmembers", "MembershipApi");
  };

  const getDonations = async () => {
    const promises = [];
    promises.push(getRows<ImportFundInterface>("/funds", "GivingApi").then(data => funds = data));
    promises.push(getRows<ImportDonationBatchInterface>("/donationbatches", "GivingApi").then(data => batches = data));
    promises.push(getRows<ImportDonationInterface>("/donations", "GivingApi").then(data => donations = data));
    promises.push(getRows<ImportFundDonationInterface>("/funddonations", "GivingApi").then(data => fundDonations = data));
    await Promise.all(promises);
  };

  // Donor details require both reads, which may finish in either order.
  const linkDonations = () => {
    const peopleById = new Map(people.map(p => [p.id, p]));
    const fundsById = new Map(funds.map(f => [f.id, f]));
    const firstFund = new Map<string, string>();
    for (const row of fundDonations) {
      if (!firstFund.has(row.donationId)) firstFund.set(row.donationId, row.fundId);
    }
    batches.forEach(b => { b.importKey = b.id; });
    donations.forEach((d) => {
      d.batchKey = d.batchId;
      d.personKey = d.personId;
      const person = peopleById.get(d.personId);
      if (person) d.person = person;
      const fundId = firstFund.get(d.id);
      if (fundId) d.fund = fundsById.get(fundId);
      d.fundKey = d.fund?.id;
      d.importKey = d.id;
    });
    funds.forEach((f) => {
      f.importKey = f.id;
    });
  };

  const getAttendance = async () => {
    const promises = [];
    promises.push(getRows<ImportSessionInterface>("/sessions", "AttendanceApi").then(data => sessions = data));
    promises.push(getRows<ImportVisitInterface>("/visits", "AttendanceApi").then(data => visits = data));
    promises.push(getRows<ImportVisitSessionInterface>("/visitsessions", "AttendanceApi").then(data => visitSessions = data));
    await Promise.all(promises);
    visits.forEach(v => { v.importKey = v.id; });
    sessions.forEach(s => { s.importKey = s.id; });
  };

  // A failed required read must surface in the UI instead of producing a partial backup.
  await Promise.all([
    getPeople().then(getHouseholdPickups),
    getCampusServiceTimes(),
    getGroups(),
    getGroupMembers(),
    getAttendance(),
    getDonations(),
    getForms().then(getQuestions),
    getFormSubmissions(),
    getAnswers(),
    getPersonFields(),
    getLists()
  ]);
  linkDonations();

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
    answers,
    personFields,
    personFieldValues,
    householdPickupPeople,
    lists
  };
};

export default getB1Data;
