import { Locale } from "./Locale";

// These names are also stored, compared or written to files, so they stay English there and are translated when shown.
const named = (names: Record<string, string>, name: string) => (Object.keys(names).includes(name) ? names[name] : name);

export const stepName = (step: string) => named({
  "Campuses/Services/Times": Locale.label("steps.campuses", "Campuses/Services/Times"),
  Households: Locale.label("names.households", "Households"),
  People: Locale.label("names.people", "People"),
  "Custom Fields": Locale.label("steps.customFields", "Custom Fields"),
  "Household Pickup Contacts": Locale.label("steps.pickupContacts", "Household Pickup Contacts"),
  Groups: Locale.label("names.groups", "Groups"),
  "Group Service Times": Locale.label("steps.groupServiceTimes", "Group Service Times"),
  "Group Members": Locale.label("steps.groupMembers", "Group Members"),
  Attendance: Locale.label("names.attendance", "Attendance"),
  Funds: Locale.label("names.funds", "Funds"),
  "Donation Batches": Locale.label("steps.donationBatches", "Donation Batches"),
  Donations: Locale.label("names.donations", "Donations"),
  "Donation Funds": Locale.label("steps.donationFunds", "Donation Funds"),
  "Campaigns and Pledges": Locale.label("steps.campaigns", "Campaigns and Pledges"),
  "Recurring Gifts": Locale.label("steps.recurringGifts", "Recurring Gifts"),
  Forms: Locale.label("names.forms", "Forms"),
  Questions: Locale.label("steps.questions", "Questions"),
  Answers: Locale.label("steps.answers", "Answers"),
  "Form Submissions": Locale.label("steps.formSubmissions", "Form Submissions"),
  Lists: Locale.label("steps.lists", "Lists"),
  Notes: Locale.label("steps.notes", "Notes"),
  "Merge blank fields": Locale.label("matches.merge", "Merge blank fields"),
  Pictures: Locale.label("steps.pictures", "Group, pickup and form pictures"),
  Photos: Locale.label("steps.photos", "Photos"),
  "Finishing the file": Locale.label("steps.finishing", "Finishing the file"),
  Compressing: Locale.label("steps.compressing", "Compressing")
}, step);

export const categoryName = (category: string) => named({
  people: Locale.label("categories.people", "People"),
  households: Locale.label("categories.households", "Households"),
  campuses: Locale.label("categories.campuses", "Campuses"),
  services: Locale.label("categories.services", "Services"),
  serviceTimes: Locale.label("categories.serviceTimes", "Service Times"),
  groupServiceTimes: Locale.label("categories.groupServiceTimes", "Group Service Times"),
  groups: Locale.label("categories.groups", "Groups"),
  groupMembers: Locale.label("categories.groupMembers", "Group Members"),
  visits: Locale.label("categories.visits", "Visits"),
  sessions: Locale.label("categories.sessions", "Sessions"),
  visitSessions: Locale.label("categories.visitSessions", "Visit Sessions"),
  batches: Locale.label("categories.batches", "Batches"),
  donations: Locale.label("categories.donations", "Donations"),
  funds: Locale.label("categories.funds", "Funds"),
  fundDonations: Locale.label("categories.fundDonations", "Fund Donations"),
  forms: Locale.label("categories.forms", "Forms"),
  questions: Locale.label("categories.questions", "Questions"),
  formSubmissions: Locale.label("categories.formSubmissions", "Form Submissions"),
  answers: Locale.label("categories.answers", "Answers"),
  personFields: Locale.label("categories.personFields", "Person Fields"),
  personFieldValues: Locale.label("categories.personFieldValues", "Person Field Values"),
  householdPickupPeople: Locale.label("categories.householdPickupPeople", "Household Pickup People"),
  lists: Locale.label("categories.lists", "Lists"),
  campaigns: Locale.label("categories.campaigns", "Campaigns"),
  pledges: Locale.label("categories.pledges", "Pledges"),
  recurringGifts: Locale.label("categories.recurringGifts", "Recurring Gifts"),
  recurringGiftFunds: Locale.label("categories.recurringGiftFunds", "Recurring Gift Funds"),
  notes: Locale.label("categories.notes", "Notes"),
  notices: Locale.label("categories.notices", "Notices"),
  ignoredColumns: Locale.label("categories.ignoredColumns", "Ignored Columns")
}, category);

export const matchReason = (reason: string) => named({
  "source ID": Locale.label("matches.reasonSourceId", "source ID"),
  email: Locale.label("matches.reasonEmail", "email"),
  mobile: Locale.label("matches.reasonMobile", "mobile"),
  name: Locale.label("matches.reasonName", "name"),
  birthday: Locale.label("matches.reasonBirthday", "birthday"),
  address: Locale.label("matches.reasonAddress", "address")
}, reason);

export const historyText = (text: string) => named({
  "B1 Database": Locale.label("formats.b1Database", "B1 Database"),
  "B1 Backup": Locale.label("formats.b1Backup", "B1 Backup"),
  Spreadsheet: Locale.label("history.spreadsheet", "Spreadsheet"),
  "Undo incomplete": Locale.label("history.undoIncomplete", "Undo incomplete"),
  "Tracked changes undone": Locale.label("history.undone", "Tracked changes undone"),
  "Skipped records": Locale.label("history.skipped", "Skipped records"),
  "Writes finished": Locale.label("history.finished", "Writes finished"),
  "Download requested": Locale.label("history.downloaded", "Download requested"),
  Interrupted: Locale.label("history.interrupted", "Interrupted")
}, text);

// What a backup left out. The file keeps the English text, so any church can read it in its own language.
export const omissionText = (item: string) => {
  const photos = /^(\d+) photos? that could not be downloaded$/.exec(item);
  if (photos) return photos[1] === "1" ? Locale.label("omissions.photo", "{count} photo that could not be downloaded", { count: photos[1] }) : Locale.label("omissions.photos", "{count} photos that could not be downloaded", { count: photos[1] });
  return named({
    "People outside the member directory, and most contact details": Locale.label("omissions.people", "People outside the member directory, and most contact details"),
    "Notes about people": Locale.label("omissions.notes", "Notes about people"),
    "Confidential notes about people": Locale.label("omissions.confidentialNotes", "Confidential notes about people"),
    "Restricted custom fields, if the church has any": Locale.label("omissions.restrictedFields", "Restricted custom fields, if the church has any"),
    "Forms limited to other people": Locale.label("omissions.limitedForms", "Forms limited to other people"),
    "Lists that use giving, if the church has any": Locale.label("omissions.givingLists", "Lists that use giving, if the church has any"),
    "Group members": Locale.label("omissions.groupMembers", "Group members"),
    Attendance: Locale.label("names.attendance", "Attendance"),
    "Funds, donations, campaigns, pledges and recurring gifts": Locale.label("omissions.giving", "Funds, donations, campaigns, pledges and recurring gifts"),
    "Forms and form answers": Locale.label("omissions.forms", "Forms and form answers"),
    "Custom fields and lists": Locale.label("omissions.fieldsAndLists", "Custom fields and lists"),
    "People & Households (not selected)": Locale.label("omissions.peopleNotSelected", "People & Households (not selected)"),
    "Groups & Members (not selected)": Locale.label("omissions.groupsNotSelected", "Groups & Members (not selected)"),
    "Attendance (not selected)": Locale.label("omissions.attendanceNotSelected", "Attendance (not selected)"),
    "Donations (not selected)": Locale.label("omissions.donationsNotSelected", "Donations (not selected)"),
    "Forms & Submissions (not selected)": Locale.label("omissions.formsNotSelected", "Forms & Submissions (not selected)")
  }, item);
};
