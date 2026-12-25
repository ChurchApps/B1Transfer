import { amountAt, cents } from "../Giving";
import {
  ImportHelper, ImportDataInterface, ImportPersonInterface, ImportDonationInterface
  , ImportFundDonationInterface, ImportGroupInterface, ImportGroupMemberInterface, ImportHouseholdInterface
} from "../ImportHelper";
import { DataSourceType as Source } from "../../types";
import type { ContactInfoInterface, NameInterface } from "..";
import { isDayFirst, isMonthFirst, readTables, Row, Table, toDay } from "../Tables";
import { ADDRESSES, Columns, GIFT, GROUP, KNOWN_COLUMNS, NOTE, PERSON, Platform, PLATFORMS } from "../PlatformColumns";
import { readPhotos } from "../ZipPhotos";
import { Locale } from "../Locale";

const DATES = [...PERSON.birth, ...PERSON.anniversary, ...GIFT.date, ...NOTE.date];
const has = (table: Table, names: string[]) => names.some(n => table.columns.includes(n));
const pick = (row: Row, names: string[] = []) => {
  for (const name of names) if (row[name]) return row[name];
  return "";
};
const same = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
const isYes = (text: string) => ["true", "yes", "y", "1", "child"].includes(text.toLowerCase());

const kindOf = (table: Table, platform: Platform) => {
  if (platform.tagWorkbook && /tag/i.test(table.file) && table.sheet) return "tag";
  if (has(table, GIFT.amount) && has(table, GIFT.date)) return "gifts";
  if (has(table, NOTE.content) && has(table, NOTE.date) && has(table, PERSON.id)) return "notes";
  if (has(table, GROUP) && (has(table, PERSON.id) || has(table, PERSON.first))) return "groups";
  if (has(table, PERSON.first) || has(table, PERSON.last) || table.columns.includes("fullname")) return "people";
  return undefined;
};

const GENDERS: Record<string, string> = { m: "Male", f: "Female" };
const splitName = (full: string) => {
  const [last, rest] = full.split(/,\s*/, 2);
  if (rest) return { first: rest, last };
  const words = full.split(/\s+/);
  return { first: words.slice(0, -1).join(" ") || full, last: words.length > 1 ? words[words.length - 1] : "" };
};

// "General Fund (160.00), Missions (40.00)" is one gift to two funds. Anything that does not add up is a fund's name.
const splitFunds = (cell: string, amount: number) => {
  const parts = Array.from(cell.matchAll(/\s*(.+?)(?:\s*\((-?\$?-?[\d,]+(?:\.\d{1,2})?)\)|:\s*(-?\$?-?\d[\d,]*(?:\.\d{1,2})?))\s*(?:[,;]|$)/g), m => ({ whole: m[0], fund: m[1], amount: cents((m[2] || m[3]).replace(/^\$-/, "-$")) }));
  const complete = parts.length && parts.map(p => p.whole).join("") === cell && parts.reduce((sum, p) => sum + p.amount, 0) === cents(amount);
  return complete ? parts.map(p => ({ fund: p.fund, amount: p.amount / 100 })) : [{ fund: cell, amount }];
};

const CURRENCIES: Record<string, string> = { "CA$": "CAD", "C$": "CAD", "A$": "AUD", "AU$": "AUD", "NZ$": "NZD", "£": "GBP", "€": "EUR" };
const money = (text: string) => {
  const symbol = /^[(-]?\s*([A-Z]{0,2}[$£€])/.exec(text)?.[1] || "";
  let plainAmount = text.replace(symbol, "").replace(/\s/g, "");
  // Excel can store 33.34 as 33.339999999999996.
  if (/^-?\d+\.\d{8,}$/.test(plainAmount)) plainAmount = Number(plainAmount).toFixed(2);
  return { amount: plainAmount, currency: CURRENCIES[symbol] };
};

const readPlatform = async (file: File, source: string): Promise<ImportDataInterface> => {
  const platform = PLATFORMS[source as Source];
  const { tables, zip } = await readTables(file, KNOWN_COLUMNS);
  const data = {
    people: [],
    households: [],
    campuses: [],
    services: [],
    serviceTimes: [],
    groupServiceTimes: [],
    groups: [],
    groupMembers: [],
    visits: [],
    sessions: [],
    visitSessions: [],
    batches: [],
    donations: [],
    funds: [],
    fundDonations: [],
    forms: [],
    questions: [],
    formSubmissions: [],
    answers: [],
    notes: [],
    notices: [],
    ignoredColumns: []
  } as unknown as ImportDataInterface;

  const byKind = new Map<string, Table[]>();
  for (const table of tables) {
    const kind = kindOf(table, platform);
    if (kind) byKind.set(kind, [...(byKind.get(kind) || []), table]);
    else if (table.rows.length) data.notices.push(Locale.label("notices.unknownTable", "{file} has no people, groups or gifts that B1 can read, so it was skipped.", { file: table.sheet && tables.filter(t => t.file === table.file).length > 1 ? `${table.file} (${table.sheet})` : table.file }));
  }
  const of = (kind: string) => byKind.get(kind) || [];

  // A church writes every date the same way, so one file can settle the order for the others.
  const dates = tables.flatMap(t => t.rows.flatMap(row => DATES.map(column => row[column]).filter(Boolean)));
  const dayFirst = isDayFirst(dates);
  const unsettled = platform.dayFirst !== undefined && !dayFirst && dates.find(d => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(d)) && !isMonthFirst(dates);
  const order = dayFirst || (!!unsettled && platform.dayFirst);
  if (unsettled) data.notices.push(Locale.label("notices.dateOrder", "Dates such as {sample} were read as day, month, year. Check a few in the preview.", { sample: dates.find(d => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(d)) }));

  loadPeople(of("people"), platform, data, order);
  if (zip) await readPhotos(zip, data.people);
  const match = matcher(data);
  loadGroups(of("groups"), of("tag"), data, match);
  loadGifts(of("gifts"), platform, data, match, order);
  loadNotes(of("notes"), data, order);
  if (!data.people.length && !data.donations.length && !data.groups.length) {
    throw new Error(Locale.label("errors.noPlatformRecords", "No people, groups or gifts were found. Export people with first and last names, and gifts with a date and amount, and keep the header row."));
  }
  return data;
};

const loadPeople = (tables: Table[], platform: Platform, data: ImportDataInterface, dayFirst: boolean) => {
  const special = new Set(Object.values(platform.person || {}).flat());
  const columns = { ...Object.fromEntries(Object.entries(PERSON).map(([field, names]) => [field, names.filter(n => !special.has(n))])), ...platform.person };
  const households = new Map<string, ImportHouseholdInterface>();
  const named = new Set<ImportHouseholdInterface>();
  const seen = new Set<string>();
  const primaries = new Set<string>();
  const ignored = new Set<string>();
  let nameless = 0;
  let badDates = 0;

  for (const table of tables) {
    table.rows.forEach((row, i) => {
      const value: Record<string, string> = Object.fromEntries(Object.entries(columns).map(([field, names]) => [field, pick(row, names)]));
      if (!value.first && !value.last && value.full) Object.assign(value, splitName(value.full));
      if (!value.first && !value.last) { nameless++; return; }
      const importKey = value.id || `row-${data.people.length + 1}`;
      // A report can repeat a person, once for each address or group.
      const repeat = [importKey, same(value.first), same(value.last)].join("|");
      if (value.id && seen.has(repeat)) return;
      seen.add(repeat);

      const addressColumns = ADDRESSES.find(set => pick(row, set.address1) || pick(row, set.city)) || ADDRESSES[0];
      const address = Object.fromEntries(Object.entries(addressColumns).map(([field, names]) => [field, pick(row, names)]));
      const day = (text: string) => {
        const result = toDay(text, dayFirst);
        if (text && !result) badDates++;
        return result;
      };
      const familyId = value.familyId && same(value.familyId);
      const householdKey = familyId ? "family-" + familyId : "single-" + importKey;
      const person = {
        importKey,
        name: { first: value.first, last: value.last, middle: value.middle, nick: value.nick, prefix: value.prefix, suffix: value.suffix, display: `${value.first} ${value.last}`.trim() } as NameInterface,
        contactInfo: { ...address, homePhone: value.home, mobilePhone: value.mobile, workPhone: value.work, email: value.email } as ContactInfoInterface,
        birthDate: day(value.birth),
        anniversary: day(value.anniversary),
        gender: GENDERS[value.gender.toLowerCase()] || value.gender || undefined,
        maritalStatus: value.marital || undefined,
        // An inactive profile is worth more to know than its membership.
        membershipStatus: row.status?.toLowerCase() === "inactive" ? row.status : value.membership || undefined,
        householdRole: value.role || (isYes(value.child) ? "Child" : undefined),
        householdKey,
        grade: value.grade || undefined,
        school: value.school || undefined,
        nametagNotes: value.notes || undefined
      } as unknown as ImportPersonInterface;
      if (/^https?:\/\//.test(value.photo)) Object.assign(person, { photo: value.photo, photoUpdated: new Date() });
      // TouchPoint calls both spouses a primary adult.
      if (/^primary adult$/i.test(value.role)) {
        person.householdRole = primaries.has(householdKey) ? "Spouse" : "Head";
        primaries.add(householdKey);
      }
      data.people.push(person);

      const isHead = ImportHelper.toHouseholdRole(person.householdRole) === "Head";
      if (!households.has(householdKey)) {
        households.set(householdKey, { importKey: householdKey, name: "" });
        data.households.push(households.get(householdKey));
      }
      const household = households.get(householdKey);
      if (value.familyName) { household.name = value.familyName; named.add(household); } else if (!named.has(household) && (isHead || !household.name)) household.name = value.last || value.first;

      const saved = new Set([...Object.values(value), ...Object.values(address), person.membershipStatus].filter(Boolean));
      table.columns.forEach((column, c) => {
        const cell = row[column];
        if (!cell || ["false", "no"].includes(cell.toLowerCase())) return;
        // A column is only lost when its value is not already saved from another column.
        if (!KNOWN_COLUMNS.has(column) || !saved.has(cell)) ignored.add(table.headers[c] || String(i));
      });
    });
  }
  data.ignoredColumns = [...ignored];
  if (nameless) data.notices.push(Locale.label("notices.nameless", "People rows skipped because they have no name: {count}.", { count: nameless }));
  if (badDates) data.notices.push(Locale.label("notices.badDates", "{count} birthdays or anniversaries are not full dates and were left blank.", { count: badDates }));
};

type Match = (id: string, name: { first: string, last: string }, email: string) => ImportPersonInterface | undefined;

// Finds the person a row is about. A name or email shared by several people is never guessed.
const matcher = (data: ImportDataInterface): Match => {
  const index = new Map<string, Set<ImportPersonInterface>>();
  const add = (key: string, person: ImportPersonInterface) => { if (!index.has(key)) index.set(key, new Set()); index.get(key).add(person); };
  let indexed = 0;
  return (id, name, email) => {
    for (; indexed < data.people.length; indexed++) {
      const p = data.people[indexed];
      add("id|" + p.importKey, p);
      for (const first of [p.name.first, p.name.nick]) if (first && p.name.last) add(`name|${same(first)}|${same(p.name.last)}`, p);
      if (p.contactInfo?.email) add("email|" + same(p.contactInfo.email), p);
    }
    if (id) return [...(index.get("id|" + id) || [])][0];
    const named = [...(index.get(`name|${same(name.first)}|${same(name.last)}`) || [])];
    if (named.length === 1) return named[0];
    const mailed = email ? [...(index.get("email|" + same(email)) || [])] : [];
    if (named.length) {
      const both = named.filter(p => mailed.includes(p));
      return both.length === 1 ? both[0] : undefined;
    }
    return mailed.length === 1 && !name.first && !name.last ? mailed[0] : undefined;
  };
};

const nameIn = (row: Row, columns: Columns) => {
  const name = { first: pick(row, columns.first), last: pick(row, columns.last) };
  const full = pick(row, columns.full);
  return name.first || name.last || !full ? name : splitName(full);
};

const loadGroups = (tables: Table[], tags: Table[], data: ImportDataInterface, match: Match) => {
  const groups = new Map<string, ImportGroupInterface>();
  const members = new Set<string>();
  let missing = 0;
  const add = (groupName: string, row?: Row) => {
    if (!groups.has(groupName)) {
      const key = String(groups.size + 1);
      groups.set(groupName, { importKey: key, id: key, name: groupName, trackAttendance: false, parentPickup: false, serviceTimeKey: null, startDate: null, endDate: null } as ImportGroupInterface);
      data.groups.push(groups.get(groupName));
    }
    if (!row) return;
    const id = pick(row, PERSON.id);
    const name = nameIn(row, PERSON);
    if (!id && !name.first && !name.last) return;
    const person = match(id, name, pick(row, PERSON.email));
    if (!person && !id) { missing++; return; }
    const group = groups.get(groupName);
    const personKey = person?.importKey || id;
    if (members.has(group.importKey + "|" + personKey)) return;
    members.add(group.importKey + "|" + personKey);
    data.groupMembers.push({ groupKey: group.importKey, personKey, groupId: group.importKey, personId: personKey } as ImportGroupMemberInterface);
  };
  for (const table of tags) { add(table.sheet); table.rows.forEach(row => add(table.sheet, row)); }
  for (const table of tables) for (const row of table.rows) { const name = pick(row, GROUP); if (name) add(name, row); }
  if (missing) data.notices.push(Locale.label("notices.unmatchedMembers", "{count} group members do not match one person by name and were skipped. Include the person ID column to keep them.", { count: missing }));
};

// Money that never arrived.
const VOID_GIFT = /^(failed|declined|voided?|cancell?ed|refunded|disputed|balance adjustment)$/i;
const isVoid = (row: Row) => VOID_GIFT.test(pick(row, GIFT.status)) || /pledge|revers|returned/i.test(pick(row, GIFT.entry)) || GIFT.voided.some(column => row[column] && !/^(no|n|false|0)$/i.test(row[column]));

const loadGifts = (tables: Table[], platform: Platform, data: ImportDataInterface, match: Match, dayFirst: boolean) => {
  const byPayment = new Map<string, ImportDonationInterface>();
  const donors = new Map<string, ImportPersonInterface>();
  const heads = new Map<string, ImportPersonInterface>();
  for (const p of data.people) {
    if (!heads.has(p.householdKey) || ImportHelper.toHouseholdRole(p.householdRole) === "Head") heads.set(p.householdKey, p);
  }
  let voided = 0;
  let unknownDonors = 0;

  // A donor missing from the people file is added, so the gift keeps its giver.
  const donorOf = (row: Row) => {
    const id = pick(row, GIFT.person);
    const name = nameIn(row, GIFT);
    const email = pick(row, GIFT.email);
    // A household can be the giver, under its own ID.
    const head = heads.get("family-" + same(id));
    if (id && head && /household|family/i.test(pick(row, GIFT.donorType))) return head.importKey;
    if (/^anonymous$/i.test(`${name.first} ${name.last}`.trim())) return "";
    const found = match(id, name, email);
    if (found) return found.importKey;
    if (!name.first && !name.last) {
      if (!id && email) unknownDonors++;
      return id;
    }
    const payer = pick(row, GIFT.payer);
    const key = id || (payer && "payer-" + payer) || "donor-" + [same(name.first), same(name.last), same(email)].join("|");
    if (!donors.has(key)) {
      const person = { importKey: key, name: { ...name, display: `${name.first} ${name.last}`.trim() } as NameInterface, contactInfo: { email } as ContactInfoInterface, householdKey: "single-" + key } as ImportPersonInterface;
      donors.set(key, person);
      data.people.push(person);
      data.households.push({ importKey: person.householdKey, name: name.last || name.first });
    }
    return key;
  };

  const fundColumns = platform.fund || GIFT.fund;
  const lacks = (table: Table, ...names: string[][]) => table.rows.length > 0 && !names.flat().some(name => table.columns.includes(name));
  for (const table of tables) {
    if (lacks(table, fundColumns)) data.notices.push(Locale.label("notices.noFund", "No fund column was found in the giving file, so its gifts go to the General fund."));
    if (lacks(table, GIFT.person, GIFT.payer, GIFT.first, GIFT.last, GIFT.full, GIFT.email)) data.notices.push(Locale.label("notices.noDonor", "No donor column was found in the giving file, so its gifts are anonymous."));
    table.rows.forEach((row, i) => {
      const dateText = pick(row, GIFT.date);
      if (!dateText && Object.values(row).some(cell => /^(grand )?totals?:?$/i.test(cell))) return;
      if (isVoid(row)) { voided++; return; }
      const { amount: text, currency } = money(pick(row, GIFT.amount));
      if (!text) throw new Error(Locale.label("errors.missingAmount", "Missing giving amount at data row {row}", { row: i + 1 }));
      const amount = amountAt(text, i);
      const refund = pick(row, GIFT.refund);
      if (refund && amount > 0 && Math.abs(cents(money(refund).amount)) >= cents(amount)) { voided++; return; }
      const day = toDay(dateText, dayFirst);
      if (!day) throw new Error(Locale.label("errors.givingDate", "Invalid giving date at data row {row}", { row: i + 1 }));
      const personKey = donorOf(row);

      const batchId = pick(row, GIFT.batchId);
      const batchName = pick(row, GIFT.batch) || (batchId ? Locale.label("notices.batch", "Batch {number}", { number: batchId }) : Locale.label("notices.importBatch", "{platform} Import", { platform: platform.name }));
      // Weekly batches often share a name. Only their number tells them apart.
      const batchKey = batchId && "batch-" + batchId;
      let batch = batchKey ? data.batches.find(b => b.importKey === batchKey) : ImportHelper.getOrCreateBatch(data.batches, batchName, day);
      if (!batch) data.batches.push(batch = { importKey: batchKey, name: batchName, batchDate: day } as unknown as typeof batch);

      const subfund = pick(row, GIFT.subfund);
      const fundCell = pick(row, fundColumns) || "General";
      const splits = splitFunds(subfund && subfund !== fundCell ? `${fundCell} : ${subfund}` : fundCell, amount);

      // One payment to several funds can also be one row for each fund.
      const paymentId = pick(row, GIFT.id);
      const payment = paymentId && [paymentId, personKey, day].join("|");
      let gift = byPayment.get(payment);
      if (gift) gift.amount = (cents(gift.amount) + cents(amount)) / 100;
      else {
        gift = {
          importKey: String(data.donations.length + 1),
          batchKey: batch.importKey,
          personKey,
          personId: personKey,
          donationDate: day + "T00:00:00.000Z",
          amount,
          currency,
          method: pick(row, GIFT.method),
          methodDetails: pick(row, GIFT.check).replace(/^0+$/, ""),
          notes: pick(row, GIFT.notes)
        } as unknown as ImportDonationInterface;
        gift.person = data.people.find(p => p.importKey === personKey);
        data.donations.push(gift);
        if (payment) byPayment.set(payment, gift);
      }
      for (const split of splits) {
        const fund = ImportHelper.getOrCreateFund(data.funds, split.fund);
        gift.fund ??= fund;
        gift.fundKey ??= fund.importKey;
        data.fundDonations.push({ donationKey: gift.importKey, fundKey: fund.importKey, amount: split.amount } as ImportFundDonationInterface);
      }
    });
  }
  if (donors.size) data.notices.push(Locale.label("notices.addedDonors", "{count} donors are not in the people file, so they were added from the giving file.", { count: donors.size }));
  if (unknownDonors) data.notices.push(Locale.label("notices.unknownDonors", "Gifts made anonymous because they have an email but no name or matching person: {count}.", { count: unknownDonors }));
  if (voided) data.notices.push(Locale.label("notices.voided", "{count} failed, voided or refunded payments were skipped.", { count: voided }));
};

const loadNotes = (tables: Table[], data: ImportDataInterface, dayFirst: boolean) => {
  const people = new Set(data.people.map(p => p.importKey));
  for (const table of tables) {
    for (const row of table.rows) {
      const personKey = pick(row, PERSON.id);
      const content = pick(row, NOTE.content);
      if (!content || !people.has(personKey)) continue;
      const day = toDay(pick(row, NOTE.date), dayFirst);
      data.notes.push({ importKey: String(data.notes.length + 1), personKey, threadId: "person-" + personKey, confidential: isYes(pick(row, NOTE.isPrivate)), author: pick(row, NOTE.author), timeSent: day && day + "T12:00:00.000Z", content });
    }
  }
};

export default readPlatform;
