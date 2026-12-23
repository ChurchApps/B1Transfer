import { localServices } from "./SelfHost";
import { ApiHelper, CommonEnvironmentHelper, Locale as SharedLocale } from "@churchapps/apphelper";
import { Locale } from "./Locale";

export class EnvironmentHelper {
  static Common = CommonEnvironmentHelper;

  static init = async () => {
    const stage = import.meta.env.VITE_STAGE;
    console.log("STAGE IS", stage);

    switch (stage) {
      case "staging": EnvironmentHelper.initStaging(); break;
      case "prod": EnvironmentHelper.initProd(); break;
      default: EnvironmentHelper.initDev(); break;
    }
    const { VITE_API_BASE_URL, VITE_CONTENT_ROOT, VITE_B1_ROOT } = import.meta.env;
    if (VITE_API_BASE_URL !== undefined) {
      Object.assign(EnvironmentHelper.Common, localServices(VITE_API_BASE_URL, VITE_CONTENT_ROOT, VITE_B1_ROOT, location.origin));
    } else EnvironmentHelper.Common.init(stage);


    ApiHelper.apiConfigs = [
      { keyName: "AttendanceApi", url: EnvironmentHelper.Common.AttendanceApi, jwt: "", permissions: [] },
      { keyName: "GivingApi", url: EnvironmentHelper.Common.GivingApi, jwt: "", permissions: [] },
      { keyName: "MembershipApi", url: EnvironmentHelper.Common.MembershipApi, jwt: "", permissions: [] },
      { keyName: "MessagingApi", url: EnvironmentHelper.Common.MessagingApi, jwt: "", permissions: [] }
    ];

    await SharedLocale.init([`/locales/{{lng}}.json?v=2`, `/apphelper/locales/{{lng}}.json`]);
    Locale.connect((key, english) => SharedLocale.label(key, english));
  };

  static initDev = () => {
    this.initStaging();
  };

  static initStaging = () => {
  };

  static initProd = () => {
  };

}

