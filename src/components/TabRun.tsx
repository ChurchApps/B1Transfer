import React, { useMemo, useState } from "react";
import { Box, Typography, List, ListItem, ListItemIcon, ListItemText, Card, CardContent, Alert, LinearProgress, Button, Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions } from "@mui/material";
import { CheckCircle, RadioButtonUnchecked, Error, Loop, TaskAlt, Undo } from "@mui/icons-material";
import { DataSourceType } from "../types";
import { stepName } from "../helpers/Names";
import { hasSkips } from "../helpers/ExportHelpers/RunStep";
import { Locale } from "../helpers/Locale";

interface Props {
  dataExportSource: string | null;
  isExporting: boolean;
  exportError?: string | null;
  status: Record<string, string>;
  undoCount?: number;
  mergeCount?: number;
  onUndo?: (onProgress?: (done: number, total: number) => void) => Promise<number>;
  batchId?: string;
}

// A step can finish as "complete" or, when it skipped something, as "complete (detail)".
const isComplete = (status?: string) => status === "complete" || hasSkips(status);

export const TabRun = (props: Props) => {

  const [confirmUndo, setConfirmUndo] = useState(false);
  const [undoState, setUndoState] = useState<"idle" | "running" | "done">("idle");
  const [undoProgress, setUndoProgress] = useState({ done: 0, total: 0 });

  const [undoFailures, setUndoFailures] = useState(0);

  const runUndo = async () => {
    setConfirmUndo(false);
    setUndoState("running");
    setUndoFailures(0);
    const failures = await props.onUndo?.((done, total) => setUndoProgress({ done, total })) || 0;
    setUndoFailures(failures);
    setUndoState(failures ? "idle" : "done");
  };

  const getProgress = (name: string) => {
    const status = props.status[name];

    let icon;
    let color = "text.secondary";
    let detail = "";

    if (status === undefined) {
      icon = <RadioButtonUnchecked sx={{ color: "text.disabled" }} />;
    } else if (status === "error") {
      icon = <Error sx={{ color: "error.main" }} />;
      color = "error.main";
    } else if (status.includes("running")) {
      icon = <Loop sx={{ color: "primary.main", animation: "spin 1s linear infinite" }} />;
      color = "primary.main";
      const match = status.match(/\((.+)\)/);
      if (match) detail = match[1];
    } else if (status === "complete") {
      icon = <CheckCircle sx={{ color: "success.main" }} />;
      color = "success.main";
    } else if (isComplete(status)) {
      // Finished, but with something the user should know about, e.g. skipped custom field values
      icon = <CheckCircle sx={{ color: "warning.main" }} />;
      color = "warning.dark";
      const match = status.match(/\((.+)\)/);
      if (match) detail = match[1];
    } else {
      icon = <RadioButtonUnchecked sx={{ color: "text.disabled" }} />;
    }

    return (
      <ListItem key={name} dense>
        <ListItemIcon sx={{ minWidth: 36 }}>
          {icon}
        </ListItemIcon>
        <ListItemText
          primary={stepName(name)}
          secondary={detail}
          sx={{
            color,
            "& .MuiTypography-root": { fontWeight: status?.includes("running") ? 600 : 400 },
            "& .MuiListItemText-secondary": { fontSize: "0.75rem", color: "text.secondary" }
          }}
        />
      </ListItem>
    );
  };

  const steps = useMemo(() => Object.keys(props.status), [props.status]);

  const { completedCount, errorCount, isAllDone } = useMemo(() => {
    let completed = 0;
    let errors = 0;
    for (const step of steps) {
      const s = props.status[step];
      if (isComplete(s)) completed++;
      else if (s === "error") errors++;
    }
    return { completedCount: completed, errorCount: errors, isAllDone: !props.isExporting };
  }, [props.status, props.isExporting, steps]);

  const progressPercent = steps.length > 0 ? Math.round((completedCount / steps.length) * 100) : 0;
  // A fatal error can abort before any step is marked "error", so errorCount alone can be 0 on a failed run.
  const hasError = errorCount > 0 || !!props.exportError || Object.values(props.status).some(hasSkips);
  // Writing into the B1 database is an import from the user's point of view.
  const importing = props.dataExportSource === DataSourceType.B1_DB;

  const progressText = () => {
    if (!isAllDone) return importing ? Locale.label("run.importRunning", "Importing content...") : Locale.label("run.exportRunning", "Exporting content...");
    if (hasError) return importing ? Locale.label("run.importErrors", "Import finished with errors") : Locale.label("run.exportErrors", "Export finished with errors");
    return importing ? Locale.label("run.importDone", "Import complete") : Locale.label("run.exportDone", "Export complete");
  };
  const undone = undoState === "done";
  const warn = hasError && !undone;
  const resultText = () => {
    if (undone) return Locale.label("run.undoneTitle", "Import undone");
    if (hasError) return importing ? Locale.label("run.importResultErrors", "Import Completed with Errors") : Locale.label("run.exportResultErrors", "Export Completed with Errors");
    return importing ? Locale.label("run.importResult", "Import Complete!") : Locale.label("run.exportResult", "Export Complete!");
  };

  const getExportSteps = () => {

    const stepsHtml: React.ReactElement[] = [];
    steps.forEach((s) => stepsHtml.push(getProgress(s)));

    return (
      <>
        <Card sx={{ mt: 3 }}>
          <CardContent>
            <Typography variant="h3" sx={{ display: "flex", alignItems: "center", mb: 2 }}>
              {importing ? Locale.label("run.importProgress", "Import Progress") : Locale.label("run.exportProgress", "Export Progress")}
            </Typography>

            <Box sx={{ mb: 2 }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", mb: 0.5 }}>
                <Typography variant="body2" color="text.secondary">
                  {progressText()}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {Locale.label("run.steps", "{done}/{total} steps ({percent}%)", { done: completedCount, total: steps.length, percent: progressPercent })}
                </Typography>
              </Box>
              <LinearProgress
                variant="determinate"
                value={progressPercent}
                sx={{ height: 8, borderRadius: 4 }}
              />
            </Box>

            <List dense sx={{ bgcolor: "background.paper" }}>
              {stepsHtml}
            </List>

            {!isAllDone && (
              <Alert severity="info" sx={{ mt: 2 }}>
                <strong>{Locale.label("run.pleaseWait", "Please wait:")}</strong> {Locale.label("run.keepOpen", "This process may take some time. It is important that you do not close your browser until it has finished.")}
              </Alert>
            )}
          </CardContent>
        </Card>

        {isAllDone && (
          <Card sx={{ mt: 3, border: warn ? "1px solid" : "2px solid", borderColor: warn ? "warning.main" : "success.main" }}>
            <CardContent sx={{ textAlign: "center", py: 4 }}>
              <TaskAlt sx={{ fontSize: 56, color: warn ? "warning.main" : "success.main", mb: 2 }} />
              <Typography variant="h5" gutterBottom sx={{ fontWeight: 600 }}>
                {resultText()}
              </Typography>
              {!undone && <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
                {errorCount > 0
                  ? Locale.label("run.stepsFailed", "{done} of {total} steps completed successfully, {failed} failed", { done: completedCount, total: steps.length, failed: errorCount })
                  : Locale.label("run.stepsDone", "{done} of {total} steps completed successfully", { done: completedCount, total: steps.length })}
              </Typography>}
              {props.exportError && !undone && (
                <Alert severity="error" sx={{ mb: 2, textAlign: "left" }}>
                  {props.exportError}
                </Alert>
              )}
              {props.dataExportSource !== DataSourceType.B1_DB && !hasError && (
                <Typography variant="body2" color="text.secondary">
                  {Locale.label("run.downloaded", "Your file has been downloaded. Check your browser's downloads folder.")}
                </Typography>
              )}
              {props.dataExportSource === DataSourceType.B1_DB && !hasError && !undone && (
                <Typography variant="body2" color="text.secondary">
                  {Locale.label("run.written", "Writes finished. Check counts, relationships and giving before relying on these records.")}
                </Typography>
              )}

              {props.dataExportSource === DataSourceType.B1_DB && props.batchId && !undone && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  {Locale.label("run.batch", "Review batch {batch} in B1Admin → Settings → Batches. Some record types are tracked separately.", { batch: props.batchId })}
                </Typography>
              )}

              {props.dataExportSource === DataSourceType.B1_DB && !!props.undoCount && undoState === "idle" && (
                <Box sx={{ mt: 3 }}>
                  <Button variant="outlined" color="error" startIcon={<Undo />} onClick={() => setConfirmUndo(true)}>
                    {Locale.label("run.undo", "Undo Import")}
                  </Button>
                  <Typography variant="caption" display="block" color="text.secondary" sx={{ mt: 1 }}>
                    {Locale.label("run.undoHelp", "Deletes {created} tracked creates and restores {merged} profiles. Verify custom fields separately.", { created: props.undoCount - (props.mergeCount || 0), merged: props.mergeCount || 0 })}
                  </Typography>
                </Box>
              )}

              {undoFailures > 0 && (
                <Alert severity="warning" sx={{ mt: 3 }}>
                  {Locale.label("run.undoFailed", "B1 could not confirm undo for {count} records. Retry Undo Import to check only these records.", { count: undoFailures })}
                </Alert>
              )}
              {undoState === "running" && (
                <Box sx={{ mt: 3, maxWidth: 360, mx: "auto" }}>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                    {Locale.label("run.undoing", "Undoing import... {done}/{total}", { done: undoProgress.done, total: undoProgress.total })}
                  </Typography>
                  <LinearProgress variant="determinate" value={undoProgress.total ? Math.round((undoProgress.done / undoProgress.total) * 100) : 0} sx={{ height: 8, borderRadius: 4 }} />
                </Box>
              )}

              {undone && (
                <Alert severity="success" sx={{ mt: 3 }}>{Locale.label("run.undone", "Tracked records are back as they were. Check the database counts and any custom fields.")}</Alert>
              )}
            </CardContent>
          </Card>
        )}

        <Dialog open={confirmUndo} onClose={() => setConfirmUndo(false)}>
          <DialogTitle>{Locale.label("run.undoTitle", "Undo this import?")}</DialogTitle>
          <DialogContent>
            <DialogContentText>
              {Locale.label("run.undoConfirm", "This deletes {created} created records and restores {merged} merged profiles. Continue only if they have not been edited or rolled back in B1Admin.", { created: props.undoCount - (props.mergeCount || 0), merged: props.mergeCount || 0 })}
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setConfirmUndo(false)}>{Locale.label("run.cancel", "Cancel")}</Button>
            <Button onClick={runUndo} color="error" variant="contained">{props.mergeCount ? Locale.label("run.undoChanges", "Undo changes") : Locale.label("run.deleteRecords", "Delete records")}</Button>
          </DialogActions>
        </Dialog>
      </>
    );
  };

  return (
    <Box>
      <Typography variant="h2" sx={{ mb: 0.5 }}>
        {props.isExporting ? Locale.label("run.titleRunning", "Transfer in Progress") : Locale.label("run.titleDone", "Transfer Results")}
      </Typography>
      {props.dataExportSource && getExportSteps()}
    </Box>
  );
};
