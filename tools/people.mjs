// Read-only scheduled collection and consolidation. Publish a complete snapshot plus a delta for human review.
import { mkdir, readFile, rename, writeFile, readdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import Papa from "papaparse";

const columns = ["Person ID", "First Name", "Last Name", "Nickname", "Birthdate", "Home Email", "Mobile Phone Number", "Household ID", "Household Name"];
const names = {
  first: ["first", "first name", "given name"], last: ["last", "last name", "surname"],
  id: ["person id", "individual id", "member id", "record id", "breeze id", "id"],
  email: ["primary email", "home email", "email address", "email"],
  mobile: ["mobile phone number", "mobile phone", "mobile", "cell phone", "cell"],
  household: ["household id", "family id"], family: ["household name", "family name"],
  birth: ["birth date", "birthdate", "date of birth", "dob"], nick: ["nickname", "nick name"]
};
const normalized = key => key.toLowerCase().replace(/[^a-z0-9]/g, "");
export function convert(rows, namespace) {
  return rows.map((row, i) => {
    const fields = new Map(Object.entries(row).map(([k, v]) => [normalized(k), String(v ?? "").trim()]));
    const get = key => names[key].map(alias => fields.get(normalized(alias))).find(Boolean) || "";
    if (!get("id") || !(get("first") || get("last"))) throw Error("Missing stable person ID or name in record " + (i + 1));
    return [namespace + "-" + get("id"), get("first"), get("last"), get("nick"), get("birth"), get("email"), get("mobile"), get("household") ? namespace + "-" + get("household") : "", get("family")];
  });
}

export async function collect(provider, env, request = fetch) {
  let url, headers;
  if (provider === "planning") {
    if (!env.PCO_ID || !env.PCO_SECRET) throw Error("Set PCO_ID and PCO_SECRET");
    headers = { Authorization: "Basic " + Buffer.from(env.PCO_ID + ":" + env.PCO_SECRET).toString("base64") };
    url = new URL("https://api.planningcenteronline.com/people/v2/people?include=emails,phone_numbers&per_page=100");
  } else if (provider === "rock") {
    if (!env.ROCK_ORIGIN || !env.ROCK_TOKEN) throw Error("Set ROCK_ORIGIN and ROCK_TOKEN");
    url = new URL("/api/People?$orderby=Id&$top=100&$skip=0", env.ROCK_ORIGIN);
    headers = { "Authorization-Token": env.ROCK_TOKEN };
  } else if (provider === "breeze") {
    if (!/^[a-z0-9-]+$/i.test(env.BREEZE_CHURCH || "") || !env.BREEZE_KEY) throw Error("Set BREEZE_CHURCH and BREEZE_KEY");
    url = new URL("https://" + env.BREEZE_CHURCH + ".breezechms.com/api/people");
    headers = { "Api-Key": env.BREEZE_KEY };
  } else throw Error("Choose planning, rock, breeze or csv");
  const origin = url.origin;
  const seen = new Set();
  const rows = [];
  while (url) {
    if (url.protocol !== "https:" || url.origin !== origin || seen.has(url.href)) throw Error("Invalid pagination URL");
    seen.add(url.href);
    const result = await request(url, { headers, redirect: "error", signal: AbortSignal.timeout(60000) });
    if (!result.ok) throw Error(provider + " returned HTTP " + result.status);
    const json = await result.json();
    if (provider === "planning") {
      const contacts = new Map((json.included || []).map(r => [r.type + r.id, r.attributes]));
      for (const p of json.data) {
        const lookup = key => (p.relationships[key]?.data || []).map(item => contacts.get(item.type + item.id)).filter(Boolean);
        const emails = lookup("emails");
        rows.push({ ...p.attributes, id: p.id, email: (emails.find(v => v.primary) || emails[0])?.address, mobile: lookup("phone_numbers").find(v => v.location?.toLowerCase() === "mobile")?.number });
      }
      url = json.links?.next ? new URL(json.links.next, origin) : null;
    } else {
      if (!Array.isArray(json)) throw Error("Expected a people list");
      for (const p of json) rows.push(p);
      if (provider === "rock" && json.length) url.searchParams.set("$skip", String(rows.length));
      else url = null;
    }
  }
  return rows;
}

export async function snapshot(folder, rows) {
  if (!rows.length) throw Error("Empty source. No snapshot saved.");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const latest = (await readdir(folder)).filter(name => /^\d{4}-.*Z$/.test(name)).sort().pop();
  const previous = latest ? JSON.parse(await readFile(join(folder, latest, "index.json"), "utf8")) : {};
  const index = Object.create(null);
  const changed = rows.filter(row => {
    if (index[row[0]]) throw Error("Duplicate source ID. Check the input files.");
    const digest = createHash("sha256").update(JSON.stringify(row)).digest("hex");
    index[row[0]] = digest;
    return previous[row[0]] !== digest;
  });
  const temp = await mkdtemp(join(folder, ".pending-"));
  const save = (name, value) => writeFile(join(temp, name), value, { mode: 0o600 });
  const csv = data => Papa.unparse({ fields: columns, data });
  await save("people.csv", csv(rows));
  if (changed.length) await save("changes.csv", csv(changed));
  await save("index.json", JSON.stringify(index));
  const output = join(folder, new Date().toISOString().replaceAll(":", "-"));
  await rename(temp, output);
  return { output, total: rows.length, changed: changed.length, removedFromSource: Object.keys(previous).filter(id => !index[id]).length };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [provider, directory, ...files] = process.argv.slice(2);
  if (!directory || (provider === "csv" && !files.length)) throw Error("Usage: node tools/people.mjs planning|rock|breeze|csv OUTPUT_DIRECTORY [input.csv ...]");
  const rows = [];
  if (provider === "csv") {
    for (const [i, path] of files.entries()) {
      const result = Papa.parse(await readFile(path, "utf8"), { header: true, skipEmptyLines: "greedy" });
      if (result.errors.length) throw Error("Malformed CSV in file " + (i + 1));
      for (const row of convert(result.data, "source" + (i + 1))) rows.push(row);
    }
  } else {
    for (const row of convert(await collect(provider, process.env), provider)) rows.push(row);
  }
  console.log(await snapshot(directory, rows));
}
