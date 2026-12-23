import { Box, Button, Typography } from "@mui/material";
import { useState } from "react";
import { key, read } from "../helpers/History";
import { historyText } from "../helpers/Names";
import { Locale } from "../helpers/Locale";

export function TransferHistory() {
  const [entries, setEntries] = useState(read);
  if (!entries.length) return null;
  return <Box component="details" sx={{ mt: 2 }}>
    <summary>{Locale.label("history.title", "Recent activity on this browser ({count})", { count: entries.length })}</summary>
    <Typography variant="body2" color="text.secondary">{Locale.label("history.help", "All accounts on this browser share this list. Check B1Admin batches for rollback options.")}</Typography>
    {entries.map((entry, i) => <Box key={i} sx={{ py: 1, borderBottom: 1, borderColor: "divider" }}>
      {new Date(entry.date).toLocaleString()} · {historyText(entry.from)} → {historyText(entry.to)} · {historyText(entry.result)}
    </Box>)}
    <Button onClick={() => { localStorage.removeItem(key); setEntries([]); }}>{Locale.label("history.clear", "Clear activity")}</Button>
  </Box>;
}
