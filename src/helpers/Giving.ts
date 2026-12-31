// The backup worker loads this file, so it must not pull in apphelper, which needs a page.
import { DateHelper } from "@churchapps/helpers";
import { ImportHelper, type ImportDataInterface as Data } from "./ImportHelper";
import { Locale } from "./Locale";

// Parse decimal strings before conversion to avoid rounding malformed input into a valid gift.
export function cents(value: unknown): number {
  const raw = String(value ?? "").trim();
  const accounting = raw.startsWith("(") && raw.endsWith(")");
  const text = accounting ? "-" + raw.slice(1, -1) : raw;
  const parts = /^([+-]?)\$?((?:\d{1,3}(?:,\d{3})+|\d+)?)(?:\.(\d{1,2}))?$/.exec(text);
  if (!parts || (!parts[2] && !parts[3])) return typeof value === "number" ? driftedCents(value) : NaN;
  const n = Number(parts[2].replace(/,/g, "")) * 100 + Number((parts[3] || "").padEnd(2, "0"));
  return Number.isSafeInteger(n) ? (parts[1] === "-" ? -n : n) : NaN;
}

// B1 holds totals added up in floating point: 10.10 + 20.20 was saved as 30.299999999999997. Only that noise is forgiven.
function driftedCents(value: number) {
  const n = Math.round(value * 100);
  return Number.isSafeInteger(n) && Math.abs(value * 100 - n) < 1e-6 ? n : NaN;
}

export function cleanAmounts(rows: { amount?: number }[]) {
  for (const row of rows) {
    const n = cents(row.amount);
    if (Number.isFinite(n)) row.amount = n / 100;
  }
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

// Names a gift by what B1 Admin shows for it, so it can be found and corrected there.
export function giftNames(data: Data, useIds = false) {
  const byKey = <T extends { id?: string, importKey?: string }>(rows: T[] = []) => new Map(rows.map(row => [useIds ? row.id : row.importKey || row.id, row]));
  const load = () => {
    const firstFund = new Map<string, string>();
    for (const row of data.fundDonations) {
      const key = useIds ? row.donationId : row.donationKey || row.donationId;
      if (!firstFund.has(key)) firstFund.set(key, useIds ? row.fundId : row.fundKey || row.fundId);
    }
    return { people: byKey(data.people), batches: byKey(data.batches), funds: byKey(data.funds), firstFund };
  };
  let found: ReturnType<typeof load>;
  return (gift: Data["donations"][number]) => {
    found ??= load();
    const donorKey = useIds ? gift.personId : gift.personKey || gift.personId;
    const name = (found.people.get(donorKey) || gift.person)?.name;
    const donor = name?.display || [name?.first, name?.last].filter(Boolean).join(" ") || (donorKey ? Locale.label("names.unnamed", "Unnamed person") : Locale.label("totals.anonymous", "Anonymous"));
    const day = ImportHelper.toDateOnly(gift.donationDate);
    const date = day ? DateHelper.prettyDate(new Date(day + "T00:00:00")) : String(gift.donationDate || "") || Locale.label("issues.noDate", "an unknown date");
    const batch = found.batches.get(useIds ? gift.batchId : gift.batchKey || gift.batchId)?.name;
    const fund = found.funds.get(found.firstFund.get(useIds ? gift.id : gift.importKey || gift.id))?.name;
    const place = [batch && Locale.label("issues.inBatch", "batch “{batch}”", { batch }), fund].filter(Boolean).join(", ");
    const amount = String(gift.amount ?? "").trim();
    return (amount ? Locale.label("issues.gift", "Gift of {amount} on {date} from {donor}", { amount, date, donor }) : Locale.label("issues.giftNoAmount", "Gift on {date} from {donor}", { date, donor })) + (place && ` (${place})`);
  };
}

// B1 can hold gift rows in which nothing was ever entered. No page in B1 Admin shows them, so nobody can correct or
// delete them, and without an amount they add nothing to any total. Any single detail makes a row a gift to correct.
export function dropEmptyGifts(data: Pick<Data, "donations" | "fundDonations">) {
  const allocated = new Set(data.fundDonations.map(row => row.donationKey || row.donationId));
  const kept = data.donations.filter(gift => allocated.has(gift.importKey || gift.id) || [
    gift.amount, gift.donationDate, gift.personKey || gift.personId, gift.batchKey || gift.batchId, gift.transactionId, gift.notes, gift.memo, gift.methodDetails
  ].some(value => String(value ?? "").trim()));
  const count = data.donations.length - kept.length;
  data.donations = kept;
  return count ? [Locale.label("notices.emptyGifts", "Skipped {count} empty gift records with no donor, date, amount, fund or batch", { count })] : [];
}

function amountIssue(value: unknown, gift: string) {
  const text = String(value ?? "").trim();
  if (!text) return Locale.label("issues.amountBlank", "{gift}: no amount was entered", { gift });
  if (/^[-+(]*\$?[\d,]*\.\d{3,}\)?$/.test(text)) return Locale.label("issues.amountDecimals", "{gift}: the amount has more than two decimal places", { gift });
  return Locale.label("issues.amountInvalid", "{gift}: the amount is not a number", { gift });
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
  const nameOf = giftNames(data, useIds);
  data.donations.forEach(gift => {
    const key = useIds ? gift.id : gift.importKey || gift.id;
    const currency = gift.currency?.toUpperCase() || "Unspecified";
    const amount = cents(gift.amount);
    const date = String(gift.donationDate || "").slice(0, 10);
    const donor = useIds ? gift.personId : gift.personKey || gift.personId;
    const batch = useIds ? gift.batchId : gift.batchKey || gift.batchId;
    const rows = splits.get(key) || [];
    splits.delete(key);
    if (!Number.isSafeInteger(amount)) { issues.push(amountIssue(gift.amount, nameOf(gift))); return; }
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) issues.push(Locale.label("issues.giftDate", "{gift}: the date is not valid", { gift: nameOf(gift) }));
    for (const bucket of ["Total", "Year " + date.slice(0, 4), donor ? "Donor " + donor : "Anonymous", "Batch " + (batch || "unassigned"), "Status " + (gift.status || "complete")]) add(currency, bucket, amount);
    if (amount < 0) add(currency, "Negative adjustments", amount);
    if (rows.length > 1) add(currency, "Split gifts", amount);
    if (!rows.length) add(currency, "Unallocated", amount);
    let sum = 0;
    for (const row of rows) {
      const n = cents(row.amount);
      sum += n;
      // An unreadable fund amount is reported once, with its gift, instead of spoiling the fund's total for every later gift.
      if (Number.isFinite(n)) add(currency, "Fund " + (useIds ? row.fundId : row.fundKey || row.fundId), n);
    }
    if (rows.length && sum !== amount) issues.push(Locale.label("issues.giftAllocations", "{gift}: the fund amounts do not add up to the gift total", { gift: nameOf(gift) }));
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
