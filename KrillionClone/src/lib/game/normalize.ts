export function normalizeAnswer(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(the|a|an)\s+/i, "")
    .trim();
}

/**
 * Optimal String Alignment (restricted Damerau-Levenshtein) distance:
 * counts insertions, deletions, substitutions, AND adjacent transpositions
 * (e.g. "portgual" -> "portugal") as a single edit (cost = 1).
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (a === b) return 0;
  if (m === 0) return n;
  if (n === 0) return m;

  const d: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, d[i - 2][j - 2] + 1);
      }
      d[i][j] = val;
    }
  }

  return d[m][n];
}

export interface AnswerCandidateRow {
  canonical: string;
  normalized: string;
  aliasesJson: string;
  tier: string;
  score: number;
}

/**
 * Proper nouns and proper adjectives that must be capitalized in LKrillion answers,
 * regardless of where they appear in a sentence.
 *
 * Example:
 * - "Northern pike" (Northern is word 0 -> capitalized; pike is common noun -> lowercase)
 * - "Sordid snapper" (Sordid is word 0 -> capitalized; snapper is common noun -> lowercase)
 * - "Atlantic salmon" (Atlantic is proper adjective -> capitalized; salmon is common noun -> lowercase)
 * - "Bengal tiger" (Bengal is proper adjective -> capitalized; tiger is common noun -> lowercase)
 * - "Papua New Guinea" (Papua, New, Guinea are proper nouns -> all capitalized)
 */
const PROPER_WORDS = new Set([
  // Geographic / Directional proper names & regions
  "north", "south", "east", "west",
  "northern", "southern", "eastern", "western",
  "northeastern", "northwestern", "southeastern", "southwestern",
  "central", "upper", "lower", "middle",

  // Continents, Oceans & Oceanic Basins
  "atlantic", "pacific", "indian", "arctic", "antarctic",
  "africa", "african", "asia", "asian", "europe", "european",
  "america", "american", "australia", "australian", "oceania",
  "antarctica",

  // Regions, Seas, Rivers & Mountain Ranges
  "amazon", "amazonian", "sahara", "saharan", "himalaya", "himalayan",
  "mediterranean", "caribbean", "caspian", "baltic", "balkan", "caucasian",
  "tibetan", "mongolian", "galapagos", "andes", "andean", "patagonia", "patagonian",
  "alaska", "alaskan", "california", "californian", "hawaii", "hawaiian",
  "florida", "texas", "siberia", "siberian", "bengal", "persia", "persian",
  "nile", "mississippi", "everest", "rocky", "appalachian", "alps", "alpine",

  // Countries, Nationalities, Cultures & Peoples
  "algeria", "angola", "benin", "botswana", "burkina", "faso", "burundi", "cameroon", "cabo", "verde",
  "chad", "comoros", "congo", "djibouti", "egypt", "eritrea", "eswatini", "ethiopia", "gabon", "gambia",
  "ghana", "bissau", "kenya", "lesotho", "liberia", "libya", "madagascar", "malawi", "mali",
  "mauritania", "mauritius", "morocco", "mozambique", "namibia", "niger", "nigeria", "rwanda", "senegal",
  "seychelles", "sierra", "leone", "somalia", "sudan", "tanzania", "togo", "tunisia", "uganda", "zambia", "zimbabwe",
  "france", "germany", "italy", "spain", "portugal", "greece", "norway", "sweden", "finland", "denmark",
  "iceland", "poland", "austria", "belgium", "netherlands", "switzerland", "ireland", "britain", "england",
  "scotland", "wales", "russia", "ukraine", "belarus", "romania", "bulgaria", "hungary", "serbia", "croatia",
  "slovakia", "slovenia", "china", "japan", "india", "korea", "indonesia", "pakistan", "bangladesh",
  "vietnam", "thailand", "philippines", "malaysia", "singapore", "taiwan", "mongolia", "nepal", "bhutan",
  "myanmar", "cambodia", "laos", "israel", "jordan", "lebanon", "syria", "iraq", "iran", "saudi",
  "yemen", "oman", "qatar", "kuwait", "brazil", "argentina", "colombia", "peru", "chile", "venezuela",
  "ecuador", "bolivia", "paraguay", "uruguay", "guyana", "suriname", "canada", "mexico", "cuba", "haiti",
  "jamaica", "panama", "guatemala", "honduras", "belize", "nicaragua", "australia", "zealand", "fiji", "samoa",
  "afghan", "albanian", "algerian", "argentine", "armenian", "austrian",
  "belgian", "bolivian", "brazilian", "british", "bulgarian", "cambodian",
  "canadian", "chilean", "chinese", "colombian", "croatian", "cuban",
  "czech", "danish", "dutch", "egyptian", "english", "estonian", "ethiopian",
  "filipino", "finnish", "french", "georgian", "german", "greek", "guatemalan",
  "haitian", "honduran", "hungarian", "icelandic", "indian", "indonesian",
  "iranian", "iraqi", "irish", "israeli", "italian", "jamaican", "japanese",
  "jordanian", "kazakh", "kenyan", "korean", "laotian", "latvian", "lebanese",
  "lithuanian", "malaysian", "mexican", "moroccan", "nepali", "new",
  "nigerian", "norwegian", "pakistani", "panamanian", "peruvian", "polish",
  "portuguese", "romanian", "russian", "scottish", "serbian", "singaporean",
  "slovak", "slovenian", "somali", "spanish", "swedish", "swiss", "syrian",
  "taiwanese", "thai", "tunisian", "turkish", "ukrainian", "uruguayan",
  "venezuelan", "vietnamese", "welsh", "zambian", "zimbabwean",
  "york", "angeles", "francisco", "orleans", "jersey", "guinea", "papua",
  "costa", "rica", "salvador", "lanka", "sri", "kong", "hong", "puerto", "rico",
  "arabia", "states", "kingdom", "republic", "islands", "coast", "solomon", "marshall",

  // Religious, Historical & Specific Titles
  "jewish", "christian", "islamic", "muslim", "buddhist", "hindu", "roman",
  "saint", "st", "mount", "mt", "king", "queen", "prince", "princess"
]);

const ACRONYMS = new Set([
  "usa", "uk", "dna", "rna", "rpg", "tv", "ufo", "dj", "mc", "ussr", "fbi", "cia", "nasa", "un"
]);

const ROMAN_NUMERALS_REGEX = /^(i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii|xiii|xiv|xv|xvi|xvii|xviii|xix|xx)$/i;

/**
 * Formats canonical answers according to LKrillion grammar rules:
 * 1. The first letter of the answer is always capitalized (starts a sentence).
 * 2. Proper nouns and proper adjectives are always capitalized, regardless of position.
 * 3. All other words (common nouns, common adjectives, verbs, prepositions, articles)
 *    are lowercase.
 *
 * Examples:
 * - "nothern pike" -> "Northern pike"
 * - "blue snapper fish" -> "Sordid snapper" (if canonical is "sordid snapper")
 * - "dust pan" -> "Dustpan"
 * - "cheetah" -> "Cheetah"
 * - "atlantic salmon" -> "Atlantic salmon"
 * - "bengal tiger" -> "Bengal tiger"
 */
export function formatCanonicalAnswer(raw: string): string {
  if (!raw || !raw.trim()) return "";
  const cleaned = raw.trim().replace(/\s+/g, " ");

  const words = cleaned.split(" ");
  const formattedWords = words.map((word, index) => {
    // Preserve any leading/trailing punctuation or quotes
    const match = word.match(/^([^a-zA-Z0-9]*)([a-zA-Z0-9'’-]+)([^a-zA-Z0-9]*)$/);
    if (!match) return word;

    const [, leading, core, trailing] = match;
    const lower = core.toLowerCase();

    // Check for hyphenated compound words like "port-au-prince" or "great-tailed"
    if (lower.includes("-")) {
      const parts = lower.split("-");
      const formattedParts = parts.map((part, partIdx) => {
        if (ACRONYMS.has(part)) return part.toUpperCase();
        if (ROMAN_NUMERALS_REGEX.test(part)) return part.toUpperCase();
        if (index === 0 && partIdx === 0) {
          return part.charAt(0).toUpperCase() + part.slice(1);
        }
        if (PROPER_WORDS.has(part)) {
          return part.charAt(0).toUpperCase() + part.slice(1);
        }
        return part;
      });
      return `${leading}${formattedParts.join("-")}${trailing}`;
    }

    let formattedCore: string;

    if (ACRONYMS.has(lower)) {
      formattedCore = lower.toUpperCase();
    } else if (ROMAN_NUMERALS_REGEX.test(lower)) {
      formattedCore = lower.toUpperCase();
    } else if (index === 0) {
      // First letter of the answer is capitalized
      formattedCore = lower.charAt(0).toUpperCase() + lower.slice(1);
    } else if (PROPER_WORDS.has(lower)) {
      // Proper nouns & proper adjectives always capitalized
      formattedCore = lower.charAt(0).toUpperCase() + lower.slice(1);
    } else {
      // Common nouns, adjectives, etc. remain lowercase
      formattedCore = lower;
    }

    return `${leading}${formattedCore}${trailing}`;
  });

  return formattedWords.join(" ");
}

/**
 * Checks if a specific word is a known proper noun, proper adjective, acronym, or Roman numeral.
 */
export function isProperWord(word: string): boolean {
  const clean = word.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!clean) return false;
  return (
    PROPER_WORDS.has(clean) ||
    ACRONYMS.has(clean) ||
    ROMAN_NUMERALS_REGEX.test(clean)
  );
}

/**
 * Returns true if an answer has any word that strictly requires capitalization
 * under the proper noun / proper adjective / acronym rules.
 *
 * For single-word answers (e.g. "Pineapple", "Homelander", "Egypt", "Koala"),
 * the initial letter is capitalized purely as start-of-sentence formatting for display.
 * Users submitting a single word are unambiguous and never need confirmation for casing.
 * These return FALSE.
 *
 * For multi-word phrases containing proper nouns, proper adjectives, or acronyms
 * (e.g. "Northern pike", "Atlantic salmon", "New York", "Home Lander", "World War II"),
 * this returns TRUE.
 */
export function hasProperCapitalizationRequirement(formatted: string): boolean {
  if (!formatted) return false;
  const words = formatted.trim().split(/\s+/);
  // Single-word answers never require capitalization confirmation:
  // Sentence display capitalizes them automatically, and user intent is unambiguous.
  if (words.length <= 1) return false;

  // 1. Any word that is a known proper word / acronym / Roman numeral
  for (const w of words) {
    const parts = w.split("-");
    for (const p of parts) {
      if (isProperWord(p)) return true;
    }
  }

  // 2. Any word beyond the first word (index > 0) that has a capital letter
  // (e.g. "Harry Potter", "New Zealand", "Grand Theft Auto", "Rio de Janeiro", "Home Lander")
  for (let i = 1; i < words.length; i++) {
    const clean = words[i].replace(/^[^a-zA-Z0-9]+/, "");
    if (clean && clean.charAt(0) >= "A" && clean.charAt(0) <= "Z") {
      return true;
    }
  }

  return false;
}

/**
 * Determines whether a submitted answer requires an auto-correct confirmation prompt.
 *
 * Rules:
 * 1. Single-word answers:
 *    - Always give the answer (no confirmation) for exact matches regardless of casing
 *      (e.g. "homelander" -> "Homelander", "pineapple" -> "Pineapple", "egypt" -> "Egypt", "usa" -> "USA").
 *    - Always give the answer (no confirmation) for minor typos on single words
 *      (e.g. "Kaoala" / "kaola" -> "Koala", "pineaple" -> "Pineapple", "bas" -> "Bass").
 *    - Only prompt confirmation if it is an acronym or major replacement (e.g. "dp" -> "Deadpool").
 *
 * 2. Multi-word answers:
 *    - Exact match on common words (no proper nouns, e.g. "sordid snapper" -> "Sordid snapper"):
 *      Give the answer immediately without confirmation.
 *    - Word count mismatch (e.g. "home lander" -> "Homelander", "gta5" -> "Grand Theft Auto V"):
 *      Prompt confirmation.
 *    - Multi-word phrases with proper nouns/names where capitalization was omitted
 *      (e.g. "home lander" -> "Home Lander", "northern pike" -> "Northern pike"):
 *      Prompt confirmation.
 *    - Multi-word typos, aliases, or fuzzy matches (e.g. "nothern pike" -> "Northern pike", "blue snapper fish" -> "Sordid snapper"):
 *      Prompt confirmation.
 */
export function shouldConfirmCorrection(
  rawAnswer: string,
  formattedCanonical: string,
  wasFuzzy: boolean
): boolean {
  const userNorm = normalizeAnswer(rawAnswer);
  const canonicalNorm = normalizeAnswer(formattedCanonical);

  const userWords = userNorm.split(/\s+/).filter(Boolean);
  const canonicalWords = canonicalNorm.split(/\s+/).filter(Boolean);

  // 1. Single-word answers
  if (userWords.length <= 1 && canonicalWords.length <= 1) {
    // 1a. Exact spelling match regardless of casing -> accept immediately
    if (userNorm === canonicalNorm) {
      return false;
    }

    // 1b. Minor typo on a single word (e.g. "Kaoala" -> "Koala", "bas" -> "Bass") -> accept immediately
    const maxDist = canonicalNorm.length >= 8 ? 2 : 1;
    const dist = damerauLevenshtein(userNorm, canonicalNorm);
    if (dist <= maxDist) {
      return false;
    }

    // 1c. Major replacement or acronym on single words (e.g. "dp" -> "Deadpool") -> confirm
    return true;
  }

  // 2. Word count mismatch (e.g. "home lander" -> "Homelander", "gta5" -> "Grand Theft Auto V")
  if (userWords.length !== canonicalWords.length) {
    return true;
  }

  // 3. Multi-word exact spelling match
  if (userNorm === canonicalNorm) {
    // If it has no proper capitalization requirement (e.g. "sordid snapper" -> "Sordid snapper"), accept immediately
    if (!hasProperCapitalizationRequirement(formattedCanonical)) {
      return false;
    }
    // If it has proper nouns/names (e.g. "Northern pike", "Atlantic salmon", "Home Lander", "New York"),
    // confirm if proper capitalization was omitted.
    return rawAnswer.trim() !== formattedCanonical.trim();
  }

  // 4. Multi-word typo, alias, or fuzzy match
  return true;
}

function romanToNum(s: string): string {
  const map: Record<string, string> = {
    i: "1",
    ii: "2",
    iii: "3",
    iiii: "4",
    iv: "4",
    v: "5",
    vi: "6",
    vii: "7",
    viii: "8",
    ix: "9",
    x: "10",
  };
  return map[s] || s;
}

export function normalizeRoman(phrase: string): string {
  return phrase
    .split(/\s+/)
    .map((w) => romanToNum(w))
    .join(" ");
}

export function getCandidateSegments(title: string): string[] {
  const parts = title
    .split(/[:\-\/|–—]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  if (parts.length <= 1) return [];
  return parts;
}

export function getCandidateAcronyms(title: string): string[] {
  const results = new Set<string>();
  const clean = title.toLowerCase().trim();
  if (!clean) return [];

  const segments = clean
    .split(/[:\-\/]/)
    .map((s) => s.trim())
    .filter(Boolean);

  function processWords(phrase: string): string[] {
    const words = phrase
      .split(/\s+/)
      .map((w) => w.replace(/[^a-z0-9]/g, ""))
      .filter(Boolean);
    if (words.length <= 1) return [];

    const mapped = words.map((w) => romanToNum(w));

    // 1. All initials with numbers preserved
    const allInitials = mapped
      .map((w) => (/^\d+$/.test(w) ? w : w[0]))
      .join("");

    // 2. Stop words filtered (e.g. "of", "the", "and")
    const stopWords = new Set([
      "of",
      "the",
      "and",
      "a",
      "an",
      "in",
      "for",
      "on",
      "to",
    ]);
    const noStop = mapped.filter((w) => !stopWords.has(w));
    const noStopInitials = noStop
      .map((w) => (/^\d+$/.test(w) ? w : w[0]))
      .join("");

    return [allInitials, noStopInitials];
  }

  for (const seg of segments) {
    for (const acr of processWords(seg)) {
      if (acr.length >= 2) results.add(acr);
    }
  }

  if (segments.length > 1) {
    for (const acr of processWords(clean.replace(/[:\-\/]/g, " "))) {
      if (acr.length >= 2) results.add(acr);
    }
  }

  if (clean.startsWith("the ")) {
    for (const acr of processWords(clean.slice(4))) {
      if (acr.length >= 2) results.add(acr);
    }
  }

  return Array.from(results);
}

export function findBestAnswerMatch<T extends AnswerCandidateRow>(
  rawAnswer: string,
  candidates: T[]
): { row: T; wasFuzzy: boolean } | null {
  const norm = normalizeAnswer(rawAnswer);
  if (!norm) return null;

  // 1. Exact normalized or alias match
  for (const row of candidates) {
    if (row.normalized === norm) {
      return { row, wasFuzzy: false };
    }
    const aliases: string[] = JSON.parse(row.aliasesJson || "[]");
    for (const alias of aliases) {
      if (normalizeAnswer(alias) === norm) {
        return { row, wasFuzzy: false };
      }
    }
  }

  // 2. Subtitle / Segment match & Roman numeral equivalence
  // (e.g. "black ops 4" -> "Call of Duty: Black Ops 4", "Grand Theft Auto 5" -> "Grand Theft Auto V")
  const normRoman = normalizeRoman(norm);
  for (const row of candidates) {
    if (normalizeRoman(row.normalized) === normRoman) {
      return { row, wasFuzzy: true };
    }
    const segments = getCandidateSegments(row.canonical);
    for (const seg of segments) {
      const segNorm = normalizeAnswer(seg);
      const segRoman = normalizeRoman(segNorm);
      if (segNorm === norm || segRoman === normRoman) {
        return { row, wasFuzzy: true };
      }
      if (
        Math.abs(segRoman.length - normRoman.length) <= 1 &&
        segRoman.length >= 5
      ) {
        const dist = damerauLevenshtein(normRoman, segRoman);
        if (dist <= 1) {
          return { row, wasFuzzy: true };
        }
      }
    }
  }

  // 3. Acronym / Initialism match (e.g. "bo4" -> "Call of Duty: Black Ops 4", "lotr" -> "The Lord of the Rings")
  const normCompact = norm.replace(/\s+/g, "");
  if (normCompact.length >= 2 && normCompact.length <= 7) {
    for (const row of candidates) {
      const acronyms = getCandidateAcronyms(row.canonical);
      for (const acr of acronyms) {
        if (acr.replace(/\s+/g, "") === normCompact) {
          return { row, wasFuzzy: true };
        }
      }
      const aliases: string[] = JSON.parse(row.aliasesJson || "[]");
      for (const alias of aliases) {
        const aliasAcrs = getCandidateAcronyms(alias);
        for (const acr of aliasAcrs) {
          if (acr.replace(/\s+/g, "") === normCompact) {
            return { row, wasFuzzy: true };
          }
        }
      }
    }
  }

  // 3. Damerau-Levenshtein fuzzy match (allow >= 3 chars, e.g. "bas" -> "bass")
  if (norm.length < 3) return null;
  const maxDist = norm.length >= 8 ? 2 : 1;

  let bestRow: T | null = null;
  let bestDist = Infinity;

  for (const row of candidates) {
    const targets = [row.normalized];
    const aliases: string[] = JSON.parse(row.aliasesJson || "[]");
    for (const alias of aliases) {
      const an = normalizeAnswer(alias);
      if (an.length >= 3) targets.push(an);
    }

    for (const target of targets) {
      if (Math.abs(target.length - norm.length) > maxDist) continue;
      const dist = damerauLevenshtein(norm, target);
      if (dist <= maxDist) {
        if (
          dist < bestDist ||
          (dist === bestDist && bestRow && row.score < bestRow.score)
        ) {
          bestDist = dist;
          bestRow = row;
        }
      }
    }
  }

  return bestRow ? { row: bestRow, wasFuzzy: true } : null;
}
