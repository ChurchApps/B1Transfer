import { DataSourceType as Format } from "../types";

export const key = "b1.transfer.recent.v1";
interface Entry { date: string, from: string, to: string, result: string }
export function read(): Entry[] {
  try {
    const items = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(items) ? items.filter(i => i && ["date", "from", "to", "result"].every(k => typeof i[k] === "string")).slice(0, 20) : [];
  } catch { return []; }
}
const label = (format: string) => ({
  [Format.B1_DB]: "B1 Database",
  [Format.B1_SQLITE]: "B1 Backup",
  [Format.B1_ZIP]: "B1 ZIP",
  [Format.TITHELY_CSV]: "Tithe.ly",
  [Format.CCB_CSV]: "CCB",
  [Format.PLANNING_CENTER_ZIP]: "Planning Center",
  [Format.BREEZE_ZIP]: "Breeze",
  [Format.ELVANTO]: "Elvanto",
  [Format.FELLOWSHIP_ONE]: "FellowshipOne",
  [Format.REALM]: "Realm",
  [Format.SERVANT_KEEPER]: "Servant Keeper",
  [Format.ACS]: "ACS",
  [Format.SHELBY_NEXT]: "ShelbyNext",
  [Format.SUBSPLASH]: "Subsplash",
  [Format.TOUCHPOINT]: "TouchPoint",
  [Format.CUSTOM_CSV]: "Spreadsheet"
})[format as Format];
export function recordTransfer(from: string, to: string, result: string) {
  const item = { date: new Date().toISOString(), from: label(from), to: label(to), result };
  try { localStorage.setItem(key, JSON.stringify([item, ...read()].slice(0, 20))); } catch { /* Storage is optional. */ }
}
