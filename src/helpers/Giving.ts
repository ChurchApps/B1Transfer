import type { ImportDataInterface as Data } from "./ImportHelper";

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
  if (!Number.isFinite(n)) throw new Error("Invalid giving amount at data row " + (index + 1) + ". Use a decimal point and at most two decimal places.");
  return n / 100;
}

export function giving(data: Data, useIds = false) {
  const totals = new Map<string, number>();
  const issues: string[] = [];
  function add(currency: string, label: string, n: number) {
    const key = currency + " · " + label;
    const sum = (totals.get(key) || 0) + n;
    if (!Number.isSafeInteger(sum)) issues.push("Invalid total for " + key);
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
    const label = "Gift " + (i + 1);
    if (!Number.isSafeInteger(amount)) { issues.push(label + " has an invalid amount"); return; }
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) issues.push(label + " has an invalid date");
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
    if (rows.length && sum !== amount) issues.push(label + " allocations do not equal the gift total");
  });
  if (splits.size) issues.push("Allocations reference missing gifts");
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
