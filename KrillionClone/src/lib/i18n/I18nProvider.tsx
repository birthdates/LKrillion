"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  LOCALE_COOKIE_MAX_AGE_SECONDS,
  LOCALE_COOKIE_NAME,
  LOCALE_META,
  LOCALE_STORAGE_KEY,
  LocaleCode,
  LocalePreference,
  detectBrowserLocale,
  isLocalePreference,
} from "./config";
import { I18nFormatter, createFormatter } from "./format";
import { createTranslator, loadLocaleMessages } from "./index";
import type { LocaleMessages, TranslationKey, TranslationVars } from "./types";

interface I18nContextValue {
  locale: LocaleCode;
  preference: LocalePreference;
  browserLocale: LocaleCode;
  messages: LocaleMessages;
  isSwitching: boolean;
  setLocalePreference: (pref: LocalePreference) => Promise<void>;
  t: (key: TranslationKey, vars?: TranslationVars) => string;
  formatter: I18nFormatter;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function writeCookie(pref: LocalePreference) {
  if (typeof document === "undefined") return;
  document.cookie = `${LOCALE_COOKIE_NAME}=${encodeURIComponent(pref)}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`;
}

export function I18nProvider({
  initialLocale,
  initialPreference,
  initialMessages,
  children,
}: {
  initialLocale: LocaleCode;
  initialPreference: LocalePreference;
  initialMessages: LocaleMessages;
  children: React.ReactNode;
}) {
  const [locale, setLocale] = useState<LocaleCode>(initialLocale);
  const [preference, setPreference] = useState<LocalePreference>(initialPreference);
  const [browserLocale, setBrowserLocale] = useState<LocaleCode>(initialLocale);
  const [messages, setMessages] = useState<LocaleMessages>(initialMessages);
  const [isSwitching, setIsSwitching] = useState(false);

  const applyHtmlAttributes = useCallback((code: LocaleCode) => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = code;
    document.documentElement.dir = LOCALE_META[code].dir;
  }, []);

  const switchLocale = useCallback(
    async (pref: LocalePreference, detectedBrowser: LocaleCode) => {
      const targetCode: LocaleCode = pref === "auto" ? detectedBrowser : pref;
      setPreference(pref);
      try {
        localStorage.setItem(LOCALE_STORAGE_KEY, pref);
      } catch {
        // ignore storage errors
      }
      writeCookie(pref);
      applyHtmlAttributes(targetCode);

      if (targetCode === locale) return;
      setIsSwitching(true);
      try {
        const nextMessages = await loadLocaleMessages(targetCode);
        setMessages(nextMessages);
        setLocale(targetCode);
      } finally {
        setIsSwitching(false);
      }
    },
    [applyHtmlAttributes, locale]
  );

  // Sync browser detection + localStorage preference on mount
  useEffect(() => {
    const detected = detectBrowserLocale();
    setBrowserLocale(detected);
    console.info("Detecthed language from browser with code", detected);
    applyHtmlAttributes(initialLocale);

    let savedPref: LocalePreference | null = null;
    try {
      const raw = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isLocalePreference(raw)) savedPref = raw;
    } catch {
      // ignore
    }

    if (savedPref && savedPref !== initialPreference) {
      void switchLocale(savedPref, detected);
    } else if (!savedPref && initialPreference === "auto" && detected !== initialLocale) {
      void switchLocale("auto", detected);
    }
  }, [applyHtmlAttributes, initialLocale, initialPreference, switchLocale]);

  const setLocalePreference = useCallback(
    async (pref: LocalePreference) => {
      const detected = detectBrowserLocale();
      setBrowserLocale(detected);
      await switchLocale(pref, detected);
    },
    [switchLocale]
  );

  const t = useMemo(() => createTranslator(messages), [messages]);
  const formatter = useMemo(() => createFormatter(locale), [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      preference,
      browserLocale,
      messages,
      isSwitching,
      setLocalePreference,
      t,
      formatter,
    }),
    [locale, preference, browserLocale, messages, isSwitching, setLocalePreference, t, formatter]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Client-side React hook for accessing the active i18n context.
 *
 * Use this inside `"use client"` components instead of {@link resolveServerI18n}.
 * Returns the resolved `locale`, raw `messages`, `t(key, vars)` translator,
 * locale-aware `formatter`, and `setLocalePreference` (which dynamically loads
 * only the selected locale chunk and updates `localStorage` + cookie).
 *
 * @example
 * ```tsx
 * const { t, formatter } = useI18n();
 * ```
 */
export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return ctx;
}
