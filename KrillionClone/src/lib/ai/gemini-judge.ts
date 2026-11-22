import { TierId } from "@/lib/game/constants";

export interface JudgeResult {
  valid: boolean;
  canonical: string;
  tier: Exclude<TierId, "miss">;
}

const ALLOWED_FALLBACK_TIERS = new Set([
  "plankton",
  "tooclever",
  "schooler",
  "rare",
  "deepcut",
  "krillion",
]);

/**
 * Live Gemini fallback judge for valid obscure answers not yet in database.
 * Uses gemini-3.5-flash-lite with a strict 3.5s timeout and JSON output.
 */
export async function judgeAnswerWithGemini(
  promptText: string,
  userAnswer: string
): Promise<JudgeResult | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const trimmed = userAnswer.trim();
  if (!trimmed || trimmed.length > 80) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const systemPrompt = `You are the strict answer judge for LKrillion, a trivia game.
Given a prompt and a player's answer, determine if the answer is factually real and STRICTLY satisfies every constraint of the prompt.
Player answers may be common colloquial abbreviations, acronyms, or initialisms (e.g., 'bo4' for 'Call of Duty: Black Ops 4', 'botw' for 'The Legend of Zelda: Breath of the Wild', 'gta5' for 'Grand Theft Auto V'). If the abbreviation unambiguously identifies a valid candidate, return valid: true and the full canonical title.
If valid, return its clean canonical display name and assign an obscurity tier.
Note: The pre-seeded database bank already holds the top 60–80 common and notable answers. An unlisted valid entry is by definition niche:
- "krillion": Trench-floor gem! Ultra-obscure, niche cult media, forgotten indie work, or deep cult lore (e.g. "Chenqing", "AUTOMAGIC.exe", "The Lazy Gun", an obscure weapon from an anime/light novel/MUD).
- "deepcut": Hardcore trivia pick, cult favorite, or franchise-specific named item/character/location that fans know but casuals don't (e.g. "Wunderwaffe", "Wabbajack", "Soul Reaver", "Gungnir", "Masamune", "Needler", "Blade of Olympus", "Binturong", "The Red Violin"). Unlisted specific franchise/lore answers MUST be assigned "deepcut"!
- "rare": Secondary recognizable mainstream entries.
- "tooclever": The false-obscurity trap (famous trivia pun, meme, or cliché technicality like BFG 9000 or Djibouti).
- "schooler": Solid mid-tier answer if somehow missing from the pre-seeded bank.
- "plankton": Top obvious answer anyone blurts out if somehow missing from the pre-seeded bank.

STRICT CAPITALIZATION RULES FOR "canonical":
- Sentence casing: The very first letter MUST be capitalized (e.g. "Cheetah", "Dustpan", "Northern pike", "Sordid snapper").
- Proper nouns and proper adjectives (names of people, places, countries, nationalities, geographic adjectives like Northern, Atlantic, Bengal, etc.) MUST be capitalized regardless of where they appear.
- Common nouns/adjectives (like pike, snapper, fish, shark, bear, pan, car, river, mountain) MUST be lowercase unless they are the first word.
- Examples: "Northern pike", "Sordid snapper", "Atlantic salmon", "Bengal tiger", "Great white shark", "Dustpan", "Papua New Guinea", "New York City".

Return ONLY JSON: {"valid": boolean, "canonical": string, "tier": "plankton"|"tooclever"|"schooler"|"rare"|"deepcut"|"krillion"}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(800),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Prompt: ${promptText}\nPlayer Answer: ${trimmed}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1,
          maxOutputTokens: 128,
        },
      }),
    });

    if (!res.ok) return null;

    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const raw = data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim();

    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<JudgeResult>;
    if (!parsed.valid || !parsed.canonical) return null;

    const tier = ALLOWED_FALLBACK_TIERS.has(String(parsed.tier))
      ? (parsed.tier as JudgeResult["tier"])
      : "deepcut";

    return {
      valid: true,
      canonical: String(parsed.canonical).trim(),
      tier,
    };
  } catch {
    return null;
  }
}
