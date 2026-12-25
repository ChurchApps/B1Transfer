import { Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import { ImportDataInterface } from "../helpers/ImportHelper";
import { DisplayBox } from "@churchapps/apphelper";
import { countRows } from "../helpers/MigrationReview";
import { categoryName } from "../helpers/Names";
import { Locale } from "../helpers/Locale";

interface Props {
  importData: ImportDataInterface;
  b1Data: ImportDataInterface;
}

export const FinalCountPreview = (props: Props) => {
  const toAdd = countRows(props.importData);
  const current = countRows(props.b1Data);
  const keys = Object.keys(toAdd).filter(key => toAdd[key]);
  if (!keys.length) return null;

  const getRows = () => keys.map(key => (
    <TableRow key={key}>
      <TableCell>{categoryName(key)}</TableCell>
      <TableCell>{current[key] || 0}</TableCell>
      <TableCell>{toAdd[key]}</TableCell>
      <TableCell>{(current[key] || 0) + toAdd[key]}</TableCell>
    </TableRow>
  ));

  const getTable = () => (
    <TableContainer sx={{ mt: 1, bgcolor: "background.paper", border: 1, borderColor: "grey.300", borderRadius: 2 }}>
      <Table size="small" sx={{ "& th, & td": { px: "12px !important" } }}>
        <TableHead>
          <TableRow>
            <TableCell>{Locale.label("columns.category", "Category")}</TableCell>
            <TableCell>{Locale.label("columns.current", "Current")}</TableCell>
            <TableCell>{Locale.label("columns.toAdd", "To Add")}</TableCell>
            <TableCell>{Locale.label("columns.total", "Total")}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>{getRows()}</TableBody>
      </Table>
    </TableContainer>
  );

  return (
    <DisplayBox headerIcon="" headerText={Locale.label("finalCount.title", "Final Count")}>
      {Locale.label("finalCount.help", "Estimated additions after exclusions and linking")}
      {getTable()}
    </DisplayBox>
  );
};
