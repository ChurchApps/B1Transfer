
export class DownloadHelper {

  static async createXlxs(data: Object[], name = "Sheet One") {
    return DownloadHelper.createWorkbook([{ name, rows: data }]);
  }

  static async createWorkbook(sheets: { name: string, rows: Object[] }[]) {
    const XLSX = await import("xlsx");
    const workbook = XLSX.utils.book_new();
    for (const { name, rows } of sheets) {
      // Excel allows 31 characters, some symbols excluded, and adds a number when a name repeats.
      const sheetName = name.replace(/[[\]*?:/\\]/g, " ").replace(/\s+/g, " ").replace(/^['\s]+|['\s]+$/g, "").slice(0, 31) || "Sheet";
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), sheetName, true);
    }
    const buffer = XLSX.write(workbook, { type: "buffer" });
    return buffer;
  }
}
