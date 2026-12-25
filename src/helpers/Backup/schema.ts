import { ImportHelper, type ImportDataInterface } from "../ImportHelper";

// The B1 backup file. deploy/backup-format.md documents it; update that page and FORMAT_VERSION with any change here.
// "B1TF". The server's own church files use a different id, so the two are never mistaken for each other.
export const APPLICATION_ID = 0x42315446;
export const FORMAT_VERSION = 2;

// date is stored and read as YYYY-MM-DD. day is stored the same way but read as a Date. datetime is ISO 8601 in UTC.
export type ColumnType = "text" | "integer" | "real" | "boolean" | "date" | "day" | "datetime" | "json" | "blob";
export type Cell = string | number | Uint8Array | null;
type Row = Record<string, unknown>;

export interface BackupTable {
  name: string;
  // Where the rows live in ImportDataInterface.
  data: keyof ImportDataInterface;
  columns: Record<string, ColumnType>;
  // Column -> property holding the source's own key for it, preferred over the property named like the column.
  keys?: Record<string, string>;
  // Column -> nested property.
  paths?: Record<string, string>;
}

const name = (part: string) => "name." + part;
const contact = (part: string) => "contactInfo." + part;

export const TABLES: BackupTable[] = [
  {
    name: "campuses",
    data: "campuses",
    keys: { id: "importKey" },
    columns: { id: "text", name: "text", address1: "text", address2: "text", city: "text", state: "text", zip: "text", timezone: "text", website: "text" }
  },
  { name: "services", data: "services", keys: { id: "importKey", campusId: "campusKey" }, columns: { id: "text", campusId: "text", name: "text" } },
  {
    name: "serviceTimes",
    data: "serviceTimes",
    keys: { id: "importKey", serviceId: "serviceKey" },
    columns: { id: "text", serviceId: "text", name: "text", dayOfWeek: "integer", startTime: "text", endTime: "text", checkinOpenMinutes: "integer", checkinCloseMinutes: "integer" }
  },
  { name: "households", data: "households", keys: { id: "importKey" }, columns: { id: "text", name: "text" } },
  {
    name: "people",
    data: "people",
    keys: { id: "importKey", householdId: "householdKey", campusId: "campusKey" },
    columns: {
      id: "text",
      householdId: "text",
      householdRole: "text",
      campusId: "text",
      displayName: "text",
      firstName: "text",
      middleName: "text",
      lastName: "text",
      nickName: "text",
      prefix: "text",
      suffix: "text",
      birthDate: "date",
      anniversary: "date",
      gender: "text",
      maritalStatus: "text",
      membershipStatus: "text",
      grade: "text",
      school: "text",
      donorNumber: "text",
      nametagNotes: "text",
      optedOut: "boolean",
      disablePrivateMessages: "boolean",
      email: "text",
      homePhone: "text",
      mobilePhone: "text",
      workPhone: "text",
      address1: "text",
      address2: "text",
      city: "text",
      state: "text",
      zip: "text"
    },
    paths: {
      displayName: name("display"),
      firstName: name("first"),
      middleName: name("middle"),
      lastName: name("last"),
      nickName: name("nick"),
      prefix: name("prefix"),
      suffix: name("suffix"),
      email: contact("email"),
      homePhone: contact("homePhone"),
      mobilePhone: contact("mobilePhone"),
      workPhone: contact("workPhone"),
      address1: contact("address1"),
      address2: contact("address2"),
      city: contact("city"),
      state: contact("state"),
      zip: contact("zip")
    }
  },
  { name: "personFields", data: "personFields", keys: { id: "importKey" }, columns: { id: "text", name: "text", fieldType: "text", choices: "text", sort: "integer" } },
  { name: "personFieldValues", data: "personFieldValues", keys: { personId: "personKey" }, columns: { personId: "text", fieldName: "text", value: "text" } },
  {
    name: "householdPickupPeople",
    data: "householdPickupPeople",
    keys: { id: "importKey", householdId: "householdKey", personId: "personKey" },
    columns: { id: "text", householdId: "text", personId: "text", name: "text", relationship: "text", status: "text", notes: "text", photoUrl: "text" }
  },
  {
    name: "notes",
    data: "notes",
    keys: { id: "importKey", personId: "personKey" },
    columns: { id: "text", personId: "text", threadId: "text", confidential: "boolean", author: "text", timeSent: "datetime", content: "text" }
  },
  {
    name: "groups",
    data: "groups",
    keys: { id: "importKey", campusId: "campusKey" },
    paths: { labels: "labelArray" },
    columns: {
      id: "text",
      campusId: "text",
      categoryName: "text",
      name: "text",
      about: "text",
      photoUrl: "text",
      slug: "text",
      tags: "text",
      labels: "json",
      meetingTime: "text",
      meetingLocation: "text",
      joinPolicy: "text",
      trackAttendance: "boolean",
      attendanceReminders: "boolean",
      parentPickup: "boolean",
      printNametag: "boolean",
      discussionsEnabled: "boolean",
      announcementsEnabled: "boolean",
      archived: "boolean",
      publicRoster: "boolean",
      confidential: "boolean",
      minAgeMonths: "integer",
      maxAgeMonths: "integer",
      minGrade: "text",
      maxGrade: "text",
      capacity: "integer",
      guestCapacity: "integer",
      checkinClosed: "boolean",
      volunteerRatio: "real",
      minVolunteers: "integer"
    }
  },
  { name: "groupServiceTimes", data: "groupServiceTimes", keys: { groupId: "groupKey", serviceTimeId: "serviceTimeKey" }, columns: { groupId: "text", serviceTimeId: "text" } },
  { name: "groupMembers", data: "groupMembers", keys: { groupId: "groupKey", personId: "personKey" }, columns: { groupId: "text", personId: "text", leader: "boolean" } },
  { name: "sessions", data: "sessions", keys: { id: "importKey", groupId: "groupKey", serviceTimeId: "serviceTimeKey" }, columns: { id: "text", groupId: "text", serviceTimeId: "text", sessionDate: "day", notes: "text" } },
  {
    name: "visits",
    data: "visits",
    keys: { id: "importKey", personId: "personKey", serviceId: "serviceKey", groupId: "groupKey" },
    columns: { id: "text", personId: "text", serviceId: "text", groupId: "text", visitDate: "day", checkinTime: "datetime", checkinType: "text" }
  },
  { name: "visitSessions", data: "visitSessions", keys: { visitId: "visitKey", sessionId: "sessionKey" }, columns: { visitId: "text", sessionId: "text" } },
  { name: "funds", data: "funds", keys: { id: "importKey" }, columns: { id: "text", name: "text", description: "text", taxDeductible: "boolean", visible: "boolean" } },
  { name: "donationBatches", data: "batches", keys: { id: "importKey" }, columns: { id: "text", name: "text", batchDate: "date" } },
  {
    name: "donations",
    data: "donations",
    keys: { id: "importKey", batchId: "batchKey", personId: "personKey" },
    columns: { id: "text", batchId: "text", personId: "text", donationDate: "date", amount: "real", currency: "text", method: "text", methodDetails: "text", notes: "text", memo: "text", status: "text", transactionId: "text" }
  },
  { name: "fundDonations", data: "fundDonations", keys: { donationId: "donationKey", fundId: "fundKey" }, columns: { donationId: "text", fundId: "text", amount: "real" } },
  {
    name: "campaigns",
    data: "campaigns",
    keys: { id: "importKey", fundId: "fundKey" },
    columns: { id: "text", fundId: "text", name: "text", description: "text", goalAmount: "real", startDate: "date", endDate: "date", showPublic: "boolean", allowSelfPledge: "boolean" }
  },
  { name: "pledges", data: "pledges", keys: { id: "importKey", campaignId: "campaignKey", personId: "personKey" }, columns: { id: "text", campaignId: "text", personId: "text", amount: "real" } },
  { name: "recurringGifts", data: "recurringGifts", keys: { id: "importKey", personId: "personKey" }, columns: { id: "text", personId: "text", provider: "text", customerId: "text", currency: "text" } },
  { name: "recurringGiftFunds", data: "recurringGiftFunds", keys: { recurringGiftId: "recurringGiftKey", fundId: "fundKey" }, columns: { recurringGiftId: "text", fundId: "text", amount: "real" } },
  {
    name: "forms",
    data: "forms",
    keys: { id: "importKey", groupId: "groupKey" },
    columns: {
      id: "text",
      groupId: "text",
      name: "text",
      contentType: "text",
      description: "text",
      restricted: "boolean",
      accessStartTime: "datetime",
      accessEndTime: "datetime",
      archived: "boolean",
      thankYouMessage: "text",
      displayMode: "text",
      autoCreatePerson: "boolean",
      followUpSubject: "text",
      followUpBody: "text",
      photoUrl: "text"
    }
  },
  {
    name: "questions",
    data: "questions",
    keys: { id: "questionKey", formId: "formKey", parentId: "parentKey" },
    columns: { id: "text", formId: "text", parentId: "text", title: "text", description: "text", fieldType: "text", placeholder: "text", sort: "integer", required: "boolean", choices: "json", showIf: "json" }
  },
  { name: "formSubmissions", data: "formSubmissions", keys: { id: "importKey", formId: "formKey", contentId: "personKey" }, columns: { id: "text", formId: "text", contentType: "text", contentId: "text", submissionDate: "datetime" } },
  { name: "answers", data: "answers", keys: { formSubmissionId: "formSubmissionKey", questionId: "questionKey" }, columns: { formSubmissionId: "text", questionId: "text", value: "text" } },
  {
    name: "lists",
    data: "lists",
    keys: { id: "importKey" },
    columns: { id: "text", name: "text", category: "text", scope: "text", householdInclusion: "text", autoRefresh: "boolean", notifyOnChange: "boolean", rules: "json", actions: "json", conditions: "json" }
  }
];

// Tables that hold something other than imported rows.
export const PHOTOS = { name: "photos", columns: { personId: "text", contentType: "text", data: "blob" } as Record<string, ColumnType> };
// Pictures of anything other than a person: groups, pickup contacts and forms.
export const IMAGES = { name: "images", since: 2, columns: { recordType: "text", recordId: "text", contentType: "text", data: "blob" } as Record<string, ColumnType> };
export const META = { name: "meta", columns: { key: "text", value: "text" } as Record<string, ColumnType> };
export const OMISSIONS = { name: "omissions", columns: { description: "text" } as Record<string, ColumnType> };
// since is the first format version with that table.
interface AnyTable { name: string, since?: number, columns: Record<string, ColumnType> }
export const ALL_TABLES: AnyTable[] = [META, OMISSIONS, ...TABLES, PHOTOS, IMAGES];
export const tablesIn = (version: number) => ALL_TABLES.filter(table => (table.since || 1) <= version);

const SQL_TYPES: Record<ColumnType, string> = { text: "TEXT", integer: "INTEGER", real: "REAL", boolean: "INTEGER", date: "TEXT", day: "TEXT", datetime: "TEXT", json: "TEXT", blob: "BLOB" };
export const createTableSql = (table: { name: string, columns: Record<string, ColumnType> }) =>
  `CREATE TABLE "${table.name}" (${Object.entries(table.columns).map(([column, type]) => `"${column}" ${SQL_TYPES[type]}`).join(", ")}) STRICT`;

const encode = (type: ColumnType, value: unknown): Cell => {
  if (value === undefined || value === null || value === "") return null;
  switch (type) {
    case "integer":
    case "real": {
      const n = Number(value);
      if (!Number.isFinite(n)) return null;
      return type === "integer" ? Math.trunc(n) : n;
    }
    case "boolean": return value === true || value === 1 || value === "1" || String(value).toLowerCase() === "true" ? 1 : 0;
    case "date":
    case "day": return ImportHelper.toDateOnly(value as string | Date) || String(value);
    case "datetime": {
      const date = new Date(value as string | Date);
      return isNaN(date.getTime()) ? null : date.toISOString();
    }
    case "json": return JSON.stringify(value);
    default: return String(value);
  }
};

const decode = (type: ColumnType, value: unknown): unknown => {
  if (value === null || value === undefined) return undefined;
  switch (type) {
    case "boolean": return value === 1;
    case "day":
    case "datetime": {
      const date = new Date(value as string);
      return isNaN(date.getTime()) ? undefined : date;
    }
    case "json": try { return JSON.parse(value as string); } catch { return undefined; }
    default: return value;
  }
};

export const encodeRow = (table: BackupTable, row: object): Cell[] => Object.entries(table.columns).map(([column, type]) => {
  const source = row as Row;
  const key = table.keys?.[column];
  if (key) return encode(type, source[key] || source[column]);
  const path = table.paths?.[column];
  return encode(type, path ? path.split(".").reduce<unknown>((value, part) => (value as Row)?.[part], source) : source[column]);
});

export const decodeRow = (table: BackupTable, cells: unknown[]): Row => {
  const row: Row = table.data === "people" ? { name: {}, contactInfo: {} } : {};
  Object.entries(table.columns).forEach(([column, type], i) => {
    const value = decode(type, cells[i]);
    if (value === undefined) return;
    const path = (table.keys?.[column] || table.paths?.[column] || column).split(".");
    const target = path.length > 1 ? row[path[0]] as Row : row;
    target[path[path.length - 1]] = value;
  });
  return row;
};
