import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import si from "./locales/si.json";
import ta from "./locales/ta.json";
import type { Locale } from "../domain/models";
let initial = "en";
try {
  initial = localStorage.getItem("govverify.locale") ?? "en";
} catch {
  /* Storage can be disabled. */
}
export const locale = (): Locale =>
  i18n.language === "si" ? "si" : i18n.language === "ta" ? "ta" : "en";
void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    si: { translation: si },
    ta: { translation: ta },
  },
  lng: ["si", "ta"].includes(initial) ? initial : "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  initImmediate: false,
});
document.documentElement.lang = locale();
i18n.on("languageChanged", () => {
  document.documentElement.lang = locale();
  try {
    localStorage.setItem("govverify.locale", locale());
  } catch {
    /* Keep the selection for this page. */
  }
});
export default i18n;
