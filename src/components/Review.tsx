import { useMemo, useState } from "react";
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { ArchiveOutlined, FactCheckOutlined } from "@mui/icons-material";
import { candidates, display, preflight, subset } from "../helpers/Plan";
import { giving } from "../helpers/Giving";
import { NAMETAG_NOTES_LENGTH, type ImportDataInterface as Data } from "../helpers/ImportHelper";
import { UploadHelper } from "../helpers/UploadHelper";
import { buildB1Sqlite } from "../helpers/ExportHelpers/ExportB1SqliteHelper";
import readB1Sqlite, { releasePhotos } from "../helpers/ImportHelpers/ImportB1SqliteHelper";
import { Omissions, RecurringGiftNotice } from "./BackupNotices";
import { countRows, reconcile } from "../helpers/MigrationReview";
import { DataSourceType } from "../types";

export function Review({ data, change, source }: { data: Data, change: (d: Data) => void, source: string }) {
  const [original] = useState(data);
  const [search, setSearch] = useState("");
  const [campus, setCampus] = useState("");
  const [busy, setBusy] = useState(false);
  const [trial, setTrial] = useState<{ file: File, issues: string[] }>();
  const [failure, setFailure] = useState("");
  const issues = useMemo(() => preflight(data), [data]);
  const ledger = useMemo(() => giving(data), [data]);
  const duplicates = useMemo(() => candidates(data.people, data.people), [data.people]);
  const duplicateKeys = useMemo(() => new Set(duplicates.map(row => row.person.importKey)), [duplicates]);
  const longNotes = useMemo(() => data.people.filter(p => String(p.nametagNotes || "").length > NAMETAG_NOTES_LENGTH), [data.people]);
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [page, setPage] = useState(0);
  const rows = data.people.filter(p => (!onlyMatches || duplicateKeys.has(p.importKey)) && [display(p), p.contactInfo?.email, p.importKey].join(" ").toLowerCase().includes(search.toLowerCase()));
  const ids = new Set(data.people.map(p => p.importKey));
  const missing = [...new Set(data.donations.filter(d => d.personKey && !ids.has(d.personKey)).map(d => d.personKey))];
  function apply(next: Data) {
    setFailure("");
    setTrial(undefined);
    change(next);
  }
  async function test() {
    setBusy(true);
    setFailure("");
    setTrial(undefined);
    try {
      const file = new File([await buildB1Sqlite(data, () => {})], "B1-rehearsal.sqlite");
      const restored = await readB1Sqlite(file);
      releasePhotos(restored);
      const differences = reconcile({ before: {}, selected: countRows(data), started: "" }, countRows(restored)).filter(r => r.difference).map(r => r.category + " changed by " + r.difference);
      const totals = giving(restored).totals;
      for (const key of new Set([...Object.keys(ledger.totals), ...Object.keys(totals)])) {
        if (ledger.totals[key] !== totals[key]) differences.push("Giving changed or IDs were reassigned for " + key);
      }
      setTrial({ file, issues: [...differences, ...preflight(restored)] });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Could not reopen the backup");
    } finally { setBusy(false); }
  }

  const stats = { People: data.people.length, Households: data.households.length, Groups: data.groups.length, Gifts: data.donations.length, Attendance: data.visitSessions.length, Forms: data.forms.length };
  return <Box sx={{ mb: 3 }}>
    <Stack direction="row" flexWrap="wrap" useFlexGap sx={{ columnGap: 4, rowGap: 1, mb: 2 }}>
      {Object.entries(stats).map(([label, n]) => <Box key={label}>
        <Typography sx={{ fontSize: 18, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>{n.toLocaleString()}</Typography>
        <Typography variant="caption" color="text.secondary">{label}</Typography>
      </Box>)}
    </Stack>
    <Alert severity={issues.length || duplicates.length || data.notices?.length ? "warning" : "success"}>
      {issues.length ? issues.length + " checks need attention" : "No blocking issues detected in the parsed records."}
      {!!duplicates.length && " " + duplicates.length + " people have possible matches in this source."}
      {[...issues, ...(data.notices || [])].slice(0, 12).map((issue, i) => <div key={i}>{issue}</div>)}
    </Alert>
    <Omissions items={data.omissions} fromB1={source === DataSourceType.B1_DB} />
    {source !== DataSourceType.B1_DB && <RecurringGiftNotice count={data.recurringGifts?.length} />}
    {!!longNotes.length && <Alert severity="warning" sx={{ mt: 1 }} data-testid="long-notes">
      {longNotes.length} name tag {longNotes.length === 1 ? "note is" : "notes are"} longer than {NAMETAG_NOTES_LENGTH} characters. B1 will cut off the end, which may hide an allergy on the label. Shorten them in the source file, or edit these people in B1 after the import.
      <details><summary>Show what will be saved</summary>
        {longNotes.map(p => <div key={p.importKey}>{display(p)}: “{String(p.nametagNotes).slice(0, NAMETAG_NOTES_LENGTH)}” from “{p.nametagNotes}”</div>)}
      </details>
    </Alert>}
    {!!data.ignoredColumns?.length && <Alert severity="info" sx={{ mt: 1 }} data-testid="ignored-columns">
      These columns contain data that B1 will not save: {data.ignoredColumns.join(", ")}. Keep the original file.
    </Alert>}
    {!!data.donations.length && <details><summary>Giving summary · {Object.entries(ledger.totals).filter(([k]) => k.endsWith(" · Total")).map(([k, n]) => k.split(" · ")[0] + " " + (n / 100).toFixed(2)).join(", ")}</summary>
      {Object.entries(ledger.totals).map(([k, n]) => <div key={k}>{k} · {(n / 100).toFixed(2)}</div>)}
    </details>}
    <Box component="fieldset" disabled={busy} sx={{ p: 0, m: 0, border: 0, minWidth: 0 }}>
      <details>
        <summary>Review and repair records</summary>
        <Typography variant="body2">Edits affect this transfer only. Excluding a person also excludes their gifts, attendance, group memberships and form submissions.</Typography>
        <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
          <TextField label="Find a person" size="small" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
          <Button variant={onlyMatches ? "contained" : "outlined"} onClick={() => { setOnlyMatches(!onlyMatches); setPage(0); }}>Possible duplicates ({duplicates.length})</Button>
          <Button
            onClick={() => apply({ ...data, people: data.people.map(p => ({ ...p, contactInfo: { ...p.contactInfo, email: p.contactInfo?.email?.trim().toLowerCase(), mobilePhone: p.contactInfo?.mobilePhone?.trim() } })) })}>
            Clean email and phone spacing</Button>
          <Button onClick={() => { setCampus(""); apply(original); setPage(0); }}>Reset review edits</Button>
        </Stack>
        {!!data.campuses.length && <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
          <TextField select size="small" label="Campus" sx={{ minWidth: 180 }} value={campus} onChange={e => setCampus(e.target.value)}>
            {data.campuses.map(c => <MenuItem key={c.importKey} value={c.importKey}>{c.name}</MenuItem>)}
          </TextField>
          <Button disabled={!campus} onClick={() => { apply(subset(data, new Set(data.people.filter(p => p.campusKey === campus).map(p => p.importKey)), campus)); setPage(0); }}>Keep only this campus’s people and related records</Button>
          <Typography variant="caption">Excludes anonymous gifts. Shared definitions and settings remain. Review before sharing.</Typography>
        </Stack>}
        {rows.slice(page * 8, page * 8 + 8).map(p => {
          const edit = (patch: Partial<typeof p>) => apply({ ...data, people: data.people.map(row => row === p ? { ...row, ...patch } : row) });
          return <Stack key={p.importKey} direction="row" useFlexGap gap={1} alignItems="center" flexWrap="wrap" sx={{ borderBottom: 1, borderColor: "divider", py: 1 }}>
            <Typography variant="caption">#{p.importKey}</Typography>
            {(["first", "last"] as const).map(key => <TextField key={key} label={key === "first" ? "First name" : "Last name"} value={p.name?.[key] || ""} size="small" sx={{ width: 140 }} onChange={e => {
              const name = { ...p.name, [key]: e.target.value };
              edit({ name: { ...name, display: [name.first, name.last].join(" ").trim() } });
            }} />)}
            <TextField label="Email" size="small" value={p.contactInfo?.email || ""} onChange={e => edit({ contactInfo: { ...p.contactInfo, email: e.target.value } })} />
            <TextField label="Household key" size="small" sx={{ width: 150 }} value={p.householdKey || ""} onChange={e => edit({ householdKey: e.target.value, householdId: undefined })} />
            <Button color="error" onClick={() => { ids.delete(p.importKey); apply(subset(data, ids)); }}>Exclude</Button>
          </Stack>;
        })}
        <Button disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
        {rows.length} people
        <Button disabled={(page + 1) * 8 >= rows.length} onClick={() => setPage(page + 1)}>Next</Button>
        {missing.map(key => <TextField key={key} select fullWidth label={"Assign all gifts for missing donor " + key} value="" onChange={e => {
          const person = data.people.find(p => p.importKey === e.target.value);
          apply({ ...data, donations: data.donations.map(d => d.personKey === key ? { ...d, person, personKey: person.importKey, personId: person.id } : d) });
        }}>{data.people.map(p => <MenuItem key={p.importKey} value={p.importKey}>{display(p)} · {p.importKey}</MenuItem>)}</TextField>)}
      </details>
    </Box>
    <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" sx={{ mt: 1 }}>
      <Button startIcon={<FactCheckOutlined />} variant="outlined" disabled={busy || !!issues.length} onClick={test}>{busy ? "Testing backup…" : "Test B1 backup"}</Button>
      <Typography variant="body2" color="text.secondary">Write and reopen a backup file locally to compare counts and giving.</Typography>
    </Stack>
    {failure && <Alert severity="error">{failure}</Alert>}
    {trial && <Alert severity={trial.issues.length ? "warning" : "success"} sx={{ mt: 1 }}>
      {trial.issues.length ? trial.issues.length + " differences. " + trial.issues.slice(0, 10).join(". ") : "Counts and giving agree after reopening. Check individual fields in a test church."}
      <Button startIcon={<ArchiveOutlined />} onClick={() => UploadHelper.saveBlob(trial.file, trial.file.name)}>Download test backup</Button>
    </Alert>}
    {source !== DataSourceType.B1_DB && <Typography variant="caption" color="text.secondary">For a database rehearsal, load this file in the separate local SQLite test church before applying it to B1.</Typography>}
  </Box>;
}
