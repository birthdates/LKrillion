import { LocaleCode } from "./config";

export interface I18nFormatter {
  locale: LocaleCode;
  number: (value: number, options?: Intl.NumberFormatOptions) => string;
  compact: (value: number) => string;
  percent: (value: number, isRatio?: boolean) => string;
  depth: (meters: number, signedNegative?: boolean) => string;
  date: (
    value: Date | number | string,
    options?: Intl.DateTimeFormatOptions
  ) => string;
  time: (
    value: Date | number | string,
    options?: Intl.DateTimeFormatOptions
  ) => string;
}

export function createFormatter(locale: LocaleCode): I18nFormatter {
  const defaultNumFmt = new Intl.NumberFormat(locale);
  const compactNumFmt = new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const percentFmt = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 0,
  });

  return {
    locale,
    number(value: number, options?: Intl.NumberFormatOptions): string {
      if (!options) return defaultNumFmt.format(value);
      return new Intl.NumberFormat(locale, options).format(value);
    },
    compact(value: number): string {
      return compactNumFmt.format(value);
    },
    percent(value: number, isRatio = false): string {
      const ratio = isRatio ? value : value / 100;
      return percentFmt.format(ratio);
    },
    depth(meters: number, signedNegative = false): string {
      if (meters <= 0) return `${defaultNumFmt.format(0)}m`;
      const formatted = defaultNumFmt.format(meters);
      return signedNegative ? `-${formatted}m` : `${formatted}m`;
    },
    date(
      value: Date | number | string,
      options: Intl.DateTimeFormatOptions = {
        year: "numeric",
        month: "short",
        day: "numeric",
      }
    ): string {
      const d = value instanceof Date ? value : new Date(value);
      return new Intl.DateTimeFormat(locale, options).format(d);
    },
    time(
      value: Date | number | string,
      options: Intl.DateTimeFormatOptions = {
        hour: "2-digit",
        minute: "2-digit",
      }
    ): string {
      const d = value instanceof Date ? value : new Date(value);
      return new Intl.DateTimeFormat(locale, options).format(d);
    },
  };
}
