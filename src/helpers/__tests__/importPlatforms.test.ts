import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { ImportDataInterface, ImportHelper } from "../ImportHelper";
import { DataSourceType as Source } from "../../types";
import readPlatform from "../ImportHelpers/ImportPlatformHelper";
import { detectSource } from "../DetectSource";
import { UploadHelper } from "../UploadHelper";
import { preflight } from "../Plan";
import { toDay } from "../Tables";
import { parseServerAddress } from "../SelfHost";

const csv = (name: string, ...lines: string[]) => new File([lines.join("\r\n")], name);
const xlsx = (name: string, sheets: Record<string, unknown[][]>) => {
  const book = XLSX.utils.book_new();
  for (const [sheet, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows, { UTC: true }), sheet);
  return new File([XLSX.write(book, { type: "array" })], name);
};
const load = async (source: Source, ...files: File[]) => {
  const file = files.length > 1 ? await UploadHelper.bundle(files) : files[0];
  assert.equal(await detectSource(file), source);
  const data = await readPlatform(file, source);
  assert.deepEqual(preflight(data), []);
  return data;
};
const families = (data: ImportDataInterface) => data.households.map(h => [h.name, data.people.filter(p => p.householdKey === h.importKey).map(p => p.name.first)]);
const splits = (data: ImportDataInterface) => data.fundDonations.map(f => [f.donationKey, data.funds.find(x => x.importKey === f.fundKey).name, f.amount]);

test("Breeze workbooks load people, tags, gifts to several funds and notes", async () => {
  const data = await load(Source.BREEZE_ZIP,
    xlsx("grace-people-12-24-2026.xlsx", {
      People: [
        [
          "Breeze ID", "First Name", "Last Name", "Nickname", "Birthdate", "Family", "Family Role", "Mobile", "Street Address", "City", "Shirt Size"
        ],
        [
          101, "Pat", "Lee", "", new Date(Date.UTC(1980, 2, 9)), 55, "Head of Household", "555-0100", "1 Main St", "Tulsa", "L"
        ],
        [
          102, "Kim", "Lee", "", "4/30/2015", 55, "Child", "", "", "", ""
        ]
      ]
    }),
    xlsx("grace-tags-12-24-2026.xlsx", { Choir: [["Person ID", "First Name", "Last Name"], [101, "Pat", "Lee"], [102, "Kim", "Lee"]], Nursery: [["Person ID", "First Name", "Last Name"], [102, "Kim", "Lee"]] }),
    xlsx("grace-giving.xlsx", {
      "Total Contributions": [
        [
          "Payment ID", "Date", "Batch Number", "Batch Name", "Person ID", "First Name", "Last Name", "Amount", "Fund(s)", "Method", "Check Number", "Note"
        ],
        [
          1, "3/1/2026", 7, "Sunday", 101, "Pat", "Lee", "$1,200.00", "40085 General Fund (1,160.00), Missions, World (40.00)", "Check", 1234, "Thanks"
        ],
        [
          2, "3/8/2026", 8, "Sunday", 101, "Pat", "Lee", 10, "General", "Cash", "", ""
        ],
        [
          2, "3/8/2026", 8, "Sunday", 101, "Pat", "Lee", 5.5, "Missions", "Cash", "", ""
        ],
        [
          3, "3/8/2026", 8, "Sunday", "", "", "", -4, "General", "Cash", "", ""
        ]
      ]
    }),
    csv("grace-notes.csv", "Breeze ID,Username,Is Private,Note,Created On", "101,office,Yes,Called about surgery,2/3/2026"));
  assert.deepEqual(families(data), [["Lee", ["Pat", "Kim"]]]);
  assert.deepEqual(data.people.map(p => String(p.birthDate)), ["1980-03-09", "2015-04-30"]);
  assert.deepEqual(data.groups.map(g => [g.name, data.groupMembers.filter(m => m.groupKey === g.importKey).map(m => m.personKey)]), [["Choir", ["101", "102"]], ["Nursery", ["102"]]]);
  assert.deepEqual(data.donations.map(d => [d.personKey, d.amount, String(d.donationDate).slice(0, 10), d.methodDetails]), [["101", 1200, "2026-03-01", "1234"], ["101", 15.5, "2026-03-08", ""], ["", -4, "2026-03-08", ""]]);
  assert.deepEqual(splits(data), [["1", "40085 General Fund", 1160], ["1", "Missions, World", 40], ["2", "General", 10], ["2", "Missions", 5.5], ["3", "General", -4]]);
  assert.equal(data.batches.length, 2);
  assert.deepEqual(data.notes.map(n => [n.personKey, n.confidential, n.author, n.content]), [["101", true, "office", "Called about surgery"]]);
  assert.deepEqual(data.ignoredColumns, ["Shirt Size"]);
});

test("a fund is only split when its amounts add up to the gift", async () => {
  const { funds } = await readPlatform(csv("giving.csv", "Payment ID,Date,Person ID,First Name,Last Name,Amount,Fund(s)", "1,2026-01-02,5,Pat,Lee,50,Camp (2025)"), Source.BREEZE_ZIP);
  assert.deepEqual(funds.map(f => f.name), ["Camp (2025)"]);
});

test("CCB's own column names load, with mailing addresses kept whole", async () => {
  const data = await load(Source.CCB_CSV,
    csv("individuals.csv", "\uFEFFInd ID,Family ID,Family Position,First,Last,Legal first,Email,Mailing Street,Mailing City,Mailing State,Mailing Zip,Home Street,Home City,Mobile Phone", "1,9,Primary Contact,Pat,Lee,Patricia,pat@example.org,1 Main St,Tulsa,OK,74101,2 Oak Ave,Dallas,555-0100", "2,9,Spouse,Sam,Lee,,,,,,,2 Oak Ave,Dallas,"),
    csv("transactions.csv", "Name,Campus,Date,Amount,Ind ID,Family ID,Transaction ID,Batch ID,Batch Name,COA Category,Payment Type,Check Number,Memo", "\"Lee, Pat\",Main,2026-02-01,75.00,1,9,500,20,Sunday,General,Check,88,", "\"Lee, Pat\",Main,2026-02-01,25.00,1,9,500,20,Sunday,Missions : Water : Projects,Check,88,"));
  assert.deepEqual(data.people.map(p => [p.name.first, p.contactInfo.address1, p.contactInfo.city, ImportHelper.toHouseholdRole(p.householdRole)]), [["Pat", "1 Main St", "Tulsa", "Head"], ["Sam", "2 Oak Ave", "Dallas", "Spouse"]]);
  assert.deepEqual(data.donations.map(d => [d.personKey, d.amount]), [["1", 100]]);
  assert.deepEqual(splits(data), [["1", "General", 75], ["1", "Missions : Water : Projects", 25]]);
});

test("Tithe.ly gifts find their donor by name and email, and failed payments are left out", async () => {
  const data = await load(Source.TITHELY_CSV,
    csv("people.csv", "First Name,Last Name,Email,Phone", "Pat,Lee,pat@example.org,555-0100", "Pat,Lee,other@example.org,", "Kim,Ray,kim@example.org,"),
    csv("transactions.csv", "Amount,First Name,Last Name,Location Name,Transaction Date/Time,Fees,Covered Fees,Fund Name,Memo,Email,Status", "\"$1,114.76\",Pat,Lee,Main,\"5/24/2026, 7:00 AM\",$1.00,$0.00,General,,PAT@example.org,Succeeded", "CA$310.00,Kim,Ray,Main,\"5/25/2026, 11:59 PM\",$1.00,$0.00,General,,,Succeeded", "$20.00,New,Donor,Main,\"5/26/2026, 7:00 AM\",$1.00,$0.00,Missions,,new@example.org,Succeeded", "$20.00,New,Donor,Main,\"5/27/2026, 7:00 AM\",$1.00,$0.00,Missions,,new@example.org,Failed"));
  assert.deepEqual(data.donations.map(d => [data.people.find(p => p.importKey === d.personKey).contactInfo.email, d.amount, String(d.donationDate).slice(0, 10), d.currency]),
    [["pat@example.org", 1114.76, "2026-05-24", undefined], ["kim@example.org", 310, "2026-05-25", "CAD"], ["new@example.org", 20, "2026-05-26", undefined]]);
  assert.equal(data.notices.length, 2);
});

test("FellowshipOne household gifts go to the head of the household", async () => {
  const data = await load(Source.FELLOWSHIP_ONE,
    csv("P9400.csv", "Individual_ID,Household_Id,Household_Position,First_Name,Last_Name", "1,70,Child,Kim,Lee", "2,70,Head,Pat,Lee", "70,71,Head,Ann,Fox"),
    csv("G1050.csv", "Giving Detail Report", "Gift_ID,Transaction_ID,Contributor_Type,Contributor_ID,Contributor_Name,Batch_Name,Fund,SubFund,Received_Date,Type,Reference,Amount,Memo", "1,,Household,70,Lee Family,Sunday,General,,01/04/2026,Check,12,\"$1,234.00\",", "2,,Individual,70,Ann Fox,Sunday,Missions,Kenya,01/04/2026,Cash,,$5.00,"));
  assert.deepEqual(data.donations.map(d => [d.personKey, d.amount]), [["2", 1234], ["70", 5]]);
  assert.deepEqual(data.funds.map(f => f.name), ["General", "Missions : Kenya"]);
});

test("Elvanto families share their parents' names, and written dates are read", async () => {
  const data = await load(Source.ELVANTO, csv("people.csv", "Member ID,People Category,First Name,Preferred Name,Last Name,Date of Birth,Cellphone Number,Home Address,Home City,Home Postcode,Primary & Spouse Full Names,Family Relationship", "a1,Member,Patricia,Pat,Lee,\"12 March, 1975\",555-0100,1 Main St,Perth,6000,Pat Lee & Sam Lee,Primary", "a2,Member,Kim,,Lee,20/7/85,,,,,Pat Lee & Sam Lee,Child", "a3,Visitor,Ann,,Fox,03-14,,,,,,"));
  assert.deepEqual(families(data), [["Lee", ["Patricia", "Kim"]], ["Fox", ["Ann"]]]);
  assert.deepEqual(data.people.map(p => p.birthDate), ["1975-03-12", "1985-07-20", undefined]);
  assert.equal(data.people[0].contactInfo.zip, "6000");
  assert.equal(data.notices.length, 1);
});

test("Elvanto's day-first gift dates are settled by the people file, or assumed and pointed out", async () => {
  // The columns and values of Elvanto's own sample files.
  const gifts = csv("transactions.csv", "First Name,Last Name,Date,Method,Account,Tax Deductible,Amount,Pledge", "Peter,Polley,11/12/14,Cash,New Garden Shed,N,$35,Yes");
  const people = csv("people.csv", "First Name,Last Name,Date of Birth,Family Identifier,Family Relationship,People Category", "Peter,Polley,20/7/85,1,Primary,Member");
  const both = await load(Source.ELVANTO, people, gifts);
  assert.deepEqual([String(both.donations[0].donationDate).slice(0, 10), both.donations[0].personKey, both.funds[0].name, both.notices.length], ["2014-12-11", both.people[0].importKey, "New Garden Shed", 0]);
  const alone = await readPlatform(gifts, Source.ELVANTO);
  assert.equal(String(alone.donations[0].donationDate).slice(0, 10), "2014-12-11");
  assert.ok(alone.notices.some(n => n.includes("11/12/14")));
});

// The columns each platform's own giving export has, in the words of the tools that read real ones.
test("native giving exports are recognized and keep the giver, date, fund, method and check", async () => {
  const cases: [Source, string, string][] = [
    [Source.ELVANTO, "Person,Receipt Name,Date Added,Transaction Date,Amount,Tax Ded.,Memo,Method,Check Number,Transaction ID,External Notes,Account / Sub Account", '"Lee, Pat",Pat Lee,06/01/2026,04/01/2026,$20.00,Yes,,Check,12,9,,General'],
    [Source.REALM, "Name,Email,Phone,Fund Name,Amount,Type,Gift Date,Check/Ref#,Voided", '"Lee, Pat",p@example.org,,General,$20.00,Check,1/4/2026,12,No'],
    [Source.SERVANT_KEEPER, "Tax,Individual ID,First Name,Last Name,E-Mail,Cell Phone,Address,Account Name,Amount,Pay Type,Batch Date,Check #", "Yes,5,Pat,Lee,p@example.org,,,General,20.00,Check,1/4/2026,12"],
    [Source.CCB_CSV, "Transaction ID,Status,Tax Deductible,Payer ID,First Name,Last Name,Email,Mobile Number,Fund Name,Amount,Payment Type,Received On,Payment Reference", "9,Success,Yes,77,Pat,Lee,p@example.org,,General,20.00,Check,1/4/2026,12"],
    [Source.CCB_CSV, "Tax Deductible,Ind ID,Name,COA Category,Amount,Payment Type,Date,Check Number", 'Yes,5,"Lee, Pat",General,20.00,Check,2026-01-04,12'],
    [Source.FELLOWSHIP_ONE, "Contributor_ID,Contributor_Name,Preferred_Phone,Preferred_Email,Fund,Fund_Type,Received_Date,Type,Reference,Amount", '5,"Lee, Pat",,p@example.org,General,Contribution,01/04/2026,Check,12,20.00'],
    [Source.ACS, "IndvID,Name,Email,Phone,Address1,Address2,CSZ,Description,Amount,FullType,PostDate,Reference", '5,"Lee, Pat",p@example.org,,,,,General,20.00,Check,1/4/2026,12'],
    [Source.SHELBY_NEXT, "Tax Deductible,User Id,First Name,Last Name,Category,Amount,Payment Method,Note,Date,Check Number", "Yes,5,Pat,Lee,General,20.00,Check,,1/4/2026,12"],
    [Source.SUBSPLASH, "Donor ID,First name,Last name,email,fund,Gross amount,Payment method,Transaction date,Check number,status", "5,Pat,Lee,p@example.org,General,$20.00,Check,01/04/26,12,succeeded"],
    [Source.TOUCHPOINT, "NonTaxDed,PeopleId,Name,Fund,ContributionAmount,ContributionType,ContributionDate,CheckNo", '0,5,"Lee, Pat",General,20.00,Check,1/4/2026,12']
  ];
  for (const [source, header, row] of cases) {
    const data = await load(source, csv("giving.csv", header, row));
    const [gift] = data.donations;
    assert.deepEqual([data.people.map(p => `${p.name.first} ${p.name.last}`), data.people[0].importKey === gift.personKey, gift.amount, String(gift.donationDate).slice(0, 10), data.funds.map(f => f.name), gift.method, gift.methodDetails],
      [["Pat Lee"], true, 20, "2026-01-04", ["General"], "Check", "12"],
      source + " " + header);
  }
});

test("TouchPoint's standard people and donor detail exports", async () => {
  const data = await load(Source.TOUCHPOINT,
    csv("people.csv", "PeopleId,Title,FirstName,LastName,Address,Address2,City,State,Country,Zip,Email,BirthDate,BirthDay,JoinDate,HomePhone,CellPhone,WorkPhone,MemberStatus,Age,Married,Wedding,FamilyId,FamilyPosition,Gender,School,Grade,Campus", "5,Mr.,Pat,Lee,1 Main St,,Tulsa,OK,,74101,p@example.org,3/9/1980,3/9,1/2/2010,555-0101,555-0100,,Member,46,Married,6/2/2001,2,Primary Adult,Male,,,Main", "6,,Kim,Lee,1 Main St,,Tulsa,OK,,74101,,4/30/2015,4/30,,,,,Just Added,11,Single,,2,Child,Female,,5,Main", "7,,Jo,Lee,1 Main St,,Tulsa,OK,,74101,,5/1/1981,5/1,,,,,Member,45,Married,6/2/2001,2,Primary Adult,Female,,,Main"),
    csv("giving.csv", "FamilyId,Date,GiverId,CreditGiverId,HeadName,SpouseName,Amount,CheckNo,ContributionDesc,FundId,FundName,BundleHeaderId", "2,1/4/2026,7,5,Pat Lee,Jo Lee,20.00,12,,1,General,44"));
  const [pat] = data.people;
  assert.deepEqual([families(data), data.people.map(p => ImportHelper.toHouseholdRole(p.householdRole)), pat.maritalStatus, String(pat.anniversary).slice(0, 10), pat.membershipStatus],
    [[["Lee", ["Pat", "Kim", "Jo"]]], ["Head", "Child", "Spouse"], "Married", "2001-06-02", "Member"]);
  const [gift] = data.donations;
  assert.deepEqual([gift.personKey, gift.amount, gift.methodDetails, data.batches.length, data.funds[0].name], ["7", 20, "12", 1, "General"]);
});

test("TouchPoint pledges and reversed gifts are not counted as gifts", async () => {
  const data = await load(Source.TOUCHPOINT, csv("giving.csv", "PeopleId,Name,Fund,ContributionAmount,ContributionType,ContributionDate,CheckNo", ...["Online", "Pledge", "Reversed", "Returned Check"].map((type, i) => `5,Pat Lee,General,${10 + i}.00,${type},1/4/2026,`)));
  assert.deepEqual(data.donations.map(d => d.amount), [10]);
});

test("ACS people and gifts are linked by the individual ID", async () => {
  const data = await load(Source.ACS,
    csv("people.csv", "Family Number,Individual Number,Individual ID,LastName,FirstName,Address1,Address2,City,State,ZIPCode,HomeEmailAddr,WorkEmailAddr,HomePhone,WorkPhone,CellPhone", "900,1,5,Lee,Pat,1 Main St,,Tulsa,OK,74101,p@example.org,,555-0101,,555-0100", "900,2,6,Lee,Kim,1 Main St,,Tulsa,OK,74101,,,,,"),
    csv("gifts.csv", "IndvID,Name,Description,Amount,FullType,PostDate,Reference", '6,"Lee, Kim",Missions,20.00,Cash,1/4/2026,'));
  assert.deepEqual([families(data), data.people[0].contactInfo.email, data.people[0].contactInfo.zip, data.donations[0].personKey, data.funds[0].name], [[["Lee", ["Pat", "Kim"]]], "p@example.org", "74101", "6", "Missions"]);
});

test("money that went back is left out", async () => {
  const realm = await load(Source.REALM, csv("giving.csv", "Name,Email,Phone,Fund Name,Amount,Type,Gift Date,Check/Ref#,Voided", "Pat Lee,,,General,20.00,Cash,1/4/2026,,No", "Pat Lee,,,General,30.00,Cash,1/4/2026,,Yes"));
  const tithely = await load(Source.TITHELY_CSV, csv("deposit.csv", "First Name,Last Name,Email,Fund Name,Gross,Transaction Status,Created At Date,Refunded At Date", "Pat,Lee,,General,50.00,succeeded,2026-09-25,", "Pat,Lee,,General,51.00,failed,2026-09-25,", "Pat,Lee,,General,52.00,succeeded,2026-09-25,2026-09-27"));
  assert.deepEqual([realm.donations.map(d => d.amount), tithely.donations.map(d => d.amount)], [[20], [50]]);
});

test("Pushpay givers are matched to church members by name, not by Pushpay's own number", async () => {
  const data = await load(Source.CCB_CSV, csv("people.csv", "Individual ID,Family ID,First,Last,Email", "77,1,Someone,Else,", "5,2,Pat,Lee,p@example.org"), csv("giving.csv", "Transaction ID,Status,Payer ID,First Name,Last Name,Email,Fund Name,Amount,Payment Type,Received On", "9,Success,77,Pat,Lee,p@example.org,General,20.00,Card,9/16/2026"));
  assert.deepEqual([data.donations[0].personKey, data.people.length], ["5", 2]);
});

const PLANNING_PEOPLE = "Person ID,Name Prefix,Given Name,First Name,Nickname,Middle Name,Last Name,Birthdate,Anniversary,Gender,Child,Marital Status,Status,Membership,Home Address Street Line 1,Home Address Street Line 2,Home Address City,Home Address State,Home Address Zip Code,Mobile Phone Number,Home Phone Number,Home Email,Work Email,Household ID,Household Name,Household Primary Contact";

test("a Planning Center people export keeps every column B1 has a place for", async () => {
  const data = await load(Source.PLANNING_CENTER_ZIP, csv("people.csv", PLANNING_PEOPLE, "11,Dr.,,Pat,Patty,Q,Lee,1980-03-09,2001-06-02,Female,false,Married,active,Member,1 Main St,Apt 2,Tulsa,OK,74101,555-0100,555-0101,p@example.org,,900,Lee Household,Pat Lee", "12,,,Kim,,,Lee,2015-04-30,,Male,true,,active,Visitor,1 Main St,Apt 2,Tulsa,OK,74101,,,,,900,Lee Household,Pat Lee"));
  const [pat, kim] = data.people;
  assert.deepEqual([
    pat.name.prefix, pat.name.first, pat.name.nick, pat.name.middle, pat.name.last, pat.membershipStatus, pat.maritalStatus, pat.gender
  ], [
    "Dr.", "Pat", "Patty", "Q", "Lee", "Member", "Married", "Female"
  ]);
  const c = pat.contactInfo;
  assert.deepEqual([
    c.address1, c.address2, c.city, c.state, c.zip, c.mobilePhone, c.homePhone, c.email
  ], [
    "1 Main St", "Apt 2", "Tulsa", "OK", "74101", "555-0100", "555-0101", "p@example.org"
  ]);
  assert.deepEqual([families(data), kim.householdRole], [[["Lee Household", ["Pat", "Kim"]]], "Child"]);
});

test("Realm's own people columns are read", async () => {
  const data = await load(Source.REALM, csv("list.csv",
    "Individual Id,Label,First Name,Last Name,Primary Email,Family Id,Primary Phone Number,Title,Individual Status,Address Line 1 (Primary),Address Line 2 (Primary),Address City (Primary),Address Postal Code (Primary),Address State (Primary),Membership Date,Primary Email Address,Alternate Email Address,Home Phone Number,Mobile Phone Number,Date of Birth,Marital Status,Family Position,Pronouns,Member Status",
    "5,Pat Lee,Pat,Lee,p@example.org,2,555-0100,Dr.,Active,1 Main St,,Tulsa,74101,OK,1/2/2010,p@example.org,,555-0101,555-0100,3/9/1980,Married,Head,,Member"));
  const [pat] = data.people, c = pat.contactInfo;
  assert.deepEqual([
    pat.importKey, pat.name.first, pat.name.last, pat.membershipStatus, pat.householdRole, String(pat.birthDate).slice(0, 10), c.email, c.mobilePhone, c.homePhone, c.address1, c.city, c.state, c.zip
  ],
  [
    "5", "Pat", "Lee", "Member", "Head", "1980-03-09", "p@example.org", "555-0100", "555-0101", "1 Main St", "Tulsa", "OK", "74101"
  ]);
});

test("a giving file says when its fund or donor column is not found, and leaves out full refunds", async () => {
  const people = csv("people.csv", PLANNING_PEOPLE, "11,,,Pat,,,Lee" + ",".repeat(19));
  const head = "Donation ID,Received Date,Amount,Refund Amount,Payment Method,Status";
  const bare = await load(Source.PLANNING_CENTER_ZIP, people, csv("donations.csv", head, "1,2026-01-04,20.00,0.00,Cash,succeeded", "2,2026-01-04,30.00,-30.00,Card,"));
  assert.deepEqual([bare.donations.map(d => [d.amount, d.personKey]), bare.notices.filter(n => /column was found/.test(n)).length], [[[20, ""]], 2]);
  const full = await load(Source.PLANNING_CENTER_ZIP, people, csv("donations.csv", head + ",Donor Name,Fund", "1,2026-01-04,20.00,,Cash,succeeded,Pat Lee,Missions"));
  assert.deepEqual([full.donations[0].personKey, full.funds.map(f => f.name), full.notices.filter(n => /column was found/.test(n)).length], ["11", ["Missions"], 0]);
});

test("Realm's repeated columns and primary address load", async () => {
  const data = await load(Source.REALM, csv("Individual List.csv", "Individual Id,Label,First Name,Last Name,Primary Email,Family Id,Primary Phone Number,First Name,Last Name,Individual Status,Address Line 1 (Primary),Address City (Primary),Address Postal Code (Primary),Address State (Primary),Date of Birth,Family Position", "1,Pat Lee,,,pat@example.org,5,555-0100,Pat,Lee,Active,1 Main St,Tulsa,74101,OK,3/9/1980,Head"));
  assert.deepEqual([data.people[0].name.first, data.people[0].contactInfo.zip, data.people[0].contactInfo.mobilePhone], ["Pat", "74101", "555-0100"]);
});

test("Servant Keeper's plain Phone column is the home phone", async () => {
  const data = await load(Source.SERVANT_KEEPER, xlsx("people.xlsx", { Sheet1: [["Individual ID", "Family ID", "First Name", "Last Name", "Phone", "Cell Phone", "Wedding Date"], [1, 5, "Pat", "Lee", "555-0101", "555-0100", new Date(Date.UTC(2001, 5, 2))]] }));
  assert.deepEqual([data.people[0].contactInfo.homePhone, data.people[0].contactInfo.mobilePhone, String(data.people[0].anniversary)], ["555-0101", "555-0100", "2001-06-02"]);
});

test("a file without the needed columns is refused instead of importing nothing", async () => {
  await assert.rejects(readPlatform(csv("x.csv", "Color,Size", "Red,L"), Source.REALM), /No people, groups or gifts/);
  await assert.rejects(readPlatform(csv("x.csv", "Date,Amount", "soon,5"), Source.REALM), /Invalid giving date/);
});

test("dates are read by their parts and impossible ones are refused", () => {
  assert.deepEqual([
    "2026-02-30", "13/1/2026", "02/29/2024", "Sep 17, 1994", "1/2/34", "07/20/    ", "17-Sep-94", "2026-05-01T23:30:00-08:00"
  ].map(d => toDay(d)), [
    undefined, undefined, "2024-02-29", "1994-09-17", "1934-01-02", undefined, "1994-09-17", "2026-05-01"
  ]);
  assert.equal(toDay("13/1/2026", true), "2026-01-13");
});

test("a typed server address becomes its API base, or is refused with a reason", () => {
  assert.equal(parseServerAddress(" church.example.org/api/ ", "https:"), "https://church.example.org/api");
  assert.equal(parseServerAddress("https://church.example.org/api/membership", "https:"), "https://church.example.org/api");
  assert.equal(parseServerAddress("localhost:8084/health", "https:"), "http://localhost:8084");
  for (const bad of ["", "not an address", "ftp://church.example.org", "https://user:pass@church.example.org"]) assert.throws(() => parseServerAddress(bad, "https:"), /Enter the address/, bad);
  assert.throws(() => parseServerAddress("http://church.example.org", "https:"), /https/);
  assert.equal(parseServerAddress("http://church.example.org", "http:"), "http://church.example.org");
});
