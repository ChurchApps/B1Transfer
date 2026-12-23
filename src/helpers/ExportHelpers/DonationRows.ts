import type { ImportDataInterface, ImportDonationBatchInterface, ImportDonationInterface, ImportFundDonationInterface } from "../ImportHelper";
import { Locale } from "../Locale";

// IDs come from database exports and import keys from files. Keep the two
// namespaces separate, even when a key happens to equal another row's ID.
export const makeLookup = <T extends { id?: string, importKey?: string }>(items: T[]) => {
  const ids = new Map<string, T>();
  const keys = new Map<string, T>();
  for (const item of items) {
    if (item.id && !ids.has(item.id)) ids.set(item.id, item);
    if (item.importKey && !keys.has(item.importKey)) keys.set(item.importKey, item);
  }
  return (id?: string, key?: string) => ids.get(id) ?? keys.get(key);
};

interface DonationRow {
  donation: ImportDonationInterface;
  batch?: ImportDonationBatchInterface;
  fund?: ImportDonationInterface["fund"];
  fundAmount?: ImportFundDonationInterface["amount"];
}

// B1 keeps the gift total and the allocation on separate columns. Formats
// with only one amount column need one row per allocation, never repeated totals.
export function* donationRows(data: ImportDataInterface): Generator<DonationRow> {
  const batchFor = makeLookup(data.batches);
  const fundFor = makeLookup(data.funds);
  const donationFor = makeLookup(data.donations);
  const allocations = new Map<ImportDonationInterface, ImportFundDonationInterface[]>();
  for (const split of data.fundDonations) {
    const donation = donationFor(split.donationId, split.donationKey);
    if (!donation) continue;
    if (!allocations.has(donation)) allocations.set(donation, []);
    allocations.get(donation).push(split);
  }
  for (const donation of data.donations) {
    const batch = batchFor(donation.batchId, donation.batchKey);
    const splits = allocations.get(donation);
    if (!splits) {
      yield { donation, batch, fund: donation.fund };
      continue;
    }
    for (const split of splits) {
      if (splits.length > 1 && (split.amount == null || !Number.isFinite(Number(split.amount)))) {
        throw new Error(Locale.label("errors.allocationAmount", "Missing or invalid allocation amount for donation {donation}", { donation: donation.id || donation.importKey }));
      }
      const fund = fundFor(split.fundId, split.fundKey);
      yield { donation, batch, fund, fundAmount: split.amount };
    }
  }
}
