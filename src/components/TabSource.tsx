import { detectSource } from "../helpers/DetectSource";
import React, { useRef, useState, useCallback } from "react";
import { Box, Typography, Link, Alert, Button } from "@mui/material";
import { CloudUpload } from "@mui/icons-material";
import { ImportDataInterface } from "../helpers/ImportHelper";
import { DataSourceType, FieldMapping as FieldMappingType } from "../types";
import UserContext from "../UserContext";
import readB1Sqlite from "../helpers/ImportHelpers/ImportB1SqliteHelper";
import readB1Zip from "../helpers/ImportHelpers/ImportB1ZipHelper";
import getB1Data from "../helpers/ImportHelpers/ImportB1DbHelper";
import readPlatform from "../helpers/ImportHelpers/ImportPlatformHelper";
import readCustomCsv from "../helpers/ImportHelpers/ImportCustomCsvHelper";
import { decode } from "../helpers/Tables";
import { UploadHelper, CsvRow, SheetRow } from "../helpers/UploadHelper";
import { FieldMappingUI } from "./FieldMapping";
import { FormatSelector, FormatOption } from "./FormatSelector";
import Papa from "papaparse";
import { Sentence } from "./Sentence";
import { B1Connect } from "./B1Connect";
import { ConnectedChurch, connectedChurch } from "../helpers/Session";
import { Locale } from "../helpers/Locale";

const guide = (source: string) => ({
  [DataSourceType.B1_SQLITE]: Locale.label("guides.b1Sqlite", "Use the .sqlite file from a B1 Backup export. Review every category before restoring."),
  [DataSourceType.B1_ZIP]: Locale.label("guides.b1Zip", "For ZIP files exported before B1 backups became a single .sqlite file. They have no notes, campaigns, pledges or recurring gifts. Keep CSV filenames and the photos folder intact. Review every category before restoring."),
  [DataSourceType.BREEZE_ZIP]: Locale.label("guides.breezeZip", "In Breeze, export People, Tags, Contributions and Notes to Excel, then choose all of the files at once. Keep Breeze's file names, because tags are recognized by theirs. Each tag becomes a group."),
  [DataSourceType.PLANNING_CENTER_ZIP]: Locale.label("guides.peopleZip", "In People, export a list or everyone to CSV with Person ID and the Household columns, so families stay together. If you also export donations to CSV, include the donor's Person ID and choose both files at once."),
  [DataSourceType.TITHELY_CSV]: Locale.label("guides.tithelyCsv", "Export people and transactions to CSV, then choose both files at once. Show the donor name, email, date, amount and fund columns before you export transactions. Gifts are matched to people by ID, or by name and email."),
  [DataSourceType.CCB_CSV]: Locale.label("guides.ccbCsv", "Export individuals and the Transaction Detail report to CSV, then choose both files at once. Include the individual and family IDs in each."),
  [DataSourceType.ELVANTO]: Locale.label("guides.elvanto", "Run a people report with Member ID, contact details and family columns, and a Batches report with Member ID added as a people column. Export both to CSV or Excel and choose them together."),
  [DataSourceType.FELLOWSHIP_ONE]: Locale.label("guides.fellowshipOne", "Export report P9400 for people and G1050 for giving to Excel or CSV, then choose both files at once. Include the individual and household IDs."),
  [DataSourceType.REALM]: Locale.label("guides.realm", "Export a custom query as Individual List (.csv) with Individual Id and Family Id, and the Detailed Giving report as CSV. Choose both files at once."),
  [DataSourceType.SERVANT_KEEPER]: Locale.label("guides.servantKeeper", "Export people and contributions to Excel with Individual ID and Family ID in each, then choose both files at once. Excel files from Servant Keeper stop at 65,535 rows, so split a longer giving history by year."),
  [DataSourceType.ACS]: Locale.label("guides.acs", "In Searches and Reports, use Advanced Export for people with Individual ID, Family ID, names and contact details, and export the Gift Detail Listing report for giving. Choose both files at once."),
  [DataSourceType.SHELBY_NEXT]: Locale.label("guides.shelbyNext", "In People, open the list, select everyone and choose Export People to CSV with the Full field option. Export giving to CSV with User Id, then choose both files at once."),
  [DataSourceType.SUBSPLASH]: Locale.label("guides.subsplash", "In Giving, open Transactions and export them to CSV. Givers are added from the giving file. To bring everyone else, add a people file with first and last names."),
  [DataSourceType.TOUCHPOINT]: Locale.label("guides.touchPoint", "Search for everyone and use the standard Excel export for people, which has PeopleId and FamilyId. Export donor details or contributions to Excel too, then choose both files at once."),
  [DataSourceType.CUSTOM_CSV]: Locale.label("guides.customCsv", "Use a header row and one person per row. Export Google Sheets as CSV or supply an Excel workbook. Only the first sheet is read. Map columns and check skipped fields before continuing.")
} as Record<string, string>)[source];

const primaryFormats = (): FormatOption[] => [
  { value: DataSourceType.B1_DB, label: Locale.label("formats.b1Database", "B1 Database"), description: Locale.label("source.b1Db", "Read from hosted B1 or your own server") },
  { value: DataSourceType.B1_SQLITE, label: Locale.label("formats.b1Backup", "B1 Backup"), description: Locale.label("source.b1Sqlite", "Restore a .sqlite backup file") },
  { value: DataSourceType.CUSTOM_CSV, label: Locale.label("formats.spreadsheet", "Custom CSV / Excel"), description: Locale.label("source.customCsv", "Map your own spreadsheet columns") }
];

const otherFormats = (): FormatOption[] => [
  { value: DataSourceType.B1_ZIP, label: Locale.label("formats.b1Zip", "B1 Import Zip"), description: Locale.label("source.b1Zip", "Older B1 exports and CSV files in a ZIP") },
  { value: DataSourceType.BREEZE_ZIP, label: "Breeze", description: Locale.label("source.breezeZip", "People, tags, giving and notes") },
  { value: DataSourceType.PLANNING_CENTER_ZIP, label: "Planning Center", description: Locale.label("source.peopleZip", "People, households and giving") },
  { value: DataSourceType.TITHELY_CSV, label: "Tithe.ly", description: Locale.label("source.tithelyCsv", "People, groups and giving") },
  { value: DataSourceType.CCB_CSV, label: "CCB / Pushpay", description: Locale.label("source.ccbCsv", "People and giving") },
  { value: DataSourceType.ELVANTO, label: "Elvanto", description: Locale.label("source.ccbCsv", "People and giving") },
  { value: DataSourceType.FELLOWSHIP_ONE, label: "FellowshipOne", description: Locale.label("source.ccbCsv", "People and giving") },
  { value: DataSourceType.REALM, label: "Realm", description: Locale.label("source.ccbCsv", "People and giving") },
  { value: DataSourceType.SERVANT_KEEPER, label: "Servant Keeper", description: Locale.label("source.ccbCsv", "People and giving") },
  { value: DataSourceType.ACS, label: "ACS", description: Locale.label("source.ccbCsv", "People and giving") },
  { value: DataSourceType.SHELBY_NEXT, label: "ShelbyNext", description: Locale.label("source.ccbCsv", "People and giving") },
  { value: DataSourceType.SUBSPLASH, label: "Subsplash", description: Locale.label("source.ccbCsv", "People and giving") },
  { value: DataSourceType.TOUCHPOINT, label: "TouchPoint", description: Locale.label("source.ccbCsv", "People and giving") }
];

const formatLabel = (source: string) => [...primaryFormats(), ...otherFormats()].find(option => option.value === source)?.label;

// These read one file. Other platforms export people, giving and groups separately.
const takesOneFile = (source?: string) => [DataSourceType.B1_SQLITE, DataSourceType.B1_ZIP, DataSourceType.CUSTOM_CSV].includes(source as DataSourceType);

// The file box and sign-in are below the fold, so bring an error to the reader.
const showAlert = (element: HTMLElement | null) => element?.scrollIntoView({ block: "center" });

interface Props {
  dataImportSource?: string;
  importData: ImportDataInterface;
  isLoadingSourceData: boolean;
  setActiveTab: (tabName: string) => void
  setImportData: (data: ImportDataInterface) => void
  setDataImportSource: (data: string | null) => void
  setSourceChurch: (church?: ConnectedChurch) => void
  parseError: string | null
  setParseError: (error: string | null) => void
}

export const TabSource = (props: Props) => {
  const context = React.useContext(UserContext);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputIsFile = props.dataImportSource !== DataSourceType.B1_DB;
  // Lives in Home: a failed read flips back to step1, remounting this tab.
  const { parseError, setParseError } = props;
  const [isDragging, setIsDragging] = useState(false);

  const [csvColumns, setCsvColumns] = useState<string[]>([]);
  const [csvData, setCsvData] = useState<SheetRow[]>([]);
  const [showMapping, setShowMapping] = useState(false);

  const [suggestion, setSuggestion] = useState<{ file: File, source: string }>();
  const [detecting, setDetecting] = useState(false);
  const detection = useRef(0);
  const suggestFormat = async (file: File) => {
    const request = ++detection.current;
    setDetecting(true);
    setParseError(null);
    setSuggestion(undefined);
    try {
      const source = await detectSource(file);
      if (request === detection.current) setSuggestion({ source, file });
    } catch {
      if (request === detection.current) setParseError(Locale.label("source.notDetected", "Could not identify a single format. Choose the source manually."));
    } finally {
      if (request === detection.current) setDetecting(false);
    }
  };

  const processFile = useCallback(async (file: File, source = props.dataImportSource) => {
    setParseError(null);

    if (source === DataSourceType.CUSTOM_CSV) {
      try {
        let data: SheetRow[];
        const ext = file.name.split(".").pop()?.toLowerCase();
        if (ext === "xlsx" || ext === "xls") {
          data = await UploadHelper.readFirstSheet(await file.arrayBuffer());
        } else {
          const parsed = Papa.parse<CsvRow>(decode(new Uint8Array(await file.arrayBuffer())), { header: true, skipEmptyLines: "greedy" });
          // A file with one column has no delimiter to find.
          const problem = parsed.errors.find(e => e.type !== "Delimiter");
          if (problem) throw new Error(Locale.label("errors.csvColumns", "CSV columns do not match the header. Check data row {row}", { row: (problem.row ?? 0) + 1 }));
          data = parsed.data;
        }
        if (data.length === 0) {
          setParseError(Locale.label("errors.emptyFile", "File appears to be empty or could not be parsed."));
          return;
        }
        const columns = Object.keys(data[0]).filter(k => k.trim() !== "");
        setCsvColumns(columns);
        setCsvData(data);
        setShowMapping(true);
      } catch (e) {
        const message = e instanceof Error ? e.message : Locale.label("errors.unknown", "Unknown error");
        setParseError(Locale.label("errors.parseFailed", "Failed to parse file: {message}", { message }));
      }
      return;
    }

    props.setActiveTab("step2");
    props.setImportData(null);
    try {
      let importData: ImportDataInterface;
      switch (source) {
        case DataSourceType.B1_SQLITE: {
          importData = await readB1Sqlite(file);
          break;
        }
        case DataSourceType.B1_ZIP: {
          importData = await readB1Zip(file);
          break;
        }
        default: {
          importData = await readPlatform(file, source);
        }
      }
      props.setImportData(importData);
    } catch (e) {
      props.setActiveTab("step1");
      const message = e instanceof Error ? e.message : Locale.label("errors.unknown", "Unknown error");
      setParseError(source === DataSourceType.B1_SQLITE ? message : Locale.label("errors.parseFailedFormat", "Failed to parse file: {message}. Please check that you selected the correct file format.", { message }));
    }
  }, [props.dataImportSource]);

  const handleMappingConfirm = (mappings: FieldMappingType[], formName: string) => {
    try {
      const importData = readCustomCsv(csvData, mappings, formName);
      setShowMapping(false);
      props.setImportData(importData);
      props.setActiveTab("step2");
    } catch (e) {
      const message = e instanceof Error ? e.message : Locale.label("errors.unknown", "Unknown error");
      setParseError(Locale.label("errors.importDataFailed", "Failed to import data: {message}", { message }));
    }
  };

  // One file from everything chosen. A damaged zip among several cannot be combined.
  const combine = async (files: File[]) => {
    try {
      return files.length > 1 ? await UploadHelper.bundle(files) : files[0];
    } catch (e) {
      const message = e instanceof Error ? e.message : Locale.label("errors.unknown", "Unknown error");
      setParseError(Locale.label("errors.parseFailed", "Failed to parse file: {message}", { message }));
    }
  };

  const chooseFiles = async (files: File[]) => {
    if (files.length > 1 && takesOneFile(props.dataImportSource)) return setParseError(Locale.label("errors.oneFile", "Choose one file for this format."));
    const file = await combine(files);
    if (file) await processFile(file);
  };

  const importFromDb = async () => {
    setParseError(null);
    props.setImportData(null);
    props.setSourceChurch(connectedChurch(context));
    props.setActiveTab("step2");
    try {
      const importData: ImportDataInterface = await getB1Data({ source: true });
      props.setImportData(importData);
    } catch (e) {
      props.setActiveTab("step1");
      const message = e instanceof Error ? e.message : Locale.label("errors.unknown", "Unknown error");
      setParseError(Locale.label("errors.loadFailed", "Failed to load B1 data: {message}", { message }));
    }
  };

  const handleSelectFile = () => {
    inputRef.current?.click();
  };

  const handleImportSelection = (e: string) => {
    detection.current++;
    setDetecting(false);
    setSuggestion(undefined);
    setShowMapping(false);
    setCsvColumns([]);
    setCsvData([]);
    props.setImportData(null);
    setParseError(null);
    props.setSourceChurch(undefined);
    props.setDataImportSource(e);
  };

  const alert = parseError && (
    <Alert ref={showAlert} severity="error" sx={{ mb: 2 }} onClose={() => setParseError(null)}>
      {parseError}
    </Alert>
  );

  if (showMapping && csvColumns.length > 0) {
    return (
      <Box>
        {alert}
        <FieldMappingUI columns={csvColumns} sampleData={csvData} onConfirm={handleMappingConfirm} onBack={() => handleImportSelection(props.dataImportSource)} />
      </Box>
    );
  }

  return (
    <Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1, mb: 2 }}>
        <Box>
          <Typography variant="h2" sx={{ mb: 0.5 }}>
            {Locale.label("source.title", "Choose a data source")}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 0 }}>
            {Locale.label("source.subtitle", "Choose a format or let B1 identify your file.")}
          </Typography>

        </Box>
        {!props.dataImportSource && (
          <Box sx={{ maxWidth: "100%" }}>
            <Button variant="contained" component="label" startIcon={<CloudUpload />} disabled={detecting}>
              {detecting ? Locale.label("source.checking", "Checking file…") : Locale.label("source.detect", "Detect format from file")}
              <input hidden multiple type="file" accept=".sqlite,.sqlite3,.db,.zip,.csv,.xlsx,.xls" onChange={event => {
                const files = Array.from(event.target.files || []);
                void combine(files).then(file => file && suggestFormat(file));
                event.target.value = "";
              }} />
            </Button>
            {suggestion && (
              <Alert severity="info" sx={{ mt: 2 }}>
                {Locale.label("source.suggested", "Suggested format for {file} is {format}.", { file: suggestion.file.name, format: formatLabel(suggestion.source) })}
                <Button onClick={() => {
                  handleImportSelection(suggestion.source);
                  void processFile(suggestion.file, suggestion.source);
                }}>{Locale.label("source.useSuggested", "Use suggested format")}</Button>
              </Alert>
            )}
          </Box>
        )}

      </Box>
      {alert}

      <FormatSelector options={primaryFormats()} value={props.dataImportSource} onSelect={handleImportSelection} />

      {props.dataImportSource === DataSourceType.B1_DB && (
        <B1Connect title={Locale.label("source.whichB1", "Where is the church you want to read?")}>
          <Button variant="contained" sx={{ mt: 2 }} onClick={() => void importFromDb()}>{Locale.label("source.loadChurch", "Load this church’s data")}</Button>
        </B1Connect>
      )}

      <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1.5, mt: 1 }}>
        {Locale.label("source.others", "Older B1 exports and other platforms")}
      </Typography>
      <FormatSelector options={otherFormats()} value={props.dataImportSource} onSelect={handleImportSelection} />

      {props.dataImportSource && inputIsFile && <Alert severity="info" sx={{ my: 2 }}>{guide(props.dataImportSource)}</Alert>}
      {!props.dataImportSource && <details><summary>{Locale.label("source.moving", "Moving from another system?")}</summary>
        <Typography variant="body2">{Locale.label("source.movingHelp", "For ChurchTrac, Rock RMS, Shelby v5, Church Windows, PowerChurch, ChurchSuite, or ParishSOFT, export a people spreadsheet. Choose Custom CSV / Excel and review the suggested columns. This route covers people, household names, groups, custom fields and form answers. ChurchTrac leaves out column names, so add a header row first.")}</Typography>
      </details>}

      {(props.dataImportSource && inputIsFile && props.importData == null && !showMapping) && (
        <Box sx={{ mt: 2 }}>
          <input ref={inputRef} style={{ display: "none" }} type="file" multiple={!takesOneFile(props.dataImportSource)} onChange={event => {
            const files = Array.from(event.target.files || []);
            // Emptied so the same file can be chosen again after it has been corrected.
            event.target.value = "";
            void chooseFiles(files);
          }} accept=".sqlite,.sqlite3,.db,.zip,.csv,.xlsx,.xls" />
          <Box
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void chooseFiles(Array.from(e.dataTransfer.files));
            }}
            role="button" tabIndex={0} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleSelectFile(); } }}
            onClick={handleSelectFile}
            sx={{
              border: "2px dashed",
              borderColor: isDragging ? "primary.main" : "divider",
              borderRadius: 2,
              p: 4,
              textAlign: "center",
              cursor: "pointer",
              bgcolor: isDragging ? "action.hover" : "background.default",
              transition: "all 0.2s ease",
              "&:hover": { borderColor: "primary.main", bgcolor: "action.hover" },
              width: "100%"
            }}
          >
            <CloudUpload sx={{ fontSize: 48, color: isDragging ? "primary.main" : "text.secondary", mb: 1 }} />
            <Typography variant="body1" sx={{ fontWeight: 600, mb: 0.5 }}>
              {takesOneFile(props.dataImportSource)
                ? Locale.label("source.drop", "Drag & drop your {format} file here", { format: formatLabel(props.dataImportSource) })
                : Locale.label("source.dropMany", "Drag & drop your {format} files here", { format: formatLabel(props.dataImportSource) })}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {Locale.label("source.browse", "or click to browse")}
            </Typography>
          </Box>
          {(props.dataImportSource === DataSourceType.B1_SQLITE) && (
            <Box sx={{ mt: 1 }}>
              <Typography variant="body2">
                <Sentence text={Locale.label("source.samples", "New here? Download a sample church {slot} and try it out.")}><Link href="/sample-church.sqlite" download>{Locale.label("source.here", "here")}</Link></Sentence>
              </Typography>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
};
