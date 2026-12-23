import type { ImportDataInterface } from "../ImportHelper";

export const SAMPLE_PHOTO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

// A small church with at least one row in every category, shaped like a read from the B1 database.
export const sampleChurch = () => ({
  people: [
    {
      id: "p1",
      importKey: "p1",
      householdKey: "h1",
      campusKey: "c1",
      householdRole: "Head",
      name: { first: "Zoë", last: "O'Brien", middle: "Q", nick: "Z", display: "Zoë O'Brien", prefix: "Dr.", suffix: "Jr." },
      contactInfo: { email: "zoe@example.org", mobilePhone: "555-0100", homePhone: "555-0101", address1: "1 Main St", address2: "Apt 2", city: "Springfield", state: "IL", zip: "01234" },
      birthDate: "1980-02-29",
      anniversary: "2005-06-04",
      gender: "Female",
      maritalStatus: "Married",
      membershipStatus: "Member",
      donorNumber: "0042",
      nametagNotes: "Nuts",
      optedOut: true,
      photo: SAMPLE_PHOTO
    },
    { id: "p2", importKey: "p2", householdKey: "h1", householdRole: "Child", name: { first: "Ben", last: "O'Brien", display: "Ben O'Brien" }, contactInfo: {}, birthDate: "2015-12-31", grade: "5", school: "East" },
    { id: "p3", importKey: "p3", householdKey: "h2", householdRole: "Other", name: { first: "Ann", last: "O'Brien", display: "Ann O'Brien" }, contactInfo: {} }
  ],
  households: [{ importKey: "h1", name: "O'Brien" }, { importKey: "h2", name: "O'Brien" }],
  campuses: [{ id: "c1", importKey: "c1", name: "Main", address1: "1 Church Rd", city: "Springfield", timezone: "America/Chicago" }],
  services: [{ id: "s1", importKey: "s1", campusId: "c1", campusKey: "c1", name: "Sunday" }],
  serviceTimes: [{ id: "st1", importKey: "st1", serviceId: "s1", serviceKey: "s1", name: "9 AM", dayOfWeek: 0, startTime: "09:00", endTime: "10:00", checkinOpenMinutes: 30, checkinCloseMinutes: 15 }],
  groups: [
    { id: "g1", importKey: "g1", campusKey: "c1", categoryName: "Kids", name: "Fifth Grade", trackAttendance: true, parentPickup: true, printNametag: false, about: "Line one\nLine \"two\", and more", labelArray: ["Red", "Blue"], capacity: 12, minGrade: "4", maxGrade: "5", joinPolicy: "request", confidential: false },
    { id: "g2", importKey: "g2", categoryName: "Adults", name: "Choir", trackAttendance: false }
  ],
  groupServiceTimes: [{ id: "gst1", groupId: "g1", serviceTimeId: "st1" }],
  groupMembers: [{ id: "gm1", groupId: "g1", personId: "p2", leader: false }, { id: "gm2", groupId: "g1", personId: "p1", leader: true }],
  sessions: [{ id: "se1", importKey: "se1", groupId: "g1", serviceTimeId: "st1", sessionDate: "2026-03-08T00:00:00.000Z" }],
  visits: [{ id: "v1", importKey: "v1", personId: "p2", serviceId: "s1", groupId: "g1", visitDate: "2026-03-08T00:00:00.000Z", checkinTime: "2026-03-08T14:55:00.000Z", checkinType: "member" }],
  visitSessions: [{ id: "vs1", visitId: "v1", sessionId: "se1" }],
  funds: [{ id: "f1", importKey: "f1", name: "General", taxDeductible: true, visible: true }, { id: "f2", importKey: "f2", name: "Building", taxDeductible: false, visible: false }],
  batches: [{ id: "b1", importKey: "b1", name: "Sunday", batchDate: "2026-03-08" }],
  donations: [
    { id: "d1", importKey: "d1", batchId: "b1", personId: "p1", donationDate: "2026-03-08", amount: 100.1, currency: "usd", method: "Check", methodDetails: "1001", notes: "Thanks", memo: "Memo", status: "complete", transactionId: "t1" },
    { id: "d2", importKey: "d2", batchId: "b1", donationDate: "2026-03-08", amount: 5, method: "Cash", status: "complete" }
  ],
  fundDonations: [{ id: "fd1", donationId: "d1", fundId: "f1", amount: 60.05 }, { id: "fd2", donationId: "d1", fundId: "f2", amount: 40.05 }, { id: "fd3", donationId: "d2", fundId: "f1", amount: 5 }],
  forms: [{ id: "fo1", importKey: "fo1", name: "Registration", contentType: "person", restricted: true, description: "Sign up", groupKey: "g1", accessStartTime: "2026-01-01T12:00:00.000Z" }],
  questions: [
    { id: "q1", questionKey: "q1", formId: "fo1", title: "Color", fieldType: "Multiple Choice", choices: [{ value: "r", text: "Red" }], required: true, sort: 1 },
    { id: "q2", questionKey: "q2", formId: "fo1", parentKey: "q1", title: "Why", fieldType: "Textbox", sort: 2 }
  ],
  formSubmissions: [{ id: "fs1", importKey: "fs1", formId: "fo1", formKey: "fo1", contentId: "p1", personKey: "p1", contentType: "person", submissionDate: "2026-02-01T10:00:00.000Z" }],
  answers: [{ id: "a1", formSubmissionId: "fs1", questionId: "q1", value: "r" }, { id: "a2", formSubmissionId: "fs1", questionId: "q2", value: "Because" }],
  personFields: [{ id: "pf1", importKey: "pf1", name: "T-Shirt", fieldType: "Textbox", sort: 1 }],
  personFieldValues: [{ personKey: "p1", fieldName: "T-Shirt", value: "007" }],
  householdPickupPeople: [{ importKey: "hp1", householdKey: "h1", name: "Gran", relationship: "Grandparent", status: "trusted", notes: "Red car" }, { importKey: "hp2", householdKey: "h1", name: "Bob", status: "notAuthorized" }],
  lists: [{ id: "l1", importKey: "l1", name: "Choir", scope: "org", autoRefresh: true, rules: { conditions: [{ provider: "group", entityId: "g2" }] }, actions: [{ groupId: "g1" }] }],
  campaigns: [{ importKey: "ca1", fundKey: "f2", name: "New roof", description: "Phase 1", goalAmount: 5000.5, startDate: "2026-01-01", endDate: "2026-12-31", showPublic: true, allowSelfPledge: false }],
  pledges: [{ importKey: "pl1", campaignKey: "ca1", personKey: "p1", amount: 250.25 }],
  recurringGifts: [{ importKey: "sub_1", personKey: "p1", provider: "stripe", customerId: "cus_1", currency: "usd" }],
  recurringGiftFunds: [{ recurringGiftKey: "sub_1", fundKey: "f1", amount: 20 }],
  notes: [
    { importKey: "n1", personKey: "p1", threadId: "t1", confidential: false, author: "Jane Doe", timeSent: "2025-03-04T15:00:00.000Z", content: "First visit\nVery kind" },
    { importKey: "n2", personKey: "p1", threadId: "t1", confidential: false, author: "Sam Roe", timeSent: "2025-04-04T15:00:00.000Z", content: "Called" },
    { importKey: "n3", personKey: "p1", threadId: "t2", confidential: true, author: "Jane Doe", timeSent: "2025-05-04T15:00:00.000Z", content: "Private" }
  ]
}) as unknown as ImportDataInterface;
