import { BackupFile } from "./BackupFile";

// Runs one BackupFile off the main thread. Calls arrive in order and each gets one reply.
type Call = { method: "create" | "insert" | "finish" | "load" | "read" | "close", args: unknown[] };
let file: Promise<BackupFile>;
let queue: Promise<unknown> = Promise.resolve();

self.onmessage = (event: MessageEvent<Call>) => {
  const { method, args } = event.data;
  queue = queue.then(async () => {
    try {
      file ??= BackupFile.start();
      const target = await file as unknown as Record<string, (...values: unknown[]) => unknown>;
      self.postMessage({ result: await target[method](...args) });
    } catch (e) {
      self.postMessage({ error: e instanceof Error ? e.message : String(e) });
    }
  });
};
