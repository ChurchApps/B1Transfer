import { localServices } from "./SelfHost";
import { CommonEnvironmentHelper, Locale as SharedLocale } from "@churchapps/apphelper";
import { Locale } from "./Locale";
import { Server } from "./Server";

export class EnvironmentHelper {
  static Common = CommonEnvironmentHelper;

  static init = async () => {
    const stage = import.meta.env.VITE_STAGE;
    const { VITE_API_BASE_URL, VITE_CONTENT_ROOT, VITE_B1_ROOT } = import.meta.env;
    if (VITE_API_BASE_URL !== undefined) {
      Object.assign(EnvironmentHelper.Common, localServices(VITE_API_BASE_URL, VITE_CONTENT_ROOT, VITE_B1_ROOT, location.origin));
    } else EnvironmentHelper.Common.init(stage);

    Server.init();

    await SharedLocale.init([`/locales/{{lng}}.json?v=2`, `/apphelper/locales/{{lng}}.json`]);
    Locale.connect((key, english) => SharedLocale.label(key, english));
  };
}
