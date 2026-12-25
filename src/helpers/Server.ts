import { ApiHelper, CommonEnvironmentHelper } from "@churchapps/apphelper";
import { Locale } from "./Locale";
import { parseServerAddress } from "./SelfHost";

// Where a B1 church lives. api has no module suffix and content is where its photos are served.
export interface B1Server { api: string, content: string }

export const HOSTED: B1Server = { api: "https://api.churchapps.org", content: "https://content.churchapps.org" };
const ADDRESS_KEY = "b1.transfer.server.v1";
const MODULES = ["Membership", "Attendance", "Giving", "Messaging", "Content"] as const;
const PROBE_TIMEOUT = 10000;

let builtIn: B1Server;
let current: B1Server;

const same = (a: B1Server, b: B1Server) => a.api === b.api;

export class Server {
  // Reads the server this copy of the app was built for.
  static init() {
    const trim = (url: string) => url.replace(/\/+$/, "");
    builtIn = { api: trim(CommonEnvironmentHelper.MembershipApi).replace(/\/membership$/, ""), content: trim(CommonEnvironmentHelper.ContentRoot) };
    Server.connect(builtIn);
  }

  static get builtIn() { return builtIn; }
  static get current() { return current; }
  static get isBuiltIn() { return same(current, builtIn); }
  // A copy running on a church's own server can still reach hosted B1.
  static get isSelfHostedBuild() { return import.meta.env.VITE_API_BASE_URL !== undefined; }

  // Tokens belong to one server, so changing it always starts signed out.
  static connect(server: B1Server) {
    current = server;
    for (const name of MODULES) CommonEnvironmentHelper[`${name}Api`] = `${server.api}/${name.toLowerCase()}`;
    CommonEnvironmentHelper.ContentRoot = server.content;
    ApiHelper.apiConfigs = MODULES.map(name => ({ keyName: `${name}Api`, url: `${server.api}/${name.toLowerCase()}`, jwt: "", permissions: [] as { contentType: string, action: string }[] }));
    ApiHelper.isAuthenticated = false;
  }

  static get savedAddress() {
    try { return localStorage.getItem(ADDRESS_KEY) || ""; } catch { return ""; }
  }

  // Checks that a B1 API answers at the address. People often type their site's address, where the API is under /api.
  static async find(address: string): Promise<B1Server> {
    const base = parseServerAddress(address, location.protocol);
    const candidates = /\/api$/.test(base) ? [base] : [base, base + "/api"];
    let answered = false;
    for (const api of candidates) {
      try {
        const response = await fetch(api + "/health", { signal: AbortSignal.timeout(PROBE_TIMEOUT), credentials: "omit" });
        answered = true;
        const health = await response.json();
        if (!Array.isArray(health?.modules) || !health.modules.includes("membership")) continue;
        try { localStorage.setItem(ADDRESS_KEY, address.trim()); } catch { /* Storage is optional. */ }
        return api === HOSTED.api ? HOSTED : { api, content: api + "/content" };
      } catch (e) {
        console.log("No B1 API at " + api, e);
      }
    }
    throw new Error(answered
      ? Locale.label("server.notB1", "That address answered, but it is not a B1 API. Check the address with the person who runs your server.")
      : Locale.label("server.unreachable", "Could not reach that address. Check the spelling, that the server is running, and that this device can open it."));
  }

  static name(server: B1Server) {
    return server.api === HOSTED.api ? Locale.label("server.hosted", "Hosted B1") : new URL(server.api).host;
  }
}
