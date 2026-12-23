import { Alert } from "@mui/material";
import { omissionText } from "../helpers/Names";
import { Locale } from "../helpers/Locale";

// What the signed-in person could not read, either just now or when a backup file was made.
export const Omissions = ({ items, fromB1 }: { items?: string[], fromB1: boolean }) => (items?.length ? (
  <Alert severity="warning" sx={{ mt: 1 }} data-testid="omissions">
    {fromB1
      ? Locale.label("omissions.fromB1", "Your B1 permissions do not cover everything, so this data is missing. For a full backup, ask someone with full access to export it. Left out:")
      : Locale.label("omissions.fromFile", "This backup was made without some of the church's data. Left out:")}
    <ul>{items.map(item => <li key={item}>{omissionText(item)}</li>)}</ul>
  </Alert>
) : null);

export const RecurringGiftNotice = ({ count }: { count?: number }) => (count ? (
  <Alert severity="info" sx={{ mt: 1 }} data-testid="recurring-notice">
    {count === 1
      ? Locale.label("recurring.one", "{count} recurring gift is in this file for reference only and will not be imported. Saving one in B1 changes the live schedule at the payment provider, so this app never does it. Existing schedules keep running at the provider. Donors who are moving to a new church account or provider need to set up their gift again.", { count })
      : Locale.label("recurring.many", "{count} recurring gifts are in this file for reference only and will not be imported. Saving one in B1 changes the live schedule at the payment provider, so this app never does it. Existing schedules keep running at the provider. Donors who are moving to a new church account or provider need to set up their gift again.", { count })}
  </Alert>
) : null);
