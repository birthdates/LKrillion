import fs from "node:fs";
import path from "node:path";
import { db } from "../src/lib/db";
import { promptAnswers, prompts } from "../src/lib/db/schema";
import { eq } from "drizzle-orm";
import { TIERS, TierId } from "../src/lib/game/constants";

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
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}
loadEnvLocal();

async function fixTiers() {
  console.log("🌊 Re-calibrating Dive #129 answer tiers in database...\n");

  // Prompt 4: Fictional Weapons
  const p4Overrides: Record<string, Exclude<TierId, "miss">> = {
    // Plankton (10)
    "Lightsaber": "plankton",
    "Excalibur": "plankton",
    "Mjolnir": "plankton",
    "Batarang": "plankton",
    "Captain America's Shield": "plankton",
    "Web-Shooters": "plankton",
    "Iron Man Armor": "plankton",
    "Omnitrix": "plankton",

    // Schooler (30)
    "Master Sword": "schooler",
    "Buster Sword": "schooler",
    "Phaser": "schooler",
    "Ray Gun": "schooler",
    "Crowbar": "schooler",
    "Noisy Cricket": "schooler",
    "Portal Gun": "schooler",
    "Gunblade": "schooler",
    "BFG 9000": "schooler",
    "CEREBRO": "schooler",

    // Rare (50)
    "Needler": "rare",
    "Energy Sword": "rare",
    "Gravity Gun": "rare",
    "Hidden Blade": "rare",
    "Keyblade": "rare",
    "Lancer": "rare",
    "Gjallarhorn": "rare",
    "Frostmourne": "rare",
    "Ashbringer": "rare",
    "Soul Edge": "rare",
    "Soul Calibur": "rare",
    "Masamune": "rare",
    "Red Queen": "rare",
    "Yamato": "rare",
    "Crescent Rose": "rare",
    "Buster": "rare",
    "Dubstep Gun": "rare",

    // Deep Cut (75)
    "Wunderwaffe DG-2": "deepcut",
    "Wunderwaffe": "deepcut",
    "Wabbajack": "deepcut",
    "Monado": "deepcut",
    "Rebellion": "deepcut",
    "Blade of Olympus": "deepcut",
    "Thunderfury, Blessed Blade of the Windseeker": "deepcut",
    "Elucidator": "deepcut",
    "Dark Repulser": "deepcut",
    "Sun Blade": "deepcut",
    "Vorpal Sword": "deepcut",
    "Gorgon Gun": "deepcut",
    "Spread Gun": "deepcut",
    "Peashooter": "deepcut",
    "Buster Gun": "deepcut",
    "Widowmaker": "deepcut",
    "Cain": "deepcut",
    "Tempest": "deepcut",
    "Purifier": "deepcut",
    "Annihilator": "deepcut",
    "Scythe": "deepcut",
    "Sparrow": "deepcut",
    "Hive": "deepcut",
    "Gravity Spikes": "deepcut",
    "Ripper": "deepcut",
    "Mauler": "deepcut",

    // Krillion (100)
    "The Lazy Gun": "krillion",
    "Chenqing": "krillion",
    "AUTOMAGIC.exe": "krillion",
    "Balefire": "krillion",
  };

  // Prompt 6: Sovereign Island Nations
  const p6Overrides: Record<string, Exclude<TierId, "miss">> = {
    // Plankton (10)
    "Japan": "plankton",
    "United Kingdom": "plankton",
    "Australia": "plankton",
    "New Zealand": "plankton",
    "Madagascar": "plankton",
    "Iceland": "plankton",
    "Cuba": "plankton",
    "Ireland": "plankton",
    "Jamaica": "plankton",

    // Schooler (30)
    "Indonesia": "schooler",
    "Philippines": "schooler",
    "Sri Lanka": "schooler",
    "Singapore": "schooler",
    "Bahamas": "schooler",
    "Cyprus": "schooler",
    "Malta": "schooler",
    "Haiti": "schooler",
    "Dominican Republic": "schooler",

    // Rare (50)
    "Maldives": "rare",
    "Mauritius": "rare",
    "Fiji": "rare",
    "Barbados": "rare",
    "Grenada": "rare",
    "Dominica": "rare",
    "Saint Lucia": "rare",
    "Cape Verde": "rare",
    "Tonga": "rare",
    "Samoa": "rare",
    "Trinidad and Tobago": "rare",
    "Bahrain": "rare",
    "Brunei": "rare",
    "Papua New Guinea": "rare",
    "Seychelles": "rare",

    // Deep Cut (75)
    "Timor-Leste": "deepcut",
    "Comoros": "deepcut",
    "Vanuatu": "deepcut",
    "Palau": "deepcut",
    "Kiribati": "deepcut",
    "Micronesia": "deepcut",
    "São Tomé and Príncipe": "deepcut",
    "Marshall Islands": "deepcut",
    "Solomon Islands": "deepcut",
    "Antigua and Barbuda": "deepcut",
    "Saint Kitts and Nevis": "deepcut",
    "Saint Vincent and the Grenadines": "deepcut",

    // Too Clever (15) - Territories / non-sovereign
    "Taiwan": "tooclever",
    "Greenland": "tooclever",
    "Puerto Rico": "tooclever",
    "Hong Kong": "tooclever",
    "Bermuda": "tooclever",
    "Macau": "tooclever",
    "Faroe Islands": "tooclever",

    // Krillion (100)
    "Tuvalu": "krillion",
    "Nauru": "krillion",
  };

  // Prompt 5: Nintendo video game franchises
  const p5Overrides: Record<string, Exclude<TierId, "miss">> = {
    // Plankton
    "Super Mario": "plankton",
    "The Legend of Zelda": "plankton",
    "Pokemon": "plankton",
    "Mario Kart": "plankton",
    "Super Smash Bros.": "plankton",

    // Schooler
    "Metroid": "schooler",
    "Donkey Kong": "schooler",
    "Kirby": "schooler",
    "Animal Crossing": "schooler",
    "Splatoon": "schooler",
    "Mario Party": "schooler",
    "Luigi's Mansion": "schooler",

    // Rare
    "Fire Emblem": "rare",
    "Pikmin": "rare",
    "Xenoblade Chronicles": "rare",
    "Paper Mario": "rare",
    "F-Zero": "rare",
    "Punch-Out!!": "rare",
    "Kid Icarus": "rare",
    "EarthBound": "rare",
    "Advance Wars": "rare",

    // Deep Cut
    "Brain Age": "deepcut",
    "Custom Robo": "deepcut",
    "Chibi-Robo!": "deepcut",
    "Daemon X Machina": "deepcut",
    "Trace Memory": "deepcut",
    "Hotel Dusk": "deepcut",
    "Tokyo Mirage Sessions ♯FE": "deepcut",
    "Disaster: Day of Crisis": "deepcut",
    "The Last Story": "deepcut",
    "Pandora's Tower": "deepcut",
    "Eternal Darkness": "deepcut",
  };

  const allOverrides: Record<string, Record<string, Exclude<TierId, "miss">>> = {
    "2026-11-21:p4": p4Overrides,
    "2026-11-21:p6": p6Overrides,
    "2026-11-21:p5": p5Overrides,
  };

  for (const [promptId, overrides] of Object.entries(allOverrides)) {
    const existing = await db
      .select()
      .from(promptAnswers)
      .where(eq(promptAnswers.promptId, promptId));

    // Remove duplicates if any exist (e.g. Madagascar in p6)
    const seen = new Set<string>();
    for (const a of existing) {
      if (seen.has(a.normalized)) {
        await db.delete(promptAnswers).where(eq(promptAnswers.id, a.id));
        continue;
      }
      seen.add(a.normalized);

      const targetTier = overrides[a.canonical];
      if (targetTier && targetTier !== a.tier) {
        const newScore = TIERS[targetTier].score;
        await db
          .update(promptAnswers)
          .set({ tier: targetTier, score: newScore })
          .where(eq(promptAnswers.id, a.id));
        console.log(`Updated [${promptId}] "${a.canonical}": ${a.tier} (${a.score}) -> ${targetTier} (${newScore})`);
      }
    }
  }

  console.log("\n✅ All tiers re-calibrated successfully!");
  process.exit(0);
}

fixTiers().catch((err) => {
  console.error("Error updating tiers:", err);
  process.exit(1);
});
