// Writes public/sample-church.sqlite, the sample offered on the Source step, with the app's own backup writer.
// The records come from tests/fixtures/sampleimport-v2.zip, the last sample in the older ZIP format.
// Run: yarn sample
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { deflateSync, crc32 } from "node:zlib";

const out = "tests/.tmp/sample/tool.mjs";
mkdirSync("tests/.tmp/sample", { recursive: true });
await build({
  stdin: {
    contents: `
      export { default as readB1Zip } from "./src/helpers/ImportHelpers/ImportB1ZipHelper";
      export { default as readB1Sqlite } from "./src/helpers/ImportHelpers/ImportB1SqliteHelper";
      export { buildB1Sqlite } from "./src/helpers/ExportHelpers/ExportB1SqliteHelper";
      export { preflight } from "./src/helpers/Plan";
      export { countRows } from "./src/helpers/MigrationReview";
      export { runBackupsInProcess } from "./src/helpers/__tests__/runBackupsInProcess";`,
    resolveDir: process.cwd(),
    loader: "ts"
  },
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  alias: { "@churchapps/apphelper": "./node_modules/@churchapps/apphelper/dist/index.js", "react-activity": "./node_modules/react-activity" },
  loader: { ".css": "empty" },
  outfile: out
});
const tool = await import(pathToFileURL(out).href);
tool.runBackupsInProcess();

// A tiny PNG writer, so the pictures are drawn here and nobody's real photo is in the sample.
const png = (width, height, colorAt) => {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(colorAt(x / width, y / height), y * (width * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    const sum = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const bytes = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
  return "data:image/png;base64," + bytes.toString("base64");
};
const BACKGROUNDS = [[204, 224, 245], [246, 224, 200], [210, 235, 214], [236, 214, 236], [250, 236, 190]];
const SHIRTS = [[23, 101, 193], [172, 40, 52], [35, 106, 67], [96, 64, 140], [70, 90, 113]];
const SKIN = [[241, 201, 165], [198, 134, 66], [141, 85, 36], [255, 219, 172], [224, 172, 105]];
const HAIR = [[60, 40, 28], [30, 26, 24], [150, 100, 50], [190, 190, 190], [110, 50, 30]];
const portrait = i => png(240, 240, (x, y) => {
  if ((x - 0.5) ** 2 + ((y - 0.44) * 0.9) ** 2 < 0.028) return SKIN[i % 5];
  if ((x - 0.5) ** 2 + ((y - 0.38) * 0.95) ** 2 < 0.036 && y < (i % 2 ? 0.42 : 0.6)) return HAIR[(i * 3) % 5];
  if (((x - 0.5) / 0.34) ** 2 + ((y - 1.02) / 0.36) ** 2 < 1) return SHIRTS[(i * 2) % 5];
  return BACKGROUNDS[(i * 4) % 5];
});
const banner = i => png(480, 270, (x, y) => (y > 0.62 + 0.12 * Math.sin(x * 6 + i) ? SHIRTS[i % 5] : (x - 0.78) ** 2 * 3.2 + (y - 0.3) ** 2 < 0.02 ? [255, 244, 200] : BACKGROUNDS[i % 5]));

const data = await tool.readB1Zip(readFileSync("tests/fixtures/sampleimport-v2.zip"));
const person = name => data.people.find(p => p.name.display === name).importKey;
data.people.slice(0, 24).forEach((p, i) => { p.photo = portrait(i); });
const groups = data.groups.filter(g => ["Sunday Morning Service", "Praise Team", "Youth Group"].includes(g.name));
groups.forEach((g, i) => { g.photoUrl = banner(i); });
data.forms[0].photoUrl = banner(3);
data.householdPickupPeople[0].photoUrl = portrait(33);
data.notes = [
  { importKey: "1", personKey: person("John Smith"), threadId: "1", confidential: false, author: "Demo User", timeSent: "2026-03-04T15:00:00Z", content: "Offered to help with the spring workday." },
  { importKey: "2", personKey: person("John Smith"), threadId: "1", confidential: false, author: "Demo User", timeSent: "2026-04-08T15:00:00Z", content: "Thanked John for leading the workday." },
  { importKey: "3", personKey: person("Jennifer Williams"), threadId: "2", confidential: true, author: "Demo User", timeSent: "2026-05-11T15:00:00Z", content: "Asked for prayer about a job change." }
];
const fund = data.funds.find(f => f.name === "Building Fund").importKey;
data.campaigns = [{ importKey: "1", fundKey: fund, name: "New Playground", description: "A safe place for the kids to play", goalAmount: 25000, startDate: "2026-01-01", endDate: "2026-12-31", showPublic: true, allowSelfPledge: true }];
data.pledges = [{ importKey: "1", campaignKey: "1", personKey: person("John Smith"), amount: 1200 }, { importKey: "2", campaignKey: "1", personKey: person("Robert Johnson"), amount: 600 }];

const file = await tool.buildB1Sqlite(data, () => {}, "Sample Community Church");
const saved = await tool.readB1Sqlite(file);
const problems = [...tool.preflight(saved), ...saved.notices, ...data.notices || []];
if (problems.length || groups.length !== 3) throw new Error("The sample is not clean: " + [groups.length + " groups with pictures", ...problems].join("; "));
writeFileSync("public/sample-church.sqlite", Buffer.from(await file.arrayBuffer()));
console.log(tool.countRows(saved), (file.size / 1024).toFixed(0) + " KB");
