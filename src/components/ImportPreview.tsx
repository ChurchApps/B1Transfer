import React, { useMemo, useCallback } from "react";
import { Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, Tab, Alert, Box, Typography, Chip, Stack } from "@mui/material";
import { Warning } from "@mui/icons-material";
import { ImportHelper, DateHelper, CurrencyHelper } from ".";
import { ImportGroupInterface, ImportPersonInterface, ImportDonationBatchInterface, ImportFundInterface, ImportDataInterface } from "../helpers/ImportHelper";
import { Locale } from "../helpers/Locale";

interface Props { importData: ImportDataInterface, triggerRender: number }

// A church can have hundreds of thousands of gifts, more rows than a page can hold.
const MAX_ROWS = 500;
const MoreRows = ({ total }: { total: number }) => total > MAX_ROWS
  ? <Typography variant="body2" sx={{ p: 2, color: "text.secondary" }}>{Locale.label("preview.moreRows", "This list shows the start of {count} records. All of them are included in the transfer.", { count: total.toLocaleString() })}</Typography>
  : null;

// Dates are stored as midnight UTC, which is still the day before in the Americas.
const prettyDay = (date: Date | string) => {
  const day = ImportHelper.toDateOnly(date);
  return day ? DateHelper.prettyDate(new Date(day + "T00:00:00")) : "";
};

function countBy<T>(rows: T[], keyOf: (row: T) => string) {
  const counts = new Map<string, number>();
  rows.forEach(row => counts.set(keyOf(row), (counts.get(keyOf(row)) || 0) + 1));
  return counts;
}

const contentType = (type: string) => {
  switch (type) {
    case "person": return Locale.label("preview.contentPerson", "person");
    case "group": return Locale.label("preview.contentGroup", "group");
    default: return type;
  }
};

export const ImportPreview: React.FC<Props> = React.memo((props) => {
  const [activeTab, setActiveTab] = React.useState("people");

  const handleTabChange = useCallback((_event: React.SyntheticEvent, newValue: string) => {
    setActiveTab(newValue);
  }, []);

  const peopleTableRows = useMemo(() => {
    const members = new Map(props.importData.households.map((h): [string, ImportPersonInterface[]] => [h.importKey, []]));
    const alone: ImportPersonInterface[] = [];
    props.importData.people.forEach(p => (members.get(p.householdKey) || alone).push(p));

    const rows: React.ReactElement[] = [];
    const addPerson = (person: ImportPersonInterface) => {
      if (rows.length < MAX_ROWS) {
        rows.push(
          <TableRow key={`person-${person.importKey}`}>
            <TableCell>{person.photo && <img src={person.photo} className="personPhoto" alt={Locale.label("preview.photoAlt", "person")} />}</TableCell>
            <TableCell>{person.name.first}</TableCell>
            <TableCell>{person.name.last}</TableCell>
          </TableRow>
        );
      }
    };
    for (const household of props.importData.households) {
      if (rows.length >= MAX_ROWS) break;
      rows.push(
        <TableRow key={`household-${household.importKey}`}>
          <TableCell colSpan={3}>
            <i>{Locale.label("preview.household", "{name} Household", { name: household.name })}</i>
          </TableCell>
        </TableRow>
      );
      members.get(household.importKey).forEach(addPerson);
    }
    alone.forEach(addPerson);
    return rows;
  }, [props.importData.households, props.importData.people]);

  const getPeopleTable = useMemo(() => (
    <TableContainer sx={{ bgcolor: "background.paper" }}>
      <Table>
        <TableHead>
          <TableRow>
            <TableCell>{Locale.label("columns.photo", "Photo")}</TableCell>
            <TableCell>{Locale.label("columns.firstName", "First Name")}</TableCell>
            <TableCell>{Locale.label("columns.lastName", "Last Name")}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>{peopleTableRows}</TableBody>
      </Table>
      <MoreRows total={props.importData.people.length} />
    </TableContainer>
  ), [peopleTableRows, props.importData.people.length]);

  const getGroupsTable = useMemo(() => {
    if (props.importData.groups.length === 0) {
      return (
        <Box sx={{ textAlign: "center", py: 8, color: "text.secondary" }}>
          <Typography variant="body1">{Locale.label("preview.noGroups", "No groups will be imported")}</Typography>
        </Box>
      );
    }

    const { campuses, services, serviceTimes, groupServiceTimes } = props.importData;
    const memberCounts = countBy(props.importData.groupMembers, m => m.groupKey);
    const memberText = (count = 0) => count === 1 ? Locale.label("preview.member", "1 member") : Locale.label("preview.members", "{count} members", { count });
    const timesByGroup = new Map<string, string[]>();
    groupServiceTimes.forEach(t => timesByGroup.set(t.groupKey, [...(timesByGroup.get(t.groupKey) || []), t.serviceTimeKey]));

    const rows = props.importData.groups.slice(0, MAX_ROWS).flatMap(group => (timesByGroup.get(group.importKey) || [""]).map(timeKey => {
      const time = serviceTimes.find(t => t.importKey === timeKey);
      const service = time && services.find(s => s.importKey === time.serviceKey);
      const campus = service && campuses.find(c => c.importKey === service.campusKey);
      return (
        <TableRow key={`${group.importKey}-${timeKey}`}>
          <TableCell>{campus?.name}</TableCell>
          <TableCell>{service?.name}</TableCell>
          <TableCell>{time?.name}</TableCell>
          <TableCell>{group.categoryName}</TableCell>
          <TableCell>{group.name}</TableCell>
          <TableCell>{memberText(memberCounts.get(group.importKey))}</TableCell>
        </TableRow>
      );
    }));

    return (
      <TableContainer sx={{ bgcolor: "background.paper" }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{Locale.label("columns.campus", "Campus")}</TableCell>
              <TableCell>{Locale.label("columns.service", "Service")}</TableCell>
              <TableCell>{Locale.label("columns.time", "Time")}</TableCell>
              <TableCell>{Locale.label("columns.category", "Category")}</TableCell>
              <TableCell>{Locale.label("columns.group", "Group")}</TableCell>
              <TableCell>{Locale.label("columns.members", "Members")}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>{rows}</TableBody>
        </Table>
        <MoreRows total={props.importData.groups.length} />
      </TableContainer>
    );
  }, [props.importData.groups, props.importData.campuses, props.importData.services, props.importData.serviceTimes, props.importData.groupServiceTimes, props.importData.groupMembers]);

  const getAttendanceTable = useMemo(() => {
    if (props.importData.sessions.length === 0) {
      return (
        <Box sx={{ textAlign: "center", py: 8, color: "text.secondary" }}>
          <Typography variant="body1">{Locale.label("preview.noAttendance", "No attendance records will be imported")}</Typography>
        </Box>
      );
    }

    const visitCounts = countBy(props.importData.visitSessions, v => v.sessionKey);
    const rows = props.importData.sessions.slice(0, MAX_ROWS).map((session, index) => {
      const group: ImportGroupInterface = ImportHelper.getByImportKey(props.importData.groups, session.groupKey);

      return (
        <TableRow key={`session-${session.importKey || index}`}>
          <TableCell>{prettyDay(session.sessionDate)}</TableCell>
          <TableCell>{group?.name}</TableCell>
          <TableCell>{visitCounts.get(session.importKey) || 0}</TableCell>
        </TableRow>
      );
    });

    return (
      <TableContainer sx={{ bgcolor: "background.paper" }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>{Locale.label("columns.date", "Date")}</TableCell>
              <TableCell>{Locale.label("columns.group", "Group")}</TableCell>
              <TableCell>{Locale.label("names.visits", "Visits")}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>{rows}</TableBody>
        </Table>
        <MoreRows total={props.importData.sessions.length} />
      </TableContainer>
    );
  }, [props.importData.sessions, props.importData.groups, props.importData.visitSessions]);

  const getDonationsTable = useMemo(() => {
    if (props.importData.donations.length === 0) {
      return (
        <Box sx={{ textAlign: "center", py: 8, color: "text.secondary" }}>
          <Typography variant="body1">{Locale.label("preview.noDonations", "No donations will be imported")}</Typography>
        </Box>
      );
    }

    const rows = props.importData.donations.slice(0, MAX_ROWS).map((donation, index) => {
      const batch: ImportDonationBatchInterface = ImportHelper.getByImportKey(props.importData.batches, donation.batchKey);
      const fund: ImportFundInterface = ImportHelper.getByImportKey(props.importData.funds, donation.fundKey);
      const person: ImportPersonInterface = ImportHelper.getByImportKey(props.importData.people, donation.personKey);
      const personName = person ? `${person.name.first} ${person.name.last}` : "";

      return (
        <TableRow key={`donation-${donation.importKey || index}`}>
          <TableCell>{prettyDay(donation.donationDate)}</TableCell>
          <TableCell>{batch?.name}</TableCell>
          <TableCell>{personName}</TableCell>
          <TableCell>{fund?.name}</TableCell>
          <TableCell>{CurrencyHelper.formatCurrency(donation.amount)}</TableCell>
        </TableRow>
      );
    });

    return (
      <TableContainer sx={{ bgcolor: "background.paper" }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>{Locale.label("columns.date", "Date")}</TableCell>
              <TableCell>{Locale.label("columns.batch", "Batch")}</TableCell>
              <TableCell>{Locale.label("records.person", "Person")}</TableCell>
              <TableCell>{Locale.label("columns.fund", "Fund")}</TableCell>
              <TableCell>{Locale.label("columns.amount", "Amount")}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>{rows}</TableBody>
        </Table>
        <MoreRows total={props.importData.donations.length} />
      </TableContainer>
    );
  }, [props.importData.donations, props.importData.batches, props.importData.funds, props.importData.people]);

  const getFormsTable = useMemo(() => {
    if (props.importData.forms.length === 0) {
      return (
        <Box sx={{ textAlign: "center", py: 8, color: "text.secondary" }}>
          <Typography variant="body1">{Locale.label("preview.noForms", "No forms will be imported")}</Typography>
        </Box>
      );
    }

    const rows = props.importData.forms.map((form, index) => (
      <TableRow key={`form-${form.importKey || form.name || index}`}>
        <TableCell>{form.name}</TableCell>
        <TableCell>{contentType(form.contentType)}</TableCell>
      </TableRow>
    ));

    return (
      <TableContainer sx={{ bgcolor: "background.paper" }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>{Locale.label("columns.name", "Name")}</TableCell>
              <TableCell>{Locale.label("columns.contentType", "Content Type")}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>{rows}</TableBody>
        </Table>
      </TableContainer>
    );
  }, [props.importData.forms]);

  const validationWarnings = useMemo(() => {
    const warnings: string[] = [];
    const people = props.importData.people;

    const missingEmail = people.filter(p => !p.contactInfo?.email).length;
    if (missingEmail > 0) warnings.push(Locale.label("preview.missingEmail", "Missing email: {count}", { count: missingEmail }));

    const missingPhone = people.filter(p => !p.contactInfo?.mobilePhone && !p.contactInfo?.homePhone).length;
    if (missingPhone > 0) warnings.push(Locale.label("preview.missingPhone", "Missing phone number: {count}", { count: missingPhone }));

    const missingFirst = people.filter(p => !p.name?.first).length;
    if (missingFirst > 0) warnings.push(Locale.label("preview.missingFirst", "Missing first name: {count}", { count: missingFirst }));

    const nameMap = new Map<string, number>();
    people.forEach(p => {
      const key = `${(p.name?.first || "").toLowerCase()} ${(p.name?.last || "").toLowerCase()}`.trim();
      if (key) nameMap.set(key, (nameMap.get(key) || 0) + 1);
    });
    const dupeCount = Array.from(nameMap.values()).filter(c => c > 1).reduce((sum, c) => sum + c, 0);
    if (dupeCount > 0) warnings.push(Locale.label("preview.duplicates", "Same first and last name as someone else: {count}", { count: dupeCount }));

    const personKeys = new Set(people.map(p => p.importKey));
    const orphanMembers = props.importData.groupMembers.filter(gm => !personKeys.has(gm.personKey)).length;
    if (orphanMembers > 0) warnings.push(Locale.label("preview.orphanMembers", "Group members with no matching person: {count}", { count: orphanMembers }));

    return warnings;
  }, [props.importData.people, props.importData.groupMembers]);

  if (props.importData.people.length === 0) {
    return (
      <Alert severity="info">
        <strong>{Locale.label("preview.important", "Important:")}</strong> {Locale.label("preview.initialOnly", "This tool is designed to help you load your initial data into the system. Using it after you have been using B1 for a while is risky and may result in duplicated data.")}
      </Alert>
    );
  } else {
    return (
      <Box>
        {validationWarnings.length > 0 && (
          <Alert severity="warning" icon={<Warning />} sx={{ mb: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{Locale.label("preview.warnings", "Data Quality Warnings")}</Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {validationWarnings.map((w, i) => (
                <Chip key={i} label={w} size="small" color="warning" variant="outlined" />
              ))}
            </Stack>
          </Alert>
        )}

        <Box sx={{
          borderBottom: 1,
          borderColor: "divider",
          mb: 2
        }}>
          <Tabs
            value={activeTab}
            onChange={handleTabChange}
            variant="scrollable"
            scrollButtons="auto"
          >
            <Tab label={Locale.label("names.people", "People")} value="people" />
            <Tab label={Locale.label("names.groups", "Groups")} value="groups" />
            <Tab label={Locale.label("names.attendance", "Attendance")} value="attendance" />
            <Tab label={Locale.label("names.donations", "Donations")} value="donations" />
            <Tab label={Locale.label("names.forms", "Forms")} value="forms" />
          </Tabs>
        </Box>

        {activeTab === "people" && getPeopleTable}
        {activeTab === "groups" && getGroupsTable}
        {activeTab === "attendance" && getAttendanceTable}
        {activeTab === "donations" && getDonationsTable}
        {activeTab === "forms" && getFormsTable}
      </Box>
    );
  }
}, (prevProps, nextProps) =>
  (
    prevProps.importData === nextProps.importData
    && prevProps.triggerRender === nextProps.triggerRender
  ));
