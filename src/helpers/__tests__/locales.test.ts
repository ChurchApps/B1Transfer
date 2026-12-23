import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { totalName } from "../Giving";
import { Locale } from "../Locale";

const flatten = (value: object, prefix = ""): [string, string][] => Object.entries(value).flatMap(([key, v]) => (typeof v === "string" ? [[prefix + key, v]] : flatten(v, prefix + key + ".")) as [string, string][]);
const load = (language: string) => new Map(flatten(JSON.parse(fs.readFileSync(`public/locales/${language}.json`, "utf8"))));
const slots = (text: string) => (text.match(/\{\w+\}/g) || []).sort();

test("every label is in the English file with the same text as the code", () => {
  const english = load("en");
  const files = (fs.readdirSync("src", { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f) && !f.includes("__tests__"));
  let labels = 0;
  for (const file of files) {
    for (const [, key, text] of fs.readFileSync(path.join("src", file), "utf8").matchAll(/\bLocale\.label\("([\w.]+)", (?:("(?:[^"\\]|\\.)*")|\w+)/g)) {
      labels++;
      assert.ok(english.has(key), `${key} in ${file}`);
      if (text) assert.equal(english.get(key), JSON.parse(text), key);
    }
  }
  assert.ok(labels > 500);
});

test("Dutch has every English label with the same placeholders", () => {
  const dutch = load("nl");
  for (const [key, text] of load("en")) assert.deepEqual(slots(dutch.get(key) || ""), slots(text), key);
});

test("labels are translated once a language is connected and stay English without one", () => {
  assert.equal(totalName("Unspecified · Batch unassigned"), "Unspecified · Batch unassigned");
  assert.equal(totalName("USD · Donor a · b"), "USD · Donor a · b");
  const dutch = load("nl");
  Locale.connect((key, english) => dutch.get(key) ?? english);
  try {
    assert.equal(totalName("USD · Year 2026"), "USD · Jaar 2026");
    assert.equal(Locale.label("not.there", "{count} left", { count: 0 }), "0 left");
  } finally { Locale.connect((_key, english) => english); }
});
