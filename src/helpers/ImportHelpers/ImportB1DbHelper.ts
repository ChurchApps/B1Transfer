import { ApiHelper, CommonEnvironmentHelper, Permissions, UserHelper } from "@churchapps/apphelper";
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
  , ImportCampaignInterface, ImportPledgeInterface, ImportNoteInterface
  , ImportRecurringGiftInterface, ImportRecurringGiftFundInterface
} from "../ImportHelper";
import { cleanAmounts, dropEmptyGifts } from "../Giving";
import { Locale } from "../Locale";

// Rows the Api returns for custom person field values, household pickup contacts and saved lists.
interface PersonFieldValueRow { personId?: string, value?: string }
interface HouseholdPickupRow { id?: string, personId?: string, name?: string, photoUrl?: string, relationship?: string, status?: string, notes?: string }
type ListRow = Omit<ImportListInterface, "importKey">;

// Each request made here is a collection read. An empty collection is valid,
// but a missing or malformed result would silently omit data from the backup.
// Loading a church takes hundreds of reads, so one dropped connection is tried again instead of starting over.
const readApi = async (path: string, api: ApiListType) => {
  for (let attempt = 1; ; attempt++) {
    try { return await ApiHelper.get(path, api); } catch (e) {
      // The browser reports a lost connection as a TypeError. An answer from B1, even a refusal, is final.
      if (!(e instanceof TypeError) || attempt === 3) throw e;
      await new Promise(resolve => { setTimeout(resolve, 500 * attempt); });
    }
  }
};

const getRows = async <T>(path: string, api: ApiListType): Promise<T[]> => {
  const rows = await readApi(path, api);
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
    throw new Error(Locale.label("errors.invalidList", "Invalid response from {source}. Expected a list of records.", { source: api + " " + path }));
  }
  return rows;
};

interface NoteRow { messageId: string, conversationId: string, contentType: string, contentId: string, displayName?: string, timeSent?: string, content?: string }
interface SubscriptionFundRow { subscriptionId?: string, fundId?: string, amount?: number }

const NOTES_PER_PAGE = 100;
// The notes feed cuts longer notes to this length and adds an ellipsis.
const NOTE_PREVIEW_LENGTH = 300;
const NOTE_CONCURRENCY = 8;

const { attendanceApi, givingApi, membershipApi } = Permissions;
const can = UserHelper.checkAccess.bind(UserHelper);
const viewConfidentialNotes = { api: "MembershipApi", contentType: "People", action: "View Confidential Notes" };

// With `source`, the data is about to leave B1: sections the signed-in person may not read are left out and
// listed in `omissions`, and long notes are read in full. Without it (previews and checks of the church being
// written to), a refused read is an error.
const getB1Data = async ({ source = false } = {}): Promise<ImportDataInterface> => {
  const omissions: string[] = [];
  const notices: string[] = [];
  // Several endpoints answer with a shorter list instead of an error, so permissions are checked here.
  const omit = (allowed: boolean, label: string) => {
    if (source && !allowed) omissions.push(label);
    return !allowed;
  };
  const unlessDenied = async (allowed: boolean, label: string, read: () => Promise<unknown>) => {
    if (omit(allowed, label) && source) return;
    await read();
  };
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
  let campaigns: ImportCampaignInterface[] = [];
  let pledges: ImportPledgeInterface[] = [];
  let recurringGifts: ImportRecurringGiftInterface[] = [];
  let recurringGiftFunds: ImportRecurringGiftFundInterface[] = [];
  const notes: ImportNoteInterface[] = [];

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

  const canViewPeople = can(membershipApi.people.view);
  const getPeople = async () => {
    omit(canViewPeople, "People outside the member directory, and most contact details");
    const [personRows, householdRows] = await Promise.all([
      getRows<ImportPersonInterface>("/people", "MembershipApi"),
      source && !canViewPeople ? [] : getRows<HouseholdInterface>("/households", "MembershipApi")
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
    groupServiceTimes.forEach(t => { t.groupKey = t.groupId; t.serviceTimeKey = t.serviceTimeId; });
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
    groupMembers.forEach(m => { m.groupKey = m.groupId; m.personKey = m.personId; });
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
    cleanAmounts(donations);
    cleanAmounts(fundDonations);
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
    const giving = { donations, fundDonations };
    notices.push(...dropEmptyGifts(giving));
    donations = giving.donations;
  };

  const getCampaigns = async () => {
    campaigns = (await getRows<ImportCampaignInterface>("/campaigns", "GivingApi")).map(c => ({ ...c, importKey: c.id, fundKey: c.fundId }));
    if (can(givingApi.donations.view)) pledges = (await getRows<ImportPledgeInterface>("/pledges", "GivingApi")).map(p => ({ ...p, importKey: p.id, campaignKey: p.campaignId, personKey: p.personId }));
  };

  // Read only. Nothing in this app may post to /subscriptions: that changes the schedule at the payment provider.
  const getRecurringGifts = async () => {
    if (!can(givingApi.donations.view) || !can(givingApi.donations.viewSummary)) return;
    const [gifts, funds, customers] = await Promise.all([
      getRows<ImportRecurringGiftInterface>("/subscriptions", "GivingApi"),
      getRows<SubscriptionFundRow>("/subscriptionfunds", "GivingApi"),
      getRows<{ id?: string, provider?: string }>("/customers", "GivingApi")
    ]);
    const providers = new Map(customers.map(c => [c.id, c.provider]));
    recurringGifts = gifts.map(g => ({ id: g.id, importKey: g.id, personKey: g.personId, customerId: g.customerId, currency: g.currency, provider: providers.get(g.customerId) }));
    recurringGiftFunds = funds.map(f => ({ recurringGiftKey: f.subscriptionId, fundKey: f.fundId, amount: f.amount }));
  };

  // The Api returns only the kinds of note the signed-in person may open.
  const getNotes = async () => {
    let cursor = "";
    do {
      const path = `/conversations/notes/feed?section=people&limit=${NOTES_PER_PAGE}` + (cursor ? "&before=" + encodeURIComponent(cursor) : "");
      const page: { notes?: NoteRow[], cursor?: string } = await readApi(path, "MessagingApi");
      if (!Array.isArray(page?.notes)) throw new Error(Locale.label("errors.invalidResponse", "Invalid response from {source}", { source: "MessagingApi " + path }));
      page.notes.forEach(n => notes.push({
        importKey: n.messageId,
        personKey: n.contentId,
        threadId: n.conversationId,
        confidential: n.contentType === "personConfidential",
        author: n.displayName,
        timeSent: n.timeSent,
        content: n.content || ""
      }));
      cursor = page.cursor || "";
    } while (cursor);
    // The feed is newest first. Files and imports want the order the notes were written in.
    notes.reverse();
    if (!source) return;
    const threads = [...new Set(notes.filter(n => n.content.length > NOTE_PREVIEW_LENGTH).map(n => n.threadId))].values();
    await Promise.all(Array.from({ length: NOTE_CONCURRENCY }, async () => {
      for (const thread of threads) {
        const messages = await getRows<{ id?: string, content?: string }>("/messages/conversation/" + thread, "MessagingApi");
        const full = new Map(messages.map(m => [m.id, m.content]));
        notes.filter(n => n.threadId === thread && n.content.length > NOTE_PREVIEW_LENGTH).forEach(n => {
          if (!full.has(n.importKey)) throw new Error(Locale.label("errors.noteChanged", "A note changed while it was being read. Try again."));
          n.content = full.get(n.importKey);
        });
      }
    }));
  };
  const canViewNotes = can(membershipApi.people.edit);
  const canViewConfidential = can(viewConfidentialNotes);

  const getAttendance = async () => {
    const promises = [];
    promises.push(getRows<ImportSessionInterface>("/sessions", "AttendanceApi").then(data => sessions = data));
    promises.push(getRows<ImportVisitInterface>("/visits", "AttendanceApi").then(data => visits = data));
    promises.push(getRows<ImportVisitSessionInterface>("/visitsessions", "AttendanceApi").then(data => visitSessions = data));
    await Promise.all(promises);
    visits.forEach(v => { v.importKey = v.id; v.personKey = v.personId; v.serviceKey = v.serviceId; v.groupKey = v.groupId; });
    sessions.forEach(s => { s.importKey = s.id; s.groupKey = s.groupId; s.serviceTimeKey = s.serviceTimeId; });
    visitSessions.forEach(v => { v.visitKey = v.visitId; v.sessionKey = v.sessionId; });
  };

  // A failed required read must surface in the UI instead of producing a partial backup.
  omit(canViewNotes, "Notes about people");
  omit(canViewConfidential, "Confidential notes about people");
  omit(can(membershipApi.settings.edit), "Restricted custom fields, if the church has any");
  const canUseForms = can(membershipApi.forms.admin) || can(membershipApi.forms.edit);
  if (canUseForms) omit(can(membershipApi.forms.admin), "Forms limited to other people");
  if (canViewPeople) omit(can(givingApi.donations.view), "Lists that use giving, if the church has any");
  await Promise.all([
    getPeople().then(() => (source && !canViewPeople ? undefined : getHouseholdPickups())),
    getCampusServiceTimes(),
    getGroups(),
    unlessDenied(can(membershipApi.groupMembers.view), "Group members", getGroupMembers),
    unlessDenied(can(attendanceApi.attendance.view), "Attendance", getAttendance),
    unlessDenied(can(givingApi.donations.view), "Funds, donations, campaigns, pledges and recurring gifts", () => Promise.all([getDonations(), getCampaigns(), getRecurringGifts()])),
    unlessDenied(canUseForms, "Forms and form answers", () => Promise.all([getForms().then(getQuestions), getFormSubmissions(), getAnswers()])),
    unlessDenied(canViewPeople, "Custom fields and lists", () => Promise.all([getPersonFields(), getLists()])),
    canViewNotes || canViewConfidential ? getNotes() : undefined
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
    lists,
    campaigns,
    pledges,
    recurringGifts,
    recurringGiftFunds,
    notes,
    omissions,
    notices,
    storage: { contentRoot: CommonEnvironmentHelper.ContentRoot, churchId: UserHelper.currentUserChurch?.church?.id }
  };
};

export default getB1Data;
