import { GAME_CONFIG } from "@/lib/game/constants";

export const MS_PER_SECOND = 1000;
export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 3600;
export const MS_PER_MINUTE = SECONDS_PER_MINUTE * MS_PER_SECOND;
export const MS_PER_HOUR = SECONDS_PER_HOUR * MS_PER_SECOND;
export const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * Formats a non-negative duration in milliseconds as zero-padded `HH:MM:SS`.
 */
export function formatDurationHms(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / MS_PER_SECOND));
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor(
    (totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE
  );
  const seconds = totalSeconds % SECONDS_PER_MINUTE;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Formats a timestamp or Date as a short readable date (e.g., "Nov 23, 2026").
 */
export function formatShortDate(
  dateOrMs: Date | number,
  locale = "en-US"
): string {
  const date = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  return date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Formats a Date as an ISO `YYYY-MM-DD` string in UTC.
 */
export function formatIsoDate(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the UTC `YYYY-MM-DD` string for `days` days ago.
 */
export function getDaysAgoIsoDate(
  days: number,
  now: Date = new Date()
): string {
  return formatIsoDate(new Date(now.getTime() - days * MS_PER_DAY));
}

/**
 * Returns the active daily dive date (`YYYY-MM-DD`) shifted by the 12:00 AM EST (05:00 UTC) reset hour.
 */
export function getTodayDiveDateStr(now: Date = new Date()): string {
  const shifted = new Date(
    now.getTime() - GAME_CONFIG.DAILY_RESET_UTC_HOUR * MS_PER_HOUR
  );
  return formatIsoDate(shifted);
}

/**
 * Returns the Unix timestamp (ms) of the next 12:00 AM EST (05:00 UTC) daily dive reset.
 */
export function getNextDailyResetMs(now: Date = new Date()): number {
  const next = new Date(now);
  if (now.getUTCHours() < GAME_CONFIG.DAILY_RESET_UTC_HOUR) {
    next.setUTCHours(GAME_CONFIG.DAILY_RESET_UTC_HOUR, 0, 0, 0);
  } else {
    next.setUTCDate(next.getUTCDate() + 1);
    next.setUTCHours(GAME_CONFIG.DAILY_RESET_UTC_HOUR, 0, 0, 0);
  }
  return next.getTime();
}

/**
 * Returns the milliseconds remaining until the next 12:00 AM EST (05:00 UTC) daily dive reset.
 */
export function getMsUntilNextDailyReset(now: Date = new Date()): number {
  return Math.max(MS_PER_SECOND, getNextDailyResetMs(now) - now.getTime());
}
