import { Alert, Box } from "@mui/material";
import { comparePeople, reviewLinks } from "../helpers/MigrationReview";
import type { ReactElement } from "react";
import { Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import { ImportDataInterface } from "../helpers/ImportHelper";
import { DisplayBox } from "@churchapps/apphelper";

interface Props {
  importData: ImportDataInterface;
  b1Data: ImportDataInterface;
}

export const FinalCountPreview = (props: Props) => {
  const camelCaseToWords = (str: string) => {
    const spacedString = str.replace(/([A-Z])/g, " $1");
    const capitalisedString = spacedString.charAt(0).toUpperCase() + spacedString.slice(1);
    return capitalisedString;
  };

  const matches = comparePeople(props.importData.people, props.b1Data.people);
  const warnings = reviewLinks(props.importData);

  const getRows = () => {
    const rows: ReactElement[] = [];
    const keys = Object.keys({ ...props.b1Data, ...props.importData });
    keys.forEach((key, index) => {
      // Optional categories (custom fields) can be missing from either side.
      const b1Data = props.b1Data[key as keyof ImportDataInterface] || [];
      const importData = props.importData[key as keyof ImportDataInterface] || [];
      const total = b1Data.length + importData.length;
      rows.push(
        <TableRow key={index}>
          <TableCell>{camelCaseToWords(key)}</TableCell>
          <TableCell>{b1Data.length}</TableCell>
          <TableCell>{importData.length}</TableCell>
          <TableCell>{total}</TableCell>
        </TableRow>
      );
    });
    return rows;
  };

  const getTable = () => (
    <TableContainer sx={{ bgcolor: "background.paper", border: 1, borderColor: "grey.300", borderRadius: 2 }}>
      <Table>
        <TableHead>
          <TableRow>
            <TableCell>Category</TableCell>
            <TableCell>Current</TableCell>
            <TableCell>To Add</TableCell>
            <TableCell>Total</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>{getRows()}</TableBody>
      </Table>
    </TableContainer>
  );

  return (
    <DisplayBox headerIcon="" headerText="Final Count">
      <Box sx={{ mb: 2 }}>
        {warnings.length > 0 && <Alert severity="warning" sx={{ mb: 1 }}>
          <strong>Check these links before importing</strong>
          <ul>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
          Restore omitted categories or correct the source file to avoid losing relationships.
        </Alert>}
        {matches.length > 0 && <Alert severity="warning" sx={{ mb: 1 }}>
          <strong>{matches.length} incoming people share contact details with existing records.</strong> Shared contact details can also indicate family members. This import creates new people without merging records.
          <details>
            <summary>Review possible duplicates</summary>
            <ol>{matches.slice(0, 100).map(match => <li key={match.number} value={match.number}>{match.name} ({match.reason})</li>)}</ol>
            {matches.length > 100 && "Only the first 100 matches are shown."}
          </details>
        </Alert>}
        Counts are estimates based on the categories you selected.
      </Box>
      {getTable()}
    </DisplayBox>
  );
};
