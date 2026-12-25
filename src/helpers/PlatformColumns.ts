import { DataSourceType as Source } from "../types";

// Churches choose which columns to export, so every spelling the platforms use is accepted, best match first.
export type Columns = Record<string, string[]>;
export const PERSON: Columns = {
  id: [
    "breezeid", "individualid", "indid", "personid", "memberid", "indvid", "peopleid", "userid", "id"
  ],
  first: ["firstname", "first", "givenname"],
  last: ["lastname", "last", "surname"],
  full: ["fullname", "name"],
  middle: ["middlename", "middle"],
  nick: ["nickname", "preferredname", "alternatename"],
  prefix: ["prefix", "nameprefix", "salutation", "title"],
  suffix: ["suffix", "namesuffix"],
  email: ["email", "emailaddress", "primaryemail", "primaryemailaddress", "homeemail", "homeemailaddr"],
  mobile: [
    "mobilephone", "mobilephonenumber", "cellphone", "cellphonenumber", "mobile", "mobilenumber", "cell", "primaryphonenumber", "phone", "phonenumber"
  ],
  home: ["homephone", "homephonenumber", "landlinehomephonenumber", "home"],
  work: ["workphone", "workphonenumber", "work"],
  birth: ["birthdate", "birthday", "dateofbirth", "dob"],
  anniversary: ["anniversary", "anniversarydate", "weddingdate", "weddinganniversary", "wedding"],
  gender: ["gender", "sex"],
  marital: ["maritalstatus", "married"],
  membership: ["membershipstatus", "memberstatus", "membershiptype", "peoplecategory", "status", "individualstatus"],
  role: ["familyrole", "familyposition", "familyrelationship", "householdposition", "householdrole"],
  familyId: ["familyid", "householdid", "familyidentifier", "familynumber"],
  familyName: ["householdname", "familyhouseholdmailingname"],
  grade: ["grade", "schoolgrade"],
  school: ["school", "schoolname"],
  notes: ["medicalnotes", "allergies"],
  child: ["child"],
  photo: ["photo", "photourl"]
};
// Read as a whole, so a street is never joined to the city of another address.
export const ADDRESSES: Columns[] = [
  { address1: ["streetaddress", "address1", "addressline1", "address"], address2: ["address2", "addressline2"], city: ["city"], state: ["state", "province"], zip: ["zip", "zipcode", "postalcode", "postcode"] },
  { address1: ["addressline1primary"], address2: ["addressline2primary"], city: ["addresscityprimary"], state: ["addressstateprimary"], zip: ["addresspostalcodeprimary"] },
  { address1: ["mailingstreet", "mailingaddress"], address2: ["mailingstreet2", "mailingaddressline2"], city: ["mailingcity"], state: ["mailingstate"], zip: ["mailingzip", "mailingpostcode"] },
  { address1: ["homeaddressstreetline1", "homeaddress", "homestreet"], address2: ["homeaddressstreetline2", "homeaddressline2"], city: ["homeaddresscity", "homecity"], state: ["homeaddressstate", "homestate"], zip: ["homeaddresszipcode", "homezip", "homepostcode"] }
];
export const GIFT: Columns = {
  id: ["paymentid", "transactionid", "giftid", "donationid"],
  amount: ["amount", "gross", "grossamount", "giveamount", "donationamount", "contributionamount", "total"],
  date: [
    "transactiondate", "date", "receiveddate", "givingdate", "donationdate", "giftdate", "transactiondatetime", "receivedon", "contributiondate", "createdatdate", "batchdate", "postdate"
  ],
  fund: [
    "funds", "fund", "fundname", "coacategory", "account", "accountname", "accountsubaccount", "category"
  ],
  subfund: ["subfund"],
  batch: ["batchname", "batch"],
  batchId: ["batchid", "batchnumber", "bundleheaderid"],
  method: [
    "paymenttype", "paymentmethod", "method", "methodid", "paytype", "type", "fulltype", "contributiontype"
  ],
  check: ["checknumber", "check#", "checkno", "checkref#", "card", "reference", "paymentreference"],
  notes: ["memo", "note", "notes", "externalnotes", "contributiondesc"],
  person: [
    "personid", "individualid", "indid", "contributorid", "donorid", "giverid", "memberid", "organizationmemberid", "indvid", "peopleid", "userid"
  ],
  // Pushpay's own number for the giver, which the people file does not have.
  payer: ["payerid"],
  first: ["firstname", "donorfirstname"],
  last: ["lastname", "donorlastname"],
  full: ["name", "fullname", "contributorname", "person", "donorname", "donor", "headname"],
  email: ["email", "emailaddress", "donoremail", "preferredemail"],
  donorType: ["contributortype"],
  // TouchPoint lists pledges and reversed gifts beside the real ones.
  entry: ["contributiontype"],
  status: ["status", "transactionstatus"],
  // Filled in only when the money went back.
  voided: ["voided", "refundedatdate"],
  refund: ["refundamount", "refundedamount", "amountrefunded"]
};
export const GROUP = ["groupname", "group"];
export const NOTE: Columns = { content: ["note"], date: ["createdon"], author: ["username"], isPrivate: ["isprivate"] };

export interface Platform {
  name: string
  // Spellings that mean something else on this platform.
  person?: Columns
  // Where this platform puts the fund, when the name is too general for the others.
  fund?: string[]
  // Each sheet of the tags workbook is one group.
  tagWorkbook?: boolean
  // The usual date order, for platforms used mostly outside the US. Dates in the files come first.
  dayFirst?: boolean
}
export const PLATFORMS: Partial<Record<Source, Platform>> = {
  [Source.BREEZE_ZIP]: { name: "Breeze", tagWorkbook: true, person: { familyId: ["familyid", "family"] } },
  [Source.PLANNING_CENTER_ZIP]: { name: "Planning Center", person: { membership: ["membership", "status"] } },
  [Source.TITHELY_CSV]: { name: "Tithe.ly" },
  [Source.CCB_CSV]: { name: "CCB", person: { first: ["first", "firstname", "legalfirst"] } },
  // Without a family ID, the parents' names are the only column a family shares.
  [Source.ELVANTO]: { name: "Elvanto", dayFirst: true, person: { familyId: ["familyid", "familyidentifier", "primaryspousefullnames"] } },
  [Source.FELLOWSHIP_ONE]: { name: "FellowshipOne" },
  [Source.REALM]: { name: "Realm" },
  [Source.SERVANT_KEEPER]: { name: "Servant Keeper", person: { home: ["homephone", "phone"], mobile: ["cellphone", "mobilephone"] } },
  [Source.ACS]: { name: "ACS", fund: ["fund", "fundname", "description"] },
  [Source.SHELBY_NEXT]: { name: "ShelbyNext" },
  [Source.SUBSPLASH]: { name: "Subsplash" },
  [Source.TOUCHPOINT]: { name: "TouchPoint" }
};
export const KNOWN_COLUMNS = new Set([...[PERSON, ...ADDRESSES, GIFT, NOTE].flatMap(c => Object.values(c).flat()), ...GROUP, "familyposition", "primaryspousefullnames", "family", "membership", "description"]);
