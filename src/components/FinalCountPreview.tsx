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

  const getRows = () => {
    const rows: ReactElement[] = [];
    const keys = Object.keys({ ...props.b1Data, ...props.importData }).filter(key => key !== "omissions");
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
      Estimated additions after exclusions and linking
      {getTable()}
    </DisplayBox>
  );
};
