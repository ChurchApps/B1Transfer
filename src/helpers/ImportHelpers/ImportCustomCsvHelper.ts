import {
  ImportPersonInterface, ImportHouseholdInterface,
  ImportDataInterface, ImportFormsInterface, ImportQuestionsInterface,
  ImportFormSubmissions, ImportAnswerInterface, ImportPersonFieldValueInterface,
  ImportGroupInterface, ImportGroupMemberInterface
} from "../ImportHelper";
import type { SheetRow } from "../UploadHelper";
import { ContactInfoInterface, NameInterface } from "..";
import { FieldMapping } from "../../types";
import { isDayFirst, toDay } from "../Tables";
import { Locale } from "../Locale";

const getNestedValue = (row: SheetRow, sourceColumn: string): string => row[sourceColumn]?.toString().trim() ?? "";

// Sets a mapped field such as "email" or "name.first"; paths are at most two levels deep.
const setNestedField = <T>(obj: T, path: string, value: string) => {
  const target = obj as Record<string, string | Record<string, string>>;
  const parts = path.split(".");
  if (parts.length === 1) {
    target[parts[0]] = value;
  } else {
    if (!target[parts[0]]) target[parts[0]] = {};
    (target[parts[0]] as Record<string, string>)[parts[1]] = value;
  }
};

const readCustomCsv = (data: SheetRow[], mappings: FieldMapping[], formName: string = "Imported Data"): ImportDataInterface => {
  const people: ImportPersonInterface[] = [];
  const households: ImportHouseholdInterface[] = [];
  const householdMap = new Map<string, string>();

  const activeMappings = mappings.filter(m => m.targetField !== "");
  const hasGroupMapping = activeMappings.some(m => m.targetField === "groupName");
  const formAnswerMappings = activeMappings.filter(m => m.targetField === "formAnswer");
  const personFieldMappings = activeMappings.filter(m => m.targetField === "personField" && m.customFieldName?.trim());

  const groupMap = new Map<string, string>();
  const groups: Partial<ImportGroupInterface>[] = [];
  const groupMembers: ImportGroupMemberInterface[] = [];

  const forms: ImportFormsInterface[] = [];
  const questions: ImportQuestionsInterface[] = [];
  const formSubmissions: ImportFormSubmissions[] = [];
  const answers: ImportAnswerInterface[] = [];
  const personFieldValues: ImportPersonFieldValueInterface[] = [];

  const FORM_KEY = "1";
  if (formAnswerMappings.length > 0) {
    forms.push({ importKey: FORM_KEY, name: formName, contentType: "person" } as ImportFormsInterface);
    formAnswerMappings.forEach((m, idx) => {
      questions.push({
        formKey: FORM_KEY,
        questionKey: m.sourceColumn,
        title: m.sourceColumn,
        fieldType: "text",
        sort: idx + 1,
        required: false
      } as ImportQuestionsInterface);
    });
  }

  // A church writes every date the same way, so one day above 12 settles the order for all of them.
  const isDate = (field: string) => field === "birthDate" || field === "anniversary";
  const dayFirst = isDayFirst(activeMappings.filter(m => isDate(m.targetField)).flatMap(m => data.map(row => getNestedValue(row, m.sourceColumn))));
  let badDates = 0;

  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const person: ImportPersonInterface = {
      importKey: (i + 1).toString(),
      name: { first: "", last: "", middle: "", nick: "", display: "", title: "", suffix: "" } as NameInterface,
      contactInfo: { address1: "", address2: "", city: "", state: "", zip: "", homePhone: "", mobilePhone: "", workPhone: "", email: "" } as ContactInfoInterface
    };

    let groupName = "";
    let householdName = "";

    for (const mapping of activeMappings) {
      const value = getNestedValue(row, mapping.sourceColumn);
      if (mapping.targetField === "groupName") {
        groupName = value;
      } else if (mapping.targetField === "householdName") {
        householdName = value;
      } else if (mapping.targetField === "formAnswer" || mapping.targetField === "personField") {
        // handled below
      } else if (isDate(mapping.targetField)) {
        const day = toDay(value, dayFirst);
        if (day) setNestedField(person, mapping.targetField, day);
        else if (value) badDates++;
      } else {
        setNestedField(person, mapping.targetField, value);
      }
    }

    if (!person.name.last && !person.name.first) throw new Error(Locale.label("errors.missingName", "Missing name at data row {row}", { row: i + 1 }));

    if (!person.name.display) {
      person.name.display = `${person.name.first} ${person.name.last}`.trim();
    }

    // A shared surname is not enough to identify a household.
    let householdKey = householdMap.get(householdName);
    if (!householdKey) {
      householdKey = (households.length + 1).toString();
      households.push({ name: householdName || person.name.last || "Unknown", importKey: householdKey } as ImportHouseholdInterface);
      if (householdName) householdMap.set(householdName, householdKey);
    }
    person.householdKey = householdKey;

    people.push(person as ImportPersonInterface);

    // Group assignment
    if (hasGroupMapping && groupName) {
      if (!groupMap.has(groupName)) {
        const gKey = (groups.length + 1).toString();
        groupMap.set(groupName, gKey);
        groups.push({ importKey: gKey, name: groupName, trackAttendance: false, parentPickup: false });
      }
      groupMembers.push({ groupKey: groupMap.get(groupName), personKey: person.importKey, groupId: groupMap.get(groupName), personId: person.importKey });
    }

    for (const m of personFieldMappings) {
      const value = getNestedValue(row, m.sourceColumn);
      if (value !== "") personFieldValues.push({ personKey: person.importKey, fieldName: m.customFieldName!.trim(), value });
    }

    // Form submission + answers
    if (formAnswerMappings.length > 0) {
      const rowAnswers: { questionKey: string; value: string }[] = [];
      for (const m of formAnswerMappings) {
        const value = getNestedValue(row, m.sourceColumn);
        if (value !== "") rowAnswers.push({ questionKey: m.sourceColumn, value });
      }
      if (rowAnswers.length > 0) {
        const submissionKey = person.importKey;
        formSubmissions.push({
          importKey: submissionKey,
          formKey: FORM_KEY,
          personKey: person.importKey,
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
      }
    }
  }

  return {
    people,
    households,
    campuses: [],
    services: [],
    serviceTimes: [],
    groupServiceTimes: [],
    groups,
    groupMembers,
    visits: [],
    sessions: [],
    visitSessions: [],
    batches: [],
    donations: [],
    funds: [],
    fundDonations: [],
    forms,
    questions,
    formSubmissions,
    answers,
    personFieldValues,
    notices: badDates ? [Locale.label("notices.badDates", "{count} birthdays or anniversaries are not full dates and were left blank.", { count: badDates })] : []
  } as ImportDataInterface;
};

export default readCustomCsv;
