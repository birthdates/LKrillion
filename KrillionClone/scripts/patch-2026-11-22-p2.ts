import fs from "node:fs";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { promptAnswers, prompts } from "@/lib/db/schema";
import { TIERS, TierId } from "@/lib/game/constants";
import { normalizeAnswer } from "@/lib/game/normalize";
import { clearPromptAnswerCache } from "@/lib/game/dive-engine";
import { cacheDel } from "@/lib/cache/cache";
import { isRedisReady, redis } from "@/lib/cache/redis";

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

const TARGET_DATE = "2026-11-22";
const TARGET_PROMPT_ID = `${TARGET_DATE}:p2`;
const REDIS_KEYS_TO_INVALIDATE = [
  "dive:active:today",
  `dive:active:${TARGET_DATE}`,
  `dive:prompts:${TARGET_DATE}`,
  `reveal:dive:${TARGET_DATE}`,
] as const;

type AnswerTier = Exclude<TierId, "miss">;

interface PatchMedalist {
  canonical: string;
  tier: AnswerTier;
  aliases: string[];
}

const MANDATORY_YUTO_HORIGOME: PatchMedalist = {
  canonical: "Yuto Horigome",
  tier: "schooler",
  aliases: ["Horigome", "Yuto"],
};

// 157 additional verified individual-event Olympic gold medalists (158 total including Yuto Horigome)
const VERIFIED_GOLD_MEDALISTS: readonly PatchMedalist[] = [
  // Skateboarding (5 additional)
  { canonical: "Keegan Palmer", tier: "rare", aliases: ["Palmer"] },
  { canonical: "Momiji Nishiya", tier: "deepcut", aliases: ["Nishiya"] },
  { canonical: "Sakura Yosozumi", tier: "deepcut", aliases: ["Yosozumi"] },
  { canonical: "Coco Yoshizawa", tier: "rare", aliases: ["Yoshizawa"] },
  { canonical: "Arisa Trew", tier: "rare", aliases: ["Trew"] },

  // Gymnastics (15)
  { canonical: "Suni Lee", tier: "schooler", aliases: ["Sunisa Lee"] },
  { canonical: "Nastia Liukin", tier: "schooler", aliases: ["Liukin"] },
  { canonical: "Shannon Miller", tier: "schooler", aliases: [] },
  { canonical: "Carly Patterson", tier: "deepcut", aliases: ["Patterson"] },
  { canonical: "Kohei Uchimura", tier: "rare", aliases: ["Uchimura", "King Kohei"] },
  { canonical: "Rebeca Andrade", tier: "rare", aliases: ["Andrade"] },
  { canonical: "Carlos Yulo", tier: "rare", aliases: ["Yulo"] },
  { canonical: "Daiki Hashimoto", tier: "rare", aliases: ["Hashimoto"] },
  { canonical: "Max Whitlock", tier: "rare", aliases: ["Whitlock"] },
  { canonical: "Larisa Latynina", tier: "rare", aliases: ["Latynina"] },
  { canonical: "Aliya Mustafina", tier: "rare", aliases: ["Mustafina"] },
  { canonical: "Vitaly Scherbo", tier: "deepcut", aliases: ["Scherbo"] },
  { canonical: "Shinnosuke Oka", tier: "deepcut", aliases: ["Oka"] },
  { canonical: "Kaylia Nemour", tier: "deepcut", aliases: ["Nemour"] },
  { canonical: "Sawao Kato", tier: "deepcut", aliases: ["Kato"] },

  // Swimming (19)
  { canonical: "Johnny Weissmuller", tier: "tooclever", aliases: ["Weissmuller"] },
  { canonical: "Ryan Lochte", tier: "schooler", aliases: ["Lochte"] },
  { canonical: "Caeleb Dressel", tier: "schooler", aliases: ["Dressel"] },
  { canonical: "Léon Marchand", tier: "schooler", aliases: ["Leon Marchand", "Marchand"] },
  { canonical: "Missy Franklin", tier: "schooler", aliases: ["Franklin"] },
  { canonical: "Ian Thorpe", tier: "schooler", aliases: ["Thorpe", "Thorpedo"] },
  { canonical: "Janet Evans", tier: "schooler", aliases: ["Evans"] },
  { canonical: "Summer McIntosh", tier: "rare", aliases: ["McIntosh"] },
  { canonical: "Ariarne Titmus", tier: "rare", aliases: ["Titmus"] },
  { canonical: "Sarah Sjöström", tier: "rare", aliases: ["Sarah Sjostrom", "Sjostrom"] },
  { canonical: "Adam Peaty", tier: "rare", aliases: ["Peaty"] },
  { canonical: "Kaylee McKeown", tier: "rare", aliases: ["McKeown"] },
  { canonical: "Dawn Fraser", tier: "rare", aliases: ["Fraser"] },
  { canonical: "Katinka Hosszú", tier: "rare", aliases: ["Katinka Hosszu", "Hosszu"] },
  { canonical: "Alexander Popov", tier: "deepcut", aliases: ["Popov"] },
  { canonical: "Kosuke Kitajima", tier: "deepcut", aliases: ["Kitajima"] },
  { canonical: "Kristóf Milák", tier: "deepcut", aliases: ["Kristof Milak", "Milak"] },
  { canonical: "Bobby Finke", tier: "deepcut", aliases: ["Finke"] },
  { canonical: "Daniel Wiffen", tier: "krillion", aliases: ["Wiffen"] },

  // Track & Field (24)
  { canonical: "Paavo Nurmi", tier: "tooclever", aliases: ["Nurmi", "The Flying Finn"] },
  { canonical: "Jim Thorpe", tier: "tooclever", aliases: [] },
  { canonical: "Noah Lyles", tier: "schooler", aliases: ["Lyles"] },
  {
    canonical: "Sydney McLaughlin-Levrone",
    tier: "schooler",
    aliases: ["Sydney McLaughlin", "McLaughlin"],
  },
  {
    canonical: "Florence Griffith Joyner",
    tier: "schooler",
    aliases: ["Flo-Jo", "Flo Jo", "Griffith Joyner"],
  },
  { canonical: "Jackie Joyner-Kersee", tier: "schooler", aliases: ["Joyner-Kersee"] },
  { canonical: "Wilma Rudolph", tier: "schooler", aliases: ["Rudolph"] },
  { canonical: "Eliud Kipchoge", tier: "rare", aliases: ["Kipchoge"] },
  { canonical: "Mo Farah", tier: "rare", aliases: ["Farah"] },
  { canonical: "Shelly-Ann Fraser-Pryce", tier: "rare", aliases: ["Fraser-Pryce"] },
  {
    canonical: "Elaine Thompson-Herah",
    tier: "rare",
    aliases: ["Elaine Thompson", "Thompson-Herah"],
  },
  { canonical: "Faith Kipyegon", tier: "rare", aliases: ["Kipyegon"] },
  { canonical: "Julien Alfred", tier: "rare", aliases: ["Alfred"] },
  { canonical: "Karsten Warholm", tier: "rare", aliases: ["Warholm"] },
  { canonical: "Rai Benjamin", tier: "rare", aliases: ["Benjamin"] },
  { canonical: "Ryan Crouser", tier: "rare", aliases: ["Crouser"] },
  { canonical: "Neeraj Chopra", tier: "rare", aliases: ["Chopra"] },
  { canonical: "Jakob Ingebrigtsen", tier: "rare", aliases: ["Ingebrigtsen"] },
  { canonical: "Haile Gebrselassie", tier: "rare", aliases: ["Gebrselassie"] },
  { canonical: "Abebe Bikila", tier: "rare", aliases: ["Bikila"] },
  { canonical: "Beatrice Chebet", tier: "deepcut", aliases: ["Chebet"] },
  { canonical: "Cole Hocker", tier: "deepcut", aliases: ["Hocker"] },
  { canonical: "Letsile Tebogo", tier: "deepcut", aliases: ["Tebogo"] },
  { canonical: "Arshad Nadeem", tier: "krillion", aliases: ["Nadeem"] },

  // Tennis (Singles) (13)
  { canonical: "Serena Williams", tier: "plankton", aliases: [] },
  { canonical: "Novak Djokovic", tier: "plankton", aliases: ["Djokovic"] },
  { canonical: "Rafael Nadal", tier: "schooler", aliases: ["Nadal"] },
  { canonical: "Venus Williams", tier: "schooler", aliases: ["Venus"] },
  { canonical: "Andy Murray", tier: "schooler", aliases: ["Murray"] },
  { canonical: "Steffi Graf", tier: "schooler", aliases: ["Graf"] },
  { canonical: "Andre Agassi", tier: "rare", aliases: ["Agassi"] },
  { canonical: "Zheng Qinwen", tier: "rare", aliases: ["Qinwen Zheng", "Zheng"] },
  { canonical: "Alexander Zverev", tier: "rare", aliases: ["Zverev"] },
  { canonical: "Lindsay Davenport", tier: "rare", aliases: ["Davenport"] },
  { canonical: "Justine Henin", tier: "rare", aliases: ["Henin"] },
  { canonical: "Belinda Bencic", tier: "deepcut", aliases: ["Bencic"] },
  { canonical: "Monica Puig", tier: "krillion", aliases: ["Puig"] },

  // Figure Skating (Singles) (12)
  { canonical: "Sonja Henie", tier: "tooclever", aliases: ["Henie"] },
  { canonical: "Kim Yuna", tier: "schooler", aliases: ["Yuna Kim"] },
  { canonical: "Tara Lipinski", tier: "schooler", aliases: ["Lipinski"] },
  { canonical: "Peggy Fleming", tier: "schooler", aliases: ["Fleming"] },
  { canonical: "Katarina Witt", tier: "rare", aliases: ["Witt"] },
  { canonical: "Evgeni Plushenko", tier: "rare", aliases: ["Plushenko"] },
  { canonical: "Alina Zagitova", tier: "rare", aliases: ["Zagitova"] },
  { canonical: "Brian Boitano", tier: "rare", aliases: ["Boitano"] },
  { canonical: "Sarah Hughes", tier: "rare", aliases: ["Hughes"] },
  { canonical: "Anna Shcherbakova", tier: "deepcut", aliases: ["Shcherbakova"] },
  { canonical: "Evan Lysacek", tier: "deepcut", aliases: ["Lysacek"] },
  { canonical: "Shizuka Arakawa", tier: "krillion", aliases: ["Arakawa"] },

  // Skiing, Snowboarding, Biathlon & Speed Skating (17)
  { canonical: "Eileen Gu", tier: "schooler", aliases: ["Gu Ailing", "Gu"] },
  { canonical: "Bonnie Blair", tier: "schooler", aliases: ["Blair"] },
  { canonical: "Marcel Hirscher", tier: "rare", aliases: ["Hirscher"] },
  { canonical: "Marco Odermatt", tier: "rare", aliases: ["Odermatt"] },
  { canonical: "Ester Ledecká", tier: "rare", aliases: ["Ester Ledecka", "Ledecka"] },
  {
    canonical: "Johannes Høsflot Klæbo",
    tier: "rare",
    aliases: ["Johannes Hosflot Klaebo", "Johannes Klaebo", "Klaebo"],
  },
  { canonical: "Marit Bjørgen", tier: "rare", aliases: ["Marit Bjorgen", "Bjorgen"] },
  {
    canonical: "Ole Einar Bjørndalen",
    tier: "rare",
    aliases: ["Ole Einar Bjorndalen", "Bjorndalen"],
  },
  { canonical: "Eric Heiden", tier: "rare", aliases: ["Heiden"] },
  { canonical: "Alberto Tomba", tier: "rare", aliases: ["Tomba"] },
  { canonical: "Hermann Maier", tier: "rare", aliases: ["Maier"] },
  { canonical: "Jean-Claude Killy", tier: "rare", aliases: ["Killy"] },
  { canonical: "Anna Gasser", tier: "deepcut", aliases: ["Gasser"] },
  { canonical: "Ayumu Hirano", tier: "deepcut", aliases: ["Hirano"] },
  { canonical: "Red Gerard", tier: "deepcut", aliases: ["Gerard"] },
  { canonical: "Zoi Sadowski-Synnott", tier: "deepcut", aliases: ["Sadowski-Synnott"] },
  { canonical: "Martin Fourcade", tier: "deepcut", aliases: ["Fourcade"] },

  // Cycling (Individual) (8)
  { canonical: "Sir Chris Hoy", tier: "rare", aliases: ["Chris Hoy", "Hoy"] },
  { canonical: "Bradley Wiggins", tier: "rare", aliases: ["Wiggins"] },
  { canonical: "Remco Evenepoel", tier: "rare", aliases: ["Evenepoel"] },
  { canonical: "Marianne Vos", tier: "rare", aliases: ["Vos"] },
  { canonical: "Tom Pidcock", tier: "deepcut", aliases: ["Pidcock"] },
  { canonical: "Kristen Faulkner", tier: "deepcut", aliases: ["Faulkner"] },
  { canonical: "Fabian Cancellara", tier: "deepcut", aliases: ["Cancellara"] },
  { canonical: "Miguel Indurain", tier: "krillion", aliases: ["Indurain"] },

  // Rowing (Single Sculls) (5)
  { canonical: "Mahé Drysdale", tier: "deepcut", aliases: ["Mahe Drysdale", "Drysdale"] },
  { canonical: "Oliver Zeidler", tier: "deepcut", aliases: ["Zeidler"] },
  { canonical: "Emma Twigg", tier: "deepcut", aliases: ["Twigg"] },
  { canonical: "Karolien Florijn", tier: "krillion", aliases: ["Florijn"] },
  { canonical: "Pertti Karppinen", tier: "krillion", aliases: ["Karppinen"] },

  // Combat Sports (Boxing, Wrestling, Judo, Fencing, Taekwondo) (26)
  { canonical: "Muhammad Ali", tier: "tooclever", aliases: ["Cassius Clay", "Ali"] },
  { canonical: "George Foreman", tier: "schooler", aliases: ["Foreman"] },
  { canonical: "Joe Frazier", tier: "rare", aliases: ["Frazier"] },
  { canonical: "Sugar Ray Leonard", tier: "rare", aliases: ["Ray Leonard", "Leonard"] },
  { canonical: "Lennox Lewis", tier: "rare", aliases: [] },
  { canonical: "Anthony Joshua", tier: "rare", aliases: ["Joshua"] },
  { canonical: "Oleksandr Usyk", tier: "rare", aliases: ["Usyk"] },
  { canonical: "Claressa Shields", tier: "rare", aliases: ["Shields"] },
  { canonical: "Katie Taylor", tier: "rare", aliases: [] },
  { canonical: "Imane Khelif", tier: "rare", aliases: ["Khelif"] },
  { canonical: "Mijaín López", tier: "rare", aliases: ["Mijain Lopez", "Lopez"] },
  { canonical: "Jordan Burroughs", tier: "rare", aliases: ["Burroughs"] },
  { canonical: "Teddy Riner", tier: "rare", aliases: ["Riner"] },
  { canonical: "Kayla Harrison", tier: "rare", aliases: ["Harrison"] },
  { canonical: "Vasiliy Lomachenko", tier: "deepcut", aliases: ["Lomachenko"] },
  { canonical: "Kyle Snyder", tier: "deepcut", aliases: ["Snyder"] },
  { canonical: "Kaori Icho", tier: "deepcut", aliases: ["Icho"] },
  { canonical: "Saori Yoshida", tier: "deepcut", aliases: ["Yoshida"] },
  { canonical: "Shohei Ono", tier: "deepcut", aliases: ["Ono"] },
  { canonical: "Hifumi Abe", tier: "deepcut", aliases: [] },
  { canonical: "Uta Abe", tier: "deepcut", aliases: [] },
  { canonical: "Lee Kiefer", tier: "deepcut", aliases: ["Kiefer"] },
  { canonical: "Áron Szilágyi", tier: "deepcut", aliases: ["Aron Szilagyi", "Szilagyi"] },
  { canonical: "Valentina Vezzali", tier: "deepcut", aliases: ["Vezzali"] },
  { canonical: "Cheung Ka Long", tier: "krillion", aliases: ["Edgar Cheung", "Cheung"] },
  {
    canonical: "Panipak Wongpattanakit",
    tier: "krillion",
    aliases: ["Wongpattanakit", "Tennis Panipak"],
  },

  // Golf, Triathlon, Diving, Weightlifting, Badminton & Table Tennis (13)
  { canonical: "Scottie Scheffler", tier: "schooler", aliases: ["Scheffler"] },
  { canonical: "Lydia Ko", tier: "rare", aliases: ["Ko"] },
  { canonical: "Nelly Korda", tier: "rare", aliases: ["Korda"] },
  { canonical: "Xander Schauffele", tier: "rare", aliases: ["Schauffele"] },
  { canonical: "Alistair Brownlee", tier: "rare", aliases: ["Brownlee"] },
  { canonical: "Quan Hongchan", tier: "rare", aliases: ["Hongchan Quan", "Quan"] },
  { canonical: "Fu Mingxia", tier: "rare", aliases: [] },
  { canonical: "Viktor Axelsen", tier: "rare", aliases: ["Axelsen"] },
  { canonical: "Fan Zhendong", tier: "rare", aliases: [] },
  { canonical: "Flora Duffy", tier: "deepcut", aliases: ["Duffy"] },
  { canonical: "Alex Yee", tier: "deepcut", aliases: ["Yee"] },
  { canonical: "Lasha Talakhadze", tier: "deepcut", aliases: ["Talakhadze"] },
  { canonical: "Hidilyn Diaz", tier: "deepcut", aliases: ["Diaz"] },
];

function parseAliasesJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    }
  } catch {
    // Ignore malformed JSON in legacy rows
  }
  return [];
}

async function waitForRedis(timeoutMs = 1500): Promise<boolean> {
  if (isRedisReady()) return true;
  if (redis.status === "end") return false;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      redis.off("ready", onReady);
      redis.off("error", onStop);
      redis.off("end", onStop);
      resolve(ready);
    };

    const onReady = () => finish(true);
    const onStop = () => finish(false);
    const timer = setTimeout(() => finish(isRedisReady()), timeoutMs);

    redis.once("ready", onReady);
    redis.once("error", onStop);
    redis.once("end", onStop);
  });
}

async function runPatch() {
  console.log(`🌊 Running idempotent data patch for ${TARGET_PROMPT_ID}...\n`);

  const targetPrompts = await db
    .select({ id: prompts.id, text: prompts.text, category: prompts.category })
    .from(prompts)
    .where(eq(prompts.id, TARGET_PROMPT_ID))
    .limit(1);

  if (targetPrompts.length === 0) {
    console.error(
      `❌ Target prompt "${TARGET_PROMPT_ID}" does not exist in prompts table. Aborting without changes.`
    );
    process.exitCode = 1;
    return;
  }

  console.log(`Found prompt [${targetPrompts[0].id}]: "${targetPrompts[0].text}"`);

  const existing = await db
    .select({
      id: promptAnswers.id,
      canonical: promptAnswers.canonical,
      normalized: promptAnswers.normalized,
      aliasesJson: promptAnswers.aliasesJson,
      tier: promptAnswers.tier,
      score: promptAnswers.score,
    })
    .from(promptAnswers)
    .where(eq(promptAnswers.promptId, TARGET_PROMPT_ID));

  console.log(`Existing prompt_answers rows before patch: ${existing.length}`);

  const existingByNorm = new Map<string, (typeof existing)[number]>();
  const existingAliasNorms = new Set<string>();

  for (const row of existing) {
    if (!existingByNorm.has(row.normalized)) {
      existingByNorm.set(row.normalized, row);
    }
    for (const alias of parseAliasesJson(row.aliasesJson)) {
      const aliasNorm = normalizeAnswer(alias);
      if (aliasNorm) existingAliasNorms.add(aliasNorm);
    }
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let deduplicatedCount = 0;

  // 1. Reconcile / upsert mandatory entry: Yuto Horigome
  const yutoNorm = normalizeAnswer(MANDATORY_YUTO_HORIGOME.canonical);
  const yutoScore = TIERS[MANDATORY_YUTO_HORIGOME.tier].score;
  const yutoRows = existing.filter((r) => r.normalized === yutoNorm);

  if (yutoRows.length > 0) {
    const primary = yutoRows[0];
    const currentAliases = parseAliasesJson(primary.aliasesJson);
    const mergedAliases: string[] = [];
    const mergedNorms = new Set<string>();

    for (const candidateAlias of [...currentAliases, ...MANDATORY_YUTO_HORIGOME.aliases]) {
      const norm = normalizeAnswer(candidateAlias);
      if (!norm || norm === yutoNorm || mergedNorms.has(norm)) continue;
      mergedNorms.add(norm);
      mergedAliases.push(candidateAlias);
    }

    const currentAliasNormSet = new Set(
      currentAliases.map((a) => normalizeAnswer(a)).filter(Boolean)
    );
    const missingRequiredAlias = MANDATORY_YUTO_HORIGOME.aliases.some(
      (reqAlias) => !currentAliasNormSet.has(normalizeAnswer(reqAlias))
    );

    if (
      primary.canonical !== MANDATORY_YUTO_HORIGOME.canonical ||
      primary.tier !== MANDATORY_YUTO_HORIGOME.tier ||
      primary.score !== yutoScore ||
      missingRequiredAlias
    ) {
      await db
        .update(promptAnswers)
        .set({
          canonical: MANDATORY_YUTO_HORIGOME.canonical,
          tier: MANDATORY_YUTO_HORIGOME.tier,
          score: yutoScore,
          aliasesJson: JSON.stringify(mergedAliases),
        })
        .where(eq(promptAnswers.id, primary.id));
      updatedCount++;
      console.log(
        `Updated mandatory entry "${MANDATORY_YUTO_HORIGOME.canonical}" (id=${primary.id}, tier=${MANDATORY_YUTO_HORIGOME.tier}, score=${yutoScore})`
      );
    }

    if (yutoRows.length > 1) {
      const extraIds = yutoRows.slice(1).map((r) => r.id);
      await db.delete(promptAnswers).where(inArray(promptAnswers.id, extraIds));
      deduplicatedCount += extraIds.length;
      console.log(`Removed ${extraIds.length} duplicate row(s) for "${MANDATORY_YUTO_HORIGOME.canonical}"`);
    }
  } else {
    await db.insert(promptAnswers).values({
      promptId: TARGET_PROMPT_ID,
      canonical: MANDATORY_YUTO_HORIGOME.canonical,
      normalized: yutoNorm,
      aliasesJson: JSON.stringify(MANDATORY_YUTO_HORIGOME.aliases),
      tier: MANDATORY_YUTO_HORIGOME.tier,
      score: yutoScore,
    });
    insertedCount++;
    console.log(
      `Inserted mandatory entry "${MANDATORY_YUTO_HORIGOME.canonical}" (tier=${MANDATORY_YUTO_HORIGOME.tier}, score=${yutoScore})`
    );
  }

  // 2. Insert curated additional verified individual-event Olympic gold medalists
  const seenInBatch = new Set<string>([yutoNorm]);
  const seenAliasesInBatch = new Set<string>(
    MANDATORY_YUTO_HORIGOME.aliases.map((a) => normalizeAnswer(a)).filter(Boolean)
  );

  const toInsert: Array<{
    promptId: string;
    canonical: string;
    normalized: string;
    aliasesJson: string;
    tier: AnswerTier;
    score: number;
  }> = [];

  for (const entry of VERIFIED_GOLD_MEDALISTS) {
    const norm = normalizeAnswer(entry.canonical);
    if (!norm) continue;
    if (existingByNorm.has(norm) || existingAliasNorms.has(norm) || seenInBatch.has(norm)) {
      continue;
    }

    const filteredAliases: string[] = [];
    for (const alias of entry.aliases) {
      const aliasNorm = normalizeAnswer(alias);
      if (
        !aliasNorm ||
        aliasNorm === norm ||
        existingByNorm.has(aliasNorm) ||
        existingAliasNorms.has(aliasNorm) ||
        seenInBatch.has(aliasNorm) ||
        seenAliasesInBatch.has(aliasNorm)
      ) {
        continue;
      }
      seenAliasesInBatch.add(aliasNorm);
      filteredAliases.push(alias);
    }

    seenInBatch.add(norm);
    toInsert.push({
      promptId: TARGET_PROMPT_ID,
      canonical: entry.canonical,
      normalized: norm,
      aliasesJson: JSON.stringify(filteredAliases),
      tier: entry.tier,
      score: TIERS[entry.tier].score,
    });
  }

  if (toInsert.length > 0) {
    await db.insert(promptAnswers).values(toInsert);
    insertedCount += toInsert.length;
  }

  // 3. Clear in-process prompt cache & invalidate Redis keys
  clearPromptAnswerCache(TARGET_PROMPT_ID);

  let redisReady = false;
  try {
    redisReady = await waitForRedis(1500);
    for (const key of REDIS_KEYS_TO_INVALIDATE) {
      await cacheDel(key);
      if (redisReady) {
        await redis.del(key);
      }
    }
    console.log(
      redisReady
        ? `Invalidated Redis keys: ${REDIS_KEYS_TO_INVALIDATE.join(", ")}`
        : "Redis unavailable; skipped remote key invalidation (L1 memory cache cleared)."
    );
  } catch (err) {
    console.warn("Warning: Redis cache invalidation encountered an error:", err);
  }

  console.log(
    `\n✅ Patch complete for ${TARGET_PROMPT_ID}: inserted=${insertedCount}, updated=${updatedCount}, deduplicated=${deduplicatedCount}.`
  );
  console.log(
    "Note: If a long-lived Next.js server process is running, restart or wait for its in-process cache TTL if needed."
  );
}

runPatch()
  .catch((err) => {
    console.error("❌ Patch failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
    if (isRedisReady()) {
      await redis.quit().catch(() => {
        redis.disconnect();
      });
    } else {
      redis.disconnect();
    }
  });
