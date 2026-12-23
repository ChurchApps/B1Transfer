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
import readBreezeZip from "../helpers/ImportHelpers/ImportBreezeZipHelper";
import readPlanningCenterZip from "../helpers/ImportHelpers/ImportPlanningCenterZipHelper";
import readCustomCsv from "../helpers/ImportHelpers/ImportCustomCsvHelper";
import readTithelyCsv from "../helpers/ImportHelpers/ImportTithelyHelper";
import readCCBCsv from "../helpers/ImportHelpers/ImportCCBHelper";
import { UploadHelper, CsvRow, SheetRow } from "../helpers/UploadHelper";
import { FieldMappingUI } from "./FieldMapping";
import { FormatSelector, FormatOption } from "./FormatSelector";
import Papa from "papaparse";
import { Sentence } from "./Sentence";
import { Locale } from "../helpers/Locale";

const guide = (source: string) => ({
  [DataSourceType.B1_SQLITE]: Locale.label("guides.b1Sqlite", "Use the .sqlite file from a B1 Backup export. Review every category before restoring."),
  [DataSourceType.B1_ZIP]: Locale.label("guides.b1Zip", "For ZIP files exported before B1 backups became a single .sqlite file. They have no notes, campaigns, pledges or recurring gifts. Keep CSV filenames and the photos folder intact. Review every category before restoring."),
  [DataSourceType.BREEZE_ZIP]: Locale.label("guides.breezeZip", "Export people to Excel. Include tags and giving workbooks if needed. Keep people, tags and giving in their respective filenames and zip the workbooks together."),
  [DataSourceType.PLANNING_CENTER_ZIP]: Locale.label("guides.peopleZip", "Export a People list as CSV. Include Person ID, First Name, Last Name, Household ID and Household Name. Missing household IDs create separate families. Only people and households are read."),
  [DataSourceType.TITHELY_CSV]: Locale.label("guides.tithelyCsv", "Upload a ZIP with people.csv, giving.csv and optional groups.csv, or choose a people or giving CSV. For combined data, use an Excel workbook with People, Giving and Groups sheets. Preserve person IDs."),
  [DataSourceType.CCB_CSV]: Locale.label("guides.ccbCsv", "Combine people.csv and giving.csv in a ZIP or upload a single file. Export people with Individual ID and Family ID, or gifts with amount, transaction date and fund. Donors must resolve before writing to B1."),
  [DataSourceType.CUSTOM_CSV]: Locale.label("guides.customCsv", "Use a header row and one person per row. Export Google Sheets as CSV or supply an Excel workbook. Only the first sheet is read. Map columns and check skipped fields before continuing.")
} as Record<string, string>)[source];

const primaryFormats = (): FormatOption[] => [
  { value: DataSourceType.B1_DB, label: Locale.label("formats.b1Database", "B1 Database"), description: Locale.label("source.b1Db", "Read directly from your hosted B1 data") },
  { value: DataSourceType.B1_SQLITE, label: Locale.label("formats.b1Backup", "B1 Backup"), description: Locale.label("source.b1Sqlite", "Restore a .sqlite backup file") },
  { value: DataSourceType.CUSTOM_CSV, label: Locale.label("formats.spreadsheet", "Custom CSV / Excel"), description: Locale.label("source.customCsv", "Map your own spreadsheet columns") }
];

const otherFormats = (): FormatOption[] => [
  { value: DataSourceType.B1_ZIP, label: Locale.label("formats.b1Zip", "B1 Import Zip"), description: Locale.label("source.b1Zip", "Older B1 exports and CSV files in a ZIP") },
  { value: DataSourceType.BREEZE_ZIP, label: Locale.label("formats.breezeImport", "Breeze Import Zip"), description: Locale.label("source.breezeZip", "People, tags and giving workbooks") },
  { value: DataSourceType.PLANNING_CENTER_ZIP, label: "Planning Center Zip", description: Locale.label("source.peopleZip", "People and households · CSV or ZIP") },
  { value: DataSourceType.TITHELY_CSV, label: "Tithe.ly CSV", description: Locale.label("source.tithelyCsv", "People, groups and giving · CSV, Excel or ZIP") },
  { value: DataSourceType.CCB_CSV, label: "CCB / Pushpay CSV", description: Locale.label("source.ccbCsv", "People and giving · CSV or ZIP") }
];

const formatLabel = (source: string) => [...primaryFormats(), ...otherFormats()].find(option => option.value === source)?.label;

interface Props {
  dataImportSource?: string;
  importData: ImportDataInterface;
  isLoadingSourceData: boolean;
  setActiveTab: (tabName: string) => void
  setImportData: (data: ImportDataInterface) => void
  setDataImportSource: (data: string | null) => void
  parseError: string | null
  setParseError: (error: string | null) => void
}

export const TabSource = (props: Props) => {
  const context = React.useContext(UserContext);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputIsFile = props.dataImportSource !== DataSourceType.B1_DB;
  const [, setUploadedFileName] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<boolean>(false);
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
          const reader = new FileReader();
          const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
            reader.onload = () => resolve(reader.result as ArrayBuffer);
            reader.onerror = () => reject(new DOMException(Locale.label("errors.readFile", "Could not read file")));
            reader.readAsArrayBuffer(file);
          });
          const sheets = await UploadHelper.readXlsx(buffer);
          const firstSheet = Object.keys(sheets)[0];
          data = sheets[firstSheet];
        } else {
          const text = await file.text();
          const parsed = Papa.parse<CsvRow>(text, { header: true, skipEmptyLines: true });
          if (parsed.errors.length) throw new Error(Locale.label("errors.csvColumns", "CSV columns do not match the header. Check data row {row}", { row: (parsed.errors[0].row ?? 0) + 1 }));
          data = parsed.data;
        }
        if (!data || data.length === 0) {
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
        case DataSourceType.BREEZE_ZIP: {
          importData = await readBreezeZip(file);
          break;
        }
        case DataSourceType.PLANNING_CENTER_ZIP: {
          importData = await readPlanningCenterZip(file);
          break;
        }
        case DataSourceType.TITHELY_CSV: {
          importData = await readTithelyCsv(file);
          break;
        }
        case DataSourceType.CCB_CSV: {
          importData = await readCCBCsv(file);
          break;
        }
        default: {
          return;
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

  const handleUpload = async () => {
    const file = inputRef.current?.files?.[0];
    if (file) await processFile(file);
  };

  const importFromDb = async () => {
    setParseError(null);
    props.setImportData(null);
    try {
      const importData: ImportDataInterface = await getB1Data({ source: true });
      props.setImportData(importData);
    } catch (e) {
      props.setActiveTab("step1");
      const message = e instanceof Error ? e.message : Locale.label("errors.unknown", "Unknown error");
      setParseError(Locale.label("errors.loadFailed", "Failed to load B1 data: {message}", { message }));
    }
  };

  const handleDisplayFileDetails = () => {
    inputRef.current?.files
      && setUploadedFileName(inputRef.current.files[0].name);
    handleUpload();
  };

  const handleSelectFile = () => {
    inputRef.current?.click();
  };

  const handleImportSelection = (e: string) => {
    detection.current++;
    setDetecting(false);
    setSuggestion(undefined);
    setLoginError(false);
    setShowMapping(false);
    setCsvColumns([]);
    setCsvData([]);
    if (e === DataSourceType.B1_DB && !context?.user) {
      setLoginError(true);
      return;
    }
    props.setImportData(null);
    setParseError(null);
    props.setDataImportSource(e);
    if (e === DataSourceType.B1_DB) {
      props.setActiveTab("step2");
      importFromDb();
    }
  };

  if (showMapping && csvColumns.length > 0) {
    return (
      <Box>
        <Typography variant="h2" sx={{ mb: 3 }}>
          {Locale.label("source.mapFields", "Map Fields")}
        </Typography>
        <FieldMappingUI columns={csvColumns} sampleData={csvData.slice(0, 3)} onConfirm={handleMappingConfirm} />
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
              <input hidden type="file" accept=".sqlite,.sqlite3,.db,.zip,.csv,.xlsx,.xls" onChange={event => {
                const file = event.target.files?.[0];
                if (file) void suggestFormat(file);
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
      {loginError && (
        <Alert severity="error" sx={{ mb: 2, maxWidth: 500 }}>
          <Sentence text={Locale.label("source.logInFirst", "You must be logged in to use B1 Database as a source. Please {slot} first.")}>
            <Link href="/login" sx={{ color: "inherit", fontWeight: "bold", textDecoration: "underline" }}>{Locale.label("source.logIn", "log in")}</Link>
          </Sentence>
        </Alert>
      )}

      {parseError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setParseError(null)}>
          {parseError}
        </Alert>
      )}

      <FormatSelector options={primaryFormats()} value={props.dataImportSource} onSelect={handleImportSelection} />

      <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1.5, mt: 1 }}>
        {Locale.label("source.others", "Older B1 exports and other platforms")}
      </Typography>
      <FormatSelector options={otherFormats()} value={props.dataImportSource} onSelect={handleImportSelection} />

      {props.dataImportSource && inputIsFile && <Alert severity="info" sx={{ my: 2 }}>{guide(props.dataImportSource)}</Alert>}
      {!props.dataImportSource && <details><summary>{Locale.label("source.moving", "Moving from another system?")}</summary>
        <Typography variant="body2">{Locale.label("source.movingHelp", "For ChurchTrac, Elvanto, FellowshipOne, Rock RMS, Servant Keeper, Realm, ACS, Shelby, Church Windows or PowerChurch, export a people spreadsheet. Choose Custom CSV / Excel and review the suggested columns. This route covers people, household names, groups, custom fields and form answers.")}</Typography>
      </details>}

      {(props.dataImportSource && inputIsFile && props.importData == null && !showMapping) && (
        <Box sx={{ mt: 2 }}>
          <input ref={inputRef} style={{ display: "none" }} type="file" onChange={handleDisplayFileDetails} accept=".sqlite,.sqlite3,.db,.zip,.csv,.xlsx,.xls" />
          <Box
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) processFile(file);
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
              {Locale.label("source.drop", "Drag & drop your {format} file here", { format: formatLabel(props.dataImportSource) })}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {Locale.label("source.browse", "or click to browse")}
            </Typography>
          </Box>
          {(props.dataImportSource === DataSourceType.B1_ZIP) && (
            <Box sx={{ mt: 1 }}>
              <Typography variant="body2">
                <Sentence text={Locale.label("source.samples", "You can download sample files {slot}.")}><Link href="/sampleimport.zip">{Locale.label("source.here", "here")}</Link></Sentence>
              </Typography>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
};
