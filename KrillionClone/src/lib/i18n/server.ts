import { cookies, headers } from "next/headers";
import {
  LOCALE_COOKIE_NAME,
  LocaleCode,
  LocalePreference,
  isLocalePreference,
  matchAcceptLanguage,
} from "./config";
import { I18nFormatter, createFormatter } from "./format";
import { createTranslator, loadLocaleMessages } from "./index";
import type { LocaleMessages, TranslationKey, TranslationVars } from "./types";

export interface ServerI18n {
  locale: LocaleCode;
  preference: LocalePreference;
  messages: LocaleMessages;
  t: (key: TranslationKey, vars?: TranslationVars) => string;
  formatter: I18nFormatter;
}

export async function resolveServerI18n(): Promise<ServerI18n> {
  const cookieStore = await cookies();
  const headerStore = await headers();

  const rawPref = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
  const preference: LocalePreference = isLocalePreference(rawPref)
    ? rawPref
    : "auto";

  const locale: LocaleCode =
    preference === "auto"
      ? matchAcceptLanguage(headerStore.get("accept-language"))
      : preference;

  const messages = await loadLocaleMessages(locale);
  const t = createTranslator(messages);
  const formatter = createFormatter(locale);

  return { locale, preference, messages, t, formatter };
}
