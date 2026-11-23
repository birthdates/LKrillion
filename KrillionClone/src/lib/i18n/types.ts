import type en from "./locales/en";

export type DeepStringify<T> = T extends string
  ? string
  : T extends readonly string[]
    ? readonly string[]
    : T extends object
      ? { readonly [K in keyof T]: DeepStringify<T[K]> }
      : T;

export type LocaleMessages = DeepStringify<typeof en>;

type LeafPaths<T, Prefix extends string = ""> = T extends string
  ? Prefix
  : T extends readonly string[]
    ? never
    : T extends object
      ? {
          [K in keyof T & string]: LeafPaths<
            T[K],
            Prefix extends "" ? K : `${Prefix}.${K}`
          >;
        }[keyof T & string]
      : never;

export type TranslationKey = LeafPaths<LocaleMessages>;
export type TranslationVars = Record<string, string | number>;
