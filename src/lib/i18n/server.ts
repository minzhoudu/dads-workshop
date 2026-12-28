import { setEnglish, setPrefs } from ".";
import { english } from "./en";
import { prefsOf, type Prefs } from "./prefs";

/**
 * Sets the language and units a server component writes its texts in. Called with the root parameter
 * after the component's last `await`, since another request may set its own at every one of them:
 *
 *   activatePrefs(await prefs());
 */
export function activatePrefs(key: string | undefined): Prefs {
  const prefs = prefsOf(key);
  setEnglish(english);
  setPrefs(prefs);
  return prefs;
}
