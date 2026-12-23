import { useMemo, useState } from "react";
import { Alert, Box, Button, Stack, TextField, Typography } from "@mui/material";
import { candidates, Decisions, display, fillBlanks } from "../helpers/Plan";
import type { ImportPersonInterface as Person } from "../helpers/ImportHelper";

function Comparison({ incoming, existing }: { incoming: Person, existing: Person }) {
  const entries = (p: Person) => [
    display(p), p.contactInfo?.email, p.contactInfo?.mobilePhone, p.contactInfo?.homePhone, p.contactInfo?.workPhone, String(p.birthDate || "").slice(0, 10), p.contactInfo?.address1, p.householdId || p.householdKey
  ];
  const left = entries(incoming);
  const right = entries(existing);
  return <Box sx={{ display: "grid", gridTemplateColumns: "minmax(70px, 1fr) repeat(2, minmax(0, 2fr))", fontSize: 14, my: 1, "& > *": { p: 1, borderBottom: 1, borderColor: "divider" } }}>
    <strong>Field</strong><strong>Incoming</strong><strong>Existing B1</strong>
    {[
      "Name", "Email", "Mobile", "Home", "Work", "Birthday", "Address", "Household"
    ].flatMap((field, i) => left[i] || right[i] ? [
      <Box key={field} color="text.secondary">{field}</Box>,
      <Box key={field + "-in"} sx={{ bgcolor: left[i] && !right[i] && i > 0 && i < 6 ? "action.hover" : undefined }}>{left[i] || "—"}</Box>,
      <Box key={field + "-out"}>{right[i] || "—"}</Box>
    ] : [])}
  </Box>;
}

function profile(p: Person) {
  return [display(p), p.contactInfo?.email, p.contactInfo?.mobilePhone, String(p.birthDate || "").slice(0, 10), p.contactInfo?.address1, p.householdId || p.householdKey].filter(Boolean).join(" · ");
}

export function MatchReview({ incoming, existing, choices, change }: {
  incoming: Person[], existing: Person[], choices: Decisions, change: (value: Decisions) => void
}) {
  const matches = useMemo(() => candidates(incoming, existing), [incoming, existing]);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const rows = matches.filter(m => !search || profile(m.person).toLowerCase().includes(search.toLowerCase()));
  const strong = matches.filter(({ matches }) => matches.length === 1 && !matches[0].conflict && matches[0].reasons.includes("name") && matches[0].reasons.some(r => ["email", "mobile"].includes(r)));
  if (!matches.length) return null;
  return <Box sx={{ my: 2 }}>
    <Alert severity="warning">{matches.length} possible matches. By default each incoming person creates a separate record. Check shared family contacts and birthdays before linking.</Alert>
    <details>
      <summary>Review possible duplicates</summary>
      <Typography sx={{ my: 1 }}>Link keeps the B1 profile and household, and new relatives and pickup contacts join that household. Merge also fills missing phone, email and birthday fields.
            Both omit incoming custom field values for that person. Skip excludes their related records, including gifts. Undo checks that merged fields have not changed before restoring them.</Typography>
      <Stack direction="row" flexWrap="wrap" gap={1}>
        <TextField label="Find incoming person" size="small" value={search} onChange={e => { setSearch(e.target.value); setOffset(0); }} />
        <Button disabled={!strong.length} onClick={() => {
          const next = new Map(choices);
          strong.forEach(m => next.set(m.person.importKey, { action: "link", existing: m.matches[0].other }));
          change(next);
        }}>Link all unique name and contact matches ({strong.length})</Button>
        <Button onClick={() => change(new Map())}>Reset all</Button>
      </Stack>
      {rows.slice(offset, offset + 10).map(({ person, i, matches }) => {
        const key = person.importKey;
        const decision = choices.get(key);
        return <Box key={i} sx={{ py: 2, borderBottom: 1, borderColor: "divider", overflowWrap: "anywhere" }}>
          <Typography fontWeight={600}>Incoming #{i + 1} · {profile(person)}</Typography>
          <Button variant={!decision ? "contained" : "text"} onClick={() => { const next = new Map(choices); next.delete(key); change(next); }}>Keep both</Button>
          <Button variant={decision?.action === "skip" ? "contained" : "text"} onClick={() => change(new Map(choices).set(key, { action: "skip" }))}>Skip and exclude related records</Button>
          {matches.map(({ other, reasons, conflict }) => <Box key={other.id} sx={{ mt: 1 }}>
            <Typography variant="subtitle2" color={conflict ? "warning.main" : "text.secondary"}>Matched on {reasons.join(", ")}{conflict && " · birthday conflict"}</Typography>
            <Comparison incoming={person} existing={other} />
            {(["link", "merge"] as const).map(action => <Button key={action} variant={decision?.action === action && decision.existing.id === other.id ? "contained" : "text"} onClick={() => change(new Map(choices).set(key, { action, existing: other }))}>
              {action === "link" ? "Link existing" : "Merge blank fields"}
            </Button>)}
            {decision?.action === "merge" && decision.existing.id === other.id && <Alert severity="info">After merge · {profile(fillBlanks(other, person))}</Alert>}
          </Box>)}
        </Box>;
      })}
      <Button disabled={!offset} onClick={() => setOffset(offset - 10)}>Previous</Button>
      <Button disabled={offset + 10 >= rows.length} onClick={() => setOffset(offset + 10)}>Next matches</Button>
    </details>
  </Box>;
}
