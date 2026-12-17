import { useState } from "react";
import { Alert, Button, Card, CardContent, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import getB1Data from "../helpers/ImportHelpers/ImportB1DbHelper";
import { countRows, reconcile, Snapshot } from "../helpers/MigrationReview";

export function Reconciliation({ snapshot, batchId }: { snapshot: Snapshot, batchId?: string }) {
  const [report, setReport] = useState<{ checked: string, rows: ReturnType<typeof reconcile> }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const compare = async () => {
    setReport(undefined);
    setError(false);
    setBusy(true);
    try {
      const rows = reconcile(snapshot, countRows(await getB1Data()));
      setReport({ checked: new Date().toISOString(), rows });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const download = () => {
    const json = JSON.stringify({ batchId, started: snapshot.started, ...report }, null, 2);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    link.download = "b1-transfer-counts.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return (
    <Card sx={{ mt: 3 }}>
      <CardContent>
        <Typography variant="h3">Reconcile database counts</Typography>
        <Typography variant="body2" sx={{ my: 1 }}>
          Compare the selected rows with changes since the destination preview. Updates, generated records and other users’ changes can affect totals. Matching counts alone cannot verify individual records.
        </Typography>
        <Button disabled={busy} onClick={compare}>{busy ? "Checking…" : "Check database counts"}</Button>
        {error && <Alert severity="warning">Could not read the current counts. Retry this check without repeating the import.</Alert>}
        {report && <>
          <Alert severity={report.rows.some(row => row.difference) ? "warning" : "success"}>
            {report.rows.some(row => row.difference) ? "Review differences before making any further changes." : "Net changes match the selected counts."}
          </Alert>
          <TableContainer>
            <Table size="small" aria-label="Database reconciliation">
              <TableHead><TableRow>{["Category", "Before", "Selected", "Current", "Change", "Difference"].map(title => <TableCell key={title}>{title}</TableCell>)}</TableRow></TableHead>
              <TableBody>
                {report.rows.map(row => <TableRow key={row.category} sx={{ bgcolor: row.difference ? "action.hover" : undefined }}>
                  {Object.entries(row).map(([key, value]) => <TableCell key={key}>{value}</TableCell>)}
                </TableRow>)}
              </TableBody>
            </Table>
          </TableContainer>
          <Button onClick={download}>Download count report</Button>
        </>}
      </CardContent>
    </Card>
  );
}
