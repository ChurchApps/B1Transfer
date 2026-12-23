import { ImportDataInterface, ImportPersonInterface } from "../ImportHelper";
import { UploadHelper } from "../UploadHelper";
import { withBackup, BackupConnection } from "../Backup";
import { encodeRow, OMISSIONS, PHOTOS, TABLES } from "../Backup/schema";
import { runStep } from "./RunStep";
import { Locale } from "../Locale";

const ROWS_PER_CALL = 2000;
const PHOTO_WORKERS = 6;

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

const PNG_PREFIX = "data:image/png;base64,";
const photoBytes = async (person: ImportPersonInterface): Promise<Uint8Array | undefined> => {
  if (person.photo.startsWith(PNG_PREFIX)) return Uint8Array.from(atob(person.photo.slice(PNG_PREFIX.length)), c => c.charCodeAt(0));
  if (person.photo.startsWith("blob:")) return new Uint8Array(await (await fetch(person.photo)).arrayBuffer());
  const downloaded: { name: string, contents: string | Uint8Array }[] = [];
  await UploadHelper.downloadImageBytes(downloaded, "photo", person.photo);
  return downloaded[0]?.contents as Uint8Array;
};

// Each photo goes into the file as soon as it arrives, so only a handful are in memory at once.
const writePhotos = async (people: ImportPersonInterface[], file: BackupConnection, progress: (done: number, total: number) => void) => {
  // B1 supplies a placeholder link for people without a photo; only photoUpdated tells the two apart.
  const pending = people.filter(p => p.photo && (p.photoUpdated || /^(data|blob):/.test(p.photo)));
  const queue = pending.values();
  let done = 0;
  let failed = 0;
  const worker = async () => {
    for (const person of queue) {
      const bytes = await photoBytes(person);
      if (bytes?.length) await file.insert(PHOTOS.name, [[person.importKey || person.id, "image/png", bytes]]);
      else failed++;
      done++;
      if (done % 25 === 0) progress(done, pending.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PHOTO_WORKERS, pending.length) }, worker));
  return failed;
};

export const buildB1Sqlite = (data: ImportDataInterface, updateProgress: (name: string, status: string) => void, churchName = "") => withBackup(async file => {
  await file.create();
  for (const [step, names] of STEPS) {
    await runStep(step, updateProgress, async () => {
      for (const table of TABLES.filter(t => names.includes(t.name))) {
        const rows = (data[table.data] || []) as object[];
        for (let i = 0; i < rows.length; i += ROWS_PER_CALL) await file.insert(table.name, rows.slice(i, i + ROWS_PER_CALL).map(row => encodeRow(table, row)));
      }
    });
  }
  const omissions = [...(data.omissions || [])];
  await runStep("Photos", updateProgress, async () => {
    const failed = await writePhotos(data.people, file, (done, total) => updateProgress("Photos", `running (${Locale.label("progress.count", "{done} of {total}", { done, total })})`));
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
