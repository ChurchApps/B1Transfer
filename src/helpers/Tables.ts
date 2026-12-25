import Papa from "papaparse";
import { Locale } from "./Locale";
import { UploadHelper } from "./UploadHelper";

// One sheet or CSV from an export. Columns are matched by a plain form of their header, so
// "First Name", "first_name" and "FIRST NAME" are the same column.
export interface Table { file: string, sheet?: string, headers: string[], columns: string[], rows: Row[] }
export type Row = Record<string, string>;

const plain = (header: unknown) => String(header ?? "").toLowerCase().replace(/[^a-z0-9#]+/g, "");
// Some reports print a title above the header.
const TITLE_ROWS = 10;

// Excel saves a plain CSV in the Windows alphabet, not UTF-8.
export const decode = (bytes: Uint8Array) => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }
};

const toTable = (file: string, cells: unknown[][], known: Set<string>, sheet?: string): Table => {
  const lines = cells.map(line => line.map(cell => String(cell ?? "").trim()));
  const score = (line: string[]) => new Set(line.map(plain).filter(c => known.has(c))).size;
  const scores = lines.slice(0, TITLE_ROWS).map(score);
  const top = Math.max(0, scores.indexOf(Math.max(...scores)));
  const headers = lines[top] || [];
  const columns = headers.map(plain);
  const rows: Row[] = [];
  for (const line of lines.slice(top + 1)) {
    if (!line.some(Boolean)) continue;
    if (line.slice(headers.length).some(Boolean)) throw new Error(Locale.label("errors.malformedFile", "{file} has malformed columns.", { file }));
    const row: Row = {};
    // An export can repeat a column, with only one copy filled in.
    columns.forEach((column, i) => { if (column) row[column] ||= line[i] || ""; });
    rows.push(row);
  }
  return { file, sheet, headers, columns, rows };
};

const readFile = async (name: string, bytes: Uint8Array<ArrayBuffer>, known: Set<string>): Promise<Table[]> => {
  if (/\.xlsx?$/i.test(name)) {
    const sheets = await UploadHelper.readCells(bytes);
    return Object.entries(sheets).map(([sheet, cells]) => toTable(name, cells, known, sheet));
  }
  return [toTable(name, Papa.parse<string[]>(decode(bytes).replace(/^\uFEFF/, ""), { skipEmptyLines: "greedy" }).data, known)];
};

// Reads a CSV, an Excel workbook, or every CSV and workbook in a ZIP.
export const readTables = async (file: File, known: Set<string>) => {
  if (/\.(csv|txt|xlsx?)$/i.test(file.name || "")) return { tables: await readFile(file.name, new Uint8Array(await file.arrayBuffer()), known), zip: undefined };
  const zip = await UploadHelper.readZip(file);
  const entries = Object.values(zip.files).filter(entry => !entry.dir && /\.(csv|xlsx?)$/i.test(entry.name) && !/(^|\/)(\.|~\$|__MACOSX)/.test(entry.name));
  const tables: Table[] = [];
  for (const entry of entries) tables.push(...await readFile(entry.name.split("/").pop(), new Uint8Array(await entry.async("arraybuffer")), known));
  return { tables, zip };
};

const MONTHS = [
  "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"
];

// Whether 1/2/2020 style dates start with the day. One day above 12 settles it.
export const isDayFirst = (values: string[]) => values.some(v => +(/^(\d{1,2})[/.-]\d{1,2}[/.-]\d{2,4}/.exec(v)?.[1] || 0) > 12);
export const isMonthFirst = (values: string[]) => values.some(v => +(/^\d{1,2}[/.-](\d{1,2})[/.-]\d{2,4}/.exec(v)?.[1] || 0) > 12);

// Returns YYYY-MM-DD, or undefined when the text is not a full date.
export const toDay = (text: string, dayFirst = false): string | undefined => {
  let y: number, m: number, d: number;
  let parts: RegExpExecArray;
  if ((parts = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?!\d)/.exec(text))) [y, m, d] = parts.slice(1).map(Number);
  else if ((parts = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/.exec(text))) {
    [m, d, y] = parts.slice(1).map(Number);
    if (dayFirst) [m, d] = [d, m];
  } else if ((parts = /^(?:[a-z]+,\s*)?(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,})\.?,?[\s-]+(\d{4}|\d{2})(?!\d)/i.exec(text))) [d, m, y] = [+parts[1], MONTHS.indexOf(parts[2].slice(0, 3).toLowerCase()) + 1, +parts[3]];
  else if ((parts = /^(?:[a-z]+,\s*)?([a-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/i.exec(text))) [m, d, y] = [MONTHS.indexOf(parts[1].slice(0, 3).toLowerCase()) + 1, +parts[2], +parts[3]];
  else return undefined;
  // Exports hold birthdays and past gifts, so a short year is never in the future.
  if (y < 100) y += 2000 + y > new Date().getFullYear() ? 1900 : 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  return m >= 1 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : undefined;
};
