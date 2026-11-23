export const SUPPORTED_LOCALES = [
  "en",
  "es",
  "fr",
  "de",
  "pt",
  "it",
  "ja",
  "ko",
  "zh",
  "ar",
] as const;

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number];
export type LocalePreference = "auto" | LocaleCode;

export const DEFAULT_LOCALE: LocaleCode = "en";
export const LOCALE_STORAGE_KEY = "lkrillion-locale";
export const LOCALE_COOKIE_NAME = "lkrillion-locale";
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 31_536_000;

export interface LocaleMeta {
  code: LocaleCode;
  nativeName: string;
  englishName: string;
  dir: "ltr" | "rtl";
}

export const LOCALE_META: Record<LocaleCode, LocaleMeta> = {
  en: { code: "en", nativeName: "English", englishName: "English", dir: "ltr" },
  es: { code: "es", nativeName: "Español", englishName: "Spanish", dir: "ltr" },
  fr: { code: "fr", nativeName: "Français", englishName: "French", dir: "ltr" },
  de: { code: "de", nativeName: "Deutsch", englishName: "German", dir: "ltr" },
  pt: { code: "pt", nativeName: "Português", englishName: "Portuguese", dir: "ltr" },
  it: { code: "it", nativeName: "Italiano", englishName: "Italian", dir: "ltr" },
  ja: { code: "ja", nativeName: "日本語", englishName: "Japanese", dir: "ltr" },
  ko: { code: "ko", nativeName: "한국어", englishName: "Korean", dir: "ltr" },
  zh: { code: "zh", nativeName: "简体中文", englishName: "Chinese (Simplified)", dir: "ltr" },
  ar: { code: "ar", nativeName: "العربية", englishName: "Arabic", dir: "rtl" },
};

export function isSupportedLocale(value: unknown): value is LocaleCode {
  return (
    typeof value === "string" &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value)
  );
}

export function isLocalePreference(value: unknown): value is LocalePreference {
  return value === "auto" || isSupportedLocale(value);
}

export function normalizeLocaleTag(tag: string | null | undefined): LocaleCode | null {
  if (!tag) return null;
  const cleaned = tag.trim().toLowerCase().replace(/_/g, "-");
  if (!cleaned) return null;
  if (isSupportedLocale(cleaned)) return cleaned;
  const base = cleaned.split("-")[0];
  if (isSupportedLocale(base)) return base;
  return null;
}

export function matchAcceptLanguage(headerValue: string | null | undefined): LocaleCode {
  if (!headerValue) return DEFAULT_LOCALE;
  const candidates = headerValue
    .split(",")
    .map((part) => {
      const [rawTag, ...params] = part.trim().split(";");
      let q = 1;
      for (const p of params) {
        const [k, v] = p.trim().split("=");
        if (k === "q" && v) {
          const parsed = Number.parseFloat(v);
          if (!Number.isNaN(parsed)) q = parsed;
        }
      }
      return { tag: rawTag, q };
    })
    .sort((a, b) => b.q - a.q);

  for (const candidate of candidates) {
    const matched = normalizeLocaleTag(candidate.tag);
    if (matched) return matched;
  }
  return DEFAULT_LOCALE;
}

export function detectBrowserLocale(): LocaleCode {
  if (typeof navigator === "undefined") return DEFAULT_LOCALE;
  const list =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
  for (const tag of list) {
    const matched = normalizeLocaleTag(tag);
    if (matched) return matched;
  }
  return DEFAULT_LOCALE;
}
