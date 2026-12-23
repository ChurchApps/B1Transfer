import Papa from "papaparse";
import { DataSourceType as Source } from "../types";
import { Locale } from "./Locale";

export async function detectSource(file: File): Promise<Source> {
  if (/\.xlsx?$/i.test(file.name)) return Source.CUSTOM_CSV;
  if (/\.(sqlite3?|db)$/i.test(file.name)) return Source.B1_SQLITE;
  if (/\.csv$/i.test(file.name)) {
    const header = Papa.parse<string[]>(await file.slice(0, 65536).text(), { preview: 1, skipEmptyLines: true }).data[0] || [];
    const has = (...keys: string[]) => keys.every(key => header.includes(key));
    if (has("Individual ID", "Family ID", "Last Name") || has("Individual ID", "Transaction Date", "Amount")) return Source.CCB_CSV;
    if (has("individual_id", "first_name", "last_name") || has("individual_id", "fund_name", "amount")) return Source.TITHELY_CSV;
    if (has("Person ID", "First Name", "Last Name", "Household ID")) return Source.PLANNING_CENTER_ZIP;
    return Source.CUSTOM_CSV;
  }
  if (/\.zip$/i.test(file.name)) {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const names = Object.keys(zip.files);
    // Planning Center exports from this app also use the native people.csv filename.
    const people = zip.file("people.csv");
    let planning = false;
    if (people) {
      const header = Papa.parse<string[]>(await people.async("string"), { preview: 1 }).data[0] || [];
      planning = header.includes("Person ID") && header.includes("Last Name");
    }
    const options: Source[] = [];
    if (names.some(name => !(planning && name === "people.csv") && /^(people|services|groups|donations|attendance|forms|funds|lists)\.csv$/.test(name))) options.push(Source.B1_ZIP);
    if (names.some(name => /(^|\/)[^/.]*people[^/]*\.xlsx?$/i.test(name))) options.push(Source.BREEZE_ZIP);
    if (planning || names.some(name => /export[^/]*\.csv$/i.test(name))) options.push(Source.PLANNING_CENTER_ZIP);
    if (options.length === 1) return options[0];
  }
  throw new Error(Locale.label("errors.unknownFormat", "Unable to identify a single supported format. Select a source manually."));
}
