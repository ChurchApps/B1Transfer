import { Locale } from "./Locale";

// Require an explicit absolute origin, or a same-origin reverse proxy path.
// Do not inherit demo endpoints when a self-hosted build is misconfigured.
function serviceRoot(value: string, origin: string) {
  if (!value || !/^(https?:\/\/|\/(?!\/))/.test(value) || /[\\?#\s]/.test(value)) throw new Error("Invalid service URL");
  const url = new URL(value, origin);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.hostname.endsWith(".localhost");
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
    ContentRoot: content ? serviceRoot(content, origin) : api + "/content",
    B1Root: serviceRoot(home || "/", origin),
    B1AdminRoot: origin,
    LessonsRoot: "",
    GoogleAnalyticsTag: "",
    MessagingApiSocket: "",
    AskApi: ""
  };
}

// Turns what someone typed ("church.example.org/api/") into the API's base address.
export function parseServerAddress(text: string, pageProtocol: string) {
  const typed = text.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/\/(health|membership|attendance|giving|messaging|content)$/, "");
  const loopback = /^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.localhost)([:/]|$)/i.test(typed);
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : (loopback ? "http://" : "https://") + typed);
  } catch {
    throw new Error(Locale.label("server.invalid", "Enter the address of your B1 API, such as https://church.example.org/api"));
  }
  if (!typed || /\s/.test(typed) || !/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error(Locale.label("server.invalid", "Enter the address of your B1 API, such as https://church.example.org/api"));
  // Browsers refuse these requests from a secure page, so say so instead of failing with a network error.
  if (url.protocol === "http:" && !loopback && pageProtocol === "https:") throw new Error(Locale.label("server.needsHttps", "This page can only connect to a server that uses https. Turn on HTTPS for your server, or run B1 Transfer from your own server."));
  return url.href.replace(/\/+$/, "");
}
