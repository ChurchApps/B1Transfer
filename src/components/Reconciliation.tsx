import { compareGiving, giving, totalName } from "../helpers/Giving";
import { verifyRecords } from "../helpers/Plan";
import { useState } from "react";
import { Alert, Button, Card, CardContent, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import getB1Data from "../helpers/ImportHelpers/ImportB1DbHelper";
import { countRows, reconcile, Snapshot } from "../helpers/MigrationReview";
import { categoryName } from "../helpers/Names";
import { Locale } from "../helpers/Locale";

export function Reconciliation({ snapshot, batchId }: { snapshot: Snapshot, batchId?: string }) {
  const [report, setReport] = useState<{ checked: string, financial: ReturnType<typeof compareGiving>, records: string[], rows: ReturnType<typeof reconcile> }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const compare = async () => {
    setReport(undefined);
    setError(false);
    setBusy(true);
    try {
      const current = await getB1Data();
      const rows = reconcile(snapshot, countRows(current));
      const financial = compareGiving(snapshot.beforeGiving, giving(snapshot.planned, true), giving(current, true));
      const records = verifyRecords(snapshot.planned, current);
      const people = new Map(current.people.map(p => [p.id, p]));
      snapshot.updates?.forEach((update, i) => {
        const saved = people.get(update.id);
        const keys = ["email", "mobilePhone", "homePhone", "workPhone"] as const;
        if (!saved || keys.some(k => (update.contactInfo?.[k] || "") !== (saved.contactInfo?.[k] || "")) || String(update.birthDate || "").slice(0, 10) !== String(saved.birthDate || "").slice(0, 10)) {
          records.push(Locale.label("issues.profileUpdate", "Profile update {number} missing or changed", { number: i + 1 }));
        }
      });
      setReport({ checked: new Date().toISOString(), financial, records, rows });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const discrepancy = report && (report.rows.some(r => r.difference) || report.records.length || report.financial.issues.length || report.financial.rows.some(r => r.difference));
  const download = () => {
    const json = JSON.stringify({ batchId, started: snapshot.started, merged: snapshot.merged, moneyUnit: "hundredths", ...report }, null, 2);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    link.download = "b1-transfer-counts.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return (
    <Card sx={{ mt: 3 }}>
      <CardContent>
        <Typography variant="h3">{Locale.label("verify.title", "Verify the transfer")}</Typography>
        <Typography variant="body2" sx={{ my: 1 }}>
          {Locale.label("verify.subtitle", "Compare the selected rows with changes since the destination preview. Updates, generated records and other users’ changes can affect totals. Matching counts alone cannot verify individual records.")}
        </Typography>
        <Button variant="outlined" disabled={busy} onClick={compare}>{busy ? Locale.label("verify.checking", "Checking…") : Locale.label("verify.check", "Check database counts")}</Button>
        {error && <Alert severity="warning" sx={{ mt: 2 }}>{Locale.label("verify.failed", "Could not read the current counts. Retry this check without repeating the import.")}</Alert>}
        {report && <>
          <Alert severity={discrepancy ? "warning" : "success"} sx={{ my: 2 }}>
            {discrepancy ? Locale.label("verify.differences", "Review differences before making any further changes.") : Locale.label("verify.agree", "Counts, checked relationships and giving totals agree. Review other fields separately.")}
          </Alert>
          {(!!report.financial.rows.length || !!report.financial.issues.length) && <details><summary>{Locale.label("verify.giving", "Giving by currency, year, donor, fund, batch and status")}</summary>
            {report.financial.issues.map((issue, i) => <div key={i}>{issue}</div>)}
            <TableContainer><Table size="small"><TableHead><TableRow>{[Locale.label("columns.category", "Category"), Locale.label("columns.expected", "Expected"), Locale.label("columns.change", "Change"), Locale.label("columns.difference", "Difference")].map(label => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead>
              <TableBody>{report.financial.rows.map(row => <TableRow key={row.category}>{Object.values(row).map((v, i) => <TableCell key={i}>{typeof v === "number" ? (v / 100).toFixed(2) : totalName(v)}</TableCell>)}</TableRow>)}</TableBody>
            </Table></TableContainer>
          </details>}
          {!!report.records.length && <Alert severity="warning">{Locale.label("verify.records", "Records to review: {count}. {list}", { count: report.records.length, list: report.records.slice(0, 8).join(". ") })}</Alert>}
          <TableContainer>
            <Table size="small" aria-label={Locale.label("verify.table", "Database reconciliation")}>
              <TableHead><TableRow>{[Locale.label("columns.category", "Category"), Locale.label("columns.before", "Before"), Locale.label("columns.selected", "Selected"), Locale.label("columns.current", "Current"), Locale.label("columns.change", "Change"), Locale.label("columns.difference", "Difference")].map(title => <TableCell key={title}>{title}</TableCell>)}</TableRow></TableHead>
              <TableBody>
                {report.rows.map(row => <TableRow key={row.category} sx={{ bgcolor: row.difference ? "action.hover" : undefined }}>
                  {Object.entries(row).map(([key, value]) => <TableCell key={key}>{typeof value === "string" ? categoryName(value) : value}</TableCell>)}
                </TableRow>)}
              </TableBody>
            </Table>
          </TableContainer>
          <Button onClick={download}>{Locale.label("verify.download", "Download count report")}</Button>
          <Typography variant="caption" display="block" color="text.secondary">{Locale.label("verify.downloadHelp", "The JSON includes record identifiers and giving totals in hundredths. Store it privately.")}</Typography>
        </>}
      </CardContent>
    </Card>
  );
}
