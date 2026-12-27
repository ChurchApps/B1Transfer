import type { ImportDataInterface as Data, ImportPersonInterface as Person } from "./ImportHelper";
import { giftNames, giving } from "./Giving";
import { reviewLinks } from "./MigrationReview";
import { DataSourceType as Format } from "../types";
import { Locale } from "./Locale";

export const formatNotes = (format: string) => ({
  [Format.B1_DB]: Locale.label("formatNotes.b1Database", "People, households, groups, attendance, gifts, notes, forms, custom fields and lists. Undo covers tracked creates only."),
  [Format.B1_SQLITE]: Locale.label("formatNotes.b1Backup", "One file with people, photos, notes, groups, attendance, giving, campaigns, pledges, recurring gift records, forms, custom fields and lists. It is not encrypted, so store it as carefully as your giving records. Logins, saved payment methods, settings, messages, plans, website content, and archived groups and forms are not included."),
  [Format.PLANNING_CENTER_ZIP]: Locale.label("formatNotes.peopleZip", "People, households and photos. No groups, attendance, giving or forms."),
  [Format.BREEZE_ZIP]: Locale.label("formatNotes.breeze", "People, photos, tags with their members, and giving. No attendance or forms."),
  [Format.TITHELY_CSV]: Locale.label("formatNotes.tithely", "People, group and giving CSV files, and photos. No attendance or forms."),
  [Format.CCB_CSV]: Locale.label("formatNotes.ccb", "People and giving CSV files, and photos. No groups, attendance or forms.")
} as Record<string, string>)[format];
export function supported(format: string, key: string) {
  if (!format || format === Format.B1_DB || format === Format.B1_SQLITE || key === "people") return true;
  if (key === "donations") return format !== Format.PLANNING_CENTER_ZIP;
  return key === "groups" && (format === Format.BREEZE_ZIP || format === Format.TITHELY_CSV);
}

const norm = (value: unknown) => String(value ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const phone = (p: Person) => norm(p.contactInfo?.mobilePhone).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const plain = (v: unknown) => norm(v).replace(/[\s.'-]/g, "");
export const display = (p: Person) => p.name?.display || [p.name?.first, p.name?.last].join(" ").trim() || Locale.label("names.unnamed", "Unnamed person");
const day = (p: Person) => p.birthDate ? String(p.birthDate).slice(0, 10) : "";
function signals(p: Person) {
  const keys = new Set<string>();
  const sourceKey = p.previousImportKey || p.importKey;
  if (/^(planning|rock|breeze|source[0-9]+)-.+/.test(sourceKey)) keys.add("source ID:" + sourceKey);
  const email = norm(p.contactInfo?.email);
  if (email) keys.add("email:" + email);
  if (phone(p).length >= 7) keys.add("mobile:" + phone(p));
  const last = plain(p.name?.last);
  if (last) {
    for (const first of [p.name?.first, p.name?.nick]) if (plain(first)) keys.add("name:" + plain(first) + "|" + last);
    if (day(p)) keys.add("birthday:" + day(p) + "|" + last);
    if (p.contactInfo?.address1) keys.add("address:" + plain(p.contactInfo.address1).replace(/street$/, "st").replace(/road$/, "rd") + "|" + last);
  }
  return keys;
}
export function candidates(incoming: Person[], existing: Person[]) {
  const index = new Map<string, Person[]>();
  for (const p of existing) {
    for (const key of signals(p)) {
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(p);
    }
  }
  return incoming.flatMap((person, i) => {
    const choices = new Map<Person, string[]>();
    for (const key of signals(person)) {
      for (const other of index.get(key) || []) {
        if (other === person) continue;
        if (!choices.has(other)) choices.set(other, []);
        choices.get(other).push(key.split(":")[0]);
      }
    }
    const matches = Array.from(choices, ([other, reasons]) => ({ other, reasons, conflict: !!day(person) && !!day(other) && day(person) !== day(other) })).filter(m => m.reasons.length > 1 || m.reasons[0] !== "address").sort((a, b) => b.reasons.length - a.reasons.length);
    return matches.length ? [{ person, i, matches }] : [];
  });
}

export function fillBlanks(current: Person, incoming: Person): Person {
  const result = structuredClone(current);
  result.contactInfo = { ...current.contactInfo };
  for (const key of ["email", "mobilePhone", "homePhone", "workPhone"] as const) {
    if (!result.contactInfo[key] && incoming.contactInfo?.[key]) result.contactInfo[key] = incoming.contactInfo[key];
  }
  if (!result.birthDate && incoming.birthDate) result.birthDate = incoming.birthDate;
  return result;
}

type Decision = { action: "link" | "merge", existing: Person } | { action: "skip" };
export type Decisions = Map<string, Decision>;

// Keep only related rows when a person is excluded. Anonymous gifts are kept for an unfiltered transfer.
export function subset(data: Data, keep: Set<string>, campus?: string): Data {
  const people = data.people.filter(p => keep.has(p.importKey));
  const households = new Set(people.map(p => p.householdKey));
  const visits = data.visits.filter(v => keep.has(v.personKey || v.personId));
  const visitKeys = new Set(visits.map(v => v.importKey));
  const donations = data.donations.filter(d => keep.has(d.personKey || d.personId) || (!campus && !d.personKey && !d.personId));
  const gifts = new Set(donations.map(d => d.importKey));
  const relatedGroups = new Set(data.groupMembers.filter(m => keep.has(m.personKey || m.personId)).map(m => m.groupKey || m.groupId));
  const groups = data.groups.filter(g => !campus || g.campusKey === campus || relatedGroups.has(g.importKey));
  const groupKeys = new Set(groups.map(g => g.importKey));
  const formSubmissions = data.formSubmissions.filter(s => (s.contentType === "group" ? groupKeys : keep).has(s.personKey || s.contentId));
  const submissions = new Set(formSubmissions.map(s => s.importKey));
  const sessions = data.sessions.filter(s => !campus || groupKeys.has(s.groupKey || s.groupId));
  const sessionKeys = new Set(sessions.map(s => s.importKey));
  const recurringGifts = data.recurringGifts?.filter(r => keep.has(r.personKey));
  const recurringKeys = new Set(recurringGifts?.map(r => r.importKey));
  return {
    ...data,
    recurringGifts,
    recurringGiftFunds: data.recurringGiftFunds?.filter(f => recurringKeys.has(f.recurringGiftKey)),
    pledges: data.pledges?.filter(p => keep.has(p.personKey)),
    notes: data.notes?.filter(n => keep.has(n.personKey)),
    people,
    visits,
    donations,
    formSubmissions,
    groups,
    sessions,
    households: data.households.filter(h => households.has(h.importKey)),
    householdPickupPeople: data.householdPickupPeople?.filter(p => households.has(p.householdKey) && (!p.personKey || keep.has(p.personKey))),
    personFieldValues: data.personFieldValues?.filter(v => keep.has(v.personKey)),
    groupMembers: data.groupMembers.filter(m => keep.has(m.personKey || m.personId)),
    groupServiceTimes: data.groupServiceTimes.filter(m => groupKeys.has(m.groupKey || m.groupId)),
    visitSessions: data.visitSessions.filter(v => visitKeys.has(v.visitKey || v.visitId) && sessionKeys.has(v.sessionKey || v.sessionId)),
    answers: data.answers.filter(a => submissions.has(a.formSubmissionKey || a.formSubmissionId)),
    fundDonations: data.fundDonations.filter(a => gifts.has(a.donationKey || a.donationId))
  };
}

// An incoming family whose linked people already belong to several B1 households.
interface SplitFamily { key: string, name: string, options: { householdId: string, people: string[] }[] }

// Where each incoming family with linked people belongs: new relatives and pickup contacts follow the linked person.
function joinHouseholds(data: Data, linked: Map<string, Person>, choices: Map<string, string>) {
  const joined = new Map<string, string>();
  const splits: SplitFamily[] = [];
  const errors: string[] = [];
  const families = new Map<string, Person[]>();
  for (const p of data.people) {
    if (!p.householdKey) continue;
    if (!families.has(p.householdKey)) families.set(p.householdKey, []);
    families.get(p.householdKey).push(p);
  }
  for (const [key, members] of families) {
    if (!members.some(p => linked.has(p.importKey))) continue;
    const hasPickups = !!data.householdPickupPeople?.some(p => p.householdKey === key);
    const hasNewPeople = members.some(p => !linked.has(p.importKey));
    if (!hasPickups && !hasNewPeople) continue;
    const options = new Map<string, string[]>();
    for (const p of members) {
      const existing = linked.get(p.importKey);
      if (!existing?.householdId) continue;
      if (!options.has(existing.householdId)) options.set(existing.householdId, []);
      options.get(existing.householdId).push(display(existing));
    }
    const name = data.households.find(h => h.importKey === key)?.name || members[0].name?.last || display(members[0]);
    if (options.size === 1) joined.set(key, [...options.keys()][0]);
    else if (options.size > 1) {
      splits.push({ key, name, options: Array.from(options, ([householdId, people]) => ({ householdId, people })) });
      const choice = choices.get(key);
      if (options.has(choice)) joined.set(key, choice);
      else errors.push(Locale.label("issues.chooseHousehold", "Choose a B1 household for the {name} family", { name }));
    } else if (!hasNewPeople) errors.push(Locale.label("issues.pickupsWithoutHousehold", "The {name} family has pickup contacts, but its linked people have no B1 household. Add them to a household in B1 or keep both", { name }));
  }
  return { joined, splits, errors };
}

// Nobody barred in B1 becomes trusted through an import, and a contact B1 already has is not added twice.
function newPickups(incoming: Data["householdPickupPeople"], joined: Map<string, string>, existing: Data["householdPickupPeople"]) {
  return incoming?.filter(p => {
    const householdId = joined.get(p.householdKey);
    return !householdId || !existing?.some(e => (e.householdId || e.householdKey) === householdId && norm(e.name) === norm(p.name) && (e.status === "notAuthorized" || e.status === (p.status || "trusted")));
  });
}

export function planFor(data: Data, decisions: Decisions, householdChoices = new Map<string, string>(), existingPickups: Data["householdPickupPeople"] = []) {
  const skipped = new Set<string>();
  const linked = new Map<string, Person>();
  const updates: Person[] = [];
  const used = new Set<string>();
  const errors: string[] = [];
  for (const person of data.people) {
    const choice = decisions.get(person.importKey);
    if (!choice) continue;
    if (choice.action === "skip") skipped.add(person.importKey);
    else {
      if (!choice.existing.id || used.has(choice.existing.id)) errors.push(Locale.label("issues.choosePerson", "Choose a different destination person for {name}", { name: display(person) }));
      used.add(choice.existing.id);
      linked.set(person.importKey, choice.existing);
      if (choice.action === "merge") updates.push(fillBlanks(choice.existing, person));
    }
  }
  const selected = skipped.size ? subset(data, new Set(data.people.map(p => p.importKey).filter(k => !skipped.has(k)))) : data;
  const people = selected.people.filter(p => !linked.has(p.importKey));
  const retained = new Set(people.map(p => p.householdKey));
  const removed = new Set(selected.people.filter(p => linked.has(p.importKey) && !retained.has(p.householdKey)).map(p => p.householdKey));
  const { joined, splits, errors: householdErrors } = joinHouseholds(selected, linked, householdChoices);
  errors.push(...householdErrors);
  const households = selected.households.filter(h => !removed.has(h.importKey) && !joined.has(h.importKey));
  const prepared = {
    ...selected,
    people,
    households,
    householdPickupPeople: newPickups(selected.householdPickupPeople?.filter(p => !removed.has(p.householdKey) || joined.has(p.householdKey)), joined, existingPickups),
    personFieldValues: selected.personFieldValues?.filter(v => !linked.has(v.personKey)),
    // Adding to an existing thread would alert everyone who follows it.
    notes: selected.notes?.filter(n => !linked.has(n.personKey))
  };
  return { prepared, linked, updates, errors, selected, skipped, joined, splits };
}

export function preflight(data: Data) {
  const errors = reviewLinks(data);
  const people = new Set(data.people.map(p => p.importKey));
  const batches = new Set(data.batches.map(b => b.importKey));
  const groups = new Set(data.groups.map(g => g.importKey));
  const forms = new Set(data.forms.map(f => f.importKey));
  const questions = new Map(data.questions.map(q => [q.questionKey, q.formKey || q.formId]));
  const submissions = new Map(data.formSubmissions.map(s => [s.importKey, s.formKey || s.formId]));
  if (questions.size !== data.questions.length) errors.push(Locale.label("issues.repeatedQuestions", "Repeated question identifiers"));
  if (batches.size !== data.batches.length) errors.push(Locale.label("issues.repeatedBatches", "Repeated donation batch identifiers"));
  data.questions.forEach((q, i) => {
    if (!forms.has(q.formKey || q.formId) || (q.parentKey && !questions.has(q.parentKey))) errors.push(Locale.label("issues.question", "Question {number} needs its form or parent", { number: i + 1 }));
  });
  data.formSubmissions.forEach((s, i) => {
    const content = s.contentType === "group" ? groups : people;
    if (!forms.has(s.formKey || s.formId) || !content.has(s.personKey || s.contentId)) errors.push(Locale.label("issues.submission", "Submission {number} needs its form, person or group", { number: i + 1 }));
  });
  data.answers.forEach((a, i) => {
    const form = submissions.get(a.formSubmissionKey || a.formSubmissionId);
    if (!form || questions.get(a.questionKey || a.questionId) !== form) errors.push(Locale.label("issues.answer", "Answer {number} needs a matching submission and question", { number: i + 1 }));
  });
  data.personFieldValues?.forEach((v, i) => {
    if (!people.has(v.personKey)) errors.push(Locale.label("issues.fieldValue", "Custom field value {number} needs a person", { number: i + 1 }));
  });
  const nameOf = giftNames(data);
  data.donations.forEach(d => {
    if (!batches.has(d.batchKey || d.batchId)) errors.push(Locale.label("issues.giftBatch", "{gift}: the gift needs a batch", { gift: nameOf(d) }));
  });
  data.visits.forEach((v, i) => {
    if (!groups.has(v.groupKey || v.groupId) && !data.services.some(s => s.importKey === (v.serviceKey || v.serviceId))) errors.push(Locale.label("issues.visitService", "Visit {number} needs a service or group", { number: i + 1 }));
    if (!people.has(v.personKey || v.personId)) errors.push(Locale.label("issues.visitPerson", "Visit {number} needs a person", { number: i + 1 }));
  });
  data.sessions.forEach((s, i) => {
    if ((s.groupKey || s.groupId) && !groups.has(s.groupKey || s.groupId)) errors.push(Locale.label("issues.session", "Session {number} needs its group", { number: i + 1 }));
  });
  data.people.forEach((p, i) => {
    if (!p.importKey || ![p.name?.first, p.name?.last].some(n => String(n ?? "").trim())) errors.push(Locale.label("issues.person", "Person {number} needs an identifier and name", { number: i + 1 }));
  });
  return [...errors, ...giving(data).issues];
}

// Compare the IDs returned during creation against a fresh read. Counts cannot detect swapped donors.
export function verifyRecords(planned: Data, current: Data) {
  const issues: string[] = [];
  function check<T extends { id?: string }>(record: string, expected: T[], actual: T[], fields: (item: T) => unknown) {
    const found = new Map(actual.map(row => [row.id, row]));
    expected.forEach((row, i) => {
      const saved = found.get(row.id);
      if (!row.id || !saved || JSON.stringify(fields(row)) !== JSON.stringify(fields(saved))) issues.push(Locale.label("issues.changed", "{record} {number} missing or changed", { record, number: i + 1 }));
    });
  }
  check(Locale.label("records.person", "Person"), planned.people, current.people, p => [norm(p.name?.first), norm(p.name?.last), norm(p.contactInfo?.email), p.householdId]);
  check(Locale.label("records.membership", "Membership"), planned.groupMembers, current.groupMembers, m => [m.groupId, m.personId]);
  check(Locale.label("records.gift", "Gift"), planned.donations, current.donations, d => [d.personId || "", d.batchId, Number(d.amount), String(d.donationDate).slice(0, 10)]);
  check(Locale.label("records.campaign", "Campaign"), planned.campaigns || [], current.campaigns || [], c => [norm(c.name), c.fundId || "", Number(c.goalAmount || 0)]);
  check(Locale.label("records.pledge", "Pledge"), planned.pledges || [], current.pledges || [], p => [p.campaignId, p.personId, Number(p.amount)]);
  check(Locale.label("records.allocation", "Allocation"), planned.fundDonations, current.fundDonations, f => [f.fundId, f.donationId, Number(f.amount)]);
  check(Locale.label("records.visit", "Visit"), planned.visits, current.visits, v => v.personId);
  check(Locale.label("names.attendance", "Attendance"), planned.visitSessions, current.visitSessions, v => [v.visitId, v.sessionId]);
  return issues;
}
