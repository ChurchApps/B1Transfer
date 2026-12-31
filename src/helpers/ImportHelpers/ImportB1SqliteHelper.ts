import type { ImportDataInterface } from "../ImportHelper";
import { withBackup, BackupConnection } from "../Backup";
import { decodeRow, encodeRow, IMAGES, OMISSIONS, PHOTOS, TABLES } from "../Backup/schema";
import { hasPhoto, PHOTO_RECORDS, type PhotoRecord } from "../Photos";
import { cleanAmounts, dropEmptyGifts } from "../Giving";
import { Locale } from "../Locale";

const ROWS_PER_CALL = 2000;
const PHOTOS_PER_CALL = 50;

const readAll = async (file: BackupConnection, table: string, limit: number, each: (row: unknown[]) => void) => {
  let after = 0;
  do {
    const page = await file.read(table, after, limit);
    page.rows.forEach(each);
    after = page.next;
  } while (after);
};

// A live church keeps rows whose person, group or fund was deleted. They have nothing to attach to in
// another church, so leave them out here and say so, as the ZIP reader does.
const dropOrphans = (data: ImportDataInterface) => {
  const notices = dropEmptyGifts(data);
  const keys = (rows: { importKey?: string }[] = []) => new Set(rows.map(r => r.importKey));
  const keep = <K extends keyof ImportDataInterface>(name: K, notice: string, test: (row: ImportDataInterface[K] extends (infer R)[] ? R : never) => boolean) => {
    const rows = data[name] as unknown[];
    const kept = rows.filter(test as (row: unknown) => boolean);
    if (kept.length < rows.length) notices.push(Locale.fill(notice, { count: rows.length - kept.length }));
    (data as unknown as Record<string, unknown[]>)[name] = kept;
  };
  const people = keys(data.people);
  const groups = keys(data.groups);
  const households = keys(data.households);
  const donations = keys(data.donations);
  const batches = keys(data.batches);
  // B1 hides deleted funds and batches but keeps their gifts. Stand-ins keep the giving totals whole.
  const unbatched = data.donations.filter(d => !batches.has(d.batchKey));
  if (unbatched.length) {
    data.batches.push({ importKey: "missing-batch", name: "Gifts from a deleted batch" });
    unbatched.forEach(d => { d.batchKey = "missing-batch"; });
    notices.push(Locale.label("notices.missingBatch", "Gifts from a missing batch, placed in a new batch: {count}", { count: unbatched.length }));
  }
  const known = keys(data.funds);
  const missingFunds = new Set(data.fundDonations.filter(f => f.fundKey && donations.has(f.donationKey) && !known.has(f.fundKey)).map(f => f.fundKey));
  if (missingFunds.size) {
    data.funds.push(...Array.from(missingFunds, (importKey, i) => ({ importKey, name: "Deleted fund " + (i + 1), visible: false } as ImportDataInterface["funds"][number])));
    notices.push(Locale.label("notices.missingFunds", "Added {count} hidden funds to hold gifts whose fund was deleted", { count: missingFunds.size }));
  }
  const funds = keys(data.funds);
  const serviceTimes = keys(data.serviceTimes);
  const services = keys(data.services);

  // A link to something deleted is cleared when the row still makes sense without it.
  data.people.forEach(p => { if (!households.has(p.householdKey)) delete p.householdKey; });
  data.donations.forEach(d => { if (!people.has(d.personKey)) delete d.personKey; });
  data.sessions.forEach(s => { if (!serviceTimes.has(s.serviceTimeKey)) delete s.serviceTimeKey; });
  data.householdPickupPeople.forEach(p => { if (!people.has(p.personKey)) delete p.personKey; });
  data.campaigns.forEach(c => { if (!funds.has(c.fundKey)) delete c.fundKey; });

  keep("householdPickupPeople", Locale.label("notices.householdPickupPeople", "Skipped {count} pickup contacts of a missing household"), p => households.has(p.householdKey));
  keep("personFieldValues", Locale.label("notices.personFieldValues", "Skipped {count} custom field values of a missing person"), v => people.has(v.personKey));
  keep("notes", Locale.label("notices.notes", "Skipped {count} notes about a missing person"), n => people.has(n.personKey));
  keep("groupMembers", Locale.label("notices.groupMembers", "Skipped {count} group memberships with a missing person or group"), m => people.has(m.personKey) && groups.has(m.groupKey));
  keep("groupServiceTimes", Locale.label("notices.groupServiceTimes", "Skipped {count} group service times with a missing group or time"), t => groups.has(t.groupKey) && serviceTimes.has(t.serviceTimeKey));
  keep("sessions", Locale.label("notices.sessions", "Skipped {count} sessions of a missing group"), s => !s.groupKey || groups.has(s.groupKey));
  keep("visits", Locale.label("notices.visits", "Skipped {count} visits with a missing person, group or service"), v => people.has(v.personKey) && (groups.has(v.groupKey) || services.has(v.serviceKey)));
  const visits = keys(data.visits);
  const sessions = keys(data.sessions);
  keep("visitSessions", Locale.label("notices.visitSessions", "Skipped {count} attendance records with a missing visit or session"), v => visits.has(v.visitKey) && sessions.has(v.sessionKey));
  keep("fundDonations", Locale.label("notices.fundDonations", "Skipped {count} gift allocations with a missing gift or fund"), f => donations.has(f.donationKey) && funds.has(f.fundKey));
  const campaigns = keys(data.campaigns);
  keep("pledges", Locale.label("notices.pledges", "Skipped {count} pledges with a missing person or campaign"), p => people.has(p.personKey) && campaigns.has(p.campaignKey));
  const forms = keys(data.forms);
  data.forms.forEach(f => { if (!groups.has(f.groupKey)) delete f.groupKey; });
  keep("questions", Locale.label("notices.questions", "Skipped {count} questions of a missing form"), q => forms.has(q.formKey));
  const questions = new Map(data.questions.map(q => [q.questionKey, q.formKey]));
  data.questions.forEach(q => { if (!questions.has(q.parentKey)) delete q.parentKey; });
  keep("formSubmissions", Locale.label("notices.formSubmissions", "Skipped {count} form submissions with a missing form, person or group"), s => forms.has(s.formKey) && (s.contentType === "group" ? groups : people).has(s.personKey));
  const submissions = new Map(data.formSubmissions.map(s => [s.importKey, s.formKey]));
  keep("answers", Locale.label("notices.answers", "Skipped {count} answers with a missing question or submission"), a => submissions.has(a.formSubmissionKey) && questions.get(a.questionKey) === submissions.get(a.formSubmissionKey));
  return notices;
};

const readB1Sqlite = (source: Blob): Promise<ImportDataInterface> => withBackup(async file => {
  await file.load(source);
  const data = { omissions: [] as string[] } as ImportDataInterface;
  for (const table of TABLES) {
    const rows: unknown[] = [];
    await readAll(file, table.name, ROWS_PER_CALL, row => rows.push(decodeRow(table, row)));
    (data as unknown as Record<string, unknown[]>)[table.data] = rows;
  }
  await readAll(file, OMISSIONS.name, ROWS_PER_CALL, ([description]) => data.omissions.push(description as string));

  const people = new Map(data.people.map(p => [p.importKey, p]));
  await readAll(file, PHOTOS.name, PHOTOS_PER_CALL, ([personId, contentType, photo]) => {
    const person = people.get(personId as string);
    if (person) person.photo = URL.createObjectURL(new Blob([photo as Blob], { type: contentType as string }));
  });

  const pictured = new Map(PHOTO_RECORDS.flatMap(({ recordType, rows }) => rows(data).map((row): [string, PhotoRecord] => [recordType + "|" + row.importKey, row])));
  await readAll(file, IMAGES.name, PHOTOS_PER_CALL, ([recordType, recordId, contentType, picture]) => {
    const row = pictured.get(recordType + "|" + recordId);
    if (row) Object.assign(row, { photoLink: row.photoUrl, photoUrl: URL.createObjectURL(new Blob([picture as Blob], { type: contentType as string })) });
  });
  return settle(data, people);
});

// Rows read straight from one B1 server, in the shape a restored backup has, so they can be written to another.
export const asRestored = (live: ImportDataInterface): ImportDataInterface => {
  const data = { omissions: live.omissions, notices: live.notices, storage: live.storage } as ImportDataInterface;
  for (const table of TABLES) (data as unknown as Record<string, unknown[]>)[table.data] = ((live[table.data] || []) as object[]).map(row => decodeRow(table, encodeRow(table, row)));
  data.people.forEach((p, i) => { if (hasPhoto(live.people[i])) Object.assign(p, { photo: live.people[i].photo, photoUpdated: live.people[i].photoUpdated }); });
  return settle(data, new Map(data.people.map(p => [p.importKey, p])));
};

const settle = (data: ImportDataInterface, people: Map<string, ImportDataInterface["people"][number]>) => {
  data.notices = [...(data.notices || []), ...dropOrphans(data)];
  cleanAmounts(data.donations);
  cleanAmounts(data.fundDonations);
  data.groupServiceTimes.forEach(t => { t.groupId = t.groupKey; });
  const funds = new Map(data.funds.map(f => [f.importKey, f]));
  const firstFund = new Map<string, string>();
  data.fundDonations.forEach(f => { if (!firstFund.has(f.donationKey)) firstFund.set(f.donationKey, f.fundKey); });
  data.donations.forEach(d => {
    if (people.has(d.personKey)) d.person = people.get(d.personKey);
    d.personId = d.personKey;
    d.fund = funds.get(firstFund.get(d.importKey));
    d.fundKey = firstFund.get(d.importKey);
  });
  return data;
};

export const releasePhotos = (data: ImportDataInterface) => [...data.people.map(p => p.photo), ...PHOTO_RECORDS.flatMap(({ rows }) => rows(data).map(row => row.photoUrl))].forEach(url => { if (url?.startsWith("blob:")) URL.revokeObjectURL(url); });

export default readB1Sqlite;
