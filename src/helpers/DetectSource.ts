import { DataSourceType as Source } from "../types";
import { KNOWN_COLUMNS } from "./PlatformColumns";
import { readTables, Table } from "./Tables";
import { Locale } from "./Locale";

// Columns that only one platform uses, in the order they are checked.
const platformOf = ({ headers, columns }: Table): Source | undefined => {
  const has = (...names: string[]) => names.every(name => columns.includes(name));
  if (headers.includes("individual_id") || has("coveredfees") || has("gross", "createdatdate") || has("locationname", "fundname")) return Source.TITHELY_CSV;
  if (headers.includes("Individual_ID") || headers.includes("Contributor_ID")) return Source.FELLOWSHIP_ONE;
  if (has("breezeid") || has("paymentid", "funds")) return Source.BREEZE_ZIP;
  if (has("peopleid") || has("creditgiverid")) return Source.TOUCHPOINT;
  if (has("indvid") || has("homeemailaddr") || has("fulltype", "postdate")) return Source.ACS;
  if (has("userid", "firstname")) return Source.SHELBY_NEXT;
  if (has("donorid", "grossamount")) return Source.SUBSPLASH;
  if (has("payerid", "receivedon")) return Source.CCB_CSV;
  if (has("paytype", "batchdate")) return Source.SERVANT_KEEPER;
  if (has("giftdate", "voided")) return Source.REALM;
  if (has("person", "receiptname") || has("primaryspousefullnames") || has("peoplecategory")) return Source.ELVANTO;
  if (has("individualid", "individualstatus") || has("individualid", "primaryemail", "familyid") || has("addressline1primary")) return Source.REALM;
  if (has("individualid", "familyid") && ["weddingdate", "baptizeddate", "datejoined"].some(name => has(name))) return Source.SERVANT_KEEPER;
  if (has("indid") || has("coacategory") || has("individualid", "familyid") || has("individualid", "transactiondate")) return Source.CCB_CSV;
  if (has("personid", "householdid") || has("personid", "givenname")) return Source.PLANNING_CENTER_ZIP;
  return undefined;
};

export async function detectSource(file: File): Promise<Source> {
  if (/\.(sqlite3?|db)$/i.test(file.name)) return Source.B1_SQLITE;
  const { tables, zip } = await readTables(file, KNOWN_COLUMNS);
  const found = new Set(tables.map(platformOf).filter(Boolean));
  if (found.size === 1) return [...found][0];
  if (!zip && !found.size) return Source.CUSTOM_CSV;
  if (zip && !found.size) {
    // Nothing in the columns names a platform, so go by the file names.
    const names = Object.keys(zip.files);
    const options: Source[] = [];
    if (names.some(name => /^(people|services|groups|donations|attendance|forms|funds|lists)\.csv$/.test(name))) options.push(Source.B1_ZIP);
    if (names.some(name => /(^|\/)[^/.]*people[^/]*\.xlsx?$/i.test(name))) options.push(Source.BREEZE_ZIP);
    if (names.some(name => /export[^/]*\.csv$/i.test(name))) options.push(Source.PLANNING_CENTER_ZIP);
    if (options.length === 1) return options[0];
  }
  throw new Error(Locale.label("errors.unknownFormat", "Unable to identify a single supported format. Select a source manually."));
}
