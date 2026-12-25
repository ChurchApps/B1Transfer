import { test } from "node:test";
import assert from "node:assert/strict";
import exportToB1Db, { ImportInterrupted } from "../ExportHelpers/ExportB1DbHelper";
import { ApiHelper } from "..";
import { Decisions, planFor } from "../Plan";
import type { ImportDataInterface as Data, ImportPersonInterface as Person } from "../ImportHelper";

type Row = Record<string, unknown>;

const empty = () => ({
  people: [],
  households: [],
  campuses: [],
  services: [],
  serviceTimes: [],
  groupServiceTimes: [],
  groups: [],
  groupMembers: [],
  visits: [],
  sessions: [],
  visitSessions: [],
  batches: [],
  donations: [],
  funds: [],
  fundDonations: [],
  forms: [],
  questions: [],
  formSubmissions: [],
  answers: []
}) as unknown as Data;
const person = (importKey: string, first: string, householdKey = "7") => ({ importKey, householdKey, name: { first, last: "Example", display: first + " Example" }, contactInfo: {} }) as Person;
const saved = (id: string, first: string, householdId: string) => ({ ...person(householdId, first, householdId), id, householdId });
const family = (): Data => ({
  ...empty(),
  people: [person("mom", "Pat"), person("dad", "Lee"), person("kid", "Kim")],
  households: [{ importKey: "7", name: "Example" }] as Data["households"],
  householdPickupPeople: [{ householdKey: "7", name: "Rick Sanders", status: "notAuthorized" }, { householdKey: "7", personKey: "mom", name: "Pat Example", status: "trusted" }]
});
const link = (...pairs: [string, Person][]): Decisions => new Map(pairs.map(([key, existing]) => [key, { action: "link", existing }]));

// Runs an import against a stub that gives every saved row an id.
const run = async (data: Data, plan?: ReturnType<typeof planFor>, answer?: (path: string, rows: Row[]) => void) => {
  const post = ApiHelper.post;
  const posted: { path: string, rows: Row[] }[] = [];
  let id = 0;
  ApiHelper.post = (async (path: string, rows: Row[]) => {
    if (!Array.isArray(rows)) return { id: "batch1" };
    answer?.(path, rows);
    posted.push({ path, rows: structuredClone(rows) });
    return rows.map(() => ({ id: "new" + ++id }));
  }) as typeof ApiHelper.post;
  try {
    const result = await exportToB1Db(data, () => {}, "test", undefined, plan?.linked, [], plan?.joined);
    return { result, rows: (path: string) => posted.filter(p => p.path === path).flatMap(p => p.rows), batches: posted };
  } finally {
    ApiHelper.post = post;
  }
};

test("a new child joins the B1 household of the parent who was linked, with the pickup contacts", async () => {
  const plan = planFor(family(), link(["mom", saved("p1", "Pat", "home")]));
  assert.deepEqual(plan.errors, []);
  const { rows } = await run(plan.prepared, plan);
  assert.equal(rows("/households").length, 0);
  assert.deepEqual(rows("/people").map(p => p.householdId), ["home", "home"]);
  assert.deepEqual(rows("/householdpickup").map(p => [p.householdId, p.name, p.status, p.personId]), [["home", "Rick Sanders", "notAuthorized", undefined], ["home", "Pat Example", "trusted", "p1"]]);
});

test("pickup restrictions survive when the whole family is linked", async () => {
  const plan = planFor(family(), link(["mom", saved("p1", "Pat", "home")], ["dad", saved("p2", "Lee", "home")], ["kid", saved("p3", "Kim", "home")]));
  const { rows } = await run(plan.prepared, plan);
  assert.equal(rows("/people").length, 0);
  assert.deepEqual(rows("/householdpickup").map(p => p.householdId), ["home", "home"]);
});

test("linked relatives in different B1 households need a choice first", () => {
  const decisions = link(["mom", saved("p1", "Pat", "home")], ["dad", saved("p2", "Lee", "other")]);
  const open = planFor(family(), decisions);
  assert.match(open.errors.join(), /Choose a B1 household for the Example family/);
  assert.deepEqual(open.splits[0].options, [{ householdId: "home", people: ["Pat Example"] }, { householdId: "other", people: ["Lee Example"] }]);
  const chosen = planFor(family(), decisions, new Map([["7", "other"]]));
  assert.deepEqual(chosen.errors, []);
  assert.equal(chosen.joined.get("7"), "other");
  const nothingToPlace = { ...family(), householdPickupPeople: [] as Data["householdPickupPeople"] };
  nothingToPlace.people = nothingToPlace.people.slice(0, 2);
  assert.deepEqual(planFor(nothingToPlace, decisions).errors, []);
});

test("pickup contacts already in B1 are not repeated, and a barred person never becomes trusted", () => {
  const data = family();
  data.householdPickupPeople = [{ householdKey: "7", name: "Edna", status: "trusted" }, { householdKey: "7", name: "rick sanders", status: "trusted" }, { householdKey: "7", name: "Sam", status: "notAuthorized" }];
  const existing = [{ householdKey: "home", name: "Edna", status: "trusted" }, { householdKey: "home", name: "Rick Sanders", status: "notAuthorized" }, { householdKey: "home", name: "Sam", status: "trusted" }];
  const plan = planFor(data, link(["mom", saved("p1", "Pat", "home")]), undefined, existing);
  assert.deepEqual(plan.prepared.householdPickupPeople.map(p => p.name), ["Sam"]);
});

test("a family nobody linked is still created as its own household", async () => {
  const plan = planFor(family(), new Map());
  const { rows } = await run(plan.prepared, plan);
  assert.equal(rows("/households").length, 1);
  assert.equal(new Set(rows("/people").map(p => p.householdId)).size, 1);
});

test("people with photos are sent in requests small enough for the hosted Api", async () => {
  const data = { ...empty(), people: Array.from({ length: 100 }, (_, i) => ({ ...person("p" + i, "Person" + i), householdKey: undefined as string | undefined, photo: "data:image/png;base64,iVBORw0KGgoA" + "A".repeat(200000) })) };
  const { batches, result } = await run(data);
  const people = batches.filter(b => b.path === "/people");
  assert.ok(people.length > 1);
  for (const { rows } of people) assert.ok(JSON.stringify(rows).length <= 3.1 * 1024 * 1024);
  assert.deepEqual(people.flatMap(b => b.rows.map(r => r.importKey)), data.people.map(p => p.importKey));
  assert.equal(new Set(result.undoLog.map(u => u.id)).size, 100);
});

test("small rows still travel 1000 at a time", async () => {
  const { batches } = await run({ ...empty(), people: Array.from({ length: 2500 }, (_, i) => ({ ...person("p" + i, "P"), householdKey: undefined as string | undefined })) });
  assert.deepEqual(batches.filter(b => b.path === "/people").map(b => b.rows.length), [1000, 1000, 500]);
});

test("a failed import hands back what it saved so Undo is still offered", async () => {
  const data = family();
  const failure = await run(data, planFor(data, new Map()), path => { if (path === "/householdpickup") throw new Error("Lost response"); }).then((): unknown => null, (e: unknown) => e) as ImportInterrupted;
  assert.ok(failure instanceof ImportInterrupted);
  assert.equal(failure.batchId, "batch1");
  assert.deepEqual(failure.undoLog.map((u: { endpoint: string }) => u.endpoint), ["/households", "/people", "/people", "/people"]);
});
