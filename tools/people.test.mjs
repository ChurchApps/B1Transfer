import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collect, convert, snapshot } from "./people.mjs";

test("combine church exports with isolated IDs and save only new or changed rows", async () => {
  const folder = await mkdtemp(join(tmpdir(), "transfer-people-"));
  try {
    const person = { MemberID: "001", GivenName: "Ada", LastName: "Vale", FamilyId: 7 };
    const rows = [...convert([person], "source1"), ...convert([person], "source2")];
    assert.notEqual(rows[0][7], rows[1][7]);
    assert.equal((await snapshot(folder, rows)).changed, 2);
    await new Promise(resolve => setTimeout(resolve, 10));
    rows[0][1] = "Adele";
    const next = await snapshot(folder, rows);
    assert.equal(next.changed, 1);
    const csv = await readFile(join(next.output, "changes.csv"), "utf8");
    assert.match(csv, /source1-001,Adele/);
    assert.doesNotMatch(csv, /source2/);
    await assert.rejects(snapshot(folder, [rows[0], rows[0]]), /Duplicate/);
  } finally { await rm(folder, { recursive: true }); }
});

test("Planning Center includes email and never follows cross-origin links", async () => {
  const env = { PCO_ID: "test", PCO_SECRET: "test" };
  const page = { data: [{ id: "1", attributes: { first_name: "Ada" }, relationships: { emails: { data: [{ type: "Email", id: "2" }] } } }], included: [{ type: "Email", id: "2", attributes: { address: "a@example.org" } }] };
  const request = async () => Response.json(page);
  const [person] = await collect("planning", env, request);
  assert.equal(person.email, "a@example.org");
  page.links = { next: "https://example.org/" };
  await assert.rejects(collect("planning", env, request), /pagination/);
});

test("Rock and Breeze return people with stable source IDs", async () => {
  let n = 0;
  const people = await collect("rock", { ROCK_ORIGIN: "https://rock.example.org", ROCK_TOKEN: "test" }, async () => Response.json(n++ ? [] : [{ Id: 7, FirstName: "Ada" }]));
  assert.equal(convert(people, "rock")[0][0], "rock-7");
  const breeze = await collect("breeze", { BREEZE_CHURCH: "demo", BREEZE_KEY: "test" }, async () => Response.json([{ id: 7, first_name: "Bob" }]));
  assert.equal(convert(breeze, "breeze")[0][0], "breeze-7");
});
