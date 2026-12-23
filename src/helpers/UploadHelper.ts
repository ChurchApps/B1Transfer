import Papa from "papaparse";
import { Locale } from "./Locale";

// One parsed CSV row, keyed by header. Blank cells are removed by getStrippedRecord.
export type CsvRow = Record<string, string>;
// One parsed spreadsheet row. Dates are normalized to ISO strings; other cells keep their XLSX type.
export type SheetRow = Record<string, string | number | boolean>;

export class UploadHelper {

  static async readZip(file: File) {
    const { default: JSZip } = await import("jszip");
    return JSZip.loadAsync(file);
  }

  static async zipFiles(files: { name: string, contents: string | Uint8Array }[], zipFileName: string) {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    files.forEach((f) => {
      // JSZip writes strings as UTF-8.
      zip.file(f.name, f.contents);
    });
    const content = await zip.generateAsync({ type: "blob" });
    UploadHelper.saveBlob(content, zipFileName);
  }

  // Trigger a browser download of a blob.
  static saveBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 40000);
  }

  static downloadImageBytes(files: { name: string, contents: string | Uint8Array }[], name: string, url: string) {
    return new Promise<void>((resolve, reject) => {
      try {
        const oReq = new XMLHttpRequest();
        oReq.open("GET", url, true);
        oReq.responseType = "blob";
        oReq.timeout = 30000;
        // A failed photo is skipped so one bad image can't hang the whole export.
        const skip = () => { console.log("Could not download image: " + url); resolve(); };
        oReq.onerror = skip;
        oReq.ontimeout = skip;
        oReq.onabort = skip;
        oReq.onload = async () => {
          if (oReq.status < 200 || oReq.status >= 300) { skip(); return; }
          try {
            const blob = new Blob([oReq.response], { type: "image/png" });
            const buffer = this.toBuffer(await blob.arrayBuffer());
            files.push({ name: name, contents: buffer });
            resolve();
          } catch {
            skip();
          }
        };
        oReq.send();
      } catch (e) {
        console.log(e);
        reject(new DOMException(Locale.label("errors.imageDownload", "Could not download image.")));
      }
    });
  }

  static toBuffer(ab: ArrayBuffer) {
    return new Uint8Array(ab);
  }

  static async getCsv(files: FileList, fileName: string) {
    const file = this.getFile(files, fileName);
    if (file !== null) return await this.readCsv(file);
    else return null;
  }

  static readCsvString<T = CsvRow>(csv: string) {
    const result: T[] = [];
    const data = Papa.parse<T>(csv, {
      header: true,
      transformHeader: function(h) {
        return h.trim();
      }
    });
    for (let i = 0; i < data.data.length; i++) {
      const r: T = this.getStrippedRecord(data.data[i]);
      result.push(r);
    }
    return result;
  }

  static readCsv(file: File): Promise<unknown> {
    const reader = new FileReader();
    return new Promise((resolve, reject) => {
      reader.onload = () => {
        const result = [];
        const csv = reader.result.toString();
        const data = Papa.parse<CsvRow>(csv, { header: true });

        for (let i = 0; i < data.data.length; i++) {
          const r: CsvRow = this.getStrippedRecord(data.data[i]);
          result.push(r);
        }
        resolve(result);
      };
      reader.onerror = () => {
        reader.abort();
        reject(new DOMException("Problem parsing input file."));
      };
      reader.readAsText(file);
    });
  }

  static async readXlsx(arrayBuffer: ArrayBuffer) {
    const XLSX = await import("xlsx");
    // cellDates so Excel date serials (e.g. 26148) become real dates instead of being
    // read as the bare number — otherwise new Date("26148") parses it as the year 26148.
    const workbook = XLSX.read(arrayBuffer, { cellDates: true });
    const worksheets = Object.values(workbook.Sheets);
    const data: Record<string, SheetRow[]> = {};
    const sheetNames = workbook.SheetNames;
    worksheets.forEach((sheet, i) => {
      const rows = XLSX.utils.sheet_to_json<Record<string, string | number | boolean | Date>>(sheet, { header: 0 });
      // Normalize dates to ISO strings so downstream (mapping UI, CSV mapper) stays string-only.
      rows.forEach(r => Object.keys(r).forEach(k => { if (r[k] instanceof Date) r[k] = (r[k] as Date).toISOString(); }));
      data[sheetNames[i]] = rows as SheetRow[];
    });
    return data;
  }

  static getFile(files: FileList, fileName: string) {
    for (let i = 0; i < files.length; i++) if (files[i].name === fileName) return files[i];
    return null;
  }

  static readBinary(file: File) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => { resolve(reader.result.toString()); };
      reader.onerror = () => { reject(new DOMException("Error reading image")); };
      reader.readAsArrayBuffer(file);
    });
  }

  static readImage(files: FileList, photoUrl: string) {
    return new Promise<string>((resolve, reject) => {
      const match = false;
      for (let i = 0; i < files.length; i++) {
        if (files[i].name === photoUrl) {
          const reader = new FileReader();
          reader.onload = () => { resolve(reader.result.toString()); };
          reader.onerror = () => { reject(new DOMException("Error reading image")); };
          reader.readAsDataURL(files[i]);
        }
      }
      if (match) reject(new DOMException("Did not find image"));
    });
  }

  static getStrippedRecord<T>(r: T): T {
    const record = r as Record<string, unknown>;
    const names = Object.getOwnPropertyNames(record);
    for (let j = names.length - 1; j >= 0; j--) {
      const n = names[j];
      if (record[n] === "") delete record[n];
    }
    return r;
  }

}
