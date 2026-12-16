import { UploadHelper } from "..";

// Yield for progress rendering without adding 100 ms of fixed latency to each step.
const yieldToBrowser = () => new Promise<void>(resolve => setTimeout(resolve, 0));

export const runStep = async (
  keyName: string,
  updateProgress: (name: string, status: string) => void,
  code: () => void | Promise<void>,
  skipComplete = false
): Promise<void> => {
  updateProgress(keyName, "running");
  try {
    await yieldToBrowser();
    await code();
    if (!skipComplete) updateProgress(keyName, "complete");
  } catch (e) {
    console.error(`Transfer step failed: ${keyName}`, e);
    if (e instanceof Error && e.message.includes("Unauthorized")) alert("Please log in to access B1 data");
    updateProgress(keyName, "error");
    throw e;
  }
};

export const compressZip = UploadHelper.zipFiles;
