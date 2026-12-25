import Papa from "papaparse";

// One parsed CSV row, keyed by header. Blank cells are removed by getStrippedRecord.
export type CsvRow = Record<string, string>;
// One parsed spreadsheet row. Dates are YYYY-MM-DD; other cells keep their XLSX type.
export type SheetRow = Record<string, string | number | boolean>;

export class UploadHelper {

  static async readZip(file: File) {
    const { default: JSZip } = await import("jszip");
    return JSZip.loadAsync(file.arrayBuffer ? await file.arrayBuffer() : file);
  }

  // Several exports chosen together are read like the same files in a ZIP.
  static async bundle(files: File[]) {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    for (const [i, file] of files.entries()) {
      const inner = /\.zip$/i.test(file.name) ? await JSZip.loadAsync(await file.arrayBuffer()) : undefined;
      if (!inner) zip.file(`${i}/${file.name}`, await file.arrayBuffer());
      else for (const entry of Object.values(inner.files)) if (!entry.dir) zip.file(`${i}/${entry.name}`, await entry.async("uint8array"));
    }
    return new File([await zip.generateAsync({ type: "arraybuffer" })], "files.zip");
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

  // The first sheet as one record per row. Dates become YYYY-MM-DD.
  static async readFirstSheet(bytes: ArrayBuffer): Promise<SheetRow[]> {
    const XLSX = await import("xlsx");
    // UTC keeps a date on the same day in every time zone.
    const workbook = XLSX.read(bytes, { cellDates: true, UTC: true });
    // Without a default, a cell that is blank in the first row would hide its whole column.
    const rows = XLSX.utils.sheet_to_json<Record<string, string | number | boolean | Date>>(workbook.Sheets[workbook.SheetNames[0]], { defval: "", UTC: true });
    return rows.map(row => Object.fromEntries(Object.entries(row).map(([column, cell]) => [column, cell instanceof Date ? cell.toISOString().slice(0, 10) : cell])));
  }

  // Every sheet as rows of plain text cells, header included. Dates become YYYY-MM-DD.
  static async readCells(bytes: Uint8Array) {
    const XLSX = await import("xlsx");
    // UTC keeps a date on the same day in every time zone.
    const workbook = XLSX.read(bytes, { cellDates: true, UTC: true });
    return Object.fromEntries(workbook.SheetNames.map(name => {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: "", UTC: true });
      return [name, rows.map(row => row.map(cell => (cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell ?? ""))))];
    }));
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
