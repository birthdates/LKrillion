import { TierId } from "@/lib/game/constants";
import { DEFAULT_LOCALE, LocaleCode } from "./config";
import type { LocaleMessages, TranslationKey, TranslationVars } from "./types";

const LOCALE_LOADERS: Record<LocaleCode, () => Promise<{ default: LocaleMessages }>> = {
  en: () => import("./locales/en"),
  es: () => import("./locales/es"),
  fr: () => import("./locales/fr"),
  de: () => import("./locales/de"),
  pt: () => import("./locales/pt"),
  it: () => import("./locales/it"),
  ja: () => import("./locales/ja"),
  ko: () => import("./locales/ko"),
  zh: () => import("./locales/zh"),
  ar: () => import("./locales/ar"),
};

export async function loadLocaleMessages(locale: LocaleCode): Promise<LocaleMessages> {
  const loader = LOCALE_LOADERS[locale] ?? LOCALE_LOADERS[DEFAULT_LOCALE];
  const mod = await loader();
  return mod.default;
}

export function getMessageByPath(messages: LocaleMessages, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = messages;
  for (const part of parts) {
    if (current && typeof current === "object" && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

export function interpolate(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars[key];
    return value !== undefined ? String(value) : match;
  });
}

/**
 * Creates a typed `t(key, vars)` translator function bound to a `LocaleMessages` dictionary.
 *
 * Resolves dot-delimited keys (e.g. `"game.promptProgress"`) and interpolates
 * `{placeholder}` variables. Falls back to returning the raw key string if a
 * lookup path is missing.
 *
 * Note: Both `useI18n()` (Client Components) and `resolveServerI18n()` (Server
 * Components) already return a pre-bound `t` function, so you only need to call
 * `createTranslator(messages)` directly when working with a standalone `messages` object.
 */
export function createTranslator(messages: LocaleMessages) {
  return function t(key: TranslationKey, vars?: TranslationVars): string {
    const raw = getMessageByPath(messages, key);
    if (typeof raw !== "string") return key;
    return interpolate(raw, vars);
  };
}

export function getLocalizedRevealFeedback(
  messages: LocaleMessages,
  tier: TierId,
  seedText: string
): { motivation: string; fact: string } {
  let h = 0;
  for (let i = 0; i < seedText.length; i++) {
    h = (h * 31 + seedText.charCodeAt(i)) >>> 0;
  }
  const tierEntry = messages.tiers[tier];
  const motivations = tierEntry.motivations;
  const facts = tierEntry.facts;
  return {
    motivation: motivations[h % motivations.length] ?? "",
    fact: facts[(h >>> 3) % facts.length] ?? "",
  };
}

export * from "./config";
export * from "./format";
export * from "./types";
