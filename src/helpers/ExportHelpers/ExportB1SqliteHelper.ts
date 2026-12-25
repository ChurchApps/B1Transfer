import { ImportDataInterface } from "../ImportHelper";
import { UploadHelper } from "../UploadHelper";
import { withBackup, BackupConnection } from "../Backup";
import { encodeRow, IMAGES, OMISSIONS, PHOTOS, TABLES } from "../Backup/schema";
import { eachLimited, hasPhoto, needsCopy, PHOTO_RECORDS, readPhoto, type PhotoRecord } from "../Photos";
import { runStep } from "./RunStep";
import { Locale } from "../Locale";

const ROWS_PER_CALL = 2000;

// Names shown while the matching tables are written. Small tables share a step.
const STEPS: [string, string[]][] = [
  ["Campuses/Services/Times", ["campuses", "services", "serviceTimes"]],
  ["People", ["households", "people", "personFields", "personFieldValues", "householdPickupPeople", "lists"]],
  ["Notes", ["notes"]],
  ["Groups", ["groups", "groupServiceTimes", "groupMembers"]],
  ["Attendance", ["sessions", "visits", "visitSessions"]],
  ["Donations", ["funds", "donationBatches", "donations", "fundDonations"]],
  ["Campaigns and Pledges", ["campaigns", "pledges"]],
  ["Recurring Gifts", ["recurringGifts", "recurringGiftFunds"]],
  ["Forms", ["forms", "questions", "formSubmissions", "answers"]]
];

// Each picture goes into the file as soon as it arrives, so only a handful are in memory at once.
const writePhotos = async (data: ImportDataInterface, file: BackupConnection, progress: (done: number, total: number) => void) => {
  let done = 0;
  let failed = 0;
  const people = data.people.filter(hasPhoto).map(p => ({ url: p.photo, table: PHOTOS.name, cells: [p.importKey || p.id] }));
  const others = PHOTO_RECORDS.flatMap(({ recordType, rows }) => rows(data).filter(row => needsCopy(row, data.storage)).map(row => ({ url: row.photoUrl, table: IMAGES.name, cells: [recordType, row.importKey] })));
  const pending = [...people, ...others];
  await eachLimited(pending, async ({ url, table, cells }) => {
    const photo = await readPhoto(url);
    if (photo) await file.insert(table, [[...cells, photo.type, photo.bytes]]);
    else failed++;
    done++;
    if (done % 25 === 0) progress(done, pending.length);
  });
  return failed;
};

// An address inside this browser means nothing in a file.
const withoutBlobLink = (row: PhotoRecord) => (/^(blob|data):/.test(row.photoUrl || "") ? { ...row, photoUrl: row.photoLink } : row);

export const buildB1Sqlite = (data: ImportDataInterface, updateProgress: (name: string, status: string) => void, churchName = "") => withBackup(async file => {
  await file.create();
  for (const [step, names] of STEPS) {
    await runStep(step, updateProgress, async () => {
      for (const table of TABLES.filter(t => names.includes(t.name))) {
        const rows = (data[table.data] || []) as object[];
        for (let i = 0; i < rows.length; i += ROWS_PER_CALL) await file.insert(table.name, rows.slice(i, i + ROWS_PER_CALL).map(row => encodeRow(table, withoutBlobLink(row))));
      }
    });
  }
  const omissions = [...(data.omissions || [])];
  await runStep("Photos", updateProgress, async () => {
    const failed = await writePhotos(data, file, (done, total) => updateProgress("Photos", `running (${Locale.label("progress.count", "{done} of {total}", { done, total })})`));
    if (failed) omissions.push(`${failed} ${failed === 1 ? "photo" : "photos"} that could not be downloaded`);
    updateProgress("Photos", failed ? `complete (${Locale.label("progress.photosSkipped", "skipped: {count} could not be downloaded", { count: failed })})` : "complete");
  }, true);
  let result: Blob;
  await runStep("Finishing the file", updateProgress, async () => {
    await file.insert(OMISSIONS.name, omissions.map(o => [o]));
    result = await file.finish({ format: "B1 backup", created: new Date().toISOString(), church: churchName });
  });
  return result;
});

const generateB1Sqlite = async (data: ImportDataInterface, updateProgress: (name: string, status: string) => void, churchName?: string) => {
  const file = await buildB1Sqlite(data, updateProgress, churchName);
  UploadHelper.saveBlob(file, `B1Backup-${new Date().toISOString().slice(0, 10)}.sqlite`);
};

export default generateB1Sqlite;
