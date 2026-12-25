import React, { useState, useEffect } from "react";
import { Box, Typography, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Select, MenuItem, Button, Alert, Chip, TextField } from "@mui/material";
import { FieldMapping as FieldMappingType, b1PeopleFields } from "../types";
import type { SheetRow } from "../helpers/UploadHelper";
import { Sentence } from "./Sentence";
import { Locale } from "../helpers/Locale";

interface Props {
  columns: string[];
  sampleData: SheetRow[];
  onConfirm: (mappings: FieldMappingType[], formName: string) => void;
  onBack: () => void;
}

// A phone has room for the column and its field only.
const sampleColumn = { display: { xs: "none", sm: "table-cell" } };

const autoDetectMapping = (column: string): string => {
  const col = column.toLowerCase().trim().replace(/[_-]+/g, " ");
  const map: Record<string, string> = {
    "first name": "name.first",
    "given name": "name.first",
    "surname": "name.last",
    "familyname": "name.last",
    "preferred name": "name.nick",
    "cellphone": "contactInfo.mobilePhone",
    "mobilephone": "contactInfo.mobilePhone",
    "emailaddress": "contactInfo.email",
    "primary email": "contactInfo.email",
    "e mail": "contactInfo.email",
    "firstname": "name.first",
    "first": "name.first",
    "last name": "name.last",
    "lastname": "name.last",
    "last": "name.last",
    "middle name": "name.middle",
    "middlename": "name.middle",
    "middle": "name.middle",
    "nickname": "name.nick",
    "nick name": "name.nick",
    "prefix": "name.prefix",
    "title": "name.prefix",
    "name prefix": "name.prefix",
    "suffix": "name.suffix",
    "name suffix": "name.suffix",
    "email": "contactInfo.email",
    "e-mail": "contactInfo.email",
    "email address": "contactInfo.email",
    "home phone": "contactInfo.homePhone",
    "homephone": "contactInfo.homePhone",
    "phone": "contactInfo.homePhone",
    "mobile": "contactInfo.mobilePhone",
    "mobile phone": "contactInfo.mobilePhone",
    "cell": "contactInfo.mobilePhone",
    "cell phone": "contactInfo.mobilePhone",
    "work phone": "contactInfo.workPhone",
    "workphone": "contactInfo.workPhone",
    "address": "contactInfo.address1",
    "address line": "contactInfo.address1",
    "address line 1": "contactInfo.address1",
    "street": "contactInfo.address1",
    "address1": "contactInfo.address1",
    "address line 2": "contactInfo.address2",
    "address2": "contactInfo.address2",
    "apt": "contactInfo.address2",
    "city": "contactInfo.city",
    "state": "contactInfo.state",
    "province": "contactInfo.state",
    "zip": "contactInfo.zip",
    "zip code": "contactInfo.zip",
    "zipcode": "contactInfo.zip",
    "postal code": "contactInfo.zip",
    "postal": "contactInfo.zip",
    "birth date": "birthDate",
    "birthdate": "birthDate",
    "birthday": "birthDate",
    "dob": "birthDate",
    "date of birth": "birthDate",
    "anniversary": "anniversary",
    "anniversary date": "anniversary",
    "wedding anniversary": "anniversary",
    "wedding date": "anniversary",
    "gender": "gender",
    "sex": "gender",
    "marital status": "maritalStatus",
    "marital": "maritalStatus",
    "membership status": "membershipStatus",
    "status": "membershipStatus",
    "member status": "membershipStatus",
    "family": "householdName",
    "family name": "householdName",
    "household": "householdName",
    "household name": "householdName",
    "household role": "householdRole",
    "family role": "householdRole",
    "family position": "householdRole",
    "grade": "grade",
    "school grade": "grade",
    "name tag notes": "nametagNotes",
    "nametag notes": "nametagNotes",
    "medical notes": "nametagNotes",
    "allergies": "nametagNotes",
    "group": "groupName",
    "group name": "groupName",
    "tag": "groupName",
    "ministry": "groupName"
  };
  return map[col] || "";
};

export const FieldMappingUI: React.FC<Props> = ({ columns, sampleData, onConfirm, onBack }) => {
  const [mappings, setMappings] = useState<FieldMappingType[]>([]);
  const [formName, setFormName] = useState<string>("Imported Data");

  useEffect(() => {
    const initial = columns.map(col => ({
      sourceColumn: col,
      targetField: autoDetectMapping(col)
    }));
    setMappings(initial);
  }, [columns]);

  const handleChange = (index: number, value: string) => {
    const updated = [...mappings];
    const current = updated[index];
    // Default the custom field name to the column header, which usually matches the B1 field name.
    const customFieldName = value === "personField" ? (current.customFieldName ?? current.sourceColumn) : current.customFieldName;
    updated[index] = { ...current, targetField: value, customFieldName };
    setMappings(updated);
  };

  const handleCustomFieldNameChange = (index: number, value: string) => {
    const updated = [...mappings];
    updated[index] = { ...updated[index], customFieldName: value };
    setMappings(updated);
  };

  const fields = b1PeopleFields();
  const mappedCount = mappings.filter(m => m.targetField !== "").length;
  const targets = mappings.map(m => m.targetField).filter(key => key && key !== "formAnswer" && key !== "personField");
  const conflict = targets.length !== new Set(targets).size;
  const hasName = mappings.some(m => m.targetField === "name.first" || m.targetField === "name.last");
  const hasFormAnswers = mappings.some(m => m.targetField === "formAnswer");
  const formNameValid = !hasFormAnswers || formName.trim().length > 0;
  const hasPersonFields = mappings.some(m => m.targetField === "personField");
  const personFieldsValid = mappings.every(m => m.targetField !== "personField" || !!m.customFieldName?.trim());

  return (
    <Box>
      <Typography variant="h2" sx={{ mb: 0.5 }}>
        {Locale.label("mapping.title", "Map Your Fields")}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {Locale.label("mapping.subtitle", "Map each column from your file to the corresponding B1 field. We auto-detected {count} mappings — review and adjust as needed.", { count: mappedCount })}
      </Typography>

      {conflict && <Alert severity="error">{Locale.label("mapping.conflict", "Multiple columns map to the same field. Choose one to keep.")}</Alert>}
      {mappedCount < mappings.length && <Alert severity="info" sx={{ mb: 2 }}>{Locale.label("mapping.skipped", "Skipped columns · {columns}", { columns: mappings.filter(m => !m.targetField).map(m => m.sourceColumn).join(", ") })}</Alert>}
      {!hasName && mappings.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {Locale.label("mapping.nameRequired", "Please map at least a First Name or Last Name field to proceed.")}
        </Alert>
      )}

      {hasFormAnswers && (
        <Box sx={{ mb: 2, p: 2, bgcolor: "background.default", borderRadius: 1, maxWidth: 500 }}>
          <Typography variant="body2" sx={{ mb: 1 }}>
            <Sentence text={Locale.label("mapping.formHelp", "Columns mapped to {slot} will be saved as a form attached to each person. Give the form a name:")}><strong>{Locale.label("mapping.formAnswer", "Form Answer")}</strong></Sentence>
          </Typography>
          <TextField
            size="small"
            fullWidth
            label={Locale.label("mapping.formName", "Form Name")}
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            error={!formNameValid}
            helperText={!formNameValid ? Locale.label("mapping.formNameRequired", "Form name is required") : ""}
          />
        </Box>
      )}

      {hasPersonFields && (
        <Alert severity="info" sx={{ mb: 2 }}>
          <Sentence text={Locale.label("mapping.customHelp", "Columns mapped to {slot} are matched by name to your church's custom fields in B1 when you upload. Enter each field's name exactly as it appears in B1 (capitalization doesn't matter). Fields or values that can't be matched are skipped and listed when the import finishes.")}><strong>{Locale.label("mapping.customField", "Custom Field")}</strong></Sentence>
        </Alert>
      )}

      <TableContainer sx={{ maxHeight: 400, mb: 2 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 600 }}>{Locale.label("mapping.yourColumn", "Your Column")}</TableCell>
              <TableCell sx={{ ...sampleColumn, fontWeight: 600 }}>{Locale.label("mapping.sample", "Sample Data")}</TableCell>
              <TableCell sx={{ fontWeight: 600 }}>{Locale.label("mapping.mapsTo", "Maps To")}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {mappings.map((mapping, i) => (
              <TableRow key={mapping.sourceColumn}>
                <TableCell>
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>{mapping.sourceColumn}</Typography>
                </TableCell>
                <TableCell sx={sampleColumn}>
                  <Chip
                    label={sampleData.map(row => String(row[mapping.sourceColumn] ?? "")).find(Boolean) || "—"}
                    size="small"
                    variant="outlined"
                    sx={{ maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis" }}
                  />
                </TableCell>
                <TableCell>
                  <Select
                    size="small"
                    value={mapping.targetField}
                    onChange={(e) => handleChange(i, e.target.value)}
                    sx={{ width: { xs: 170, sm: 200 } }}
                    displayEmpty
                  >
                    {fields.map(f => (
                      <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>
                    ))}
                  </Select>
                  {mapping.targetField === "personField" && (
                    <TextField
                      size="small"
                      label={Locale.label("mapping.b1Field", "B1 field name")}
                      value={mapping.customFieldName ?? ""}
                      onChange={(e) => handleCustomFieldNameChange(i, e.target.value)}
                      error={!mapping.customFieldName?.trim()}
                      helperText={!mapping.customFieldName?.trim() ? Locale.label("mapping.b1FieldRequired", "Field name is required") : ""}
                      sx={{ ml: { xs: 0, sm: 1 }, mt: { xs: 1, sm: 0 }, width: { xs: 170, sm: 200 } }}
                    />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Box sx={{ mt: 3, display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 1 }}>
        <Button variant="outlined" onClick={onBack}>{Locale.label("mapping.back", "Choose another file")}</Button>
        <Button
          variant="contained"
          disabled={conflict || !hasName || !formNameValid || !personFieldsValid}
          onClick={() => onConfirm(mappings, formName.trim())}
        >
          {Locale.label("mapping.confirm", "Confirm Mapping & Import ({count} fields mapped)", { count: mappedCount })}
        </Button>
      </Box>
    </Box>
  );
};
