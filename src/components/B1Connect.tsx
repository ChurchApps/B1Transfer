import React, { useState } from "react";
import { Alert, Box, Button, FormControlLabel, Radio, RadioGroup, Stack, TextField, Typography } from "@mui/material";
import { CheckCircle } from "@mui/icons-material";
import { LoginPage } from "@churchapps/apphelper/login";
import UserContext from "../UserContext";
import { HOSTED, Server, type B1Server } from "../helpers/Server";
import { ConnectedChurch, connectedChurch, forgetSignIn, isSameChurch, savedJwt, signOut } from "../helpers/Session";
import { resolveSsoJwt } from "../helpers";
import { Locale } from "../helpers/Locale";

type Choice = "builtIn" | "hosted" | "custom";

interface Props {
  title: string;
  // The church the data came from, which cannot also be where it goes.
  exclude?: ConnectedChurch;
  // A file is loaded, and a sign-in that leaves the page would lose it.
  keepPage?: boolean;
  onDisconnect?: () => void;
  children?: React.ReactNode;
}

const currentChoice = (): Choice => {
  if (Server.isBuiltIn) return "builtIn";
  return Server.current.api === HOSTED.api ? "hosted" : "custom";
};

// Picks the B1 server, signs in to it and shows which church is connected. Children appear once one is.
export const B1Connect = (props: Props) => {
  const context = React.useContext(UserContext);
  const [choice, setChoice] = useState<Choice>(currentChoice);
  const [address, setAddress] = useState(() => (currentChoice() === "custom" ? Server.current.api : Server.savedAddress));
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const request = React.useRef(0);
  const church = connectedChurch(context);

  // Covers a sign-in that finished without asking to leave the page.
  React.useEffect(() => { if (church && !Server.isBuiltIn) forgetSignIn(); }, [church?.api, church?.id]);

  const disconnect = (server?: B1Server) => {
    signOut(context, server);
    setAttempt(n => n + 1);
    props.onDisconnect?.();
  };

  const choose = (next: Choice) => {
    request.current++;
    setChecking(false);
    setChoice(next);
    setError("");
    if (next === "builtIn") disconnect(Server.builtIn);
    if (next === "hosted") disconnect(HOSTED);
  };

  const connect = async () => {
    const id = ++request.current;
    setError("");
    setChecking(true);
    try {
      const server = await Server.find(address);
      if (id === request.current) disconnect(server);
    } catch (e) {
      if (id === request.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === request.current) setChecking(false);
    }
  };

  if (church && !isSameChurch(church, props.exclude)) {
    return (
      <Box sx={{ mt: 1, mb: 2, p: 2, border: 1, borderColor: "divider", borderRadius: "10px" }} data-testid="b1-connected">
        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
          <CheckCircle color="success" />
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 600 }}>{church.name}</Typography>
            <Typography variant="body2" color="text.secondary">
              {Locale.label("server.signedIn", "{server} · signed in as {name}", { server: Server.name(Server.current), name: [context.user.firstName, context.user.lastName].filter(Boolean).join(" ") || context.user.email })}
            </Typography>
          </Box>
          <Button size="small" onClick={() => disconnect()}>{Locale.label("server.change", "Change server or church")}</Button>
        </Stack>
        {props.children}
      </Box>
    );
  }

  const options: { value: Choice, label: string, help: string }[] = Server.isSelfHostedBuild
    ? [
      { value: "builtIn", label: Locale.label("server.thisServer", "This server"), help: new URL(Server.builtIn.api).host },
      { value: "hosted", label: Locale.label("server.hosted", "Hosted B1"), help: Locale.label("server.hostedHelp", "ChurchApps runs it for you. You sign in at b1.church.") },
      { value: "custom", label: Locale.label("server.another", "Another server"), help: Locale.label("server.ownHelp", "B1 runs on a server your church manages.") }
    ]
    : [
      { value: "builtIn", label: Locale.label("server.hosted", "Hosted B1"), help: Locale.label("server.hostedHelp", "ChurchApps runs it for you. You sign in at b1.church.") },
      { value: "custom", label: Locale.label("server.own", "My own server"), help: Locale.label("server.ownHelp", "B1 runs on a server your church manages.") }
    ];
  // Signing in is offered once the chosen server is the one in use.
  const ready = !church && currentChoice() === choice && !checking;

  return (
    <Box sx={{ mt: 1, mb: 2, p: 2, border: 1, borderColor: "divider", borderRadius: "10px" }} data-testid="b1-connect">
      <Typography variant="h3" id="b1-connect-title">{props.title}</Typography>
      {church && (
        <Alert severity="info" sx={{ mt: 1 }} action={<Button color="inherit" size="small" onClick={() => disconnect()}>{Locale.label("server.signInOther", "Sign in to another church")}</Button>}>
          {Locale.label("server.sameChurch", "This data came from {church}. Choose another server or church to copy it to.", { church: church.name })}
        </Alert>
      )}
      <RadioGroup aria-labelledby="b1-connect-title" value={choice} onChange={e => choose(e.target.value as Choice)} sx={{ mt: 1 }}>
        {options.map(o => (
          <FormControlLabel key={o.value} value={o.value} control={<Radio />} sx={{ alignItems: "flex-start", my: 0.25 }}
            label={<Box sx={{ pt: 1 }}><Typography sx={{ fontWeight: 600, lineHeight: 1.3 }}>{o.label}</Typography><Typography variant="body2" color="text.secondary">{o.help}</Typography></Box>} />
        ))}
      </RadioGroup>
      {choice === "custom" && (
        <Box component="form" sx={{ mt: 1, ml: { xs: 0, sm: 4 }, maxWidth: 560 }} onSubmit={(e: React.FormEvent) => { e.preventDefault(); void connect(); }}>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems="flex-start">
            <TextField fullWidth size="small" label={Locale.label("server.address", "API address")} placeholder="https://church.example.org/api" value={address} error={!!error}
              onChange={e => { setAddress(e.target.value); setError(""); }} slotProps={{ htmlInput: { inputMode: "url", autoCapitalize: "none", spellCheck: false } }}
              helperText={error || Locale.label("server.addressHelp", "Usually your B1 site's address followed by /api.")} />
            <Button type="submit" variant={ready ? "outlined" : "contained"} disabled={checking || !address.trim()} sx={{ flexShrink: 0, minHeight: 40 }}>
              {checking ? Locale.label("server.connecting", "Connecting…") : Locale.label("server.connect", "Connect")}
            </Button>
          </Stack>
        </Box>
      )}
      {ready && (
        <Box data-testid="b1-sign-in" sx={{
          mt: 1,
          // Google and Microsoft return to the server this app was built for, so other servers use email.
          ...(!Server.isBuiltIn && { "& form .MuiDivider-root, & form .MuiButton-outlined": { display: "none" } })
        }}>
          {choice === "custom" && <Alert severity="success">{Locale.label("server.found", "Found B1 at {address}. Sign in with your account on that server.", { address: Server.current.api })}</Alert>}
          {props.keepPage && Server.isBuiltIn && <Typography variant="body2" color="text.secondary">{Locale.label("server.keepPage", "Use your email here. Signing in with Google or Microsoft reloads the page, and you would have to choose your file again.")}</Typography>}
          <LoginPage
            key={Server.current.api + attempt}
            context={context}
            auth=""
            jwt={Server.isBuiltIn ? resolveSsoJwt(savedJwt()) : ""}
            appName="B1Transfer"
            appUrl={window.location.href}
            returnUrl="/"
            showFooter={false}
            containerStyle={{ minHeight: 0, backgroundColor: "transparent", padding: "8px 0" }}
            handleRedirect={url => {
              if (url === "/logout") disconnect();
              else if (!Server.isBuiltIn) forgetSignIn();
            }}
          />
        </Box>
      )}
    </Box>
  );
};
