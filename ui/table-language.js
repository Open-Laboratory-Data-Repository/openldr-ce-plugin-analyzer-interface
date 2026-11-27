import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { pt } from "@/i18n/pt";

const resources = Object.fromEntries(
  Object.entries({ en, fr, pt }).map(([lang, { table, common }]) => [
    lang,
    { translation: { table, common } },
  ]),
);
i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: window.openldr?.locale || "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
    initImmediate: false,
  });
