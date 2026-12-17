// Require an explicit absolute origin, or a same-origin reverse proxy path.
// Do not inherit demo endpoints when a self-hosted build is misconfigured.
export function serviceRoot(value: string, origin: string) {
  if (!value || !/^(https?:\/\/|\/(?!\/))/.test(value) || /[\\?#\s]/.test(value)) throw new Error("Invalid service URL");
  const url = new URL(value, origin);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== "https:" && !local)) throw new Error("Service URL requires HTTPS or loopback");
  return url.href.replace(/\/+$/, "");
}

export function localServices(base: string, content: string, home: string, origin: string) {
  const api = serviceRoot(base, origin);
  return {
    MembershipApi: api + "/membership",
    AttendanceApi: api + "/attendance",
    MessagingApi: api + "/messaging",
    GivingApi: api + "/giving",
    ContentApi: api + "/content",
    DoingApi: api + "/doing",
    ReportingApi: api + "/reporting",
    ContentRoot: serviceRoot(content || "/files", origin),
    B1Root: serviceRoot(home || "/", origin),
    B1AdminRoot: origin,
    LessonsRoot: "",
    GoogleAnalyticsTag: "",
    MessagingApiSocket: "",
    AskApi: ""
  };
}
