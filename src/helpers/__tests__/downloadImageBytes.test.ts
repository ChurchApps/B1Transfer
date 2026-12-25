import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiHelper } from "@churchapps/apphelper";
import getB1Data from "../ImportHelpers/ImportB1DbHelper";
import { UploadHelper } from "../UploadHelper";
import { readPhoto } from "../Photos";
import { SAMPLE_PHOTO } from "./sampleData";

// Issue #1261 and #1289: a photo that fails to download or be read is skipped, and never stops the transfer.
test("a photo that cannot be downloaded or is not an image is skipped", async () => {
  const original = globalThis.fetch;
  const png = Buffer.from(SAMPLE_PHOTO.split(",")[1], "base64");
  const responses: Record<string, () => Promise<unknown>> = {
    down: () => Promise.reject(new TypeError("Failed to fetch")),
    missing: async () => new Response(png, { status: 404 }),
    page: async () => new Response("<html></html>"),
    unreadable: async () => ({ ok: true, arrayBuffer: () => Promise.reject(new Error("read failed")) }),
    good: async () => new Response(png)
  };
  globalThis.fetch = ((url: string) => responses[url.split("/").pop()]()) as typeof fetch;
  try {
    for (const name of ["down", "missing", "page", "unreadable"]) assert.equal(await readPhoto("https://content/" + name), undefined, name);
    assert.equal((await readPhoto("https://content/good")).type, "image/png");
  } finally { globalThis.fetch = original; }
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
    assert.ok(Object.entries(data).every(([key, rows]) => key === "storage" || (Array.isArray(rows) && rows.length === 0)));
  } finally {
    ApiHelper.get = get;
  }
});
