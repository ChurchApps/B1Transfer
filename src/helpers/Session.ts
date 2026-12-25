import { ApiHelper, UserHelper, type UserContextInterface } from "@churchapps/apphelper";
import { clearSsoJwt } from "./SsoJwt";
import { B1Server, Server } from "./Server";

// A church on a particular server. The same church id can exist on two servers after a restore.
export interface ConnectedChurch { api: string, id: string, name: string }

export const connectedChurch = (context: UserContextInterface): ConnectedChurch | undefined => {
  const church = context?.user && ApiHelper.isAuthenticated ? context.userChurch?.church : undefined;
  return church?.id ? { api: Server.current.api, id: church.id, name: church.name || "B1" } : undefined;
};

export const isSameChurch = (a?: ConnectedChurch, b?: ConnectedChurch) => !!a && !!b && a.id === b.id && a.api === b.api;

const COOKIES = ["jwt", "name", "email", "lastChurchId"];
export const savedJwt = () => {
  const found = document.cookie.split("; ").find(c => c.startsWith("jwt="));
  return found ? decodeURIComponent(found.slice(4)) : "";
};

// The saved sign-in is only ever for the server this app was built for. Another server must not receive it,
// and its own sign-in must not be left where the next visit would send it to the wrong place.
export const forgetSignIn = () => {
  COOKIES.forEach(name => { document.cookie = `${name}=; path=/; max-age=0`; });
  clearSsoJwt();
};

export const signOut = (context: UserContextInterface, server: B1Server = Server.current) => {
  forgetSignIn();
  Server.connect(server);
  UserHelper.currentUserChurch = null;
  UserHelper.userChurches = null;
  UserHelper.user = null;
  UserHelper.person = null;
  context.setUser(null);
  context.setPerson(null);
  context.setUserChurches(null);
  context.setUserChurch(null);
};
