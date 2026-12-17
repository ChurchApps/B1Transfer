import { countRows, Snapshot } from "../helpers/MigrationReview";
import React, { useState } from "react";
import { Box, Typography, Button, Alert, Link, FormGroup, FormControlLabel, Checkbox } from "@mui/material";
import { FormatSelector, FormatOption } from "./FormatSelector";
import { ImportDataInterface } from "../helpers/ImportHelper";
import { DataSourceType } from "../types";
import UserContext from "../UserContext";
import getB1Data from "../helpers/ImportHelpers/ImportB1DbHelper";
import generateBreezeZip from "../helpers/ExportHelpers/ExportBreezeZipHelper";
import generateB1Zip from "../helpers/ExportHelpers/ExportB1ZipHelper";
import exportToB1Db, { UndoEntry } from "../helpers/ExportHelpers/ExportB1DbHelper";
import generatePlanningCenterZip from "../helpers/ExportHelpers/ExportPlanningCenterZipHelper";
import generateTithelyZip from "../helpers/ExportHelpers/ExportTithelyHelper";
import generateCCBZip from "../helpers/ExportHelpers/ExportCCBHelper";
import { FinalCountPreview } from "./FinalCountPreview";
import { ExportCategoriesInterface } from "../Home";

const destinationFormats: FormatOption[] = [
  { value: DataSourceType.B1_DB, label: "B1 Database", description: "Write directly into your hosted B1 data" },
  { value: DataSourceType.B1_ZIP, label: "B1 Export Zip", description: "B1's native backup format" },
  { value: DataSourceType.BREEZE_ZIP, label: "Breeze Export Zip", description: "Import into Breeze ChMS" },
  { value: DataSourceType.PLANNING_CENTER_ZIP, label: "Planning Center Zip", description: "Import into Planning Center" },
  { value: DataSourceType.TITHELY_CSV, label: "Tithe.ly Export", description: "Tithe.ly donations format" },
  { value: DataSourceType.CCB_CSV, label: "CCB / Pushpay Export", description: "CCB or Pushpay format" }
];

interface Props {
  checkpoint: () => Promise<void>;
  setSnapshot: (snapshot: Snapshot) => void;
  dataImportSource?: string;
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
  const [loginError, setLoginError] = useState<boolean>(false);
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
      if (request === previewRequest.current) props.setExportError("Unable to load current B1 counts. Select B1 Database again to retry.");
    }
  };

  const handleSelect = (e: string) => {
    setLoginError(false);
    props.setExportError(null);
    if (e === DataSourceType.B1_DB && !context?.user) {
      setLoginError(true);
      return;
    }
    previewRequest.current++;
    props.setDataExportSource(e);
    if (e === DataSourceType.B1_DB) {
      getB1DBData(previewRequest.current);
      props.setShowFinalCount(true);
    } else {
      props.setShowFinalCount(false);
    }
  };

  const getFilteredData = (): ImportDataInterface => {
    const cats = props.exportCategories;
    const data = props.importData;
    return {
      people: cats.people ? data.people : [],
      households: cats.people ? data.households : [],
      personFields: cats.people ? data.personFields || [] : [],
      personFieldValues: cats.people ? data.personFieldValues || [] : [],
      householdPickupPeople: cats.people ? data.householdPickupPeople || [] : [],
      lists: cats.people ? data.lists || [] : [],
      campuses: data.campuses,
      services: data.services,
      serviceTimes: data.serviceTimes,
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

  const handleExport = async (e: string) => {
    props.setExportError(null);
    if (e === props.dataImportSource && !isFileDestination(e)) {
      props.setExportError("Export source must be different than import source to avoid duplication of data.");
      return;
    } else {
      props.setIsExporting(true);
      props.setActiveTab("step4");
      const exportData = getFilteredData();
      try {
        switch (e) {
          case DataSourceType.B1_DB: {
            props.setSnapshot({ before: countRows(b1Data), selected: countRows(exportData), started: new Date().toISOString() });
            const result = await exportToB1Db(exportData, setProgress, props.dataImportSource, props.checkpoint);
            props.setUndoLog(result.undoLog);
            props.setBatchId(result.batchId);
            break;
          }
          case DataSourceType.B1_ZIP: {
            await generateB1Zip(exportData, setProgress);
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
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        const action = e === DataSourceType.B1_DB ? "Import" : "Export";
        props.setExportError(`${action} failed: ${message}`);
      } finally {
        props.setIsExporting(false);
      }
    }
  };

  const handleCategoryChange = (key: keyof ExportCategoriesInterface) => {
    props.setExportCategories({ ...props.exportCategories, [key]: !props.exportCategories[key] });
  };

  const categoryLabels: { key: keyof ExportCategoriesInterface; label: string; count: string }[] = [
    { key: "people", label: "People & Households", count: `${props.importData?.people?.length ?? 0} people` },
    { key: "groups", label: "Groups & Members", count: `${props.importData?.groups?.length ?? 0} groups` },
    { key: "attendance", label: "Attendance", count: `${props.importData?.sessions?.length ?? 0} sessions` },
    { key: "donations", label: "Donations", count: `${props.importData?.donations?.length ?? 0} donations` },
    { key: "forms", label: "Forms & Submissions", count: `${props.importData?.forms?.length ?? 0} forms` }
  ];

  return (
    <Box>
      <Typography variant="h2" sx={{ mb: 0.5 }}>
        Choose a Destination
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Pick which data to include, then where it should go.
      </Typography>

      {loginError && (
        <Alert severity="error" sx={{ mb: 2, maxWidth: 500 }}>
          You must be logged in to use B1 Database as a destination. Please{" "}
          <Link href="/login" sx={{ color: "inherit", fontWeight: "bold", textDecoration: "underline" }}>
            log in
          </Link>{" "}
          first.
        </Alert>
      )}

      {props.exportError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => props.setExportError(null)}>
          {props.exportError}
        </Alert>
      )}

      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: "text.primary" }}>1. Data to include</Typography>
      <Box sx={{ mb: 3, p: 2, border: "1px solid", borderColor: "divider", borderRadius: 2, maxWidth: 400 }}>
        <FormGroup>
          {categoryLabels.map(({ key, label, count }) => (
            <FormControlLabel
              key={key}
              control={<Checkbox checked={props.exportCategories[key]} onChange={() => handleCategoryChange(key)} size="small" />}
              label={<Typography variant="body2">{label} <Typography component="span" variant="body2" color="text.secondary">({count})</Typography></Typography>}
            />
          ))}
        </FormGroup>
      </Box>

      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: "text.primary" }}>2. Send it to</Typography>
      <FormatSelector options={destinationFormats} value={props.dataExportSource} onSelect={handleSelect} />

      {props.dataExportSource && isFileDestination(props.dataExportSource) && (
        <Box sx={{ mt: 1 }}>
          <Button
            variant="contained"
            color="success"
            size="large"
            onClick={() => handleExport(props.dataExportSource)}
            sx={{ px: 4 }}
          >
            Start Export
          </Button>
        </Box>
      )}

      {props.showFinalCount && props.importData && b1Data && (
        <Box sx={{ mt: 3 }}>
          <FinalCountPreview importData={getFilteredData()} b1Data={b1Data} />
          <Box sx={{ mt: 2, display: "flex", justifyContent: "flex-end" }}>
            <Button
              variant="contained"
              color="success"
              onClick={() => handleExport(DataSourceType.B1_DB)}
              sx={{ textTransform: "none", borderRadius: 2, fontWeight: 600, px: 4 }}
            >
              Start Transfer
            </Button>
          </Box>
        </Box>
      )}
    </Box>
  );
};
