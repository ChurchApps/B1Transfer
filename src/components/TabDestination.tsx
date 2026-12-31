import { recordTransfer } from "../helpers/History";
import { MatchReview } from "./MatchReview";
import { Decisions, formatNotes, planFor, preflight, supported } from "../helpers/Plan";
import { giving } from "../helpers/Giving";
import { countRows, Snapshot } from "../helpers/MigrationReview";
import React, { useState } from "react";
import { Box, Typography, Button, Alert, FormGroup, FormControlLabel, Checkbox, MenuItem, TextField } from "@mui/material";
import { FormatSelector, FormatOption } from "./FormatSelector";
import { ImportDataInterface } from "../helpers/ImportHelper";
import { DataSourceType } from "../types";
import UserContext from "../UserContext";
import getB1Data from "../helpers/ImportHelpers/ImportB1DbHelper";
import generateBreezeZip from "../helpers/ExportHelpers/ExportBreezeZipHelper";
import generateB1Sqlite from "../helpers/ExportHelpers/ExportB1SqliteHelper";
import { Omissions, RecurringGiftNotice } from "./BackupNotices";
import exportToB1Db, { ImportInterrupted, UndoEntry } from "../helpers/ExportHelpers/ExportB1DbHelper";
import generatePlanningCenterZip from "../helpers/ExportHelpers/ExportPlanningCenterZipHelper";
import generateTithelyZip from "../helpers/ExportHelpers/ExportTithelyHelper";
import generateCCBZip from "../helpers/ExportHelpers/ExportCCBHelper";
import { FinalCountPreview } from "./FinalCountPreview";
import { ExportCategoriesInterface } from "../Home";
import { hasSkips } from "../helpers/ExportHelpers/RunStep";
import { B1Connect } from "./B1Connect";
import { ConnectedChurch, connectedChurch, isSameChurch } from "../helpers/Session";
import { asRestored } from "../helpers/ImportHelpers/ImportB1SqliteHelper";
import { Locale } from "../helpers/Locale";

const destinationFormats = (): FormatOption[] => [
  { value: DataSourceType.B1_DB, label: Locale.label("formats.b1Database", "B1 Database"), description: Locale.label("destination.b1Db", "Write into hosted B1 or your own server") },
  { value: DataSourceType.B1_SQLITE, label: Locale.label("formats.b1Backup", "B1 Backup"), description: Locale.label("destination.b1Sqlite", "One .sqlite file with photos") },
  { value: DataSourceType.BREEZE_ZIP, label: Locale.label("formats.breezeExport", "Breeze Export Zip"), description: Locale.label("destination.breezeZip", "People, photos, tags and giving") },
  { value: DataSourceType.PLANNING_CENTER_ZIP, label: "Planning Center Zip", description: Locale.label("destination.peopleZip", "People and households only") },
  { value: DataSourceType.TITHELY_CSV, label: Locale.label("formats.tithelyExport", "Tithe.ly Export"), description: Locale.label("destination.tithelyCsv", "People, giving and group members") },
  { value: DataSourceType.CCB_CSV, label: Locale.label("formats.ccbExport", "CCB / Pushpay Export"), description: Locale.label("destination.ccbCsv", "People and giving") }
];

interface Props {
  checkpoint: () => Promise<void>;
  setSnapshot: (snapshot: Snapshot) => void;
  dataImportSource?: string;
  // The church the data was read from, when it came straight from B1.
  sourceChurch?: ConnectedChurch;
  importData: ImportDataInterface;
  setActiveTab: (tabName: string) => void;
  dataExportSource: string | null;
  setDataExportSource: (src: string | null) => void
  setStatus: (status: Record<string, string>) => void
  setIsExporting: (exporting: boolean) => void;
  exportError: string | null;
  setExportError: (error: string | null) => void;
  showFinalCount: boolean;
  setShowFinalCount: (showing: boolean) => void;
  exportCategories: ExportCategoriesInterface;
  setExportCategories: (cats: ExportCategoriesInterface) => void;
  setUndoLog: (log: UndoEntry[]) => void;
  setBatchId: (id?: string) => void;
}

export const TabDestination = (props: Props) => {
  const context = React.useContext(UserContext);
  const [b1Data, setB1Data] = useState<ImportDataInterface>();
  const [choices, setChoices] = useState<Decisions>(new Map());
  const [homes, setHomes] = useState<Map<string, string>>(new Map());
  const [approved, approve] = useState(false);
  const progress: Record<string, string> = {};

  const setProgress = (name: string, status: string) => {
    progress[name] = status;
    props.setStatus({ ...progress });
  };

  const previewRequest = React.useRef(0);

  const getB1DBData = async (request: number) => {
    setB1Data(undefined);
    try {
      const data = await getB1Data();
      if (request === previewRequest.current) setB1Data(data);
    } catch {
      if (request === previewRequest.current) props.setExportError(Locale.label("destination.countsFailed", "Unable to load current B1 counts. Select B1 Database again to retry."));
    }
  };

  const resetReview = () => {
    setChoices(new Map());
    setHomes(new Map());
    approve(false);
    props.setExportError(null);
  };

  const church = connectedChurch(context);
  const db = props.dataExportSource === DataSourceType.B1_DB;
  const target = db && church && !isSameChurch(church, props.sourceChurch) ? church : undefined;
  // Read the destination church as soon as one is connected, and again when it changes.
  React.useEffect(() => {
    previewRequest.current++;
    setB1Data(undefined);
    resetReview();
    props.setShowFinalCount(!!target);
    if (target) void getB1DBData(previewRequest.current);
  }, [target?.api, target?.id, db]);

  const handleSelect = (e: string) => {
    resetReview();
    // Choosing B1 again retries a read that failed.
    if (target && e === props.dataExportSource) void getB1DBData(++previewRequest.current);
    props.setDataExportSource(e);
  };

  const source = React.useMemo(() => (db && props.dataImportSource === DataSourceType.B1_DB ? asRestored(props.importData) : props.importData), [db, props.importData, props.dataImportSource]);

  const getFilteredData = (): ImportDataInterface => {
    const cats = { ...props.exportCategories };
    for (const key of Object.keys(cats) as (keyof ExportCategoriesInterface)[]) cats[key] &&= supported(props.dataExportSource, key);
    const data = source;
    const file = props.dataExportSource === DataSourceType.B1_SQLITE;
    return {
      storage: data.storage,
      notes: cats.people ? data.notes || [] : [],
      campaigns: cats.donations ? data.campaigns || [] : [],
      pledges: cats.donations ? data.pledges || [] : [],
      // Reference records. They can go into a backup file but never into B1.
      recurringGifts: cats.donations && file ? data.recurringGifts || [] : [],
      recurringGiftFunds: cats.donations && file ? data.recurringGiftFunds || [] : [],
      people: cats.people ? data.people : [],
      households: cats.people ? data.households : [],
      personFields: cats.people ? data.personFields || [] : [],
      personFieldValues: cats.people ? data.personFieldValues || [] : [],
      householdPickupPeople: cats.people ? data.householdPickupPeople || [] : [],
      lists: cats.people ? data.lists || [] : [],
      campuses: cats.people || cats.groups || cats.attendance ? data.campuses : [],
      services: cats.groups || cats.attendance ? data.services : [],
      serviceTimes: cats.groups || cats.attendance ? data.serviceTimes : [],
      groupServiceTimes: cats.groups ? data.groupServiceTimes : [],
      groups: cats.groups ? data.groups : [],
      groupMembers: cats.groups ? data.groupMembers : [],
      visits: cats.attendance ? data.visits : [],
      sessions: cats.attendance ? data.sessions : [],
      visitSessions: cats.attendance ? data.visitSessions : [],
      batches: cats.donations ? data.batches : [],
      donations: cats.donations ? data.donations : [],
      funds: cats.donations ? data.funds : [],
      fundDonations: cats.donations ? data.fundDonations : [],
      forms: cats.forms ? data.forms : [],
      questions: cats.forms ? data.questions : [],
      formSubmissions: cats.forms ? data.formSubmissions : [],
      answers: cats.forms ? data.answers : []
    };
  };

  const isFileDestination = (type: string) => type !== DataSourceType.B1_DB;

  const filtered = getFilteredData();
  const plan = React.useMemo(() => planFor(filtered, choices, homes, b1Data?.householdPickupPeople), [source, props.exportCategories, props.dataExportSource, choices, homes, b1Data]);
  const issues = React.useMemo(() => db ? [...plan.errors, ...preflight(plan.selected)] : giving(plan.selected).issues, [db, plan]);
  const giftIssues = React.useMemo(() => props.dataImportSource === DataSourceType.B1_DB && !!giving(plan.selected).issues.length, [props.dataImportSource, plan]);
  const empty = !Object.values(plan.prepared).some(rows => Array.isArray(rows) && rows.length) && !plan.updates.length;
  const handleExport = async (e: string) => {
    if (empty || issues.length || (plan.updates.length && !approved)) return;
    props.setExportError(null);
    if (!isFileDestination(e) && !target) {
      props.setExportError(Locale.label("destination.sameSource", "Export source must be different than import source to avoid duplication of data."));
      return;
    } else {
      props.setIsExporting(true);
      props.setActiveTab("step4");
      try {
        const exportData = structuredClone(plan.prepared);
        switch (e) {
          case DataSourceType.B1_DB: {
            // A file may contain source IDs. Only a reviewed link can refer to an existing B1 person.
            for (const rows of Object.values(exportData)) {
              if (Array.isArray(rows)) for (const row of rows) if (typeof row === "object" && "id" in row) delete row.id;
            }
            props.setSnapshot({ beforeGiving: giving(b1Data, true), planned: exportData, updates: plan.updates, merged: plan.updates.length, before: countRows(b1Data), selected: countRows(exportData), started: new Date().toISOString() });
            const result = await exportToB1Db(exportData, setProgress, props.dataImportSource, props.checkpoint, plan.linked, plan.updates, plan.joined);
            props.setUndoLog(result.undoLog);
            props.setBatchId(result.batchId);
            break;
          }
          case DataSourceType.B1_SQLITE: {
            const left = categoryLabels.filter(({ key }) => !props.exportCategories[key]).map(({ fileName }) => fileName + " (not selected)");
            await generateB1Sqlite({ ...exportData, omissions: [...(props.importData.omissions || []), ...left] }, setProgress, props.sourceChurch?.name);
            break;
          }
          case DataSourceType.BREEZE_ZIP: {
            await generateBreezeZip(exportData, setProgress);
            break;
          }
          case DataSourceType.PLANNING_CENTER_ZIP: {
            await generatePlanningCenterZip(exportData, setProgress);
            break;
          }
          case DataSourceType.TITHELY_CSV: {
            await generateTithelyZip(exportData, setProgress);
            break;
          }
          case DataSourceType.CCB_CSV: {
            await generateCCBZip(exportData, setProgress);
            break;
          }
          default: {
            break;
          }
        }
        recordTransfer(props.dataImportSource, e, Object.values(progress).some(hasSkips) ? "Skipped records" : db ? "Writes finished" : "Download requested");
      } catch (err) {
        recordTransfer(props.dataImportSource, e, "Interrupted");
        if (err instanceof ImportInterrupted) {
          props.setUndoLog(err.undoLog);
          props.setBatchId(err.batchId);
        }
        const message = err instanceof Error ? err.message : Locale.label("errors.unknown", "Unknown error");
        props.setExportError(e === DataSourceType.B1_DB ? Locale.label("errors.importFailed", "Import failed: {message}", { message }) : Locale.label("errors.exportFailed", "Export failed: {message}", { message }));
      } finally {
        props.setIsExporting(false);
      }
    }
  };

  const handleCategoryChange = (key: keyof ExportCategoriesInterface) => {
    approve(false);
    props.setExportCategories({ ...props.exportCategories, [key]: !props.exportCategories[key] });
  };

  // The backup file keeps the English fileName, which omissionText translates for the reader.
  const categoryLabels: { key: keyof ExportCategoriesInterface; fileName: string; label: string; count: string }[] = [
    { key: "people", fileName: "People & Households", label: Locale.label("destination.peopleAndHouseholds", "People & Households"), count: Locale.label("counts.people", "{count} people", { count: props.importData?.people?.length ?? 0 }) },
    { key: "groups", fileName: "Groups & Members", label: Locale.label("destination.groupsAndMembers", "Groups & Members"), count: Locale.label("counts.groups", "{count} groups", { count: props.importData?.groups?.length ?? 0 }) },
    { key: "attendance", fileName: "Attendance", label: Locale.label("names.attendance", "Attendance"), count: Locale.label("counts.sessions", "{count} sessions", { count: props.importData?.sessions?.length ?? 0 }) },
    { key: "donations", fileName: "Donations", label: Locale.label("names.donations", "Donations"), count: Locale.label("counts.donations", "{count} donations", { count: props.importData?.donations?.length ?? 0 }) },
    { key: "forms", fileName: "Forms & Submissions", label: Locale.label("destination.formsAndSubmissions", "Forms & Submissions"), count: Locale.label("counts.forms", "{count} forms", { count: props.importData?.forms?.length ?? 0 }) }
  ];

  return (
    <Box>
      <Typography variant="h2" sx={{ mb: 0.5 }}>
        {Locale.label("destination.title", "Choose a Destination")}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        {Locale.label("destination.subtitle", "Pick which data to include, then where it should go.")}
      </Typography>

      {props.exportError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => props.setExportError(null)}>
          {props.exportError}
        </Alert>
      )}

      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: "text.primary" }}>{Locale.label("destination.include", "1. Data to include")}</Typography>
      <Box sx={{ mb: 3, p: 2, border: "1px solid", borderColor: "divider", borderRadius: "10px", bgcolor: "background.default" }}>
        <FormGroup sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(3, 1fr)" }, gap: 1 }}>
          {categoryLabels.map(({ key, label, count }) => (
            <FormControlLabel
              key={key}
              control={<Checkbox disabled={!supported(props.dataExportSource, key)} checked={supported(props.dataExportSource, key) && props.exportCategories[key]} onChange={() => handleCategoryChange(key)} size="small" />}
              label={<Typography variant="body2">{label} <Typography component="span" variant="body2" color="text.secondary">({count})</Typography></Typography>}
            />
          ))}
        </FormGroup>
      </Box>

      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: "text.primary" }}>{Locale.label("destination.sendTo", "2. Send it to")}</Typography>
      <FormatSelector options={destinationFormats()} value={props.dataExportSource} onSelect={handleSelect} />

      {db && <B1Connect title={Locale.label("destination.whichB1", "Which B1 should receive the data?")} exclude={props.sourceChurch} keepPage />}

      {!!source.notices?.length && <Alert severity="warning">{source === props.importData && props.dataImportSource !== DataSourceType.B1_DB
        ? Locale.label("destination.skippedRows", "{count} source rows were skipped. Review the exclusions in Preview.", { count: source.notices.length })
        : source.notices.map(notice => <div key={notice}>{notice}</div>)}</Alert>}
      {props.dataExportSource && <>
        <Alert severity={db || props.dataExportSource === DataSourceType.B1_SQLITE ? "info" : "warning"} sx={{ my: 2 }}>
          {formatNotes(props.dataExportSource)} {!db && props.dataExportSource !== DataSourceType.B1_SQLITE && Locale.label("destination.otherOmitted", "Other categories and B1-specific fields are omitted. Keep the original archive.")}
        </Alert>
        {props.dataExportSource === DataSourceType.B1_SQLITE && <Omissions items={props.importData.omissions} fromB1={props.dataImportSource === DataSourceType.B1_DB} />}
        {target && <RecurringGiftNotice count={props.importData.recurringGifts?.length} />}
        {empty && <Alert severity="warning">{Locale.label("destination.empty", "No supported records selected.")}</Alert>}
        {!!issues.length && <Alert severity="error">{Locale.label("destination.resolve", "Resolve these issues before transferring. Check omitted categories or return to Preview.")}
          <ul>{issues.slice(0, 20).map((message, i) => <li key={i}>{message}</li>)}</ul>
          {issues.length > 20 && Locale.label("destination.moreIssues", "{count} more issues", { count: issues.length - 20 })}
          {giftIssues && <div>{Locale.label("destination.correctGifts", "Correct these gifts in B1 Admin, then start again from Source.")}</div>}
        </Alert>}
      </>}

      {props.dataExportSource && isFileDestination(props.dataExportSource) && (
        <Box sx={{ mt: 3, display: "flex", justifyContent: "flex-end" }}>
          <Button
            variant="contained"
            size="large"
            disabled={empty || !!issues.length}
            onClick={() => handleExport(props.dataExportSource)}
          >
            {Locale.label("destination.startExport", "Start Export")}
          </Button>
        </Box>
      )}

      {target && !b1Data && !props.exportError && <Typography role="status">{Locale.label("destination.checking", "Checking current B1 records…")}</Typography>}
      {target && props.importData && b1Data && (
        <Box sx={{ mt: 3 }}>
          <Typography variant="h3" data-church-id={target.id} data-people={plan.prepared.people.length}>{Locale.label("destination.review", "Review changes to {church}", { church: target.name })}</Typography>
          <MatchReview incoming={filtered.people} existing={b1Data.people} choices={choices} change={next => { setChoices(next); approve(false); }} />
          {plan.splits.map(family => (
            <Box key={family.key} sx={{ my: 2, maxWidth: 560 }}>
              <Typography sx={{ mb: 1 }}>{Locale.label("destination.splitFamily", "People you linked from the {name} family are in different B1 households. Choose the household for their new relatives and pickup contacts.", { name: family.name })}</Typography>
              <TextField select fullWidth size="small" label={Locale.label("destination.familyHousehold", "B1 household for the {name} family", { name: family.name })} value={plan.joined.get(family.key) || ""} onChange={e => setHomes(new Map(homes).set(family.key, e.target.value))}>
                {family.options.map(o => <MenuItem key={o.householdId} value={o.householdId}>{[b1Data.households.find(h => h.importKey === o.householdId)?.name, o.people.join(", ")].filter(Boolean).join(" · ")}</MenuItem>)}
              </TextField>
            </Box>
          ))}
          <Typography>{Locale.label("destination.summary", "{linked} linked · {updates} profile updates · {skipped} skipped · {gifts} excluded gifts", { linked: plan.linked.size, updates: plan.updates.length, skipped: plan.skipped.size, gifts: filtered.donations.length - plan.prepared.donations.length })}</Typography>
          {!!plan.updates.length && <FormControlLabel control={<Checkbox checked={approved} onChange={e => approve(e.target.checked)} />} label={Locale.label("destination.approve", "Apply the reviewed profile updates. Back up B1 first.")} />}
          <FinalCountPreview importData={plan.prepared} b1Data={b1Data} />
          <Box sx={{ mt: 3, display: "flex", justifyContent: "flex-end" }}>
            <Button
              variant="contained"
              size="large"
              disabled={empty || !!issues.length || (!!plan.updates.length && !approved)}
              onClick={() => handleExport(DataSourceType.B1_DB)}
            >
              {Locale.label("destination.startTransfer", "Start Transfer")}
            </Button>
          </Box>
        </Box>
      )}
    </Box>
  );
};
