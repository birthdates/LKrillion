import type { TranslationKey, TranslationVars } from "@/lib/i18n/types";

export const DISPLAY_NAME_REGEX =
  /^(?=.{3,16}$)(?=.*[A-Za-z])(?!.*[_ ]{2})[A-Za-z0-9](?:[A-Za-z0-9_ ]*[A-Za-z0-9])?$/;

const RESERVED_OR_BLOCKED_SUBSTRINGS = [
  "admin",
  "moderator",
  "lkrillion",
  "krillionstaff",
  "system",
  "fuck",
  "shit",
  "bitch",
  "cunt",
  "dick",
  "cock",
  "pussy",
  "whore",
  "slut",
  "faggot",
  "nigger",
  "nigga",
  "retard",
  "kike",
  "chink",
  "tranny",
  "porn",
  "nsfw",
  "nazi",
  "hitler",
  "rape",
];

export interface DisplayNameValidation {
  valid: boolean;
  trimmed: string;
  normalized: string;
  error?: string;
}

type TranslatorFn = (key: TranslationKey, vars?: TranslationVars) => string;

export function validateDisplayNameLocal(
  raw: string,
  t?: TranslatorFn
): DisplayNameValidation {
  const trimmed = raw.trim();
  const normalized = trimmed.toLowerCase();

  if (trimmed.length < 3) {
    return {
      valid: false,
      trimmed,
      normalized,
      error: t
        ? t("api.displayNameTooShort", { len: trimmed.length })
        : `Display name must be at least 3 characters (currently ${trimmed.length}). Add more letters or numbers.`,
    };
  }

  if (trimmed.length > 16) {
    const excess = trimmed.length - 16;
    return {
      valid: false,
      trimmed,
      normalized,
      error: t
        ? t("api.displayNameTooLong", { len: trimmed.length, excess })
        : `Display name must be 16 characters or fewer (currently ${trimmed.length}). Shorten it by ${excess} character(s).`,
    };
  }

  if (/[^A-Za-z0-9_ ]/.test(trimmed)) {
    return {
      valid: false,
      trimmed,
      normalized,
      error: t
        ? t("api.displayNameInvalidChars")
        : "Use only English letters (A–Z), numbers (0–9), spaces, or underscores (_). Remove punctuation, emojis, or special symbols.",
    };
  }

  if (trimmed.startsWith("_") || trimmed.endsWith("_")) {
    return {
      valid: false,
      trimmed,
      normalized,
      error: t
        ? t("api.displayNameEdgeUnderscore")
        : "Display name cannot start or end with an underscore (_). Move or remove the leading/trailing underscore.",
    };
  }

  if (/[_ ]{2}/.test(trimmed)) {
    return {
      valid: false,
      trimmed,
      normalized,
      error: t
        ? t("api.displayNameConsecutiveSep")
        : "Avoid consecutive spaces or underscores (like '__' or two spaces in a row). Use a single space or underscore instead.",
    };
  }

  if (!/[A-Za-z]/.test(trimmed)) {
    return {
      valid: false,
      trimmed,
      normalized,
      error: t
        ? t("api.displayNameNeedsLetter")
        : "Include at least one letter (A–Z). Purely numeric names aren't allowed.",
    };
  }

  if (!DISPLAY_NAME_REGEX.test(trimmed)) {
    return {
      valid: false,
      trimmed,
      normalized,
      error: t
        ? t("api.displayNameFormat")
        : "Display name must be 3–16 characters using letters, numbers, single spaces, or underscores, with at least one letter.",
    };
  }

  const compact = normalized.replace(/[_ ]+/g, "");
  for (const bad of RESERVED_OR_BLOCKED_SUBSTRINGS) {
    if (compact.includes(bad)) {
      return {
        valid: false,
        trimmed,
        normalized,
        error: t
          ? t("api.displayNameBlocked")
          : "That display name contains a restricted or inappropriate word. Please choose a different name.",
      };
    }
  }

  return {
    valid: true,
    trimmed,
    normalized,
  };
}
