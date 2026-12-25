import type JSZip from "jszip";
import type { ImportPersonInterface } from "./ImportHelper";
import { Locale } from "./Locale";
import { eachLimited, extensionFor, hasPhoto, photoUrl, readPhoto, toPhoto } from "./Photos";
import { runStep } from "./ExportHelpers/RunStep";

const FOLDER = "photos/";

// Other platforms have no photo column, so every ZIP carries photos named after the person's ID.
export const addPhotos = (people: ImportPersonInterface[], files: { name: string, contents: string | Uint8Array }[], updateProgress: (name: string, status: string) => void) => runStep("Photos", updateProgress, async () => {
  let failed = 0;
  await eachLimited(people.filter(hasPhoto), async person => {
    const photo = await readPhoto(person.photo);
    if (photo) files.push({ name: `${FOLDER}${encodeURIComponent(person.importKey || person.id)}.${extensionFor(photo.type)}`, contents: photo.bytes });
    else failed++;
  });
  updateProgress("Photos", failed ? `complete (${Locale.label("progress.photosSkipped", "skipped: {count} could not be downloaded", { count: failed })})` : "complete");
}, true);

// Picks up photos named after a person's ID from any folder of a ZIP.
export const readPhotos = async (zip: JSZip, people: ImportPersonInterface[]) => {
  const byId = new Map(people.map(p => [encodeURIComponent(p.importKey), p]));
  const images = Object.values(zip.files).filter(entry => !entry.dir && /\.(png|jpe?g|gif|webp)$/i.test(entry.name) && !/(^|\/)(\.|__MACOSX)/.test(entry.name));
  await eachLimited(images, async entry => {
    const person = byId.get(entry.name.split("/").pop().replace(/\.\w+$/, ""));
    const photo = person && toPhoto(new Uint8Array(await entry.async("arraybuffer")));
    if (photo) person.photo = photoUrl(photo);
  });
};
