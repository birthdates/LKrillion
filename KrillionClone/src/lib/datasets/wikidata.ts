import { normalizeAnswer } from "@/lib/game/normalize";
import type { HttpClient } from "./http-client";
import type { CategorySyncResult, RefWikidataRecord } from "./types";

export const WDQS_ENDPOINT = "https://query.wikidata.org/sparql";
export const ANILIST_GRAPHQL_URL = "https://graphql.anilist.co";
export const POKEAPI_SPECIES_URL =
  "https://pokeapi.co/api/v2/pokemon-species?limit=1025";

export const WIKIDATA_CATEGORY_ORDER = [
  "chemical_element",
  "dog_breed",
  "instrument",
  "olympic_gold_medalist",
  "anime",
  "pokemon",
] as const;

export type SupportedWikidataCategory = (typeof WIKIDATA_CATEGORY_ORDER)[number];

export interface WikidataSparqlBindingValue {
  type?: string;
  value?: string;
  "xml:lang"?: string;
}

export interface WikidataSparqlBinding {
  item?: WikidataSparqlBindingValue;
  itemLabel?: WikidataSparqlBindingValue;
  sitelinks?: WikidataSparqlBindingValue;
  symbol?: WikidataSparqlBindingValue;
  altLabel?: WikidataSparqlBindingValue;
}

export interface WikidataSparqlResponse {
  results?: {
    bindings?: WikidataSparqlBinding[];
  };
}

export interface AniListMediaItem {
  id: number;
  idMal?: number | null;
  title?: {
    english?: string | null;
    romaji?: string | null;
    native?: string | null;
  };
  synonyms?: string[] | null;
  popularity?: number | null;
  meanScore?: number | null;
}

export interface AniListPageResponse {
  data?: {
    Page?: {
      pageInfo?: {
        hasNextPage?: boolean;
      };
      media?: AniListMediaItem[];
    };
  };
}

export interface PokeApiSpeciesListResponse {
  count?: number;
  results?: { name: string; url: string }[];
}

const QID_ONLY_RE = /^Q\d+$/i;

export function buildRefWikidataRecord(input: {
  category: string;
  externalId: string;
  label: string;
  aliases?: string[];
  sitelinks: number;
}): RefWikidataRecord | null {
  const category = input.category.trim();
  const externalId = input.externalId.trim();
  const label = input.label.trim();

  if (!category || !externalId || !label || QID_ONLY_RE.test(label)) {
    return null;
  }

  const normalized = normalizeAnswer(label);
  if (!normalized) {
    return null;
  }

  const seenAliasNorms = new Set<string>([normalized]);
  const dedupedAliases: string[] = [];

  for (const rawAlias of input.aliases ?? []) {
    const trimmed = rawAlias.trim();
    if (!trimmed || QID_ONLY_RE.test(trimmed)) continue;
    const aliasNorm = normalizeAnswer(trimmed);
    if (!aliasNorm || seenAliasNorms.has(aliasNorm)) continue;
    seenAliasNorms.add(aliasNorm);
    dedupedAliases.push(trimmed);
    if (dedupedAliases.length >= 12) break;
  }

  return {
    id: `${category}:${externalId}`,
    category,
    label,
    normalized,
    aliasesJson: JSON.stringify(dedupedAliases),
    sitelinks: Math.max(0, Math.round(Number.isFinite(input.sitelinks) ? input.sitelinks : 0)),
  };
}

export function deduplicateWikidataRecords(
  records: RefWikidataRecord[]
): RefWikidataRecord[] {
  const byId = new Map<string, RefWikidataRecord>();

  for (const rec of records) {
    const existing = byId.get(rec.id);
    if (!existing) {
      byId.set(rec.id, rec);
      continue;
    }

    let mergedAliases: string[] = [];
    try {
      const a1 = JSON.parse(existing.aliasesJson || "[]") as string[];
      const a2 = JSON.parse(rec.aliasesJson || "[]") as string[];
      mergedAliases = [...a1, ...a2];
    } catch {
      mergedAliases = [];
    }

    const best = rec.sitelinks > existing.sitelinks ? rec : existing;
    const extId = best.id.includes(":")
      ? best.id.slice(best.id.indexOf(":") + 1)
      : best.id;
    const rebuilt = buildRefWikidataRecord({
      category: best.category,
      externalId: extId,
      label: best.label,
      aliases: mergedAliases,
      sitelinks: Math.max(existing.sitelinks, rec.sitelinks),
    });
    if (rebuilt) {
      byId.set(rec.id, rebuilt);
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (b.sitelinks !== a.sitelinks) return b.sitelinks - a.sitelinks;
    return a.label.localeCompare(b.label);
  });
}

function extractQid(uriOrId: string | undefined): string {
  if (!uriOrId) return "";
  const trimmed = uriOrId.trim();
  const slashIdx = trimmed.lastIndexOf("/");
  return slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
}

export function parseWikidataBindings(
  category: string,
  bindings: WikidataSparqlBinding[]
): RefWikidataRecord[] {
  const grouped = new Map<
    string,
    { label: string; aliases: string[]; sitelinks: number }
  >();

  for (const b of bindings) {
    const externalId = extractQid(b.item?.value);
    const label = b.itemLabel?.value?.trim() ?? "";
    if (!externalId || !label || QID_ONLY_RE.test(label)) continue;

    const sitelinks = Number(b.sitelinks?.value ?? 0);
    const rawAliases: string[] = [];
    if (b.symbol?.value) {
      rawAliases.push(b.symbol.value.trim());
    }
    if (b.altLabel?.value) {
      for (const part of b.altLabel.value.split(/\s*[|;]\s*/)) {
        if (part.trim()) rawAliases.push(part.trim());
      }
    }

    const existing = grouped.get(externalId);
    if (!existing) {
      grouped.set(externalId, {
        label,
        aliases: rawAliases,
        sitelinks: Number.isFinite(sitelinks) ? sitelinks : 0,
      });
    } else {
      existing.aliases.push(...rawAliases);
      if (Number.isFinite(sitelinks) && sitelinks > existing.sitelinks) {
        existing.sitelinks = sitelinks;
      }
    }
  }

  const records: RefWikidataRecord[] = [];
  for (const [externalId, entry] of grouped.entries()) {
    const rec = buildRefWikidataRecord({
      category,
      externalId,
      label: entry.label,
      aliases: entry.aliases,
      sitelinks: entry.sitelinks,
    });
    if (rec) records.push(rec);
  }

  return deduplicateWikidataRecords(records);
}

export const CHEMICAL_ELEMENT_SPARQL = `SELECT ?item ?itemLabel ?symbol ?z ?sitelinks WHERE {
  ?item wdt:P31 wd:Q11344 ;
        wdt:P1086 ?z ;
        wikibase:sitelinks ?sitelinks .
  FILTER(?z >= 1 && ?z <= 118)
  OPTIONAL { ?item wdt:P246 ?symbol . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}
ORDER BY DESC(?sitelinks)
LIMIT 200`;

export const DOG_BREED_SPARQL = `SELECT ?item ?itemLabel ?sitelinks WHERE {
  {
    SELECT DISTINCT ?item ?sitelinks WHERE {
      ?item wdt:P31 wd:Q39367 ;
            wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= 5)
    }
    ORDER BY DESC(?sitelinks)
    LIMIT 800
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}
ORDER BY DESC(?sitelinks)`;

export const INSTRUMENT_SPARQL = `SELECT ?item ?itemLabel ?sitelinks WHERE {
  {
    SELECT DISTINCT ?item ?sitelinks WHERE {
      ?item wdt:P279+ wd:Q34379 ;
            wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= 10)
    }
    ORDER BY DESC(?sitelinks)
    LIMIT 800
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}
ORDER BY DESC(?sitelinks)`;

export const OLYMPIC_DIRECT_P166_SPARQL = `SELECT ?item ?itemLabel ?sitelinks WHERE {
  ?item wdt:P31 wd:Q5 ;
        wdt:P166 wd:Q15243387 ;
        wikibase:sitelinks ?sitelinks .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}
ORDER BY DESC(?sitelinks)
LIMIT 500`;

export const OLYMPIC_UNION_SPARQL = `SELECT ?item ?itemLabel ?sitelinks WHERE {
  {
    SELECT DISTINCT ?item ?sitelinks WHERE {
      { ?item wdt:P166 wd:Q15243387 . }
      UNION
      { ?st pq:P166 wd:Q15243387 . ?item p:P1344 ?st . }
      ?item wdt:P31 wd:Q5 ;
            wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= 20)
    }
    ORDER BY DESC(?sitelinks)
    LIMIT 4000
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}
ORDER BY DESC(?sitelinks)`;

export const ANIME_SPARQL = `SELECT ?item ?itemLabel ?sitelinks WHERE {
  {
    SELECT DISTINCT ?item ?sitelinks WHERE {
      VALUES ?type { wd:Q1107 wd:Q63952888 }
      ?item wdt:P31 ?type ;
            wikibase:sitelinks ?sitelinks .
      FILTER(?sitelinks >= 15)
    }
    ORDER BY DESC(?sitelinks)
    LIMIT 500
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}
ORDER BY DESC(?sitelinks)`;

export const ANILIST_TOP_ANIME_QUERY = `query ($page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) {
    pageInfo {
      hasNextPage
    }
    media(type: ANIME, sort: POPULARITY_DESC) {
      id
      idMal
      title {
        english
        romaji
        native
      }
      synonyms
      popularity
      meanScore
    }
  }
}`;

export function parseAniListMedia(mediaList: AniListMediaItem[]): RefWikidataRecord[] {
  const records: RefWikidataRecord[] = [];
  for (const item of mediaList) {
    const english = item.title?.english?.trim() ?? "";
    const romaji = item.title?.romaji?.trim() ?? "";
    const label = english || romaji;
    if (!label) continue;

    const aliases: string[] = [];
    if (romaji && romaji !== label) aliases.push(romaji);
    for (const syn of item.synonyms ?? []) {
      if (syn && syn.trim()) aliases.push(syn.trim());
    }

    const popularity = item.popularity ?? 0;
    const sitelinks = Math.max(1, Math.round(popularity / 1000));
    const rec = buildRefWikidataRecord({
      category: "anime",
      externalId: `al_${item.id}`,
      label,
      aliases,
      sitelinks,
    });
    if (rec) records.push(rec);
  }
  return deduplicateWikidataRecords(records);
}

const POKEMON_SPECIAL_LABELS: Record<string, string> = {
  "nidoran-f": "Nidoran♀",
  "nidoran-m": "Nidoran♂",
  "farfetchd": "Farfetch'd",
  "sirfetchd": "Sirfetch'd",
  "mr-mime": "Mr. Mime",
  "mime-jr": "Mime Jr.",
  "mr-rime": "Mr. Rime",
  "ho-oh": "Ho-Oh",
  "porygon-z": "Porygon-Z",
  "type-null": "Type: Null",
  "jangmo-o": "Jangmo-o",
  "hakamo-o": "Hakamo-o",
  "kommo-o": "Kommo-o",
  "flabebe": "Flabébé",
};

const ICONIC_POKEMON_WEIGHTS: Record<string, number> = {
  pikachu: 300,
  charizard: 260,
  bulbasaur: 240,
  charmander: 240,
  squirtle: 240,
  mewtwo: 235,
  eevee: 230,
  mew: 225,
  gengar: 220,
  snorlax: 215,
  jigglypuff: 210,
  gyarados: 205,
  dragonite: 200,
  psyduck: 195,
  lucario: 195,
  greninja: 190,
  rayquaza: 188,
  lugia: 185,
  gardevoir: 180,
  garchomp: 178,
  arceus: 175,
  blastoise: 175,
  venusaur: 172,
  lapras: 170,
  ditto: 168,
  umbreon: 166,
  machamp: 162,
  alakazam: 160,
};

export function formatPokemonDisplayName(slug: string): string {
  const lower = slug.trim().toLowerCase();
  if (POKEMON_SPECIAL_LABELS[lower]) {
    return POKEMON_SPECIAL_LABELS[lower];
  }
  return lower
    .split("-")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ");
}

export function parsePokeApiSpeciesList(
  results: { name: string; url: string }[]
): RefWikidataRecord[] {
  const records: RefWikidataRecord[] = [];
  for (const entry of results) {
    const slug = entry.name?.trim().toLowerCase();
    if (!slug) continue;
    const match = entry.url.match(/\/pokemon-species\/(\d+)\/?$/);
    const dexNum = match ? Number(match[1]) : 9999;
    const externalId = match ? match[1] : slug;
    const label = formatPokemonDisplayName(slug);

    const aliases: string[] = [];
    if (slug.includes("-")) {
      aliases.push(slug);
      aliases.push(slug.replace(/-/g, " "));
    }
    if (slug === "nidoran-f") aliases.push("Nidoran F", "Nidoran Female");
    if (slug === "nidoran-m") aliases.push("Nidoran M", "Nidoran Male");
    if (slug === "flabebe") aliases.push("Flabebe");

    // Iconic species get highest popularity; remaining scale smoothly by National Dex order
    const baseWeight = Math.max(5, Math.round(150 - (dexNum / 1025) * 140));
    const sitelinks = ICONIC_POKEMON_WEIGHTS[slug] ?? baseWeight;

    const rec = buildRefWikidataRecord({
      category: "pokemon",
      externalId,
      label,
      aliases,
      sitelinks,
    });
    if (rec) records.push(rec);
  }
  return deduplicateWikidataRecords(records);
}

// ============================================================================
// Curated Offline / Resilience Fallbacks
// ============================================================================

const CHEMICAL_ELEMENTS_118: [number, string, string][] = [
  [1, "Hydrogen", "H"], [2, "Helium", "He"], [3, "Lithium", "Li"], [4, "Beryllium", "Be"],
  [5, "Boron", "B"], [6, "Carbon", "C"], [7, "Nitrogen", "N"], [8, "Oxygen", "O"],
  [9, "Fluorine", "F"], [10, "Neon", "Ne"], [11, "Sodium", "Na"], [12, "Magnesium", "Mg"],
  [13, "Aluminium", "Al"], [14, "Silicon", "Si"], [15, "Phosphorus", "P"], [16, "Sulfur", "S"],
  [17, "Chlorine", "Cl"], [18, "Argon", "Ar"], [19, "Potassium", "K"], [20, "Calcium", "Ca"],
  [21, "Scandium", "Sc"], [22, "Titanium", "Ti"], [23, "Vanadium", "V"], [24, "Chromium", "Cr"],
  [25, "Manganese", "Mn"], [26, "Iron", "Fe"], [27, "Cobalt", "Co"], [28, "Nickel", "Ni"],
  [29, "Copper", "Cu"], [30, "Zinc", "Zn"], [31, "Gallium", "Ga"], [32, "Germanium", "Ge"],
  [33, "Arsenic", "As"], [34, "Selenium", "Se"], [35, "Bromine", "Br"], [36, "Krypton", "Kr"],
  [37, "Rubidium", "Rb"], [38, "Strontium", "Sr"], [39, "Yttrium", "Y"], [40, "Zirconium", "Zr"],
  [41, "Niobium", "Nb"], [42, "Molybdenum", "Mo"], [43, "Technetium", "Tc"], [44, "Ruthenium", "Ru"],
  [45, "Rhodium", "Rh"], [46, "Palladium", "Pd"], [47, "Silver", "Ag"], [48, "Cadmium", "Cd"],
  [49, "Indium", "In"], [50, "Tin", "Sn"], [51, "Antimony", "Sb"], [52, "Tellurium", "Te"],
  [53, "Iodine", "I"], [54, "Xenon", "Xe"], [55, "Cesium", "Cs"], [56, "Barium", "Ba"],
  [57, "Lanthanum", "La"], [58, "Cerium", "Ce"], [59, "Praseodymium", "Pr"], [60, "Neodymium", "Nd"],
  [61, "Promethium", "Pm"], [62, "Samarium", "Sm"], [63, "Europium", "Eu"], [64, "Gadolinium", "Gd"],
  [65, "Terbium", "Tb"], [66, "Dysprosium", "Dy"], [67, "Holmium", "Ho"], [68, "Erbium", "Er"],
  [69, "Thulium", "Tm"], [70, "Ytterbium", "Yb"], [71, "Lutetium", "Lu"], [72, "Hafnium", "Hf"],
  [73, "Tantalum", "Ta"], [74, "Tungsten", "W"], [75, "Rhenium", "Re"], [76, "Osmium", "Os"],
  [77, "Iridium", "Ir"], [78, "Platinum", "Pt"], [79, "Gold", "Au"], [80, "Mercury", "Hg"],
  [81, "Thallium", "Tl"], [82, "Lead", "Pb"], [83, "Bismuth", "Bi"], [84, "Polonium", "Po"],
  [85, "Astatine", "At"], [86, "Radon", "Rn"], [87, "Francium", "Fr"], [88, "Radium", "Ra"],
  [89, "Actinium", "Ac"], [90, "Thorium", "Th"], [91, "Protactinium", "Pa"], [92, "Uranium", "U"],
  [93, "Neptunium", "Np"], [94, "Plutonium", "Pu"], [95, "Americium", "Am"], [96, "Curium", "Cm"],
  [97, "Berkelium", "Bk"], [98, "Californium", "Cf"], [99, "Einsteinium", "Es"], [100, "Fermium", "Fm"],
  [101, "Mendelevium", "Md"], [102, "Nobelium", "No"], [103, "Lawrencium", "Lr"], [104, "Rutherfordium", "Rf"],
  [105, "Dubnium", "Db"], [106, "Seaborgium", "Sg"], [107, "Bohrium", "Bh"], [108, "Hassium", "Hs"],
  [109, "Meitnerium", "Mt"], [110, "Darmstadtium", "Ds"], [111, "Roentgenium", "Rg"], [112, "Copernicium", "Cn"],
  [113, "Nihonium", "Nh"], [114, "Flerovium", "Fl"], [115, "Moscovium", "Mc"], [116, "Livermorium", "Lv"],
  [117, "Tennessine", "Ts"], [118, "Oganesson", "Og"],
];

const ELEMENT_POPULAR_BOOST = new Set([
  "Hydrogen", "Oxygen", "Carbon", "Gold", "Iron", "Nitrogen", "Silver", "Helium",
  "Copper", "Sodium", "Mercury", "Uranium", "Platinum", "Lead", "Zinc",
]);

function buildFallbackElements(): RefWikidataRecord[] {
  const out: RefWikidataRecord[] = [];
  for (const [z, name, symbol] of CHEMICAL_ELEMENTS_118) {
    const aliases = [symbol];
    if (name === "Aluminium") aliases.push("Aluminum");
    if (name === "Cesium") aliases.push("Caesium");
    if (name === "Sulfur") aliases.push("Sulphur");
    const sitelinks = (ELEMENT_POPULAR_BOOST.has(name) ? 180 : 125) - z;
    const rec = buildRefWikidataRecord({
      category: "chemical_element",
      externalId: `z${z}`,
      label: name,
      aliases,
      sitelinks: Math.max(20, sitelinks),
    });
    if (rec) out.push(rec);
  }
  return deduplicateWikidataRecords(out);
}

const FALLBACK_DOG_BREEDS: [string, string, number, string[]?][] = [
  ["Q38280", "German Shepherd", 92],
  ["Q38518", "Labrador Retriever", 81, ["Labrador"]],
  ["Q39377", "Golden Retriever", 78],
  ["Q21102", "Beagle", 72],
  ["Q38697", "Chihuahua", 71],
  ["Q38904", "Poodle", 70],
  ["Q38204", "Bulldog", 68, ["English Bulldog"]],
  ["Q38641", "Dachshund", 66],
  ["Q39224", "Siberian Husky", 65, ["Husky"]],
  ["Q38775", "Boxer", 60],
  ["Q39282", "Rottweiler", 58],
  ["Q38632", "Dobermann", 56, ["Doberman", "Doberman Pinscher"]],
  ["Q39085", "Pug", 55],
  ["Q38430", "Border Collie", 54],
  ["Q38605", "Dalmatian", 52],
  ["Q38873", "Shih Tzu", 50],
  ["Q38343", "Corgi", 49, ["Pembroke Welsh Corgi"]],
  ["Q38368", "French Bulldog", 48, ["Frenchie"]],
  ["Q38509", "Great Dane", 47],
  ["Q38300", "Australian Shepherd", 45],
  ["Q39116", "Samoyed", 42],
  ["Q37988", "Akita", 40, ["Akita Inu"]],
  ["Q38834", "Maltese", 38],
  ["Q38410", "Basset Hound", 36],
  ["Q38534", "Greyhound", 34],
  ["Q38957", "Whippet", 28],
  ["Q39012", "Vizsla", 24],
  ["Q38440", "Borzoi", 22],
  ["Q38556", "Irish Wolfhound", 20],
  ["Q39140", "Schipperke", 16],
  ["Q38790", "Keeshond", 14],
  ["Q39175", "Sloughi", 11],
  ["Q38888", "Otterhound", 9],
  ["Q38385", "Azawakh", 7],
  ["Q38850", "Norwegian Lundehund", 6],
];

const FALLBACK_INSTRUMENTS: [string, string, number, string[]?][] = [
  ["Q6607", "Guitar", 212],
  ["Q5994", "Piano", 173],
  ["Q8355", "Violin", 170],
  ["Q11404", "Drum", 151],
  ["Q11405", "Flute", 144],
  ["Q8338", "Trumpet", 136],
  ["Q9798", "Saxophone", 130],
  ["Q8371", "Cello", 122],
  ["Q8343", "Clarinet", 118],
  ["Q47369", "Harp", 114],
  ["Q8350", "Trombone", 108],
  ["Q510487", "Accordion", 104],
  ["Q8377", "Oboe", 98],
  ["Q131168", "Banjo", 94],
  ["Q8352", "Tuba", 90],
  ["Q8384", "Bassoon", 86],
  ["Q258896", "Ukulele", 84],
  ["Q165666", "Xylophone", 80],
  ["Q51290", "Harmonica", 78],
  ["Q188864", "Bagpipes", 74],
  ["Q17172850", "Harpsichord", 70],
  ["Q80284", "Viola", 68],
  ["Q107563", "Mandolin", 64],
  ["Q209968", "Double bass", 60, ["Contrabass", "Upright bass"]],
  ["Q159990", "French horn", 58],
  ["Q217122", "Sitar", 54],
  ["Q189737", "Marimba", 48],
  ["Q176542", "Balalaika", 42],
  ["Q216140", "Didgeridoo", 40],
  ["Q201032", "Theremin", 34],
  ["Q214141", "Ocarina", 30],
  ["Q206725", "Hurdy-gurdy", 22],
  ["Q752716", "Glass harmonica", 16],
  ["Q917278", "Nyckelharpa", 12],
];

const FALLBACK_OLYMPIC_GOLD_MEDALISTS: [string, string, number, string[]?][] = [
  ["Q1189", "Usain Bolt", 155],
  ["Q10132", "Rafael Nadal", 148],
  ["Q1426", "Roger Federer", 145],
  ["Q5812", "Novak Djokovic", 142],
  ["Q11459", "Serena Williams", 138],
  ["Q39562", "Michael Phelps", 134],
  ["Q22003152", "Simone Biles", 96],
  ["Q236634", "Carl Lewis", 92],
  ["Q104431", "Nadia Comăneci", 88, ["Nadia Comaneci"]],
  ["Q484523", "Jesse Owens", 86],
  ["Q171950", "Katie Ledecky", 72],
  ["Q310906", "Paavo Nurmi", 68],
  ["Q52642", "Mo Farah", 64],
  ["Q233979", "Larisa Latynina", 62],
  ["Q139543", "Mark Spitz", 60],
  ["Q193399", "Kohei Uchimura", 56],
  ["Q434818", "Eliud Kipchoge", 54],
  ["Q229883", "Shelly-Ann Fraser-Pryce", 50],
  ["Q241634", "Allyson Felix", 48],
  ["Q19033", "Yuzuru Hanyu", 46],
  ["Q241242", "Shaun White", 44],
  ["Q240529", "Chris Hoy", 42],
  ["Q262408", "Birgit Fischer", 38],
  ["Q66363755", "Yuto Horigome", 30, ["Horigome", "Yuto"]],
  ["Q242530", "Sawao Kato", 28],
  ["Q268811", "Svetlana Khorkina", 26],
  ["Q287495", "Naim Süleymanoğlu", 24],
  ["Q158478", "Aladár Gerevich", 22],
  ["Q312451", "Edoardo Mangiarotti", 20],
  ["Q447692", "Clas Thunberg", 18],
];

const FALLBACK_ANIME: [string, string, number, string[]?][] = [
  ["al_16498", "Attack on Titan", 850, ["Shingeki no Kyojin"]],
  ["al_1535", "Death Note", 780],
  ["al_101922", "Demon Slayer: Kimetsu no Yaiba", 750, ["Kimetsu no Yaiba"]],
  ["al_113415", "Jujutsu Kaisen", 720],
  ["al_21459", "My Hero Academia", 700, ["Boku no Hero Academia"]],
  ["al_5114", "Fullmetal Alchemist: Brotherhood", 680],
  ["al_20", "Naruto", 660],
  ["al_21", "One Piece", 640],
  ["al_21087", "One-Punch Man", 620, ["One Punch Man"]],
  ["al_199", "Spirited Away", 580, ["Sen to Chihiro no Kamikakushi"]],
  ["al_21519", "Your Name.", 560, ["Kimi no Na wa."]],
  ["al_1", "Cowboy Bebop", 520],
  ["al_30", "Neon Genesis Evangelion", 500],
  ["al_813", "Dragon Ball Z", 480],
  ["al_9253", "Steins;Gate", 460],
  ["al_11061", "Hunter x Hunter", 440],
  ["al_20958", "ERASED", 400, ["Boku dake ga Inai Machi"]],
  ["al_20665", "Your Lie in April", 380, ["Shigatsu wa Kimi no Uso"]],
  ["al_20755", "Assassination Classroom", 360],
  ["al_205", "Samurai Champloo", 300],
  ["al_101348", "Vinland Saga", 280],
  ["al_457", "Mushishi", 180],
  ["al_22135", "Ping Pong the Animation", 120],
  ["al_3701", "Kaiba", 60],
  ["al_26", "Texhnolyze", 40],
];

const FALLBACK_POKEMON: [string, string, number, string[]?][] = [
  ["25", "Pikachu", 300],
  ["6", "Charizard", 260],
  ["1", "Bulbasaur", 240],
  ["4", "Charmander", 240],
  ["7", "Squirtle", 240],
  ["150", "Mewtwo", 235],
  ["151", "Mew", 225],
  ["133", "Eevee", 230],
  ["94", "Gengar", 220],
  ["143", "Snorlax", 215],
  ["39", "Jigglypuff", 210],
  ["130", "Gyarados", 205],
  ["149", "Dragonite", 200],
  ["54", "Psyduck", 195],
  ["448", "Lucario", 195],
  ["658", "Greninja", 190],
  ["384", "Rayquaza", 188],
  ["249", "Lugia", 185],
  ["282", "Gardevoir", 180],
  ["445", "Garchomp", 178],
  ["493", "Arceus", 175],
  ["131", "Lapras", 170],
  ["132", "Ditto", 168],
  ["197", "Umbreon", 166],
  ["68", "Machamp", 162],
  ["65", "Alakazam", 160],
  ["250", "Ho-Oh", 140],
  ["474", "Porygon-Z", 90],
  ["772", "Type: Null", 55],
  ["784", "Kommo-o", 40],
  ["866", "Mr. Rime", 25],
  ["1004", "Chi-Yu", 12],
];

function buildCuratedFallback(
  category: string,
  entries: [string, string, number, string[]?][]
): RefWikidataRecord[] {
  const records: RefWikidataRecord[] = [];
  for (const [externalId, label, sitelinks, aliases] of entries) {
    const rec = buildRefWikidataRecord({
      category,
      externalId,
      label,
      aliases,
      sitelinks,
    });
    if (rec) records.push(rec);
  }
  return deduplicateWikidataRecords(records);
}

export function getFallbackWikidataRecords(category: string): RefWikidataRecord[] {
  switch (category) {
    case "chemical_element":
      return buildFallbackElements();
    case "dog_breed":
      return buildCuratedFallback("dog_breed", FALLBACK_DOG_BREEDS);
    case "instrument":
      return buildCuratedFallback("instrument", FALLBACK_INSTRUMENTS);
    case "olympic_gold_medalist":
      return buildCuratedFallback("olympic_gold_medalist", FALLBACK_OLYMPIC_GOLD_MEDALISTS);
    case "anime":
      return buildCuratedFallback("anime", FALLBACK_ANIME);
    case "pokemon":
      return buildCuratedFallback("pokemon", FALLBACK_POKEMON);
    default:
      return [];
  }
}

async function runSparqlQuery(
  client: HttpClient,
  sparql: string
): Promise<WikidataSparqlBinding[]> {
  const url = `${WDQS_ENDPOINT}?format=json&query=${encodeURIComponent(sparql)}`;
  const data = await client.fetchJson<WikidataSparqlResponse>(url, {
    headers: {
      Accept: "application/sparql-results+json",
    },
  });
  return data.results?.bindings ?? [];
}

async function fetchAnimeFromAniList(
  client: HttpClient,
  pages = 4
): Promise<RefWikidataRecord[]> {
  const allMedia: AniListMediaItem[] = [];
  for (let page = 1; page <= pages; page++) {
    const res = await client.request(ANILIST_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        query: ANILIST_TOP_ANIME_QUERY,
        variables: { page, perPage: 50 },
      }),
    });

    const json = (await res.json()) as AniListPageResponse;
    const media = json.data?.Page?.media ?? [];
    allMedia.push(...media);

    const hasNext = json.data?.Page?.pageInfo?.hasNextPage ?? false;
    if (!hasNext) break;

    const remainingHeader = res.headers.get("x-ratelimit-remaining");
    if (remainingHeader !== null && Number(remainingHeader) <= 2) {
      break;
    }
  }
  return parseAniListMedia(allMedia);
}

export async function fetchWikidataCategory(
  category: string,
  client: HttpClient
): Promise<{
  records: RefWikidataRecord[];
  result: Omit<CategorySyncResult, "upserted">;
}> {
  let records: RefWikidataRecord[] = [];
  let fetched = 0;
  let source = "wikidata_sparql";
  let usedFallback = false;
  let error: string | undefined;

  try {
    if (category === "chemical_element") {
      const bindings = await runSparqlQuery(client, CHEMICAL_ELEMENT_SPARQL);
      fetched = bindings.length;
      records = parseWikidataBindings("chemical_element", bindings);
      if (records.length < 100) {
        // Merge deterministic 118-element symbols/fallbacks if WDQS returned partial results
        records = deduplicateWikidataRecords([
          ...records,
          ...getFallbackWikidataRecords("chemical_element"),
        ]);
      }
    } else if (category === "dog_breed") {
      const bindings = await runSparqlQuery(client, DOG_BREED_SPARQL);
      fetched = bindings.length;
      records = parseWikidataBindings("dog_breed", bindings);
    } else if (category === "instrument") {
      const bindings = await runSparqlQuery(client, INSTRUMENT_SPARQL);
      fetched = bindings.length;
      records = parseWikidataBindings("instrument", bindings);
    } else if (category === "olympic_gold_medalist") {
      // Run both direct P166 (guarantees Yuto Horigome) and UNION qualifier query
      const merged: RefWikidataRecord[] = [];
      let directErr: unknown;
      let unionErr: unknown;

      try {
        const directBindings = await runSparqlQuery(client, OLYMPIC_DIRECT_P166_SPARQL);
        fetched += directBindings.length;
        merged.push(...parseWikidataBindings("olympic_gold_medalist", directBindings));
      } catch (err) {
        directErr = err;
      }

      try {
        const unionBindings = await runSparqlQuery(client, OLYMPIC_UNION_SPARQL);
        fetched += unionBindings.length;
        merged.push(...parseWikidataBindings("olympic_gold_medalist", unionBindings));
      } catch (err) {
        unionErr = err;
      }

      if (merged.length === 0) {
        throw unionErr ?? directErr ?? new Error("No Olympic gold medalists returned from WDQS");
      }

      records = deduplicateWikidataRecords(merged);
      if (unionErr && !directErr) {
        error = `WDQS UNION partial fallback: ${
          unionErr instanceof Error ? unionErr.message : String(unionErr)
        }`;
      }
    } else if (category === "anime") {
      source = "anilist_graphql";
      try {
        records = await fetchAnimeFromAniList(client, 4);
        fetched = records.length;
      } catch (aniErr) {
        source = "wikidata_sparql";
        const bindings = await runSparqlQuery(client, ANIME_SPARQL);
        fetched = bindings.length;
        records = parseWikidataBindings("anime", bindings);
        error = `AniList failed (${
          aniErr instanceof Error ? aniErr.message : String(aniErr)
        }); used WDQS secondary`;
      }
    } else if (category === "pokemon") {
      source = "pokeapi";
      const data = await client.fetchJson<PokeApiSpeciesListResponse>(
        POKEAPI_SPECIES_URL
      );
      const list = data.results ?? [];
      fetched = list.length;
      records = parsePokeApiSpeciesList(list);
    } else {
      throw new Error(`Unsupported wikidata category: "${category}"`);
    }

    if (records.length === 0) {
      throw new Error(`Zero valid records parsed for "${category}"`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const fallback = getFallbackWikidataRecords(category);
    if (fallback.length === 0) {
      throw err;
    }
    records = fallback;
    usedFallback = true;
    source = `${source}_fallback`;
    error = msg;
  }

  return {
    records,
    result: {
      category,
      source,
      fetched,
      valid: records.length,
      usedFallback,
      error,
      sampleLabels: records.slice(0, 5).map((r) => r.label),
    },
  };
}
