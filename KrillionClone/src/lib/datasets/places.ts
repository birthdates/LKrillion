import { normalizeAnswer } from "@/lib/game/normalize";
import type { HttpClient } from "./http-client";
import type { RefPlaceRecord } from "./types";

export const COUNTRIES_JSON_URL =
  "https://raw.githubusercontent.com/mledoze/countries/master/countries.json";

export interface CountryItem {
  name: { common: string; official: string };
  cca2: string;
  cca3: string;
  cioc?: string;
  capital?: string[];
  region: string;
  area: number;
  altSpellings?: string[];
}

// Approximate population estimates for major capitals to power the percentile curve
export const CAPITAL_POP_MAP: Record<string, number> = {
  tokyo: 37400000,
  delhi: 30290000,
  beijing: 21540000,
  cairo: 20480000,
  dhaka: 20280000,
  mexico_city: 21600000,
  manila: 14000000,
  moscow: 12500000,
  paris: 11020000,
  jakarta: 10770000,
  london: 9000000,
  bangkok: 8300000,
  seoul: 9960000,
  lima: 9670000,
  tehran: 9000000,
  bogota: 7400000,
  baghdad: 7100000,
  riyadh: 7000000,
  santiago: 6200000,
  singapore: 5680000,
  ankara: 5100000,
  nairobi: 4400000,
  berlin: 3700000,
  madrid: 3300000,
  rome: 2870000,
  kiev: 2950000,
  buenos_aires: 3070000,
  havana: 2130000,
  vienna: 1900000,
  warsaw: 1790000,
  budapest: 1750000,
  prague: 1300000,
  ottawa: 1000000,
  canberra: 456000,
  washington_dc: 712000,
  brasilia: 3050000,
  wellington: 215000,
  bern: 133000,
  reykjavik: 133000,
  ulaanbaatar: 1450000,
  windhoek: 431000,
  suva: 94000,
  vaduz: 5700,
  san_marino: 4000,
  monaco: 39000,
  vatican_city: 800,
  ngerulmud: 271,
  funafuti: 6025,
  yaren: 1100,
  palikir: 6647,
  tarawa: 63000,
  kingston: 670000,
  adamstown: 48,
  alofi: 597,
};

export function buildPlaceRecords(countries: CountryItem[]): {
  records: RefPlaceRecord[];
  countriesCount: number;
  capitalsCount: number;
} {
  const byId = new Map<string, RefPlaceRecord>();
  let countriesCount = 0;
  let capitalsCount = 0;

  for (const c of countries) {
    const commonName = c.name?.common?.trim();
    const officialName = c.name?.official?.trim();
    const cca2 = c.cca2?.trim();
    if (!commonName || !cca2) continue;

    const cca3 = c.cca3?.trim();
    const cioc = c.cioc?.trim();
    const region = c.region || "World";
    const area = Math.round(c.area || 1000);

    const countryAliases = new Set<string>();
    if (officialName && officialName !== commonName) countryAliases.add(officialName);
    if (cca2) countryAliases.add(cca2);
    if (cca3) countryAliases.add(cca3);
    if (cioc) countryAliases.add(cioc);
    if (c.altSpellings) {
      for (const a of c.altSpellings) {
        if (a.length >= 2 && a !== commonName) countryAliases.add(a);
      }
    }

    const countryId = `country:${cca2}`;
    if (!byId.has(countryId)) {
      countriesCount++;
    }
    byId.set(countryId, {
      id: countryId,
      kind: "country",
      name: commonName,
      normalized: normalizeAnswer(commonName),
      aliasesJson: JSON.stringify(Array.from(countryAliases)),
      region,
      population: area,
    });

    if (c.capital && c.capital.length > 0) {
      for (const cap of c.capital) {
        if (!cap || !cap.trim()) continue;
        const capTrimmed = cap.trim();
        const capNorm = normalizeAnswer(capTrimmed);
        if (!capNorm) continue;

        const popKey = capNorm.replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "");
        const pop = CAPITAL_POP_MAP[popKey] ?? Math.round(area * 10);

        const capAliases: string[] = [];
        if (capTrimmed.includes(".")) {
          capAliases.push(capTrimmed.replace(/\./g, ""));
        }
        if (capTrimmed === "Washington, D.C." || capTrimmed === "Washington D.C.") {
          capAliases.push("Washington", "DC", "Washington DC");
        }

        const capitalId = `capital:${cca2}:${capNorm.slice(0, 20)}`;
        if (!byId.has(capitalId)) {
          capitalsCount++;
        }
        byId.set(capitalId, {
          id: capitalId,
          kind: "capital",
          name: capTrimmed,
          normalized: capNorm,
          aliasesJson: JSON.stringify(capAliases),
          region,
          population: pop,
        });
      }
    }
  }

  return {
    records: Array.from(byId.values()),
    countriesCount,
    capitalsCount,
  };
}

export async function fetchAndBuildPlaces(client: HttpClient): Promise<{
  records: RefPlaceRecord[];
  countriesCount: number;
  capitalsCount: number;
}> {
  const countries = await client.fetchJson<CountryItem[]>(COUNTRIES_JSON_URL);
  return buildPlaceRecords(countries);
}
