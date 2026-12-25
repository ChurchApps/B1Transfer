import { Locale } from "../helpers/Locale";

export enum DataSourceType {
    B1_DB = "b1Db",
    B1_SQLITE = "b1Sqlite",
    // Read only. Older versions of this app exported it.
    B1_ZIP = "b1Zip",
    BREEZE_ZIP = "breezeZip",
    PLANNING_CENTER_ZIP = "planingCenterZip",
    CUSTOM_CSV = "customCsv",
    TITHELY_CSV = "tithelyCsv",
    CCB_CSV = "ccbCsv",
    // Read only. These systems have no import file to write.
    ELVANTO = "elvanto",
    FELLOWSHIP_ONE = "fellowshipOne",
    REALM = "realm",
    SERVANT_KEEPER = "servantKeeper",
    ACS = "acs",
    SHELBY_NEXT = "shelbyNext",
    SUBSPLASH = "subsplash",
    TOUCHPOINT = "touchPoint"
  }

export interface FieldMapping {
  sourceColumn: string;
  targetField: string;
  customFieldName?: string;
}

export const b1PeopleFields = () => [
  { value: "", label: Locale.label("fields.skip", "(Skip)") },
  { value: "name.first", label: Locale.label("fields.first", "First Name") },
  { value: "name.last", label: Locale.label("fields.last", "Last Name") },
  { value: "name.middle", label: Locale.label("fields.middle", "Middle Name") },
  { value: "name.nick", label: Locale.label("fields.nick", "Nickname") },
  { value: "name.display", label: Locale.label("fields.display", "Display Name") },
  { value: "name.prefix", label: Locale.label("fields.title", "Title/Prefix") },
  { value: "name.suffix", label: Locale.label("fields.suffix", "Suffix") },
  { value: "contactInfo.email", label: Locale.label("fields.email", "Email") },
  { value: "contactInfo.homePhone", label: Locale.label("fields.homePhone", "Home Phone") },
  { value: "contactInfo.mobilePhone", label: Locale.label("fields.mobilePhone", "Mobile Phone") },
  { value: "contactInfo.workPhone", label: Locale.label("fields.workPhone", "Work Phone") },
  { value: "contactInfo.address1", label: Locale.label("fields.address1", "Address Line 1") },
  { value: "contactInfo.address2", label: Locale.label("fields.address2", "Address Line 2") },
  { value: "contactInfo.city", label: Locale.label("fields.city", "City") },
  { value: "contactInfo.state", label: Locale.label("fields.state", "State") },
  { value: "contactInfo.zip", label: Locale.label("fields.zip", "Zip Code") },
  { value: "birthDate", label: Locale.label("fields.birthDate", "Birth Date") },
  { value: "anniversary", label: Locale.label("fields.anniversary", "Anniversary") },
  { value: "gender", label: Locale.label("fields.gender", "Gender") },
  { value: "maritalStatus", label: Locale.label("fields.maritalStatus", "Marital Status") },
  { value: "membershipStatus", label: Locale.label("fields.membershipStatus", "Membership Status") },
  { value: "householdName", label: Locale.label("fields.householdName", "Household/Family Name") },
  { value: "householdRole", label: Locale.label("fields.householdRole", "Household Role (Head, Spouse, Child)") },
  { value: "grade", label: Locale.label("fields.grade", "Grade") },
  { value: "nametagNotes", label: Locale.label("fields.nametagNotes", "Name Tag Notes (allergies, 20 characters)") },
  { value: "groupName", label: Locale.label("fields.groupName", "Group Name") },
  { value: "personField", label: Locale.label("fields.personField", "Custom Field (match by name)") },
  { value: "formAnswer", label: Locale.label("fields.formAnswer", "Form Answer (custom field)") }
];
