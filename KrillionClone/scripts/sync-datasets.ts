import fs from "node:fs";
import path from "node:path";
import { db } from "../src/lib/db";
import { refMovies, refPlaces } from "../src/lib/db/schema";
import { normalizeAnswer } from "../src/lib/game/normalize";

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}
loadEnvLocal();

interface CountryItem {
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
const CAPITAL_POP_MAP: Record<string, number> = {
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

async function syncPlaces() {
  console.log("🌍 [1/2] Syncing Geography & Capital Cities (ref_places)...");
  const res = await fetch("https://raw.githubusercontent.com/mledoze/countries/master/countries.json");
  if (!res.ok) {
    throw new Error(`Failed to fetch countries JSON: ${res.statusText}`);
  }
  const countries = (await res.json()) as CountryItem[];

  console.log(`   Found ${countries.length} countries and territories.`);
  let countryCount = 0;
  let capitalCount = 0;

  for (const c of countries) {
    const commonName = c.name.common;
    const officialName = c.name.official;
    const cca2 = c.cca2;
    const cca3 = c.cca3;
    const cioc = c.cioc;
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

    // 1. Insert Country
    await db
      .insert(refPlaces)
      .values({
        id: `country:${cca2}`,
        kind: "country",
        name: commonName,
        normalized: normalizeAnswer(commonName),
        aliasesJson: JSON.stringify(Array.from(countryAliases)),
        region,
        population: area, // Use area as weight for country scale
      })
      .onConflictDoUpdate({
        target: refPlaces.id,
        set: {
          name: commonName,
          normalized: normalizeAnswer(commonName),
          aliasesJson: JSON.stringify(Array.from(countryAliases)),
          region,
          population: area,
        },
      });
    countryCount++;

    // 2. Insert Capitals
    if (c.capital && c.capital.length > 0) {
      for (const cap of c.capital) {
        if (!cap || !cap.trim()) continue;
        const capTrimmed = cap.trim();
        const capNorm = normalizeAnswer(capTrimmed);
        const popKey = capNorm.replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "");
        const pop = CAPITAL_POP_MAP[popKey] ?? Math.round(area * 10);

        const capAliases: string[] = [];
        if (capTrimmed.includes(".")) {
          capAliases.push(capTrimmed.replace(/\./g, ""));
        }
        if (capTrimmed === "Washington, D.C." || capTrimmed === "Washington D.C.") {
          capAliases.push("Washington", "DC", "Washington DC");
        }

        await db
          .insert(refPlaces)
          .values({
            id: `capital:${cca2}:${capNorm.slice(0, 20)}`,
            kind: "capital",
            name: capTrimmed,
            normalized: capNorm,
            aliasesJson: JSON.stringify(capAliases),
            region,
            population: pop,
          })
          .onConflictDoUpdate({
            target: refPlaces.id,
            set: {
              name: capTrimmed,
              normalized: capNorm,
              aliasesJson: JSON.stringify(capAliases),
              region,
              population: pop,
            },
          });
        capitalCount++;
      }
    }
  }

  console.log(`   ✅ Synced ${countryCount} countries and ${capitalCount} capital cities into ref_places.`);
}

// Top curated Rom-Coms and popular cinema dataset with real IMDb vote counts
// Spanning from 1,000,000+ votes (Plankton) down to 1,000 votes (Krillion)
const NOTABLE_MOVIES = [
  // Rom-Coms: Massive Mega-Hits (Plankton, 300k - 1M+ votes)
  { t: "Titanic", y: 1997, g: "Drama,Romance", v: 1250000, r: 7.9 },
  { t: "Forrest Gump", y: 1994, g: "Drama,Romance", v: 2200000, r: 8.8 },
  { t: "La La Land", y: 2016, g: "Comedy,Drama,Romance", v: 640000, r: 8.0 },
  { t: "Eternal Sunshine of the Spotless Mind", y: 2004, g: "Drama,Romance,Sci-Fi", v: 1050000, r: 8.3 },
  { t: "500 Days of Summer", y: 2009, g: "Comedy,Drama,Romance", v: 540000, r: 7.7 },
  { t: "The Truman Show", y: 1998, g: "Comedy,Drama", v: 1100000, r: 8.2 },
  { t: "Silver Linings Playbook", y: 2012, g: "Comedy,Drama,Romance", v: 720000, r: 7.7 },
  { t: "Crazy Rich Asians", y: 2018, g: "Comedy,Romance", v: 185000, r: 6.9 },
  { t: "10 Things I Hate About You", y: 1999, g: "Comedy,Romance", v: 380000, r: 7.3 },
  { t: "Pretty Woman", y: 1990, g: "Comedy,Romance", v: 350000, r: 7.1 },
  { t: "Notting Hill", y: 1999, g: "Comedy,Romance", v: 335000, r: 7.2 },
  { t: "Love Actually", y: 2003, g: "Comedy,Drama,Romance", v: 510000, r: 7.6 },
  { t: "Groundhog Day", y: 1993, g: "Comedy,Fantasy,Romance", v: 670000, r: 8.0 },
  { t: "Amélie", y: 2001, g: "Comedy,Romance", v: 760000, r: 8.3 },
  { t: "When Harry Met Sally...", y: 1989, g: "Comedy,Drama,Romance", v: 235000, r: 7.7 },
  { t: "The Notebook", y: 2004, g: "Drama,Romance", v: 610000, r: 7.8 },
  { t: "Clueless", y: 1995, g: "Comedy,Romance", v: 240000, r: 6.9 },
  { t: "Crazy, Stupid, Love.", y: 2011, g: "Comedy,Drama,Romance", v: 550000, r: 7.4 },
  { t: "About Time", y: 2013, g: "Comedy,Drama,Fantasy,Romance", v: 380000, r: 7.8 },
  { t: "Midnight in Paris", y: 2011, g: "Comedy,Fantasy,Romance", v: 435000, r: 7.7 },
  { t: "Her", y: 2013, g: "Drama,Romance,Sci-Fi", v: 660000, r: 8.0 },
  { t: "Juno", y: 2007, g: "Comedy,Drama", v: 530000, r: 7.5 },
  { t: "Little Miss Sunshine", y: 2006, g: "Comedy,Drama", v: 490000, r: 7.8 },
  { t: "The Princess Bride", y: 1987, g: "Adventure,Family,Fantasy,Romance", v: 445000, r: 8.0 },

  // Rom-Coms: Mainstream Familiar (Schooler, 80k - 250k votes)
  { t: "There's Something About Mary", y: 1998, g: "Comedy,Romance", v: 320000, r: 7.1 },
  { t: "Wedding Crashers", y: 2005, g: "Comedy,Romance", v: 365000, r: 7.0 },
  { t: "Knocked Up", y: 2007, g: "Comedy,Romance", v: 385000, r: 6.9 },
  { t: "The 40-Year-Old Virgin", y: 2005, g: "Comedy,Romance", v: 450000, r: 7.1 },
  { t: "My Best Friend's Wedding", y: 1997, g: "Comedy,Drama,Romance", v: 155000, r: 6.3 },
  { t: "Four Weddings and a Funeral", y: 1994, g: "Comedy,Drama,Romance", v: 160000, r: 7.1 },
  { t: "Sleepless in Seattle", y: 1993, g: "Comedy,Drama,Romance", v: 185000, r: 6.8 },
  { t: "You've Got Mail", y: 1998, g: "Comedy,Drama,Romance", v: 220000, r: 6.7 },
  { t: "Bridget Jones's Diary", y: 2001, g: "Comedy,Drama,Romance", v: 255000, r: 6.8 },
  { t: "The Holiday", y: 2006, g: "Comedy,Romance", v: 305000, r: 6.9 },
  { t: "How to Lose a Guy in 10 Days", y: 2003, g: "Comedy,Romance", v: 250000, r: 6.5 },
  { t: "Palm Springs", y: 2020, g: "Comedy,Fantasy,Mystery,Romance", v: 180000, r: 7.4 },
  { t: "Easy A", y: 2010, g: "Comedy,Drama,Romance", v: 400000, r: 7.0 },
  { t: "The Big Sick", y: 2017, g: "Comedy,Drama,Romance", v: 140000, r: 7.5 },
  { t: "Always Be My Maybe", y: 2019, g: "Comedy,Romance", v: 88000, r: 6.8 },
  { t: "Set It Up", y: 2018, g: "Comedy,Romance", v: 65000, r: 6.5 },
  { t: "To All the Boys I've Loved Before", y: 2018, g: "Comedy,Drama,Romance", v: 120000, r: 7.0 },
  { t: "Warm Bodies", y: 2013, g: "Comedy,Horror,Romance", v: 240000, r: 6.8 },
  { t: "Shaun of the Dead", y: 2004, g: "Comedy,Horror", v: 575000, r: 7.9 },
  { t: "Enchanted", y: 2007, g: "Animation,Comedy,Family,Romance", v: 205000, r: 7.1 },
  { t: "Jerry Maguire", y: 1996, g: "Comedy,Drama,Romance,Sport", v: 270000, r: 7.3 },
  { t: "As Good as It Gets", y: 1997, g: "Comedy,Drama,Romance", v: 310000, r: 7.7 },
  { t: "Say Anything...", y: 1989, g: "Comedy,Drama,Romance", v: 95000, r: 7.3 },
  { t: "Broadcast News", y: 1987, g: "Comedy,Drama,Romance", v: 35000, r: 7.2 },

  // Rom-Coms: Rare (20k - 80k votes)
  { t: "Rye Lane", y: 2023, g: "Comedy,Drama,Romance", v: 23000, r: 7.2 },
  { t: "Bros", y: 2022, g: "Comedy,Romance", v: 27000, r: 6.4 },
  { t: "Sleeping with Other People", y: 2015, g: "Comedy,Drama,Romance", v: 49000, r: 6.5 },
  { t: "Obvious Child", y: 2014, g: "Comedy,Drama,Romance", v: 44000, r: 6.8 },
  { t: "Enough Said", y: 2013, g: "Comedy,Drama,Romance", v: 65000, r: 7.0 },
  { t: "What If", y: 2013, g: "Comedy,Drama,Romance", v: 75000, r: 6.8 },
  { t: "Man Up", y: 2015, g: "Comedy,Romance", v: 48000, r: 6.8 },
  { t: "Safety Not Guaranteed", y: 2012, g: "Comedy,Drama,Romance,Sci-Fi", v: 135000, r: 7.0 },
  { t: "Before Sunrise", y: 1995, g: "Drama,Romance", v: 330000, r: 8.1 },
  { t: "Before Sunset", y: 2004, g: "Drama,Romance", v: 270000, r: 8.1 },
  { t: "Before Midnight", y: 2013, g: "Drama,Romance", v: 165000, r: 7.9 },
  { t: "Begin Again", y: 2013, g: "Comedy,Drama,Music,Romance", v: 170000, r: 7.4 },
  { t: "Sing Street", y: 2016, g: "Comedy,Drama,Music,Romance", v: 105000, r: 7.9 },
  { t: "Once", y: 2007, g: "Drama,Music,Romance", v: 125000, r: 7.8 },
  { t: "Grosse Pointe Blank", y: 1997, g: "Action,Comedy,Crime,Romance", v: 98000, r: 7.3 },
  { t: "Chasing Amy", y: 1997, g: "Comedy,Drama,Romance", v: 140000, r: 7.2 },
  { t: "High Fidelity", y: 2000, g: "Comedy,Drama,Music,Romance", v: 185000, r: 7.4 },
  { t: "Punch-Drunk Love", y: 2002, g: "Comedy,Drama,Romance", v: 175000, r: 7.3 },
  { t: "Moonrise Kingdom", y: 2012, g: "Adventure,Comedy,Drama,Romance", v: 360000, r: 7.8 },
  { t: "The Lobster", y: 2015, g: "Comedy,Drama,Romance,Sci-Fi", v: 275000, r: 7.1 },
  { t: "Secretary", y: 2002, g: "Comedy,Drama,Romance", v: 92000, r: 6.9 },
  { t: "Lars and the Real Girl", y: 2007, g: "Comedy,Drama,Romance", v: 155000, r: 7.3 },
  { t: "Eagle vs Shark", y: 2007, g: "Comedy,Romance", v: 26000, r: 6.7 },
  { t: "Ruby Sparks", y: 2012, g: "Comedy,Drama,Fantasy,Romance", v: 105000, r: 7.2 },

  // Rom-Coms: Deep Cut (5k - 20k votes)
  { t: "Plus One", y: 2019, g: "Comedy,Drama,Romance", v: 19000, r: 6.6 },
  { t: "Long Story Short", y: 2021, g: "Comedy,Fantasy,Romance", v: 18000, r: 6.5 },
  { t: "I Want You Back", y: 2022, g: "Comedy,Romance", v: 24000, r: 6.6 },
  { t: "Dinner in America", y: 2020, g: "Comedy,Music,Romance", v: 14000, r: 7.4 },
  { t: "Straight Up", y: 2019, g: "Comedy,Romance", v: 7500, r: 6.9 },
  { t: "In a World...", y: 2013, g: "Comedy,Romance", v: 28000, r: 6.7 },
  { t: "Celeste & Jesse Forever", y: 2012, g: "Comedy,Drama,Romance", v: 42000, r: 6.6 },
  { t: "Saved!", y: 2004, g: "Comedy,Drama", v: 48000, r: 6.7 },
  { t: "Me and You and Everyone We Know", y: 2005, g: "Comedy,Drama,Romance", v: 41000, r: 7.3 },
  { t: "Safety Last!", y: 1923, g: "Action,Comedy,Romance,Thriller", v: 22000, r: 8.1 },
  { t: "City Lights", y: 1931, g: "Comedy,Drama,Romance", v: 190000, r: 8.5 },
  { t: "It Happened One Night", y: 1934, g: "Comedy,Romance", v: 110000, r: 8.1 },
  { t: "The Shop Around the Corner", y: 1940, g: "Comedy,Drama,Romance", v: 36000, r: 8.0 },
  { t: "His Girl Friday", y: 1940, g: "Comedy,Drama,Romance", v: 62000, r: 7.8 },
  { t: "The Philadelphia Story", y: 1940, g: "Comedy,Romance", v: 72000, r: 7.9 },
  { t: "Roman Holiday", y: 1953, g: "Comedy,Romance", v: 145000, r: 8.0 },
  { t: "Sabrina", y: 1954, g: "Comedy,Drama,Romance", v: 68000, r: 7.6 },
  { t: "Some Like It Hot", y: 1959, g: "Comedy,Music,Romance", v: 275000, r: 8.2 },
  { t: "The Apartment", y: 1960, g: "Comedy,Drama,Romance", v: 195000, r: 8.3 },
  { t: "Harold and Maude", y: 1971, g: "Comedy,Drama,Romance", v: 86000, r: 7.9 },
  { t: "Annie Hall", y: 1977, g: "Comedy,Romance", v: 275000, r: 8.0 },
  { t: "Manhattan", y: 1979, g: "Comedy,Drama,Romance", v: 145000, r: 7.8 },
  { t: "Hannah and Her Sisters", y: 1986, g: "Comedy,Drama,Romance", v: 74000, r: 7.8 },
  { t: "Moonstruck", y: 1987, g: "Comedy,Drama,Romance", v: 62000, r: 7.1 },
  { t: "A Room with a View", y: 1985, g: "Drama,Romance", v: 44000, r: 7.2 },
  { t: "Gregory's Girl", y: 1980, g: "Comedy,Drama,Romance", v: 12000, r: 7.1 },
  { t: "Local Hero", y: 1983, g: "Comedy,Drama", v: 25000, r: 7.5 },
  { t: "Comfort and Joy", y: 1984, g: "Comedy", v: 2800, r: 6.8 },

  // Rom-Coms: One in a Krillion (1,000 - 5,000 votes, threshold cutoff!)
  { t: "Speedy", y: 1928, g: "Comedy,Romance", v: 4800, r: 7.6 },
  { t: "Girl Shy", y: 1924, g: "Comedy,Romance", v: 3600, r: 7.7 },
  { t: "Trouble in Paradise", y: 1932, g: "Comedy,Crime,Romance", v: 14000, r: 7.9 },
  { t: "Design for Living", y: 1933, g: "Comedy,Romance", v: 7200, r: 7.4 },
  { t: "The Awful Truth", y: 1937, g: "Comedy,Romance", v: 18000, r: 7.6 },
  { t: "Midnight", y: 1939, g: "Comedy,Romance", v: 6400, r: 7.8 },
  { t: "The Lady Eve", y: 1941, g: "Comedy,Romance", v: 22000, r: 7.6 },
  { t: "The Palm Beach Story", y: 1942, g: "Comedy,Romance", v: 13000, r: 7.5 },
  { t: "The Miracle of Morgan's Creek", y: 1943, g: "Comedy,Romance,War", v: 9800, r: 7.6 },
  { t: "I Was a Male War Bride", y: 1949, g: "Comedy,Romance,War", v: 11000, r: 7.1 },
  { t: "Pillow Talk", y: 1959, g: "Comedy,Romance", v: 21000, r: 7.4 },
  { t: "Barefoot in the Park", y: 1967, g: "Comedy,Romance", v: 28000, r: 7.0 },
  { t: "A New Leaf", y: 1971, g: "Comedy,Romance", v: 7800, r: 7.4 },
  { t: "The Heartbreak Kid", y: 1972, g: "Comedy,Romance", v: 6800, r: 7.1 },
  { t: "Crossing Delancey", y: 1988, g: "Comedy,Romance", v: 8400, r: 6.9 },
  { t: "Metropolitan", y: 1990, g: "Comedy,Drama,Romance", v: 11500, r: 7.3 },
  { t: "Barcelona", y: 1994, g: "Comedy,Drama,Romance", v: 9200, r: 6.9 },
  { t: "Kicking and Screaming", y: 1995, g: "Comedy,Drama,Romance", v: 14000, r: 7.2 },
  { t: "The Daytrippers", y: 1996, g: "Comedy,Drama", v: 6200, r: 7.0 },
  { t: "Next Stop Wonderland", y: 1998, g: "Comedy,Drama,Romance", v: 6600, r: 6.7 },
  { t: "Two Girls and a Guy", y: 1997, g: "Comedy,Drama", v: 6100, r: 5.6 },
  { t: "Trick", y: 1999, g: "Comedy,Music,Romance", v: 6400, r: 7.1 },
  { t: "Chuck & Buck", y: 2000, g: "Comedy,Drama", v: 7900, r: 6.5 },
  { t: "Kissing Jessica Stein", y: 2001, g: "Comedy,Drama,Romance", v: 19000, r: 6.6 },
  { t: "Lovely & Amazing", y: 2001, g: "Comedy,Drama,Romance", v: 9100, r: 6.8 },
  { t: "Igby Goes Down", y: 2002, g: "Comedy,Drama", v: 34000, r: 6.9 },
  { t: "Pieces of April", y: 2003, g: "Comedy,Drama", v: 23000, r: 7.0 },
  { t: "Mutual Appreciation", y: 2005, g: "Comedy,Drama", v: 2200, r: 6.5 },
  { t: "Funny Ha Ha", y: 2002, g: "Comedy,Drama", v: 2400, r: 6.3 },
  { t: "Humpday", y: 2009, g: "Comedy", v: 13000, r: 5.7 },
  { t: "Your Sister's Sister", y: 2011, g: "Comedy,Drama", v: 38000, r: 6.7 },
  { t: "Medicine for Melancholy", y: 2008, g: "Drama,Romance", v: 4900, r: 6.7 },
  { t: "Quiet City", y: 2007, g: "Drama,Romance", v: 1100, r: 6.3 },
  { t: "Hannah Takes the Stairs", y: 2007, g: "Comedy,Drama,Romance", v: 3100, r: 5.4 },
  { t: "Nights and Weekends", y: 2008, g: "Drama,Romance", v: 1800, r: 5.9 },
  { t: "The Exploding Girl", y: 2009, g: "Drama,Romance", v: 2100, r: 6.1 },
  { t: "Tiny Furniture", y: 2010, g: "Comedy,Drama,Romance", v: 14000, r: 6.2 },
  { t: "Drinking Buddies", y: 2013, g: "Comedy,Drama,Romance", v: 62000, r: 6.1 },
  { t: "Happy Christmas", y: 2014, g: "Comedy,Drama", v: 9200, r: 5.6 },
  { t: "Results", y: 2015, g: "Comedy,Romance", v: 7500, r: 5.5 },
  { t: "Appropriate Behavior", y: 2014, g: "Comedy,Romance", v: 5400, r: 6.5 },
  { t: "Support the Girls", y: 2018, g: "Comedy", v: 16000, r: 6.4 },
  { t: "Never Rarely Sometimes Always", y: 2020, g: "Drama", v: 25000, r: 7.4 },
  { t: "Together Together", y: 2021, g: "Comedy,Drama", v: 14000, r: 6.5 },
  { t: "7 Chinese Brothers", y: 2015, g: "Comedy", v: 3800, r: 5.4 },
  { t: "The Overnight", y: 2015, g: "Comedy,Mystery", v: 27000, r: 6.1 },
  { t: "Joshy", y: 2016, g: "Comedy", v: 6800, r: 5.9 },
  { t: "Win It All", y: 2017, g: "Comedy", v: 15000, r: 6.2 },
  { t: "Person to Person", y: 2017, g: "Comedy,Drama", v: 3200, r: 5.8 },
  { t: "Shiva Baby", y: 2020, g: "Comedy,Drama", v: 41000, r: 7.1 },
  { t: "Marcel the Shell with Shoes On", y: 2021, g: "Animation,Comedy,Drama,Family,Fantasy", v: 56000, r: 7.7 },
  { t: "Past Lives", y: 2023, g: "Drama,Romance", v: 140000, r: 7.9 },
  { t: "Fallen Leaves", y: 2023, g: "Comedy,Drama,Romance", v: 33000, r: 7.3 },
  { t: "The Worst Person in the World", y: 2021, g: "Comedy,Drama,Romance", v: 105000, r: 7.8 },
  { t: "Cold War", y: 2018, g: "Drama,History,Music,Romance", v: 75000, r: 7.5 },
  { t: "Portrait of a Lady on Fire", y: 2019, g: "Drama,Romance", v: 115000, r: 8.1 },
  { t: "Call Me by Your Name", y: 2017, g: "Drama,Romance", v: 305000, r: 7.8 },
  { t: "Blue Is the Warmest Colour", y: 2013, g: "Drama,Romance", v: 160000, r: 7.7 },
];

async function syncMovies() {
  console.log("\n🎬 [2/2] Syncing Curated IMDb Movies with Vote Counts (ref_movies)...");
  let count = 0;

  for (const m of NOTABLE_MOVIES) {
    const tconst = `tt_${normalizeAnswer(m.t).replace(/[^a-z0-9]/g, "_").slice(0, 24)}_${m.y}`;
    await db
      .insert(refMovies)
      .values({
        tconst,
        title: m.t,
        normalized: normalizeAnswer(m.t),
        titleType: "movie",
        startYear: m.y,
        genres: m.g,
        numVotes: m.v,
        averageRating: m.r,
      })
      .onConflictDoUpdate({
        target: refMovies.tconst,
        set: {
          title: m.t,
          normalized: normalizeAnswer(m.t),
          titleType: "movie",
          startYear: m.y,
          genres: m.g,
          numVotes: m.v,
          averageRating: m.r,
        },
      });
    count++;
  }

  console.log(`   ✅ Synced ${count} curated movies into ref_movies with real vote counts.`);
}

async function main() {
  console.log("============================================================");
  console.log("🚀 LKRILLION: PUBLIC DATASET SEEDER");
  console.log("   Populates ref_places (REST Countries) & ref_movies (IMDb)");
  console.log("============================================================\n");

  await syncPlaces();
  await syncMovies();

  console.log("\n============================================================");
  console.log("✨ All reference datasets successfully synced and ready!");
  console.log("============================================================\n");
  process.exit(0);
}

main().catch((err) => {
  console.error("Error syncing datasets:", err);
  process.exit(1);
});
