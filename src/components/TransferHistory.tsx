import { Box, Button, Typography } from "@mui/material";
import { useState } from "react";
import { key, read } from "../helpers/History";

export function TransferHistory() {
  const [entries, setEntries] = useState(read);
  if (!entries.length) return null;
  return <Box component="details" sx={{ mt: 2 }}>
    <summary>Recent activity on this browser ({entries.length})</summary>
    <Typography variant="body2" color="text.secondary">All accounts on this browser share this list. Check B1Admin batches for rollback options.</Typography>
    {entries.map((entry, i) => <Box key={i} sx={{ py: 1, borderBottom: 1, borderColor: "divider" }}>
      {new Date(entry.date).toLocaleString()} · {entry.from} → {entry.to} · {entry.result}
    </Box>)}
    <Button onClick={() => { localStorage.removeItem(key); setEntries([]); }}>Clear activity</Button>
  </Box>;
}
