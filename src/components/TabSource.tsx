import { detectSource } from "../helpers/DetectSource";
import React, { useRef, useState, useCallback } from "react";
import { Box, Typography, Link, Alert, Button } from "@mui/material";
import { CloudUpload } from "@mui/icons-material";
import { ImportDataInterface } from "../helpers/ImportHelper";
import { DataSourceType, FieldMapping as FieldMappingType } from "../types";
import UserContext from "../UserContext";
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

const primaryFormats: FormatOption[] = [
  { value: DataSourceType.B1_DB, label: "B1 Database", description: "Read directly from your hosted B1 data" },
  { value: DataSourceType.B1_ZIP, label: "B1 Import Zip", description: "B1's native backup format" },
  { value: DataSourceType.CUSTOM_CSV, label: "Custom CSV / Excel", description: "Map your own spreadsheet columns" }
];

const otherFormats: FormatOption[] = [
  { value: DataSourceType.BREEZE_ZIP, label: "Breeze Import Zip", description: "Breeze ChMS export file" },
  { value: DataSourceType.PLANNING_CENTER_ZIP, label: "Planning Center Zip", description: "Planning Center export file" },
  { value: DataSourceType.TITHELY_CSV, label: "Tithe.ly CSV", description: "Tithe.ly donations export" },
  { value: DataSourceType.CCB_CSV, label: "CCB / Pushpay CSV", description: "CCB or Pushpay export file" }
];

const sourceFormats: FormatOption[] = [...primaryFormats, ...otherFormats];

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
      if (request === detection.current) setParseError("Could not identify a single format. Choose the source manually.");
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
            reader.onerror = () => reject(new DOMException("Could not read file"));
            reader.readAsArrayBuffer(file);
          });
          const sheets = await UploadHelper.readXlsx(buffer);
          const firstSheet = Object.keys(sheets)[0];
          data = sheets[firstSheet];
        } else {
          const text = await file.text();
          const parsed = Papa.parse<CsvRow>(text, { header: true, skipEmptyLines: true });
          data = parsed.data;
        }
        if (!data || data.length === 0) {
          setParseError("File appears to be empty or could not be parsed.");
          return;
        }
        const columns = Object.keys(data[0]).filter(k => k.trim() !== "");
        setCsvColumns(columns);
        setCsvData(data);
        setShowMapping(true);
      } catch (e) {
        const message = e instanceof Error ? e.message : "Unknown error";
        setParseError(`Failed to parse file: ${message}`);
      }
      return;
    }

    props.setActiveTab("step2");
    props.setImportData(null);
    try {
      let importData: ImportDataInterface;
      switch (source) {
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
      const message = e instanceof Error ? e.message : "Unknown error";
      setParseError(`Failed to parse file: ${message}. Please check that you selected the correct file format.`);
    }
  }, [props.dataImportSource]);

  const handleMappingConfirm = (mappings: FieldMappingType[], formName: string) => {
    try {
      const importData = readCustomCsv(csvData, mappings, formName);
      setShowMapping(false);
      props.setImportData(importData);
      props.setActiveTab("step2");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unknown error";
      setParseError(`Failed to import data: ${message}`);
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
      const importData: ImportDataInterface = await getB1Data();
      props.setImportData(importData);
    } catch (e) {
      props.setActiveTab("step1");
      const message = e instanceof Error ? e.message : "Unknown error";
      setParseError(`Failed to load B1 data: ${message}`);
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
          Map Fields
        </Typography>
        <FieldMappingUI columns={csvColumns} sampleData={csvData.slice(0, 3)} onConfirm={handleMappingConfirm} />
      </Box>
    );
  }

  return (
    <Box>
      <Typography variant="h2" sx={{ mb: 0.5 }}>
        Choose a data source
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Where is the data you want to import or convert?
      </Typography>

      {loginError && (
        <Alert severity="error" sx={{ mb: 2, maxWidth: 500 }}>
          You must be logged in to use B1 Database as a source. Please{" "}
          <Link href="/login" sx={{ color: "inherit", fontWeight: "bold", textDecoration: "underline" }}>
            log in
          </Link>{" "}
          first.
        </Alert>
      )}

      {parseError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setParseError(null)}>
          {parseError}
        </Alert>
      )}

      {!props.dataImportSource && (
        <Box sx={{ mb: 3 }}>
          <Button variant="outlined" component="label" disabled={detecting}>
            {detecting ? "Checking file…" : "Detect format from file"}
            <input hidden type="file" accept=".zip,.csv,.xlsx,.xls" onChange={event => {
              const file = event.target.files?.[0];
              if (file) void suggestFormat(file);
              event.target.value = "";
            }} />
          </Button>
          {suggestion && (
            <Alert severity="info" sx={{ mt: 2 }}>
              Suggested format for {suggestion.file.name} is {sourceFormats.find(option => option.value === suggestion.source)?.label}.
              <Button onClick={() => {
                handleImportSelection(suggestion.source);
                void processFile(suggestion.file, suggestion.source);
              }}>Use suggested format</Button>
            </Alert>
          )}
        </Box>
      )}

      <FormatSelector options={primaryFormats} value={props.dataImportSource} onSelect={handleImportSelection} />

      <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1.5, mt: 1 }}>
        Other Platforms
      </Typography>
      <FormatSelector options={otherFormats} value={props.dataImportSource} onSelect={handleImportSelection} />

      {props.dataImportSource === DataSourceType.CUSTOM_CSV && (
        <Alert severity="info" sx={{ mb: 2, maxWidth: 500 }}>
          Upload any CSV or Excel file containing people data. You'll be able to map your columns to B1 fields in the next step.
        </Alert>
      )}

      {(props.dataImportSource && inputIsFile && props.importData == null && !showMapping) && (
        <Box sx={{ mt: 2 }}>
          <input ref={inputRef} style={{ display: "none" }} type="file" onChange={handleDisplayFileDetails} accept=".zip,.csv,.xlsx,.xls" />
          <Box
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) processFile(file);
            }}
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
              maxWidth: 500
            }}
          >
            <CloudUpload sx={{ fontSize: 48, color: isDragging ? "primary.main" : "text.secondary", mb: 1 }} />
            <Typography variant="body1" sx={{ fontWeight: 600, mb: 0.5 }}>
              Drag & drop your {sourceFormats.find(s => s.value === props.dataImportSource)?.label} file here
            </Typography>
            <Typography variant="body2" color="text.secondary">
              or click to browse
            </Typography>
          </Box>
          {(props.dataImportSource === DataSourceType.B1_ZIP) && (
            <Box sx={{ mt: 1 }}>
              <Typography variant="body2">
                You can download sample files <Link href="/sampleimport.zip">here</Link>.
              </Typography>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
};
