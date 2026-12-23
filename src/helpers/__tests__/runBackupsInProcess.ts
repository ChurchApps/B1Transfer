import { backup, BackupConnection } from "../Backup";
import { BackupFile } from "../Backup/BackupFile";

// The browser runs BackupFile in a worker. Tests run the same class directly.
export const runBackupsInProcess = () => {
  backup.open = () => {
    const file = BackupFile.start();
    return Object.fromEntries(["create", "insert", "finish", "load", "read", "close"].map(method =>
      [method, async (...args: unknown[]) => (await file as unknown as Record<string, (...a: unknown[]) => unknown>)[method](...args)])) as unknown as BackupConnection;
  };
};
