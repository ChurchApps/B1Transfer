import { PersonHelper as BasePersonHelper } from "@churchapps/apphelper";
import { PersonInterface, EnvironmentHelper } from ".";

export class PersonHelper extends BasePersonHelper {
  static getPhotoUrl(person: PersonInterface) {
    if (!person?.photo) {
      return "/images/sample-profile.png";
    }
    return /^(data:|blob:|https?:\/\/)/.test(person.photo) ? person.photo : EnvironmentHelper.Common.ContentRoot + person.photo;
  }
  static calculateAge(birthday: Date) {
    const ageDifMs = new Date().getTime() - new Date(birthday).getTime();
    const ageDate = new Date(ageDifMs);
    return Math.abs(ageDate.getUTCFullYear() - 1970);
  }
}
