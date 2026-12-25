import { amountAt } from "../Giving";
import { UploadHelper, CsvRow } from "../UploadHelper";
import {
  ImportHelper, ImportPersonInterface, ImportHouseholdInterface
  , ImportCampusInterface, ImportServiceInterface, ImportServiceTimeInterface
  , ImportGroupInterface, ImportGroupMemberInterface, ImportGroupServiceTimeInterface
  , ImportVisitInterface, ImportSessionInterface, ImportVisitSessionInterface
  , ImportDonationBatchInterface, ImportFundInterface, ImportDonationInterface
  , ImportFundDonationInterface, ImportDataInterface, ImportFormsInterface
  , ImportQuestionsInterface, ImportFormSubmissions, ImportAnswerInterface
  , ImportPersonFieldInterface, ImportPersonFieldValueInterface
  , ImportHouseholdPickupInterface, ImportListInterface
} from "../ImportHelper";
import type JSZip from "jszip";
import { Locale } from "../Locale";

// Columns explicitly consumed by loadPeople (and ExportB1ZipHelper.exportPeople).
// Anything else in people.csv is treated as a custom field and routed to a form.
const KNOWN_PEOPLE_COLUMNS = new Set<string>([
  "importKey",
  "household",
  "householdKey",
  "householdName",
  "householdRole",
  "displayName",
  "lastName",
  "firstName",
  "middleName",
  "nickName",
  "prefix",
  "suffix",
  "birthDate",
  "gender",
  "maritalStatus",
  "membershipStatus",
  "anniversary",
  "grade",
  "school",
  "donorNumber",
  "nametagNotes",
  "optedOut",
  "campus",
  "homePhone",
  "mobilePhone",
  "workPhone",
  "email",
  "address1",
  "address2",
  "city",
  "state",
  "zip",
  "photo"
]);

// Each file owns its parsed rows, including while CSV and photo reads are pending.
const readB1Zip = async (file: File): Promise<ImportDataInterface> => {
  const people: ImportPersonInterface[] = [];
  const households: ImportHouseholdInterface[] = [];
  const explicitHouseholds = new Set<string>();
  const campuses: ImportCampusInterface[] = [];
  const services: ImportServiceInterface[] = [];
  const serviceTimes: ImportServiceTimeInterface[] = [];
  const groupServiceTimes: ImportGroupServiceTimeInterface[] = [];
  const groups: ImportGroupInterface[] = [];
  const groupMembers: ImportGroupMemberInterface[] = [];
  const sessions: ImportSessionInterface[] = [];
  const visits: ImportVisitInterface[] = [];
  const visitSessions: ImportVisitSessionInterface[] = [];
  const batches: ImportDonationBatchInterface[] = [];
  const funds: ImportFundInterface[] = [];
  const donations: ImportDonationInterface[] = [];
  const fundDonations: ImportFundDonationInterface[] = [];
  const forms: ImportFormsInterface[] = [];
  const questions: ImportQuestionsInterface[] = [];
  const formSubmissions: ImportFormSubmissions[] = [];
  const answers: ImportAnswerInterface[] = [];
  const personFields: ImportPersonFieldInterface[] = [];
  const personFieldValues: ImportPersonFieldValueInterface[] = [];
  const householdPickupPeople: ImportHouseholdPickupInterface[] = [];
  const lists: ImportListInterface[] = [];
  const notices: string[] = [];
  const acceptedPeopleRows: CsvRow[] = [];

  const loadAnswers = (data: ImportAnswerInterface[]) => {
    for (let i = 0; i < data.length; i++) {
      if (data[i].value !== undefined) {
        if (!data[i].formSubmissionKey?.trim()) throw new Error(Locale.label("errors.answerKey", "answers.csv row {row} needs a formSubmissionKey.", { row: i + 2 }));
        answers.push(data[i]);
      }
    }
  };

  const csvBool = (value: unknown) => {
    if (value === undefined || value === null || value === "") return undefined;
    if (value === true || value === "TRUE" || value === "true") return true;
    if (value === false || value === "FALSE" || value === "false") return false;
    return undefined;
  };

  const csvNumber = (value: unknown) => {
    if (value === undefined || value === null || value === "") return undefined;
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  };

  const parseChoices = (value: unknown) => {
    if (typeof value !== "string") return value;
    const text = value.trim();
    if (!text.startsWith("[") && !text.startsWith("{")) return value;
    try { return JSON.parse(text); } catch { return value; }
  };

  // formSubmissions.csv stores the date as text; a blank or unreadable value stays undefined
  const parseSubmissionDate = (value: string): Date | undefined => {
    if (!value || !value.trim()) return undefined;
    const date = new Date(value);
    return isNaN(date.getTime()) ? undefined : date;
  };

  const loadFormSubmissions = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      if (data[i].personKey !== undefined) {
        const row = data[i];
        formSubmissions.push({
          // answers.csv points at submissions by row number when the file has no importKey column
          importKey: row.importKey || (i + 1).toString(),
          formKey: row.formKey,
          personKey: row.personKey,
          contentType: row.contentType,
          submissionDate: parseSubmissionDate(row.submissionDate)
        } as ImportFormSubmissions);
      }
    }
  };

  const loadQuestions = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      if (data[i].title !== undefined) {
        const row = data[i];
        const question = {
          questionKey: row.questionKey,
          formKey: row.formKey,
          parentKey: row.parentKey,
          fieldType: row.fieldType,
          title: row.title,
          description: row.description,
          placeholder: row.placeholder,
          sort: csvNumber(row.sort),
          choices: parseChoices(row.choices)
        } as ImportQuestionsInterface;
        const required = csvBool(row.required);
        if (required !== undefined) question.required = required;
        questions.push(question);
      }
    }
  };

  const loadForms = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      if (data[i].name !== undefined) {
        const row = data[i];
        const form = {
          importKey: row.importKey,
          name: row.name,
          contentType: row.contentType,
          description: row.description,
          thankYouMessage: row.thankYouMessage,
          displayMode: row.displayMode,
          groupKey: row.groupKey,
          followUpSubject: row.followUpSubject,
          followUpBody: row.followUpBody,
          accessStartTime: row.accessStartTime ? new Date(row.accessStartTime) : undefined,
          accessEndTime: row.accessEndTime ? new Date(row.accessEndTime) : undefined
        } as ImportFormsInterface;
        const restricted = csvBool(row.restricted);
        const archived = csvBool(row.archived);
        const autoCreatePerson = csvBool(row.autoCreatePerson);
        if (restricted !== undefined) form.restricted = restricted;
        if (archived !== undefined) form.archived = archived;
        if (autoCreatePerson !== undefined) form.autoCreatePerson = autoCreatePerson;
        forms.push(form);
      }
    }
  };

  const loadPersonFields = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      if (data[i].name === undefined) continue;
      personFields.push({
        importKey: data[i].importKey || (personFields.length + 1).toString(),
        name: data[i].name,
        fieldType: data[i].fieldType,
        choices: data[i].choices,
        sort: csvNumber(data[i].sort)
      });
    }
  };

  const loadPersonFieldValues = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (!row.fieldName || row.value === undefined) continue;
      personFieldValues.push({ personKey: row.personKey?.toString() ?? "", fieldName: row.fieldName, value: row.value.toString() });
    }
  };

  const parseJson = (value: unknown) => {
    if (typeof value !== "string" || value.trim() === "") return undefined;
    try { return JSON.parse(value); } catch { return undefined; }
  };

  // A zip built from another zip already carries hh_ keys; don't stack the prefix.
  const hhKey = (key: string) => key.startsWith("hh_") ? key : "hh_" + key;

  // Rows point at households by the key people.csv carries, which assignHousehold prefixes with hh_.
  const loadHouseholdPickups = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      const key = row.householdKey?.toString().trim();
      if (!key || !row.name) continue;
      const householdKey = hhKey(key);
      if (!households.find(h => h.importKey === householdKey)) continue;
      householdPickupPeople.push({
        importKey: "pickup-" + (householdPickupPeople.length + 1),
        householdKey,
        personKey: row.personKey?.toString().trim() || undefined,
        name: row.name,
        relationship: row.relationship || undefined,
        status: row.status || "trusted",
        notes: row.notes || undefined,
        photoUrl: row.photoUrl || undefined
      });
    }
  };

  const loadLists = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (!row.name) continue;
      lists.push({
        importKey: row.importKey?.toString().trim() || (lists.length + 1).toString(),
        name: row.name,
        category: row.category || undefined,
        scope: row.scope || undefined,
        householdInclusion: row.householdInclusion || undefined,
        autoRefresh: csvBool(row.autoRefresh),
        notifyOnChange: csvBool(row.notifyOnChange),
        rules: parseJson(row.rules),
        actions: parseJson(row.actions),
        conditions: parseJson(row.conditions)
      });
    }
  };

  // Reserve source IDs before assigning numeric keys to rows without IDs.
  // A later split gift must never attach to an unrelated, auto-numbered gift.
  const keyGenerator = (reserved: Set<string>) => {
    let next = 1;
    return () => {
      while (reserved.has(String(next))) next++;
      return String(next++);
    };
  };

  const sourceBatchId = (row: CsvRow) => row.batchName !== undefined ? row.batch?.trim() : undefined;

  const loadDonations = (data: CsvRow[]) => {
    const nextDonationKey = keyGenerator(new Set(data.map(row => row.donationKey?.trim())));
    const nextBatchKey = keyGenerator(new Set(data.map(sourceBatchId)));
    const peopleByKey = new Map<string, ImportPersonInterface>();
    for (const person of people) {
      if (!peopleByKey.has(person.importKey)) peopleByKey.set(person.importKey, person);
    }
    const donationsByKey = new Map<string, ImportDonationInterface>();
    const batchesById = new Map<string, ImportDonationBatchInterface>();
    const batchesWithoutIds: ImportDonationBatchInterface[] = [];
    for (let i = 0; i < data.length; i++) {
      if (!Object.values(data[i]).some(v => String(v ?? "").trim())) continue;
      if (data[i].amount === undefined) throw new Error(Locale.label("errors.missingAmount", "Missing giving amount at data row {row}", { row: i + 1 }));
      {
        const d = data[i];
        const hasBatchDate = d.batchDate !== undefined && d.batchDate !== "";
        const batchName = (d.batchName && d.batchName.toString().trim()) || d.batch || "";
        // Exports from the B1 database carry each batch's id in `batch`, so same-named batches on one day stay apart.
        const batchId = sourceBatchId(d);
        let batch = batchId ? batchesById.get(batchId) : undefined;
        if (!batch && batchId) {
          batch = { importKey: batchId, name: batchName, batchDate: ImportHelper.toDateOnly(hasBatchDate ? d.batchDate : d.date) || undefined } as ImportDonationBatchInterface;
          batchesById.set(batchId, batch);
          batches.push(batch);
        }
        if (!batch) {
          const count = batchesWithoutIds.length;
          batch = ImportHelper.getOrCreateBatch(batchesWithoutIds, batchName, hasBatchDate ? d.batchDate : new Date(d.date), hasBatchDate);
          if (batchesWithoutIds.length > count) {
            batch.importKey = nextBatchKey();
            batches.push(batch);
          }
        }
        const fund = d.fund ? ImportHelper.getOrCreateFund(funds, d.fund, { taxDeductible: csvBool(d.taxDeductible), visible: csvBool(d.visible) }) : null;
        const explicitKey = d.donationKey?.toString().trim();
        let donation = explicitKey ? donationsByKey.get(explicitKey) : undefined;
        if (donation && (donation.amount !== amountAt(d.amount, i) || donation.personKey !== d.personKey || donation.batchKey !== batch.importKey || (donation.currency || "") !== (d.currency || ""))) {
          throw new Error(Locale.label("errors.splitGift", "Conflicting split gift details at data row {row}", { row: i + 1 }));
        }
        if (!donation) {
          donation = {
            importKey: explicitKey || nextDonationKey(),
            batchKey: batch.importKey,
            personKey: d.personKey,
            personId: d.personKey,
            donationDate: ImportHelper.toDateOnly(d.date) || new Date(d.date).toISOString(),
            amount: amountAt(d.amount, i),
            method: d.method,
            methodDetails: d.methodDetails,
            notes: d.notes,
            transactionId: d.transactionId || undefined,
            currency: d.currency || undefined,
            status: d.status || undefined,
            fund: fund || undefined,
            fundKey: fund?.importKey
          } as ImportDonationInterface;
          const donationPerson = peopleByKey.get(donation.personKey);
          if (donationPerson) donation.person = donationPerson;
          if (explicitKey) donationsByKey.set(explicitKey, donation);
          donations.push(donation);
        }
        if (fund) {
          const fundAmount = d.fundAmount !== undefined && d.fundAmount !== "" ? amountAt(d.fundAmount, i) : amountAt(d.amount, i);
          fundDonations.push({ donationKey: donation.importKey, fundKey: fund.importKey, amount: fundAmount } as ImportFundDonationInterface);
        }
      }
    }
  };

  // Adds funds nobody has given to yet. Funds already named in donations.csv are kept as they are.
  const loadFunds = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      const name = data[i].name?.toString().trim();
      if (name) ImportHelper.getOrCreateFund(funds, name, { taxDeductible: csvBool(data[i].taxDeductible), visible: csvBool(data[i].visible) });
    }
  };

  const loadAttendance = (data: CsvRow[]) => {
    const knownGroups = new Set(groups.map(group => group.importKey));
    const servicesByTime = new Map(serviceTimes.map(time => [time.importKey, time.serviceKey]));
    const sessionsByTime = new Map<string, ImportSessionInterface>();
    const visitsByDay = new Map<string, ImportVisitInterface>();
    for (const row of data) {
      const { personKey, groupKey, serviceTimeKey } = row;
      // Deleted groups can still appear in the attendance export.
      if (personKey === undefined || groupKey === undefined || !knownGroups.has(groupKey)) {
        if (Object.keys(row).length) notices.push(Locale.label("notices.attendance", "Skipped attendance with an unknown group or missing person key {key}", { key: personKey || "" }));
        continue;
      }

      const sessionDate = new Date(row.date);
      const sessionKey = JSON.stringify([sessionDate.getTime(), groupKey, serviceTimeKey]);
      let session = sessionsByTime.get(sessionKey);
      if (!session) {
        session = { importKey: String(sessions.length + 1), sessionDate, groupKey, serviceTimeKey } as ImportSessionInterface;
        sessions.push(session);
        sessionsByTime.set(sessionKey, session);
      }

      // Multiple times for the same service on a day share a visit, but each has a separate session.
      const serviceKey = servicesByTime.get(serviceTimeKey) ?? "";
      const day = ImportHelper.toDateOnly(row.date);
      const visitKey = JSON.stringify([day, personKey, groupKey, serviceKey]);
      let visit = visitsByDay.get(visitKey);
      if (!visit) {
        visit = {
          importKey: String(visits.length + 1),
          visitDate: new Date(row.date),
          personKey,
          serviceKey,
          groupKey,
          checkinType: row.checkinType || undefined,
          checkinTime: row.checkinTime ? new Date(row.checkinTime) : undefined
        } as ImportVisitInterface;
        visits.push(visit);
        if (day) visitsByDay.set(visitKey, visit);
      }
      visitSessions.push({ visitKey: visit.importKey, sessionKey: session.importKey } as ImportVisitSessionInterface);
    }
  };

  const campusDetails = (row: CsvRow) => ({
    address1: row.campusAddress1,
    address2: row.campusAddress2,
    city: row.campusCity,
    state: row.campusState,
    zip: row.campusZip,
    timezone: row.campusTimezone,
    website: row.campusWebsite
  });

  const loadServiceTimes = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (row.campus === undefined && row.time === undefined) continue;
      const campus = ImportHelper.getOrCreateCampus(campuses, row.campus, campusDetails(row));
      if (row.service === undefined && row.time === undefined) continue;
      const service = ImportHelper.getOrCreateService(services, row.service, campus);
      if (row.time !== undefined) ImportHelper.getOrCreateServiceTime(serviceTimes, row, service);
    }
  };

  const applyGroupFields = (group: ImportGroupInterface, row: CsvRow) => {
    const text = (key: string, prop: keyof ImportGroupInterface) => {
      if (row[key] !== undefined) (group as Record<keyof ImportGroupInterface, unknown>)[prop] = row[key];
    };
    text("about", "about");
    text("photoUrl", "photoUrl");
    text("tags", "tags");
    text("meetingTime", "meetingTime");
    text("meetingLocation", "meetingLocation");
    text("slug", "slug");
    text("joinPolicy", "joinPolicy");
    text("minGrade", "minGrade");
    text("maxGrade", "maxGrade");
    const flags: [string, keyof ImportGroupInterface][] = [
      ["attendanceReminders", "attendanceReminders"],
      ["parentPickup", "parentPickup"],
      ["printNametag", "printNametag"],
      ["discussionsEnabled", "discussionsEnabled"],
      ["announcementsEnabled", "announcementsEnabled"],
      ["archived", "archived"],
      ["publicRoster", "publicRoster"],
      ["confidential", "confidential"],
      ["checkinClosed", "checkinClosed"]
    ];
    flags.forEach(([key, prop]) => {
      const value = csvBool(row[key]);
      if (value !== undefined) (group as Record<keyof ImportGroupInterface, unknown>)[prop] = value;
    });
    (["minAgeMonths", "maxAgeMonths", "capacity", "guestCapacity", "volunteerRatio", "minVolunteers"] as const).forEach((key) => {
      const value = csvNumber(row[key]);
      if (value !== undefined) group[key] = value;
    });
    if (row.labels !== undefined) group.labelArray = row.labels.split(",").map((label: string) => label.trim()).filter(Boolean);
    if (row.campus) {
      const campus = campuses.find(c => c.name === row.campus);
      if (campus) group.campusKey = campus.importKey;
    }
  };

  const loadGroups = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      // Older zips list a group's extra service times as rows with only importKey and serviceTimeKey filled in.
      const continuation = data[i].name === undefined && ImportHelper.getByImportKey(groups, data[i].importKey);
      if (data[i].name !== undefined || continuation) {
        const group = continuation || ImportHelper.getOrCreateGroup(groups, data[i]);
        if (!continuation) applyGroupFields(group, data[i]);
        const serviceTimeKey = data[i].serviceTimeKey;
        if (group !== null && serviceTimeKey !== undefined && serviceTimeKey !== null && serviceTimeKey !== "") {
          const gst = { groupKey: group.importKey, groupId: group.importKey, serviceTimeKey } as ImportGroupServiceTimeInterface;
          if (!groupServiceTimes.find(existing => existing.groupKey === gst.groupKey && existing.serviceTimeKey === gst.serviceTimeKey)) groupServiceTimes.push(gst);
        }
      }
    }
    return groups;
  };

  const loadGroupMembers = (data: CsvRow[]) => {
    for (let i = 0; i < data.length; i++) {
      if (Object.keys(data[i]).length === 0) continue;
      // Exports include memberships for people or groups that aren't in the file; skip those rows.
      if (data[i].groupKey === undefined || !ImportHelper.getByImportKey(groups, data[i].groupKey) || !ImportHelper.getByImportKey(people, data[i].personKey)) {
        notices.push(Locale.label("notices.groupMember", "Skipped groupmembers.csv row {row} with a missing person or group", { row: i + 2 }));
        continue;
      }
      const leader = csvBool(data[i].leader);
      groupMembers.push({ groupKey: data[i].groupKey, personKey: data[i].personKey, leader: leader === true } as ImportGroupMemberInterface);
    }
  };

  const loadPeople = async (data: CsvRow[], zip: JSZip) => {
    const photoPromises: Promise<void>[] = [];
    for (let i = 0; i < data.length; i++) {
      if (data[i].lastName !== undefined) {
        const rawRow = { ...data[i] };
        // The parsed row becomes the person; name and contactInfo are filled in below.
        const p = data[i] as Partial<ImportPersonInterface>;
        p.name = { first: data[i].firstName ?? "", last: data[i].lastName ?? "", middle: data[i].middleName ?? "", nick: data[i].nickName ?? "", display: data[i].displayName ?? "", prefix: data[i].prefix ?? "", suffix: data[i].suffix ?? "" };
        if (data[i].prefix !== undefined) (p.name as { prefix?: string }).prefix = data[i].prefix;
        p.contactInfo = { address1: data[i].address1 ?? "", address2: data[i].address2 ?? "", city: data[i].city ?? "", state: data[i].state ?? "", zip: data[i].zip ?? "", homePhone: data[i].homePhone ?? "", mobilePhone: data[i].mobilePhone ?? "", workPhone: data[i].workPhone ?? "", email: data[i].email ?? "" };
        if (data[i].householdRole) p.householdRole = data[i].householdRole;
        if (data[i].anniversary) p.anniversary = ImportHelper.toDateOnly(data[i].anniversary) || data[i].anniversary;
        if (data[i].grade !== undefined) p.grade = data[i].grade;
        if (data[i].school !== undefined) p.school = data[i].school;
        if (data[i].donorNumber !== undefined) p.donorNumber = data[i].donorNumber;
        if (data[i].nametagNotes !== undefined) p.nametagNotes = data[i].nametagNotes;
        const optedOut = csvBool(data[i].optedOut);
        if (optedOut !== undefined) p.optedOut = optedOut;
        if (data[i].campus) (p as ImportPersonInterface & { campusName?: string }).campusName = data[i].campus;
        if (data[i].birthDate) p.birthDate = ImportHelper.toDateOnly(data[i].birthDate) || data[i].birthDate;
        assignHousehold(data[i]);
        if (p.photo !== undefined) {
          const photoFile = zip?.file(p.photo);
          delete p.photo;
          if (!photoFile) notices.push(Locale.label("notices.missingPhoto", "Missing photo for people.csv row {row}", { row: i + 2 }));
          if (photoFile) {
            photoPromises.push(
              photoFile.async("base64").then((base64: string) => {
                if (base64) p.photo = "data:image/png;base64," + base64;
              }).catch((e: unknown) => {
                notices.push(Locale.label("notices.unreadablePhoto", "Unreadable photo for people.csv row {row}", { row: i + 2 }));
                console.error("Could not read archive photo", e);
              })
            );
          }
        }
        people.push(p as ImportPersonInterface);
        acceptedPeopleRows.push(rawRow);
      } else if (Object.keys(data[i]).length) notices.push(Locale.label("notices.noLastName", "Skipped people.csv row {row} without a last name", { row: i + 2 }));
    }
    await Promise.all(photoPromises);
    return people;
  };

  const extractPeopleCustomFieldsAsForm = () => {
    if (acceptedPeopleRows.length === 0) return;

    const customColumns: string[] = [];
    const seen = new Set<string>();
    acceptedPeopleRows.forEach(row => {
      Object.keys(row).forEach(col => {
        const trimmed = col.trim();
        if (trimmed === "" || KNOWN_PEOPLE_COLUMNS.has(trimmed) || seen.has(col)) return;
        seen.add(col);
        customColumns.push(col);
      });
    });
    if (customColumns.length === 0) return;

    const hasAnyValue = acceptedPeopleRows.some(row =>
      customColumns.some(c => (row[c] ?? "").toString().trim() !== ""));
    if (!hasAnyValue) return;

    const FORM_KEY = "custom_people_form";
    forms.push({ importKey: FORM_KEY, name: "Imported Data", contentType: "person" } as ImportFormsInterface);
    customColumns.forEach((col, idx) => {
      questions.push({
        formKey: FORM_KEY,
        questionKey: `cq_${col}`,
        title: col,
        fieldType: "text",
        sort: idx + 1,
        required: false
      } as ImportQuestionsInterface);
    });

    acceptedPeopleRows.forEach(row => {
      const personImportKey = row.importKey?.toString() ?? "";
      if (!personImportKey) return;
      const rowAnswers: { questionKey: string; value: string }[] = [];
      customColumns.forEach(col => {
        const value = (row[col] ?? "").toString().trim();
        if (value !== "") rowAnswers.push({ questionKey: `cq_${col}`, value });
      });
      if (rowAnswers.length === 0) return;

      const submissionKey = `cs_${personImportKey}`;
      formSubmissions.push({
        importKey: submissionKey,
        formKey: FORM_KEY,
        personKey: personImportKey,
        contentType: "person",
        submissionDate: new Date()
      } as unknown as ImportFormSubmissions);
      rowAnswers.forEach(a => {
        answers.push({
          questionKey: a.questionKey,
          formSubmissionKey: submissionKey,
          value: a.value
        } as ImportAnswerInterface);
      });
    });
  };

  const linkPeopleToCampuses = () => {
    people.forEach(p => {
      const campusName = (p as ImportPersonInterface & { campusName?: string }).campusName;
      delete (p as ImportPersonInterface & { campusName?: string }).campusName;
      if (!campusName) return;
      const campus = campuses.find(c => c.name === campusName);
      if (campus) p.campusKey = campus.importKey;
    });
  };

  let previousNamedHousehold: ImportHouseholdInterface | undefined;
  const assignHousehold = (person: CsvRow) => {
    const householdName: string = person.householdName || person.household;
    const householdKey = person.householdKey?.toString().trim();
    if (householdKey) {
      // Exported zips key each household, so same-named households stay apart and split rows stay together.
      const key = hhKey(householdKey);
      if (!explicitHouseholds.has(key)) {
        explicitHouseholds.add(key);
        households.push({ name: householdName, importKey: key } as ImportHouseholdInterface);
      }
      previousNamedHousehold = undefined;
      person.householdKey = key;
      return;
    }
    // Only adjacent, named rows without explicit IDs may share a household.
    if (!householdName?.trim()) {
      previousNamedHousehold = undefined;
      delete person.householdKey;
      return;
    }
    if (previousNamedHousehold?.name !== householdName) {
      previousNamedHousehold = { name: householdName, importKey: (households.length + 1).toString() } as ImportHouseholdInterface;
      households.push(previousNamedHousehold);
    }
    person.householdKey = previousNamedHousehold.importKey;
  };

  const zip = await UploadHelper.readZip(file);

  if (zip.files["people.csv"]) await loadPeople(UploadHelper.readCsvString(await zip.file("people.csv").async("string")), zip);
  if (zip.files["services.csv"]) loadServiceTimes(UploadHelper.readCsvString(await zip.file("services.csv").async("string")));
  linkPeopleToCampuses();
  zip.files["groups.csv"] && loadGroups(UploadHelper.readCsvString(await zip.file("groups.csv").async("string")));
  zip.files["groupmembers.csv"] && loadGroupMembers(UploadHelper.readCsvString(await zip.file("groupmembers.csv").async("string")));
  zip.files["attendance.csv"] && loadAttendance(UploadHelper.readCsvString(await zip.file("attendance.csv").async("string")));
  zip.files["donations.csv"] && loadDonations(UploadHelper.readCsvString(await zip.file("donations.csv").async("string")));
  zip.files["funds.csv"] && loadFunds(UploadHelper.readCsvString(await zip.file("funds.csv").async("string")));
  zip.files["forms.csv"] && loadForms(UploadHelper.readCsvString(await zip.file("forms.csv").async("string")));
  zip.files["questions.csv"] && loadQuestions(UploadHelper.readCsvString(await zip.file("questions.csv").async("string")));
  zip.files["formSubmissions.csv"] && loadFormSubmissions(UploadHelper.readCsvString(await zip.file("formSubmissions.csv").async("string")));
  zip.files["answers.csv"] && loadAnswers(UploadHelper.readCsvString<ImportAnswerInterface>(await zip.file("answers.csv").async("string")));
  zip.files["personfields.csv"] && loadPersonFields(UploadHelper.readCsvString(await zip.file("personfields.csv").async("string")));
  zip.files["personfieldvalues.csv"] && loadPersonFieldValues(UploadHelper.readCsvString(await zip.file("personfieldvalues.csv").async("string")));
  zip.files["householdpickup.csv"] && loadHouseholdPickups(UploadHelper.readCsvString(await zip.file("householdpickup.csv").async("string")));
  zip.files["lists.csv"] && loadLists(UploadHelper.readCsvString(await zip.file("lists.csv").async("string")));

  extractPeopleCustomFieldsAsForm();

  // A generated row number or custom-field key can collide with an explicit key.
  const submissionKeys = new Set<string>();
  for (const submission of formSubmissions) {
    if (submissionKeys.has(submission.importKey)) throw new Error(Locale.label("errors.duplicateSubmission", "Duplicate form submission key \"{key}\". Check formSubmissions.csv before importing.", { key: submission.importKey }));
    submissionKeys.add(submission.importKey);
  }

  return {
    notices,
    people: people,
    households: households,
    campuses: campuses,
    services: services,
    serviceTimes: serviceTimes,
    groupServiceTimes: groupServiceTimes,
    groups: groups,
    groupMembers: groupMembers,
    visits: visits,
    sessions: sessions,
    visitSessions: visitSessions,
    batches: batches,
    donations: donations,
    funds: funds,
    fundDonations: fundDonations,
    forms: forms,
    questions: questions,
    formSubmissions: formSubmissions,
    answers: answers,
    personFields: personFields,
    personFieldValues: personFieldValues,
    householdPickupPeople: householdPickupPeople,
    lists: lists
  } as ImportDataInterface;

};

export default readB1Zip;
