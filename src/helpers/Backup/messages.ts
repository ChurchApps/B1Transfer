import { Locale } from "../Locale";

export const NOT_A_BACKUP = "This is not a B1 backup file.";
export const DAMAGED = "This backup file is damaged or incomplete. Use another copy.";
export const TOO_NEW = "This backup was made by a newer version of B1 Transfer. Reload this page to get the latest version, or use the site that made it.";
export const CANNOT_OPEN = "The browser could not open this backup. Free some disk space and try again.";

// The worker has no language files, so it answers in English and the page translates.
export const backupError = (message: string) => ({
  [NOT_A_BACKUP]: Locale.label("backup.notABackup", NOT_A_BACKUP),
  [DAMAGED]: Locale.label("backup.damaged", DAMAGED),
  [TOO_NEW]: Locale.label("backup.tooNew", TOO_NEW),
  [CANNOT_OPEN]: Locale.label("backup.cannotOpen", CANNOT_OPEN)
})[message] ?? message;
