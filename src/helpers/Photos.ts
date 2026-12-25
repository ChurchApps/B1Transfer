import { ApiHelper, CommonEnvironmentHelper, FileHelper } from "@churchapps/apphelper";
import type { ImportDataInterface, ImportPersonInterface } from "./ImportHelper";

const WORKERS = 6;
const DOWNLOAD_TIMEOUT = 30000;
// B1 keeps person photos under 5 MB, and the hosted Api refuses requests over about 6 MB.
const MAX_BYTES = 2.5 * 1024 * 1024;
const MAX_SIDE = 1200;

export interface Photo { bytes: Uint8Array<ArrayBuffer>, type: string }

const startsWith = (bytes: Uint8Array, signature: number[], at = 0) => signature.every((b, i) => bytes[at + i] === b);

// Goes by the bytes, because a stored image can be labeled with the wrong type.
const imageType = (bytes: Uint8Array) => {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return undefined;
};

export const extensionFor = (type: string) => (type === "image/jpeg" ? "jpg" : type.replace("image/", ""));

export const toPhoto = (bytes: Uint8Array<ArrayBuffer>): Photo | undefined => {
  const type = imageType(bytes);
  return type && { bytes, type };
};

export const photoUrl = (photo: Photo) => URL.createObjectURL(new Blob([photo.bytes], { type: photo.type }));

// Reads a data, blob or web address. A photo that cannot be read is skipped, so one bad image never stops a transfer.
export const readPhoto = async (url: string): Promise<Photo | undefined> => {
  try {
    if (/^data:image\/[\w.+-]+;base64,/.test(url)) return toPhoto(Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), c => c.charCodeAt(0)));
    const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT), credentials: "omit" });
    return response.ok ? toPhoto(new Uint8Array(await response.arrayBuffer())) : undefined;
  } catch (e) {
    console.log("Could not read image: " + url.slice(0, 200), e);
    return undefined;
  }
};

// B1 stores every person photo as a PNG.
export const toPng = async (photo: Photo): Promise<Photo | undefined> => {
  if (photo.type === "image/png" && photo.bytes.length <= MAX_BYTES) return photo;
  try {
    const image = await createImageBitmap(new Blob([photo.bytes], { type: photo.type }));
    let scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    for (let i = 0; i < 4; i++, scale /= 1.6) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>(resolve => { canvas.toBlob(resolve, "image/png"); });
      if (blob && blob.size <= MAX_BYTES) return { type: "image/png", bytes: new Uint8Array(await blob.arrayBuffer()) };
    }
  } catch (e) {
    console.log("Could not convert image", e);
  }
  return undefined;
};

export const toDataUrl = ({ bytes, type }: Photo) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${type};base64,${btoa(binary)}`;
};

const inThisApp = (url?: string) => /^(data|blob):/.test(url || "");
// B1 supplies a placeholder link for people without a photo. Only photoUpdated tells the two apart.
export const hasPhoto = (person: ImportPersonInterface) => !!person.photo && (inThisApp(person.photo) || !!person.photoUpdated);

// photoLink is where a picture from a backup was before, for when it cannot be uploaded.
export interface PhotoRecord { importKey?: string, photoUrl?: string, photoLink?: string }
export const PHOTO_RECORDS = [
  // The gallery folder is the shape B1Admin crops that kind of picture to.
  { recordType: "group", rows: (data: ImportDataInterface): PhotoRecord[] => data.groups || [], folder: "1.78" },
  { recordType: "pickupContact", rows: (data: ImportDataInterface): PhotoRecord[] => data.householdPickupPeople || [], folder: "1" },
  { recordType: "form", rows: (data: ImportDataInterface): PhotoRecord[] => (data.forms || []) as PhotoRecord[], folder: "1.78" }
];
// Pictures kept by the source church's server have to move with the church. Links to other sites keep working.
export const needsCopy = (row: PhotoRecord, storage?: ImportDataInterface["storage"]) => inThisApp(row.photoUrl) || (!!storage && !!row.photoUrl
  // A server may give its files an address of their own, which only the church's folder reveals.
  && (row.photoUrl.startsWith(storage.contentRoot + "/") || (!!storage.churchId && row.photoUrl.includes(`/${storage.churchId}/gallery/`))));

export const eachLimited = async <T>(items: T[], work: (item: T) => Promise<void>) => {
  const queue = items.values();
  await Promise.all(Array.from({ length: Math.min(WORKERS, items.length) }, async () => { for (const item of queue) await work(item); }));
};

let uploads = 0;
// Puts a picture in the connected church's gallery and returns its address there.
export const uploadToGallery = async (photo: Photo, folder: string) => {
  const fileName = `import-${Date.now()}-${++uploads}.${extensionFor(photo.type)}`;
  const file = new File([photo.bytes], fileName, { type: photo.type });
  const slot = await ApiHelper.post("/gallery/requestUpload", { folder, fileName, contentType: photo.type, size: file.size }, "ContentApi");
  let key: string = slot?.key;
  if (key !== undefined) await FileHelper.postPresignedFile(slot, file, () => {});
  // Servers that keep files on disk have no upload slot.
  else key = (await ApiHelper.post("/gallery/upload", { folder, fileName, contentType: photo.type, fileContents: toDataUrl(photo) }, "ContentApi"))?.key;
  if (!key) throw new Error("The gallery did not accept the picture");
  return CommonEnvironmentHelper.ContentRoot + "/" + key.replace(/^\/+/, "");
};
