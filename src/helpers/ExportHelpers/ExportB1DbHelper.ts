import {
  ImportHelper, NAMETAG_NOTES_LENGTH, ImportPersonInterface, ImportHouseholdInterface
  , ImportCampusInterface, ImportServiceInterface, ImportServiceTimeInterface
  , ImportGroupInterface, ImportGroupMemberInterface, ImportGroupServiceTimeInterface
  , ImportVisitInterface, ImportSessionInterface, ImportVisitSessionInterface
  , ImportDonationBatchInterface, ImportFundInterface, ImportDonationInterface
  , ImportFundDonationInterface, ImportDataInterface, ImportFormsInterface
  , ImportQuestionsInterface, ImportFormSubmissions, ImportAnswerInterface
  , ImportHouseholdPickupInterface, ImportListInterface
  , ImportCampaignInterface, ImportPledgeInterface, ImportNoteInterface
} from "../ImportHelper";
import { ApiHelper } from "..";
import { UserHelper } from "@churchapps/apphelper";
import type { AnswerInterface, ApiListType } from "@churchapps/helpers";
import type { ListRuleGroupInterface, ListConditionInterface, ListActionInterface } from "../ImportHelper";
import { eachLimited, hasPhoto, needsCopy, PHOTO_RECORDS, readPhoto, toDataUrl, toPng, uploadToGallery } from "../Photos";
import { runStep } from "./RunStep";
import { Locale } from "../Locale";

const BATCH_SIZE = 1000;
// The hosted Api refuses requests over about 6 MB, and quoting the body on the way in makes it larger.
// Photos travel inside the people rows, so a few hundred can pass that long before 1000 rows do.
const BATCH_BYTES = 3 * 1024 * 1024;
// Photos from a backup are turned into text only while their own request is prepared.
const PEOPLE_WITH_PHOTOS_BATCH_SIZE = 100;
const NOTE_BATCH_SIZE = 50;
// The Api upserts custom field values one row at a time, so keep these requests smaller.
const PERSON_FIELD_BATCH_SIZE = 200;

export interface UndoEntry {
  endpoint: string;
  apiName: ApiListType;
  id: string;
  profile?: { before: ImportPersonInterface, after: ImportPersonInterface };
}

// Endpoints the Api's audit registry marks batch-capable. Only these accept X-Batch-Id;
// any other route 400s when the header is present, so the batch header is scoped to just these.
const BATCH_CAPABLE = [
  "/campuses",
  "/people",
  "/groups",
  "/groupmembers",
  "/forms",
  "/donations",
  "/households",
  "/questions",
  "/services",
  "/servicetimes",
  "/groupservicetimes",
  "/funds",
  "/donationbatches",
  "/funddonations"
];

// Only one import may own the shared request hook and undo log at a time.
let importInProgress = false;
let undoLog: UndoEntry[] = [];

// Set only while an import is running; the request hook stamps the header on batch-capable calls.
let activeBatchId: string | undefined;
const batchRequestHook = (url: string, requestOptions: RequestInit) => {
  if (activeBatchId && BATCH_CAPABLE.some(e => url.endsWith(e))) {
    requestOptions.headers = { ...(requestOptions.headers || {}), "X-Batch-Id": activeBatchId };
  }
};

const splitBatches = <T>(data: T[]) => {
  const encoder = new TextEncoder();
  const batches: T[][] = [];
  let bytes = 0;
  for (const row of data) {
    const size = encoder.encode(JSON.stringify(row)).length + 1;
    const current = batches[batches.length - 1];
    if (!current || current.length >= BATCH_SIZE || bytes + size > BATCH_BYTES) {
      batches.push([row]);
      bytes = size;
    } else {
      current.push(row);
      bytes += size;
    }
  }
  return batches;
};

const postInBatches = async <T extends { id?: string }>(
  endpoint: string,
  data: T[],
  apiName: ApiListType,
  progressCallback?: (current: number, total: number, isComplete: boolean) => void
): Promise<T[]> => {
  const results: T[] = [];
  const batches = splitBatches(data);
  const totalBatches = batches.length;
  const distinctIds = endpoint === "/people" || endpoint === "/households" ? new Set<string>() : undefined;

  for (const [i, batch] of batches.entries()) {
    const currentBatch = i + 1;
    const isLastBatch = currentBatch === totalBatches;

    progressCallback?.(currentBatch, totalBatches, false);
    // These creates are not idempotent. A lost response may follow a successful
    // commit, so replaying the POST can duplicate a family or a donation.
    const batchResults: T[] = await ApiHelper.post(endpoint, batch, apiName);
    if (!Array.isArray(batchResults) || batchResults.length !== batch.length || batchResults.some(row => {
      if (typeof row?.id !== "string" || !row.id.trim() || distinctIds?.has(row.id)) return true;
      distinctIds?.add(row.id);
      return false;
    })) {
      throw new Error(Locale.label("errors.notConfirmed", "B1 did not confirm all records for {endpoint} (batch {current} of {total}).", { endpoint, current: currentBatch, total: totalBatches }));
    }
    for (let j = 0; j < batch.length; j++) {
      batch[j].id = batchResults[j].id;
      if (batch[j].id) undoLog.push({ endpoint, apiName, id: batch[j].id as string });
      results.push(batch[j]);
    }
    if (isLastBatch) progressCallback?.(currentBatch, totalBatches, true);
  }

  return results;
};

interface ImportResult { undoLog: UndoEntry[]; batchId?: string }

// Carries what was saved before the failure, so the page can still offer Undo.
export class ImportInterrupted extends Error {
  constructor(message: string, readonly undoLog: UndoEntry[], readonly batchId?: string) { super(message); }
}

const runDatabaseImport = async (
  exportData: ImportDataInterface, updateProgress: (name: string, status: string) => void, importSourceName?: string, checkpoint?: () => Promise<void>,
  linked = new Map<string, ImportPersonInterface>(), updates: ImportPersonInterface[] = [], joined = new Map<string, string>()
): Promise<ImportResult> => {

  undoLog = [];

  const runImport = async (keyName: string, code: () => void, skipComplete = false) => {
    await checkpoint?.();
    return runStep(keyName, updateProgress, code, skipComplete);
  };
  await checkpoint?.();

  let batchId: string | undefined;
  try {
    const label = `Import from ${importSourceName || "file"} ${new Date().toLocaleDateString()}`;
    const batch = await ApiHelper.post("/batches", { label, source: "import" }, "MembershipApi");
    batchId = batch?.id;
  } catch (e) {
    // Batch tracking is best-effort; a failure here must not block the import itself.
    console.error("Could not create undo batch; import will not be undoable from B1Admin", e);
  }

  const prevOnRequest = ApiHelper.onRequest;
  if (batchId) {
    activeBatchId = batchId;
    ApiHelper.onRequest = batchRequestHook;
  }

  try {
    const campusResult = await exportCampuses(exportData, runImport);
    const tmpPeople = await exportPeople(exportData, campusResult.campuses, joined, runImport, updateProgress);
    for (const [importKey, person] of linked) tmpPeople.push({ ...person, importKey });
    const fieldIds = await exportPersonFieldValues(exportData, tmpPeople, runImport, updateProgress);
    await copyPictures(exportData, runImport, updateProgress);
    await exportHouseholdPickups(exportData, tmpPeople, joined, runImport);
    const tmpGroups = await exportGroups(exportData, tmpPeople, campusResult.campuses, campusResult.serviceTimes, runImport, updateProgress);
    await exportAttendance(exportData, tmpPeople, tmpGroups, campusResult.services, campusResult.serviceTimes, runImport, updateProgress);
    const tmpFunds = await exportDonations(exportData, tmpPeople, runImport, updateProgress);
    const tmpQuestions = await exportForms(exportData, tmpPeople, tmpGroups, runImport);
    await exportLists(exportData, {
      group: idMap(tmpGroups),
      form: idMap(tmpQuestions.map(q => ({ importKey: q.questionKey, id: q.id }))),
      field: fieldIds,
      giving: idMap(tmpFunds),
      campus: idMap(campusResult.campuses),
      service: idMap(campusResult.services),
      serviceTime: idMap(campusResult.serviceTimes),
      list: new Map()
    }, runImport);
    await exportNotes(exportData, tmpPeople, runImport, updateProgress);
    if (updates.length) {
      // Existing people must never enter the create batch or the deletion log.
      activeBatchId = undefined;
      await runImport("Merge blank fields", async () => {
        for (const update of updates) {
          const original = [...linked.values()].find(p => p.id === update.id);
          const current = await ApiHelper.get("/people/" + encodeURIComponent(update.id), "MembershipApi");
          if (!original || current?.id !== update.id || JSON.stringify(current.contactInfo) !== JSON.stringify(original.contactInfo) || current.birthDate !== original.birthDate) {
            throw new Error(Locale.label("errors.profileChanged", "A profile changed since review. Check existing records before retrying."));
          }
          const saved = await ApiHelper.post("/people", [{ ...current, contactInfo: update.contactInfo, birthDate: update.birthDate }], "MembershipApi");
          if (saved?.[0]?.id !== update.id) throw new Error(Locale.label("errors.profileUpdate", "Profile update could not be confirmed."));
          undoLog.push({ endpoint: "/people", id: update.id, apiName: "MembershipApi", profile: { before: original, after: saved[0] } });
        }
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : Locale.label("errors.interrupted", "Import interrupted.");
    const advice = batchId
      ? Locale.label("errors.partlySavedBatch", "{message} Some records may have been saved. Check batch {batch} in B1Admin Settings before retrying.", { message, batch: batchId })
      : Locale.label("errors.partlySaved", "{message} Some records may have been saved. Check the imported records before retrying.", { message });
    throw new ImportInterrupted(advice, undoLog, batchId);
  } finally {
    activeBatchId = undefined;
    ApiHelper.onRequest = prevOnRequest;
    if (batchId) {
      try {
        await ApiHelper.post(`/batches/${batchId}/complete`, {}, "MembershipApi");
        console.log(`Import recorded as batch ${batchId}. It can be undone from B1Admin Settings → Batches.`);
      } catch (e) {
        console.error("Could not close undo batch", batchId, e);
      }
    }
  }

  return { undoLog, batchId };
};

const exportToB1Db = async (...args: Parameters<typeof runDatabaseImport>) => {
  if (importInProgress) throw new Error(Locale.label("errors.alreadyRunning", "An import is already running."));
  importInProgress = true;
  try {
    return await runDatabaseImport(...args);
  } finally {
    importInProgress = false;
  }
};

export const undoB1DbImport = async (log: UndoEntry[], onProgress?: (done: number, total: number) => void) => {
  const failed: UndoEntry[] = [];
  // Delete in reverse insertion order so children (e.g. funddonations) go before parents (donations/funds).
  for (let i = log.length - 1; i >= 0; i--) {
    const { endpoint, apiName, id } = log[i];
    try {
      const profile = log[i].profile;
      const path = endpoint + "/" + encodeURIComponent(id);
      if (profile) {
        const current: ImportPersonInterface = await ApiHelper.get(path, apiName);
        if (current?.id !== id) throw new Error("Profile could not be confirmed");
        const { before, after } = profile;
        const restored = { ...current, contactInfo: { ...current.contactInfo } };
        for (const field of ["email", "mobilePhone", "homePhone", "workPhone"] as const) {
          if (before.contactInfo?.[field] === after.contactInfo?.[field]) continue;
          if (current.contactInfo?.[field] !== after.contactInfo?.[field]) throw new Error("Merged contact changed");
          restored.contactInfo[field] = before.contactInfo?.[field] || "";
        }
        if (before.birthDate !== after.birthDate) {
          if (current.birthDate !== after.birthDate) throw new Error("Merged birthday changed");
          restored.birthDate = before.birthDate || null;
        }
        const saved = await ApiHelper.post(endpoint, [restored], apiName);
        if (saved?.[0]?.id !== id) throw new Error("Restoration could not be confirmed");
      } else await ApiHelper.delete(path, apiName);
    } catch (e) {
      failed.push(log[i]);
      console.error("Undo delete failed", endpoint, id, e);
    }
    if (onProgress) onProgress(log.length - i, log.length);
  }
  return failed.reverse();
};

const exportCampuses = async (exportData: ImportDataInterface, runImport: (keyName: string, code: () => void, skipComplete?: boolean) => Promise<void>) => {
  const tmpCampuses: ImportCampusInterface[] = [...exportData.campuses];
  const tmpServices: ImportServiceInterface[] = [...exportData.services];
  const tmpServiceTimes: ImportServiceTimeInterface[] = [...exportData.serviceTimes];

  await runImport("Campuses/Services/Times", async () => {
    tmpCampuses.forEach((c) => { if (!c.importKey) c.importKey = c.id; });
    if (tmpCampuses.length > 0) {
      await postInBatches("/campuses", tmpCampuses, "MembershipApi");
    }

    if (tmpServices.length > 0) {
      tmpServices.forEach((s) => {
        if (!s.importKey) s.importKey = s.id;
        if (!s.campusKey) s.campusKey = s.campusId;
        s.campusId = ImportHelper.getByImportKey(tmpCampuses, s.campusKey)?.id;
      });
      await postInBatches("/services", tmpServices, "AttendanceApi");
    }

    if (tmpServiceTimes.length > 0) {
      tmpServiceTimes.forEach((st) => {
        if (!st.importKey) st.importKey = st.id;
        if (!st.serviceKey) st.serviceKey = st.serviceId;
        st.serviceId = ImportHelper.getByImportKey(tmpServices, st.serviceKey)?.id;
      });
      await postInBatches("/servicetimes", tmpServiceTimes, "AttendanceApi");
    }
  });
  return { campuses: tmpCampuses, services: tmpServices, serviceTimes: tmpServiceTimes };
};

// `joined` maps an incoming family to the B1 household its linked people already belong to.
const exportPeople = async (
  exportData: ImportDataInterface,
  tmpCampuses: ImportCampusInterface[],
  joined: Map<string, string>,
  runImport: (keyName: string, code: () => void, skipComplete?: boolean) => Promise<void>,
  updateProgress: (name: string, status: string) => void
) => {
  const tmpPeople: ImportPersonInterface[] = [...exportData.people];
  const tmpHouseholds: ImportHouseholdInterface[] = [...exportData.households];

  tmpPeople.forEach((p) => {
    // The Api keeps date-only fields only as YYYY-MM-DD. toISOString() shifts the day east of UTC.
    p.birthDate = ImportHelper.toDateOnly(p.birthDate);
    p.anniversary = ImportHelper.toDateOnly(p.anniversary);
    if (p.campusKey) p.campusId = ImportHelper.getByImportKey(tmpCampuses, p.campusKey)?.id;
    // Column sizes; one over-long cell would fail the whole people batch.
    if (p.grade) p.grade = String(p.grade).slice(0, 16);
    if (p.donorNumber) p.donorNumber = String(p.donorNumber).slice(0, 20);
    if (p.nametagNotes) p.nametagNotes = String(p.nametagNotes).slice(0, NAMETAG_NOTES_LENGTH);
  });

  await runImport("Households", async () => {
    if (tmpHouseholds.length > 0) {
      await postInBatches("/households", tmpHouseholds, "MembershipApi");
    }
  });

  await runImport("People", async () => {
    if (tmpPeople.length > 0) {
      const households = indexByImportKey(tmpHouseholds);
      tmpPeople.forEach((p) => {
        p.householdId = p.householdKey ? joined.get(p.householdKey) || households.get(p.householdKey)?.id : undefined;
        p.householdRole = ImportHelper.toHouseholdRole(p.householdRole);
      });
      let failedPhotos = 0;
      const size = tmpPeople.some(hasPhoto) ? PEOPLE_WITH_PHOTOS_BATCH_SIZE : tmpPeople.length;
      for (let i = 0; i < tmpPeople.length; i += size) {
        const rows = tmpPeople.slice(i, i + size);
        failedPhotos += await embedPhotos(rows);
        await postInBatches("/people", rows, "MembershipApi", (current, total) => {
          updateProgress("People", size < tmpPeople.length ? `running (${Locale.label("progress.count", "{done} of {total}", { done: i, total: tmpPeople.length })})` : `running (${Locale.label("progress.batch", "batch {current}/{total}", { current, total })})`);
        });
        rows.forEach(p => { delete p.photo; });
      }
      updateProgress("People", skippedPhotos(failedPhotos));
    } else {
      updateProgress("People", "complete");
    }
  }, true);

  return tmpPeople;
};

// The Api takes a photo as a data URL inside the person. Returns how many photos could not be used.
const embedPhotos = async (people: ImportPersonInterface[]) => {
  let failed = 0;
  await eachLimited(people, async person => {
    const url = hasPhoto(person) ? person.photo : undefined;
    // A person without a photo must not be saved as having one.
    delete person.photo;
    delete person.photoUpdated;
    if (!url) return;
    const photo = await readPhoto(url);
    const png = photo && await toPng(photo);
    if (png) person.photo = toDataUrl(png);
    else failed++;
  });
  return failed;
};

const skippedPhotos = (count: number) => (count ? `complete (${Locale.label("progress.picturesSkipped", "skipped: {count} pictures could not be copied", { count })})` : "complete");

// Group, pickup contact and form pictures are links to the church's gallery, so copy the files there first.
const copyPictures = async (exportData: ImportDataInterface, runImport: (keyName: string, code: () => void, skipComplete?: boolean) => Promise<void>, updateProgress: (name: string, status: string) => void) => {
  const pending = PHOTO_RECORDS.flatMap(({ rows, folder }) => rows(exportData).filter(row => needsCopy(row, exportData.storage)).map(row => ({ row, folder })));
  if (!pending.length) return;
  await runImport("Pictures", async () => {
    // Groups often share one picture.
    const copies = new Map<string, Promise<string>>();
    let failed = 0;
    await eachLimited(pending, async ({ row, folder }) => {
      const url = row.photoUrl;
      if (!copies.has(url)) copies.set(url, readPhoto(url).then(photo => (photo ? uploadToGallery(photo, folder) : undefined)).catch((e): undefined => { console.log("Could not copy a picture", e); return undefined; }));
      const copied = await copies.get(url);
      if (!copied) failed++;
      row.photoUrl = copied || (/^https?:/.test(url) ? url : row.photoLink);
      delete row.photoLink;
    });
    updateProgress("Pictures", skippedPhotos(failed));
  }, true);
};

// Custom field targets are typed by name on the Source tab, before login, so they're matched
// to the church's /personfields here. Unmatched names and values that don't fit the field's
// type are skipped and summarized in the step status instead of failing the import.
const exportPersonFieldValues = async (
  exportData: ImportDataInterface,
  tmpPeople: ImportPersonInterface[],
  runImport: (keyName: string, code: () => void, skipComplete?: boolean) => Promise<void>,
  updateProgress: (name: string, status: string) => void
) => {
  const values = exportData.personFieldValues || [];
  const definitions = exportData.personFields || [];
  // Source field id -> field id in this church, so list rules can follow the field.
  const fieldIds = new Map<string, string>();
  await runImport("Custom Fields", async () => {
    if (values.length === 0 && definitions.length === 0) {
      updateProgress("Custom Fields", "complete");
      return;
    }
    let fields: { id?: string, name?: string, fieldType?: string, choices?: string | null }[] = (await ApiHelper.get("/personfields", "MembershipApi")) || [];
    if (definitions.length > 0) {
      const have = new Set(fields.map(f => (f.name || "").trim().toLowerCase()));
      const missing = definitions.filter(d => d.name && !have.has(d.name.trim().toLowerCase()));
      if (missing.length > 0) {
        const created = await ApiHelper.post("/personfields", missing.map(d => ({ name: d.name, fieldType: d.fieldType, choices: d.choices ?? null, sort: d.sort })), "MembershipApi");
        if (!Array.isArray(created) || created.length !== missing.length || created.some(f => !f?.id || fields.some(existing => existing.id === f.id))) throw new Error(Locale.label("errors.customFields", "Could not confirm new custom fields."));
        for (const field of created) undoLog.push({ endpoint: "/personfields", apiName: "MembershipApi", id: field.id });
        fields = (await ApiHelper.get("/personfields", "MembershipApi")) || [];
      }
    }
    const fieldsByName = new Map(fields.map(f => [(f.name || "").trim().toLowerCase(), f]));
    definitions.forEach(d => {
      const match = d.name ? fieldsByName.get(d.name.trim().toLowerCase()) : undefined;
      if (d.importKey && match?.id) fieldIds.set(d.importKey, match.id);
    });
    const personIds = new Map(tmpPeople.map(p => [p.importKey, p.id]));

    const rows: { personId: string, fieldId: string, value: string }[] = [];
    const unmatched = new Set<string>();
    let invalidCount = 0;
    for (const v of values) {
      const field = fieldsByName.get(v.fieldName.toLowerCase());
      if (!field?.id) { unmatched.add(v.fieldName); continue; }
      const personId = personIds.get(v.personKey);
      if (!personId) continue;
      const value = ImportHelper.toPersonFieldValue(field, v.value);
      if (value === undefined) { invalidCount++; continue; }
      rows.push({ personId, fieldId: field.id, value });
    }

    for (let i = 0; i < rows.length; i += PERSON_FIELD_BATCH_SIZE) {
      await ApiHelper.post("/personfieldvalues", rows.slice(i, i + PERSON_FIELD_BATCH_SIZE), "MembershipApi");
    }

    const skipped: string[] = [];
    if (unmatched.size > 0) skipped.push(Locale.label("progress.unmatchedFields", "no B1 field named {names}", { names: [...unmatched].map(n => `"${n}"`).join(", ") }));
    if (invalidCount > 0) skipped.push(Locale.label("progress.invalidValues", "{count} value(s) didn't fit the field type", { count: invalidCount }));
    updateProgress("Custom Fields", skipped.length > 0 ? `complete (${Locale.label("progress.fieldsSkipped", "{count} saved; skipped: {reasons}", { count: rows.length, reasons: skipped.join("; ") })})` : "complete");
  }, true);
  return fieldIds;
};

const idMap = (items: { importKey?: string, id?: string }[]) => {
  const map = new Map<string, string>();
  items.forEach(i => { if (i.importKey && i.id) map.set(i.importKey, i.id); });
  return map;
};

// A contact's household is reached through any imported person in it, since households
// without people never make it into a zip. A family whose people were all linked is reached through `joined`.
const exportHouseholdPickups = async (exportData: ImportDataInterface, tmpPeople: ImportPersonInterface[], joined: Map<string, string>, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const tmpPickups: ImportHouseholdPickupInterface[] = [...(exportData.householdPickupPeople || [])];
  await runImport("Household Pickup Contacts", async () => {
    if (!tmpPickups.length) return;
    const people = indexByImportKey(tmpPeople);
    const householdIds = new Map(joined);
    tmpPeople.forEach(p => { if (p.householdKey && p.householdId && !householdIds.has(p.householdKey)) householdIds.set(p.householdKey, p.householdId); });
    const rows = tmpPickups.filter(p => {
      p.householdId = householdIds.get(p.householdKey);
      p.personId = p.personKey ? people.get(p.personKey)?.id : undefined;
      return !!p.householdId;
    }).map(p => ({
      id: undefined as string | undefined,
      householdId: p.householdId,
      personId: p.personId,
      name: p.name,
      photoUrl: p.photoUrl,
      relationship: p.relationship,
      status: p.status || "trusted",
      notes: p.notes
    }));
    if (rows.length > 0) await postInBatches("/householdpickup", rows, "MembershipApi");
  });
};

type ListIdMaps = Record<"group" | "form" | "field" | "giving" | "campus" | "service" | "serviceTime" | "list", Map<string, string>>;

// Points every rule and action at the ids this church gave the imported records. Ids with no
// match are left alone, which is right when restoring into the church the zip came from.
const remapListIds = (list: ImportListInterface, maps: ListIdMaps) => {
  const walk = (group: ListRuleGroupInterface) => {
    if (!group) return;
    (group.conditions || []).forEach((c: ListConditionInterface) => {
      if (!c?.entityId) return;
      const kind = c.provider === "attendance" ? c.entityType : c.provider;
      const map = (maps as Record<string, Map<string, string>>)[kind];
      if (map?.has(c.entityId)) c.entityId = map.get(c.entityId);
    });
    (group.groups || []).forEach(walk);
  };
  walk(list.rules);
  (Array.isArray(list.actions) ? list.actions : []).forEach((a: ListActionInterface) => {
    if (a?.groupId && maps.group.has(a.groupId)) a.groupId = maps.group.get(a.groupId);
  });
};

const referencesLists = (group: ListRuleGroupInterface): boolean => !!group && ((group.conditions || []).some((c: ListConditionInterface) => c?.provider === "list") || (group.groups || []).some(referencesLists));

const exportLists = async (exportData: ImportDataInterface, maps: ListIdMaps, runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const tmpLists: ImportListInterface[] = (exportData.lists || []).map(l => ({ ...l, id: undefined as string | undefined, rules: structuredClone(l.rules), actions: structuredClone(l.actions) }));
  await runImport("Lists", async () => {
    if (tmpLists.length === 0) return;
    const body = (l: ImportListInterface) => ({
      id: l.id,
      name: l.name,
      category: l.category,
      scope: l.scope || "org",
      householdInclusion: l.householdInclusion || "none",
      autoRefresh: !!l.autoRefresh,
      notifyOnChange: !!l.notifyOnChange,
      rules: l.rules,
      actions: l.actions,
      conditions: l.conditions
    });
    tmpLists.forEach(l => remapListIds(l, maps));
    const saved = await postInBatches("/lists", tmpLists.map(body), "MembershipApi");
    saved.forEach((row, i) => { tmpLists[i].id = row.id; });
    // Lists that filter by another list can only be pointed at it once every list has an id.
    const listIds = idMap(tmpLists);
    const dependent = tmpLists.filter(l => l.id && referencesLists(l.rules));
    if (dependent.length > 0) {
      dependent.forEach(l => remapListIds(l, { ...maps, list: listIds }));
      await ApiHelper.post("/lists", dependent.map(body), "MembershipApi");
    }
  });
};

const exportGroups = async (
  exportData: ImportDataInterface,
  tmpPeople: ImportPersonInterface[],
  tmpCampuses: ImportCampusInterface[],
  tmpServiceTimes: ImportServiceTimeInterface[],
  runImport: (keyName: string, code: () => void, skipComplete?: boolean) => Promise<void>,
  updateProgress: (name: string, status: string) => void
) => {
  const tmpGroups: ImportGroupInterface[] = [...exportData.groups];
  const tmpTimes: ImportGroupServiceTimeInterface[] = [...exportData.groupServiceTimes];
  const tmpMembers: ImportGroupMemberInterface[] = [...exportData.groupMembers];

  await runImport("Groups", async () => {
    if (tmpGroups.length > 0) {
      tmpGroups.forEach((g) => {
        if (g.campusKey) g.campusId = ImportHelper.getByImportKey(tmpCampuses, g.campusKey)?.id;
      });
      await postInBatches("/groups", tmpGroups, "MembershipApi");
    }
  });

  await runImport("Group Service Times", async () => {
    tmpTimes.forEach((gst) => {
      gst.groupId = ImportHelper.getByImportKey(tmpGroups, gst.groupKey)?.id;
      gst.serviceTimeId = ImportHelper.getByImportKey(tmpServiceTimes, gst.serviceTimeKey)?.id;
    });
    // A group can still point at a service time that was deleted before the export; skip that link.
    const linkedTimes = tmpTimes.filter(gst => gst.groupId && gst.serviceTimeId);
    if (linkedTimes.length > 0) {
      await postInBatches("/groupservicetimes", linkedTimes, "AttendanceApi");
    }
  });

  await runImport("Group Members", async () => {
    if (tmpMembers.length > 0) {
      const groups = indexByImportKey(tmpGroups);
      const people = indexByImportKey(tmpPeople);
      tmpMembers.forEach((gm) => {
        gm.groupId = groups.get(gm.groupKey)?.id;
        gm.personId = people.get(gm.personKey)?.id;
      });
      await postInBatches("/groupmembers", tmpMembers, "MembershipApi", (current, total, isComplete) => {
        if (isComplete) {
          updateProgress("Group Members", "complete");
        } else {
          updateProgress("Group Members", `running (${Locale.label("progress.batch", "batch {current}/{total}", { current, total })})`);
        }
      });
    } else {
      updateProgress("Group Members", "complete");
    }
  }, true);

  return tmpGroups;
};

const exportForms = async (exportData: ImportDataInterface, tmpPeople: ImportPersonInterface[], tmpGroups: ImportGroupInterface[], runImport: (keyName: string, code: () => void) => Promise<void>) => {
  const tmpForms: ImportFormsInterface[] = [...exportData.forms];
  const tmpQuestions: ImportQuestionsInterface[] = [...exportData.questions];
  const tmpFormSubmissions: ImportFormSubmissions[] = [...exportData.formSubmissions];
  const forms = indexByImportKey(tmpForms);

  await runImport("Forms", async () => {
    if (tmpForms.length > 0) {
      tmpForms.forEach(f => {
        if (f.groupKey) f.groupId = ImportHelper.getByImportKey(tmpGroups, f.groupKey)?.id;
      });
      await postInBatches("/forms", tmpForms, "MembershipApi");
    }
  });

  await runImport("Questions", async () => {
    if (tmpQuestions.length > 0) {
      // Parents have to exist before a child can point at the new id.
      const pending = [...tmpQuestions];
      const posted: ImportQuestionsInterface[] = [];
      while (pending.length > 0) {
        let ready = pending.filter(q => !q.parentKey || posted.some(p => p.questionKey === q.parentKey));
        if (ready.length === 0) ready = pending.splice(0, pending.length);
        ready.forEach(q => {
          q.formId = forms.get(q.formKey)?.id;
          if (q.parentKey) q.parentId = posted.find(p => p.questionKey === q.parentKey)?.id;
          const idx = pending.indexOf(q);
          if (idx >= 0) pending.splice(idx, 1);
        });
        const valid = ready.filter(q => q.formId);
        if (valid.length > 0) await postInBatches("/questions", valid, "MembershipApi");
        posted.push(...valid);
      }
    }
  });

  await runImport("Answers", async () => {
    if (tmpFormSubmissions.length > 0) {
      const people = indexByImportKey(tmpPeople);
      const groups = indexByImportKey(tmpGroups);
      const questionsByForm = new Map<string, ImportQuestionsInterface[]>();
      for (const question of tmpQuestions) {
        if (!questionsByForm.has(question.formId)) questionsByForm.set(question.formId, []);
        questionsByForm.get(question.formId).push(question);
      }
      const answersBySubmission = new Map<string, Map<string, ImportAnswerInterface[]>>();
      for (const answer of exportData.answers) {
        const key = answer.formSubmissionKey || answer.formSubmissionId;
        const question = answer.questionKey || answer.questionId;
        if (!key || !question) continue;
        if (!answersBySubmission.has(key)) answersBySubmission.set(key, new Map());
        const byQuestion = answersBySubmission.get(key);
        if (!byQuestion.has(question)) byQuestion.set(question, []);
        byQuestion.get(question).push(answer);
      }
      const resolved: ImportFormSubmissions[] = [];
      tmpFormSubmissions.forEach(fs => {
        const form = forms.get(fs.formKey);
        const content = (fs.contentType === "group" ? groups : people).get(fs.personKey);
        if (!form || !content) return; // skip orphan submission instead of aborting the whole transfer
        fs.formId = form.id;
        fs.contentId = content.id;
        const questions = questionsByForm.get(form.id) || [];
        fs.questions = questions;
        const byQuestion = answersBySubmission.get(fs.importKey);
        const answers: AnswerInterface[] = [];
        for (const q of questions) {
          for (const a of byQuestion?.get(q.questionKey) || []) {
            answers.push({ questionId: q.id, value: a.value });
          }
        }
        fs.answers = answers;
        resolved.push(fs);
      });
      tmpFormSubmissions.length = 0;
      tmpFormSubmissions.push(...resolved);
    }
  });
  await runImport("Form Submissions", async () => {
    if (tmpFormSubmissions.length > 0) {
      await postInBatches("/formsubmissions", tmpFormSubmissions, "MembershipApi");
    }
  });
  return tmpQuestions;
};

// Preserve getByImportKey's first-match behavior. Keep references because
// postInBatches fills in database IDs after the index is built.
const indexByImportKey = <T extends { importKey?: string }>(rows: T[]) => {
  const index = new Map<string, T>();
  for (const row of rows) {
    if (!index.has(row.importKey)) index.set(row.importKey, row);
  }
  return index;
};

const exportDonations = async (exportData: ImportDataInterface, tmpPeople: ImportPersonInterface[], runImport: (keyName: string, code: () => void, skipComplete?: boolean) => Promise<void>, updateProgress: (name: string, status: string) => void) => {
  const tmpFunds: ImportFundInterface[] = [...exportData.funds];
  const tmpBatches: ImportDonationBatchInterface[] = [...exportData.batches];
  const tmpDonations: ImportDonationInterface[] = [...exportData.donations];

  await runImport("Funds", async () => {
    await postInBatches("/funds", tmpFunds, "GivingApi");
  });

  await runImport("Donation Batches", async () => {
    if (tmpBatches.length > 0) {
      await postInBatches("/donationbatches", tmpBatches, "GivingApi");
    }
  });

  await runImport("Donations", async () => {
    if (tmpDonations.length > 0) {
      const batches = indexByImportKey(tmpBatches);
      const people = indexByImportKey(tmpPeople);
      tmpDonations.forEach((d) => {
        d.batchId = batches.get(d.batchKey).id;
        d.personId = people.get(d.personKey)?.id;
      });

      await postInBatches("/donations", tmpDonations, "GivingApi", (current, total) => {
        updateProgress("Donations", `running (${Locale.label("progress.batch", "batch {current}/{total}", { current, total })})`);
      });
    } else {
      updateProgress("Donations", "running");
    }
  }, true);

  await runImport("Donation Funds", async () => {
    const tmpFundDonations: ImportFundDonationInterface[] = [...exportData.fundDonations];
    if (tmpFundDonations.length > 0) {
      const donations = indexByImportKey(tmpDonations);
      const funds = indexByImportKey(tmpFunds);
      tmpFundDonations.forEach((fd) => {
        fd.donationId = donations.get(fd.donationKey).id;
        fd.fundId = funds.get(fd.fundKey).id;
      });
      await postInBatches("/funddonations", tmpFundDonations, "GivingApi", (current, total, isComplete) => {
        if (isComplete) {
          updateProgress("Donations", "complete");
        } else {
          updateProgress("Donations", `running (${Locale.label("progress.fundDonations", "fund donations batch {current}/{total}", { current, total })})`);
        }
      });
    } else {
      updateProgress("Donations", "complete");
    }
  });
  const tmpCampaigns: ImportCampaignInterface[] = [...(exportData.campaigns || [])];
  const tmpPledges: ImportPledgeInterface[] = [...(exportData.pledges || [])];
  await runImport("Campaigns and Pledges", async () => {
    const funds = indexByImportKey(tmpFunds);
    tmpCampaigns.forEach(c => { c.fundId = funds.get(c.fundKey)?.id; });
    await postInBatches("/campaigns", tmpCampaigns, "GivingApi");
    const campaigns = indexByImportKey(tmpCampaigns);
    const people = indexByImportKey(tmpPeople);
    tmpPledges.forEach(p => {
      p.campaignId = campaigns.get(p.campaignKey).id;
      p.personId = people.get(p.personKey).id;
    });
    await postInBatches("/pledges", tmpPledges, "GivingApi");
  });
  // exportData.recurringGifts is deliberately ignored. Saving one through the Api changes the live
  // schedule at the payment provider, and a copied record would let someone cancel or resume it from here.
  return tmpFunds;
};

const NOTE_ORIGIN = /^\[Written by .+ on \d{4}-\d{2}-\d{2}\]\n/;
// The Api stamps new notes with the importer's name and the current time, so the original goes in the text.
const noteWithOrigin = (note: ImportNoteInterface) => {
  const date = ImportHelper.toDateOnly(note.timeSent);
  if (NOTE_ORIGIN.test(note.content) || (!note.author && !date)) return note.content;
  return `[Written by ${note.author || "someone"} on ${date || "an unknown date"}]\n${note.content}`;
};

const exportNotes = async (exportData: ImportDataInterface, tmpPeople: ImportPersonInterface[], runImport: (keyName: string, code: () => void, skipComplete?: boolean) => Promise<void>, updateProgress: (name: string, status: string) => void) => {
  await runImport("Notes", async () => {
    const people = indexByImportKey(tmpPeople);
    const canPostConfidential = UserHelper.checkAccess({ api: "MembershipApi", contentType: "People", action: "View Confidential Notes" });
    const allowed = (exportData.notes || []).filter(n => canPostConfidential || !n.confidential);
    const threads = new Map<string, { person: ImportPersonInterface, confidential: boolean, notes: ImportNoteInterface[], id?: string }>();
    for (const note of allowed) {
      const person = people.get(note.personKey);
      if (!person?.id) continue;
      const key = person.id + (note.confidential ? "|confidential" : "");
      if (!threads.has(key)) threads.set(key, { person, confidential: !!note.confidential, notes: [] });
      threads.get(key).notes.push(note);
    }

    const list = [...threads.values()];
    for (let i = 0; i < list.length; i += NOTE_BATCH_SIZE) {
      const batch = list.slice(i, i + NOTE_BATCH_SIZE);
      const saved: { id?: string }[] = await ApiHelper.post("/conversations", batch.map(t => ({
        contentType: t.confidential ? "personConfidential" : "person",
        contentId: t.person.id,
        title: (t.person.name?.display || [t.person.name?.first, t.person.name?.last].filter(Boolean).join(" ")) + " Notes",
        visibility: "hidden",
        allowAnonymousPosts: false
      })), "MessagingApi");
      if (!Array.isArray(saved) || saved.length !== batch.length || saved.some(c => !c?.id)) throw new Error(Locale.label("errors.noteThreads", "B1 did not confirm the new note threads."));
      batch.forEach((t, j) => { t.id = saved[j].id; });
    }

    // One note per thread at a time, oldest first, so a person's notes keep their order.
    const total = list.reduce((sum, t) => sum + t.notes.length, 0);
    let done = 0;
    for (let round = 0; done < total; round++) {
      const rows = list.filter(t => t.notes[round]).map(t => ({ id: undefined as string | undefined, conversationId: t.id, messageType: "comment", content: noteWithOrigin(t.notes[round]) }));
      for (let i = 0; i < rows.length; i += NOTE_BATCH_SIZE) {
        const batch = rows.slice(i, i + NOTE_BATCH_SIZE);
        await postInBatches("/messages", batch, "MessagingApi");
        done += batch.length;
        updateProgress("Notes", `running (${Locale.label("progress.count", "{done} of {total}", { done, total })})`);
      }
    }

    // B1 Admin finds a person's ordinary notes through the person record.
    const threadIds = new Map(list.filter(t => !t.confidential).map(t => [t.person.id, t.id]));
    if (threadIds.size) {
      const current: ImportPersonInterface[] = (await ApiHelper.get("/people", "MembershipApi")) || [];
      const updates = current.filter(p => threadIds.has(p.id)).map(p => ({ ...p, conversationId: threadIds.get(p.id) }));
      if (updates.length !== threadIds.size) throw new Error(Locale.label("errors.notePeople", "B1 did not return everyone whose notes were imported."));
      const batchId = activeBatchId;
      // These people are already in the undo batch as creates.
      activeBatchId = undefined;
      try {
        for (const batch of splitBatches(updates)) await ApiHelper.post("/people", batch, "MembershipApi");
      } finally { activeBatchId = batchId; }
    }
    const skipped = (exportData.notes || []).length - allowed.length;
    const detail = skipped === 1
      ? Locale.label("progress.noteSkipped", "skipped: {count} confidential note you do not have permission to add", { count: skipped })
      : Locale.label("progress.notesSkipped", "skipped: {count} confidential notes you do not have permission to add", { count: skipped });
    updateProgress("Notes", skipped ? `complete (${detail})` : "complete");
  }, true);
};

const exportAttendance = async (
  exportData: ImportDataInterface,
  tmpPeople: ImportPersonInterface[],
  tmpGroups: ImportGroupInterface[],
  tmpServices: ImportServiceInterface[],
  tmpServiceTimes: ImportServiceTimeInterface[],
  runImport: (keyName: string, code: () => void, skipComplete?: boolean) => Promise<void>,
  updateProgress: (name: string, status: string) => void
) => {
  const tmpSessions: ImportSessionInterface[] = [...exportData.sessions];
  const people = indexByImportKey(tmpPeople);
  const groups = indexByImportKey(tmpGroups);
  const services = indexByImportKey(tmpServices);
  const serviceTimes = indexByImportKey(tmpServiceTimes);
  // Attendance by people who were deleted before the export has no one to attach to; skip it.
  const tmpVisits: ImportVisitInterface[] = exportData.visits.filter(v => people.get(v.personKey));
  await runImport("Attendance", async () => {
    if (tmpSessions.length > 0) {
      tmpSessions.forEach((s) => {
        s.groupId = groups.get(s.groupKey)?.id;
        // B1 sessions may have no service time, and a deleted service time isn't in the zip.
        s.serviceTimeId = serviceTimes.get(s.serviceTimeKey)?.id;
      });
      await postInBatches("/sessions", tmpSessions, "AttendanceApi");
    }

    const visits = indexByImportKey(tmpVisits);
    const sessions = indexByImportKey(tmpSessions);
    const tmpVisitSessions: ImportVisitSessionInterface[] = exportData.visitSessions.filter(vs => visits.get(vs.visitKey));

    if (tmpVisits.length > 0) {
      tmpVisits.forEach((v) => {
        v.personId = people.get(v.personKey).id;
        const service = services.get(v.serviceKey);
        if (service) v.serviceId = service.id;
        else v.groupId = groups.get(v.groupKey).id;
      });
      await postInBatches("/visits", tmpVisits, "AttendanceApi", (current, total, isComplete) => {
        if (isComplete) {
          if (tmpVisitSessions.length > 0) {
            updateProgress("Attendance", "running");
          } else {
            updateProgress("Attendance", "complete");
          }
        } else {
          updateProgress("Attendance", `running (${Locale.label("progress.visits", "visits batch {current}/{total}", { current, total })})`);
        }
      });
    }

    if (tmpVisitSessions.length > 0 && tmpVisits.length > 0) {
      tmpVisitSessions.forEach((vs) => {
        vs.visitId = visits.get(vs.visitKey).id;
        vs.sessionId = sessions.get(vs.sessionKey).id;
      });
      await postInBatches("/visitsessions", tmpVisitSessions, "AttendanceApi", (current, total, isComplete) => {
        if (isComplete) {
          updateProgress("Attendance", "complete");
        } else {
          updateProgress("Attendance", `running (${Locale.label("progress.visitSessions", "visit sessions batch {current}/{total}", { current, total })})`);
        }
      });
    } else if (tmpVisitSessions.length === 0) {
      updateProgress("Attendance", "complete");
    }
  }, true);
};

export default exportToB1Db;
