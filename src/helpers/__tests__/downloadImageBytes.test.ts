import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiHelper } from "@churchapps/apphelper";
import getB1Data from "../ImportHelpers/ImportB1DbHelper";
import { UploadHelper } from "../UploadHelper";

type ZipFile = { name: string, contents: string | Uint8Array };

// Issue #1261: a photo download that fails at the network level never settled,
// so the export hung on the Photos step forever.
class FakeXhr {
  static outcome: "error" | "timeout" | "abort" | number = 200;
  status = 0;
  response: Blob = null;
  responseType = "";
  timeout = 0;
  onload: () => void = null;
  onerror: () => void = null;
  ontimeout: () => void = null;
  onabort: () => void = null;
  open() { }
  send() {
    setTimeout(() => {
      const o = FakeXhr.outcome;
      if (o === "error") this.onerror?.();
      else if (o === "timeout") this.ontimeout?.();
      else if (o === "abort") this.onabort?.();
      else { this.status = o; this.response = new Blob(["img"]); this.onload?.(); }
    }, 0);
  }
}
(globalThis as { XMLHttpRequest: unknown }).XMLHttpRequest = FakeXhr;

const settles = (p: Promise<void>) => Promise.race([
  p.then(() => "settled"),
  new Promise(r => setTimeout(() => r("hung"), 200))
]);

for (const outcome of ["error", "timeout", "abort"] as const) {
  test(`a photo download that ends in ${outcome} is skipped instead of hanging`, async () => {
    FakeXhr.outcome = outcome;
    const files: ZipFile[] = [];
    assert.equal(await settles(UploadHelper.downloadImageBytes(files, "1.png", "https://content/1.png")), "settled");
    assert.equal(files.length, 0);
  });
}

test("a 404 photo is skipped rather than saved as an image", async () => {
  FakeXhr.outcome = 404;
  const files: ZipFile[] = [];
  await UploadHelper.downloadImageBytes(files, "1.png", "https://content/1.png");
  assert.equal(files.length, 0);
});

test("a 200 photo is added to the zip files", async () => {
  FakeXhr.outcome = 200;
  const files: ZipFile[] = [];
  await UploadHelper.downloadImageBytes(files, "1.png", "https://content/1.png");
  assert.equal(files.length, 1);
  assert.equal(files[0].name, "1.png");
});

// Issue #1289: a photo that downloads but can't be read must also be skipped.
test("a photo whose bytes can't be read is skipped instead of hanging", async () => {
  FakeXhr.outcome = 200;
  const original = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = () => Promise.reject(new Error("read failed"));
  try {
    const files: ZipFile[] = [];
    assert.equal(await settles(UploadHelper.downloadImageBytes(files, "1.png", "https://content/1.png")), "settled");
    assert.equal(files.length, 0);
  } finally {
    Blob.prototype.arrayBuffer = original;
  }
});

test("ZIP completion waits for the download and propagates save failures", async () => {
  const original = UploadHelper.saveBlob;
  const saved: string[] = [];
  try {
    UploadHelper.saveBlob = (blob, name) => {
      assert.ok(blob.size > 0);
      saved.push(name);
    };
    await UploadHelper.zipFiles([{ name: "people.csv", contents: "id,name" }], "data.zip");
    assert.deepEqual(saved, ["data.zip"]);
    UploadHelper.saveBlob = () => { throw new Error("Cannot save file"); };
    await assert.rejects(UploadHelper.zipFiles([], "failed.zip"), /Cannot save file/);
  } finally {
    UploadHelper.saveBlob = original;
  }
});

test("a B1 backup rejects malformed collection reads and names the failed endpoint", async () => {
  const get = ApiHelper.get;
  try {
    const paths = [
      "/people",
      "/households",
      "/services",
      "/lists",
      "/answers",
      "/groupmembers",
      "/funddonations",
      "/householdpickup/h",
      "/personfieldvalues/field/f",
      "/questions?formId=form"
    ];
    for (const path of paths) {
      for (const response of [null, undefined, {}, "unavailable", [null], ["error"], [[]]]) {
        ApiHelper.get = (async (endpoint: string) => {
          if (endpoint === path) return response;
          if (endpoint === "/people") return [{ id: "p", householdId: "h" }];
          if (endpoint === "/personfields") return [{ id: "f", name: "Field" }];
          if (endpoint === "/forms") return [{ id: "form" }];
          return [];
        }) as typeof ApiHelper.get;
        await assert.rejects(getB1Data(), (e: Error) => e.message.includes(path), path);
      }
    }
  } finally {
    ApiHelper.get = get;
  }
});

test("a B1 backup accepts empty collections and skips child reads without parents", async () => {
  const get = ApiHelper.get;
  try {
    ApiHelper.get = (async (path: string) => {
      assert.doesNotMatch(path, /^\/(questions|householdpickup|personfieldvalues)/);
      return [];
    }) as typeof ApiHelper.get;
    const data = await getB1Data();
    assert.ok(Object.values(data).every(rows => Array.isArray(rows) && rows.length === 0));
  } finally {
    ApiHelper.get = get;
  }
});
