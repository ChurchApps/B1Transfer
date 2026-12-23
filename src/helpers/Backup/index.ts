import type { BackupFile } from "./BackupFile";
import { Locale } from "../Locale";
import { backupError } from "./messages";

type Methods = "create" | "insert" | "finish" | "load" | "read" | "close";
export type BackupConnection = { [K in Methods]: (...args: Parameters<BackupFile[K]>) => Promise<Awaited<ReturnType<BackupFile[K]>>> };

const failed = () => new Error(Locale.label("backup.failed", "The backup tool could not start. Reload the page and try again."));

const openWorker = (): BackupConnection => {
  // SQLite is only downloaded when a backup is written or read.
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const waiting: { resolve: (value: unknown) => void, reject: (error: Error) => void }[] = [];
  let broken = false;
  worker.onmessage = ({ data }) => {
    const call = waiting.shift();
    if (data.error) call?.reject(new Error(backupError(data.error)));
    else call?.resolve(data.result);
  };
  worker.onerror = event => {
    event.preventDefault();
    broken = true;
    waiting.splice(0).forEach(call => call.reject(failed()));
  };
  const call = (method: Methods) => (...args: unknown[]) => new Promise<unknown>((resolve, reject) => {
    if (broken) { reject(failed()); return; }
    waiting.push({ resolve, reject });
    worker.postMessage({ method, args });
  });
  return {
    create: call("create"),
    insert: call("insert"),
    finish: call("finish"),
    load: call("load"),
    read: call("read"),
    close: async () => {
      try { await call("close")(); } finally { worker.terminate(); }
    }
  } as BackupConnection;
};

// Held in an object so tests can run the same code without a worker.
export const backup = { open: openWorker };

export const withBackup = async <T>(work: (file: BackupConnection) => Promise<T>) => {
  const file = backup.open();
  try {
    return await work(file);
  } finally {
    await file.close().catch(e => console.error("Could not clear the backup's temporary storage", e));
  }
};
