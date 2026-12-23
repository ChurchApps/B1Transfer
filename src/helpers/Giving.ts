import type { ImportDataInterface as Data } from "./ImportHelper";
import { Locale } from "./Locale";

// Parse decimal strings before conversion to avoid rounding malformed input into a valid gift.
export function cents(value: unknown): number {
  const raw = String(value ?? "").trim();
  const accounting = raw.startsWith("(") && raw.endsWith(")");
  const text = accounting ? "-" + raw.slice(1, -1) : raw;
  const parts = /^([+-]?)\$?((?:\d{1,3}(?:,\d{3})+|\d+)?)(?:\.(\d{1,2}))?$/.exec(text);
  if (!parts || (!parts[2] && !parts[3])) return NaN;
  const n = Number(parts[2].replace(/,/g, "")) * 100 + Number((parts[3] || "").padEnd(2, "0"));
  return Number.isSafeInteger(n) ? (parts[1] === "-" ? -n : n) : NaN;
}

export function amountAt(value: unknown, index: number) {
  const n = cents(value);
  if (!Number.isFinite(n)) throw new Error(Locale.label("errors.givingAmount", "Invalid giving amount at data row {row}. Use a decimal point and at most two decimal places.", { row: index + 1 }));
  return n / 100;
}

export const currencyName = (currency: string) => (currency === "Unspecified" ? Locale.label("totals.noCurrency", "Unspecified") : currency);

// Totals are matched by their English key, so the key is translated only when shown.
export function totalName(key: string) {
  const split = key.indexOf(" · ");
  const bucket = key.slice(split + 3);
  const [, kind, value] = /^(Year|Donor|Batch|Status|Fund) ([^]*)$/.exec(bucket) || [];
  const name = () => {
    switch (kind || bucket) {
      case "Total": return Locale.label("totals.total", "Total");
      case "Anonymous": return Locale.label("totals.anonymous", "Anonymous");
      case "Negative adjustments": return Locale.label("totals.negative", "Negative adjustments");
      case "Split gifts": return Locale.label("totals.split", "Split gifts");
      case "Unallocated": return Locale.label("totals.unallocated", "Unallocated");
      case "Year": return Locale.label("totals.year", "Year {value}", { value });
      case "Donor": return Locale.label("totals.donor", "Donor {value}", { value });
      case "Batch": return value === "unassigned" ? Locale.label("totals.noBatch", "Batch unassigned") : Locale.label("totals.batch", "Batch {value}", { value });
      case "Status": return value === "complete" ? Locale.label("totals.complete", "Status complete") : Locale.label("totals.status", "Status {value}", { value });
      case "Fund": return Locale.label("totals.fund", "Fund {value}", { value });
      default: return bucket;
    }
  };
  return currencyName(key.slice(0, split)) + " · " + name();
}

export function giving(data: Data, useIds = false) {
  const totals = new Map<string, number>();
  const issues: string[] = [];
  function add(currency: string, label: string, n: number) {
    const key = currency + " · " + label;
    const sum = (totals.get(key) || 0) + n;
    if (!Number.isSafeInteger(sum)) issues.push(Locale.label("issues.total", "Invalid total for {total}", { total: totalName(key) }));
    totals.set(key, sum);
  }
  const splits = new Map<string, Data["fundDonations"]>();
  for (const item of data.fundDonations) {
    const key = useIds ? item.donationId : item.donationKey || item.donationId;
    if (!splits.has(key)) splits.set(key, []);
    splits.get(key).push(item);
  }
  data.donations.forEach((gift, i) => {
    const key = useIds ? gift.id : gift.importKey || gift.id;
    const currency = gift.currency?.toUpperCase() || "Unspecified";
    const amount = cents(gift.amount);
    const date = String(gift.donationDate || "").slice(0, 10);
    const donor = useIds ? gift.personId : gift.personKey || gift.personId;
    const batch = useIds ? gift.batchId : gift.batchKey || gift.batchId;
    const rows = splits.get(key) || [];
    splits.delete(key);
    const number = i + 1;
    if (!Number.isSafeInteger(amount)) { issues.push(Locale.label("issues.giftAmount", "Gift {number} has an invalid amount", { number })); return; }
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) issues.push(Locale.label("issues.giftDate", "Gift {number} has an invalid date", { number }));
    for (const bucket of ["Total", "Year " + date.slice(0, 4), donor ? "Donor " + donor : "Anonymous", "Batch " + (batch || "unassigned"), "Status " + (gift.status || "complete")]) add(currency, bucket, amount);
    if (amount < 0) add(currency, "Negative adjustments", amount);
    if (rows.length > 1) add(currency, "Split gifts", amount);
    if (!rows.length) add(currency, "Unallocated", amount);
    let sum = 0;
    for (const row of rows) {
      const n = cents(row.amount);
      sum += n;
      add(currency, "Fund " + (useIds ? row.fundId : row.fundKey || row.fundId), n);
    }
    if (rows.length && sum !== amount) issues.push(Locale.label("issues.giftAllocations", "Gift {number} allocations do not equal the gift total", { number }));
  });
  if (splits.size) issues.push(Locale.label("issues.missingGifts", "Allocations reference missing gifts"));
  return { issues, totals: Object.fromEntries(totals) };
}

export function compareGiving(before: ReturnType<typeof giving>, selected: ReturnType<typeof giving>, after: ReturnType<typeof giving>) {
  const rows = Object.keys({ ...before.totals, ...selected.totals, ...after.totals }).map(category => {
    const expected = selected.totals[category] ?? 0;
    const change = (after.totals[category] ?? 0) - (before.totals[category] ?? 0);
    return { category, expected, change, difference: change - expected };
  });
  return { rows: rows.filter(r => r.change || r.category in selected.totals), issues: [...before.issues, ...selected.issues, ...after.issues] };
}
