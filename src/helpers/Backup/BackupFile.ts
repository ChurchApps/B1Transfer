import sqlite3InitModule, { type Database, type SAHPoolUtil, type Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { ALL_TABLES, APPLICATION_ID, Cell, FORMAT_VERSION, META, createTableSql, tablesIn } from "./schema";
import { CANNOT_OPEN, DAMAGED, NOT_A_BACKUP, TOO_NEW } from "./messages";

const FILE = "/backup.sqlite";
const STORAGE_DIRECTORY = "b1transfer-backup";
const CHUNK_BYTES = 8 * 1024 * 1024;

export { DAMAGED, NOT_A_BACKUP, TOO_NEW };

// Checks everything the first 100 bytes can tell before any of the file is handed to SQLite.
const checkHeader = async (file: Blob) => {
  const bytes = new Uint8Array(await file.slice(0, 100).arrayBuffer());
  if (bytes.length === 0) throw new Error(DAMAGED);
  if (new TextDecoder().decode(bytes.slice(0, 15)) !== "SQLite format 3") throw new Error(NOT_A_BACKUP);
  if (bytes.length < 100) throw new Error(DAMAGED);
  const view = new DataView(bytes.buffer);
  if (view.getUint32(68) !== APPLICATION_ID) throw new Error(NOT_A_BACKUP);
  if (view.getUint32(60) > FORMAT_VERSION) throw new Error(TOO_NEW);
  const pageSize = view.getUint16(16) === 1 ? 65536 : view.getUint16(16);
  if (view.getUint32(60) < 1 || view.getUint32(28) * pageSize !== file.size) throw new Error(DAMAGED);
};

// One backup file being written or read. In the browser this runs in a worker and keeps the file in the
// origin's private storage, so a church with thousands of photos does not have to fit in memory.
export class BackupFile {
  private db?: Database;
  private pool?: SAHPoolUtil;
  private counts: Record<string, number> = {};
  private version = FORMAT_VERSION;

  private constructor(private sqlite3: Sqlite3Static) {}

  static async start() {
    const file = new BackupFile(await sqlite3InitModule());
    if (typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function") {
      try {
        file.pool = await file.sqlite3.installOpfsSAHPoolVfs({ name: STORAGE_DIRECTORY, directory: "/" + STORAGE_DIRECTORY, clearOnInit: true, initialCapacity: 3 });
      } catch (e) {
        // Private windows and a second tab cannot use the storage. Memory still works for all but very large files.
        console.log("Keeping the backup in memory", e);
      }
    }
    return file;
  }

  create() {
    this.db = this.pool ? new this.pool.OpfsSAHPoolDb(FILE) : new this.sqlite3.oo1.DB(":memory:", "c");
    // A failed export is thrown away, so there is nothing to roll back to.
    this.db.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA application_id=${APPLICATION_ID}; PRAGMA user_version=${FORMAT_VERSION};`);
    ALL_TABLES.forEach(table => this.db.exec(createTableSql(table)));
  }

  insert(name: string, rows: Cell[][]) {
    const table = ALL_TABLES.find(t => t.name === name);
    const statement = this.db.prepare(`INSERT INTO "${table.name}" VALUES (${Object.keys(table.columns).map(() => "?").join(",")})`);
    try {
      this.db.exec("BEGIN");
      for (const row of rows) statement.bind(row).stepReset();
      this.db.exec("COMMIT");
    } finally { statement.finalize(); }
    this.counts[name] = (this.counts[name] || 0) + rows.length;
  }

  // Copies the database out a few megabytes at a time. The browser may keep finished parts on disk.
  finish(meta: Record<string, string>) {
    this.insert(META.name, Object.entries({ ...meta, counts: JSON.stringify(this.counts) }));
    const parts: Blob[] = [];
    const pageSize = this.db.selectValue("PRAGMA page_size") as number;
    const pages = this.db.selectValue("PRAGMA page_count") as number;
    const perChunk = CHUNK_BYTES / pageSize;
    for (let first = 1; first <= pages; first += perChunk) {
      const chunk = new Uint8Array(Math.min(perChunk, pages - first + 1) * pageSize);
      this.db.exec({
        sql: "SELECT pgno, data FROM sqlite_dbpage WHERE pgno BETWEEN ? AND ?",
        bind: [first, first + perChunk - 1],
        rowMode: "array",
        callback: ([page, data]) => { chunk.set(data as Uint8Array, ((page as number) - first) * pageSize); }
      });
      parts.push(new Blob([chunk]));
    }
    return new Blob(parts, { type: "application/vnd.sqlite3" });
  }

  async load(file: Blob) {
    await checkHeader(file);
    if (this.pool) {
      let offset = 0;
      try {
        await this.pool.importDb(FILE, async () => {
          if (offset >= file.size) return undefined;
          const chunk = await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer();
          offset += chunk.byteLength;
          return new Uint8Array(chunk);
        });
      } catch (e) {
        console.error("Could not copy the backup", e);
        throw new Error(CANNOT_OPEN);
      }
    }
    try {
      this.db = this.pool ? new this.pool.OpfsSAHPoolDb(FILE) : this.openInMemory(new Uint8Array(await file.arrayBuffer()));
      this.db.exec("PRAGMA trusted_schema=OFF; PRAGMA cell_size_check=ON; PRAGMA query_only=ON;");
      const objects = this.db.selectObjects("SELECT type, name, sql FROM sqlite_schema");
      this.version = this.db.selectValue("PRAGMA user_version") as number;
      const missing = tablesIn(this.version).some(table => !objects.some(o => o.type === "table" && o.name === table.name && o.sql === createTableSql(table)));
      if (missing || this.db.selectValue("PRAGMA quick_check(1)") !== "ok") throw new Error(DAMAGED);
      const meta = Object.fromEntries(this.db.selectArrays("SELECT key, value FROM meta") as [string, string][]);
      const counts: Record<string, number> = JSON.parse(meta.counts);
      for (const { name } of tablesIn(this.version)) {
        if (name !== META.name && this.db.selectValue(`SELECT count(*) FROM "${name}"`) !== (counts[name] || 0)) throw new Error(DAMAGED);
      }
      return meta;
    } catch (e) {
      console.log("Could not open the backup: " + (e instanceof Error ? e.message : e));
      throw new Error(DAMAGED);
    }
  }

  // Rows after a position, and the position to continue from (0 when there are no more).
  read(name: string, after: number, limit: number): { rows: unknown[][], next: number } {
    const table = tablesIn(this.version).find(t => t.name === name);
    // Files from an older version of this app do not have every table.
    if (!table) return { rows: [], next: 0 };
    const columns = Object.keys(table.columns).map(c => `"${c}"`).join(",");
    const rows = this.db.selectArrays(`SELECT rowid, ${columns} FROM "${table.name}" WHERE rowid > ? ORDER BY rowid LIMIT ?`, [after, limit]) as unknown[][];
    const next = rows.length === limit ? rows[rows.length - 1][0] as number : 0;
    return { rows: rows.map(row => row.slice(1).map(cell => cell instanceof Uint8Array ? new Blob([new Uint8Array(cell)]) : cell)), next };
  }

  async close() {
    this.db?.close();
    this.db = undefined;
    // Church records must not stay behind in the browser.
    await this.pool?.removeVfs();
    this.pool = undefined;
  }

  private openInMemory(bytes: Uint8Array) {
    const { capi, wasm, oo1 } = this.sqlite3;
    const db = new oo1.DB(":memory:", "c");
    const pointer = wasm.allocFromTypedArray(bytes);
    db.checkRc(capi.sqlite3_deserialize(db.pointer, "main", pointer, bytes.byteLength, bytes.byteLength, capi.SQLITE_DESERIALIZE_FREEONCLOSE));
    return db;
  }
}
