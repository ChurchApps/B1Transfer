import type { ImportDataInterface as Data } from "./ImportHelper";
import { Locale } from "./Locale";

export function reviewLinks(data: Data) {
  const warnings: string[] = [];
  const keys = (rows: { importKey?: string, id?: string }[], category: string) => {
    const index = new Set<string>();
    let repeats = 0;
    for (const row of rows) {
      const id = row.importKey || row.id;
      if (!id) continue;
      if (index.has(id)) repeats++;
      index.add(id);
    }
    if (repeats) warnings.push(Locale.label("issues.repeated", "{category} with repeated identifiers ({count})", { category, count: repeats }));
    return index;
  };
  const people = keys(data.people, Locale.label("names.people", "People"));
  const households = keys(data.households, Locale.label("names.households", "Households"));
  const groups = keys(data.groups, Locale.label("names.groups", "Groups"));
  const donations = keys(data.donations, Locale.label("names.donations", "Donations"));
  const funds = keys(data.funds, Locale.label("names.funds", "Funds"));
  const visits = keys(data.visits, Locale.label("names.visits", "Visits"));
  const sessions = keys(data.sessions, Locale.label("names.sessions", "Sessions"));
  const report = (label: string, count: number) => {
    if (count) warnings.push(label + " (" + count + ")");
  };
  report(Locale.label("issues.peopleHousehold", "People referencing missing households"), data.people.filter(p => p.householdKey && !households.has(p.householdKey)).length);
  report(Locale.label("issues.memberships", "Memberships missing a person or group"), data.groupMembers.filter(m => !people.has(m.personKey || m.personId) || !groups.has(m.groupKey || m.groupId)).length);
  report(Locale.label("issues.pickups", "Pickup contacts referencing missing households or people"), (data.householdPickupPeople || []).filter(p => !households.has(p.householdKey || p.householdId) || (p.personKey && !people.has(p.personKey))).length);
  report(Locale.label("issues.donors", "Donations referencing missing donors"), data.donations.filter(d => d.personKey && !people.has(d.personKey)).length);
  report(Locale.label("issues.allocations", "Allocations missing a donation or fund"), data.fundDonations.filter(a => !donations.has(a.donationKey || a.donationId) || !funds.has(a.fundKey || a.fundId)).length);
  const campaigns = keys(data.campaigns || [], Locale.label("names.campaigns", "Campaigns"));
  report(Locale.label("issues.campaignFund", "Campaigns referencing a missing fund"), (data.campaigns || []).filter(c => c.fundKey && !funds.has(c.fundKey)).length);
  report(Locale.label("issues.pledges", "Pledges missing a person or campaign"), (data.pledges || []).filter(p => !people.has(p.personKey) || !campaigns.has(p.campaignKey)).length);
  report(Locale.label("issues.notes", "Notes missing a person"), (data.notes || []).filter(n => !people.has(n.personKey)).length);
  report(Locale.label("issues.attendance", "Attendance missing a visit or session"), data.visitSessions.filter(a => !visits.has(a.visitKey || a.visitId) || !sessions.has(a.sessionKey || a.sessionId)).length);
  return warnings;
}

const normalize = (value: unknown) => String(value ?? "").trim().toLowerCase();
export function comparePeople(incoming: Data["people"], existing: Data["people"]) {
  const emails = new Set<string>();
  const phones = new Set<string>();
  const phone = (p: Data["people"][number]) => normalize(p.contactInfo?.mobilePhone).replace(/\D/g, "");
  for (const person of existing) {
    const email = normalize(person.contactInfo?.email);
    if (email) emails.add(email);
    if (phone(person).length >= 7) phones.add(phone(person));
  }
  return incoming.flatMap((person, i) => {
    const reasons: string[] = [];
    if (emails.has(normalize(person.contactInfo?.email))) reasons.push("email");
    if (phones.has(phone(person))) reasons.push("mobile");
    return reasons.length ? [{ number: i + 1, name: person.name?.display || [person.name?.first, person.name?.last].join(" ").trim() || "Unnamed person", reason: reasons.join(" and ") }] : [];
  });
}

export const countRows = (data: Data): Record<string, number> => Object.fromEntries(
  Object.entries(data).filter(([key, rows]) => key !== "notices" && key !== "ignoredColumns" && key !== "omissions" && Array.isArray(rows)).map(([key, rows]) => [key, rows.length])
);
export interface Snapshot {
  before: Record<string, number>;
  selected: Record<string, number>;
  started: string;
  beforeGiving?: ReturnType<typeof import("./Giving").giving>;
  planned?: Data;
  merged?: number;
  updates?: Data["people"];
}

export function reconcile(snapshot: Snapshot, after: Record<string, number>) {
  return Object.keys({ ...snapshot.before, ...snapshot.selected, ...after }).map(category => {
    const before = snapshot.before[category] ?? 0;
    const selected = snapshot.selected[category] ?? 0;
    const current = after[category] ?? 0;
    const change = current - before;
    return { category, before, selected, current, change, difference: change - selected };
  }).filter(row => row.selected || row.change);
}
