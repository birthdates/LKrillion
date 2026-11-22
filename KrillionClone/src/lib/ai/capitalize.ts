import { formatCanonicalAnswer } from "@/lib/game/normalize";

const capitalizationCache = new Map<string, string>();

/**
 * AI-powered capitalization engine using Gemini with an in-memory cache
 * and instant local rule-based fallback.
 *
 * Rules:
 * 1. The first letter of the answer is always capitalized (starts a sentence).
 * 2. Proper nouns and proper adjectives (names of people, places, countries, nationalities,
 *    geographic adjectives like Northern, Atlantic, Bengal, etc.) are always capitalized
 *    regardless of where they appear.
 * 3. Common nouns and adjectives (like pike, snapper, fish, shark, bear, pan, car, river)
 *    are always lowercase unless they are the first word.
 * 4. Acronyms (USA, UK, RPG, DNA) and Roman numerals (II, III, IV, V) are uppercase.
 *
 * Examples:
 * - "nothern pike" -> "Northern pike"
 * - "blue snapper fish" -> "Sordid snapper"
 * - "dust pan" -> "Dustpan"
 * - "cheetah" -> "Cheetah"
 * - "atlantic salmon" -> "Atlantic salmon"
 * - "bengal tiger" -> "Bengal tiger"
 * - "great white shark" -> "Great white shark"
 * - "papua new guinea" -> "Papua New Guinea"
 */
export async function formatCanonicalWithAI(text: string): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return "";

  const key = trimmed.toLowerCase();
  const cached = capitalizationCache.get(key);
  if (cached) return cached;

  // Instant local rule-based format (0.01ms)
  const localFallback = formatCanonicalAnswer(trimmed);

  // Single word shortcut (e.g. "dustpan", "cheetah", "salmon"):
  // No need for network round-trip, local sentence casing is 100% authoritative!
  if (!trimmed.includes(" ") && !trimmed.includes("-")) {
    capitalizationCache.set(key, localFallback);
    return localFallback;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    capitalizationCache.set(key, localFallback);
    return localFallback;
  }

  const prompt = `Format this trivia answer for LKrillion:
Rules:
1. First letter capitalized.
2. Proper nouns and proper adjectives (Northern, Atlantic, Bengal, etc.) capitalized.
3. Common nouns and adjectives (pike, snapper, fish, shark, bear, pan) lowercase.
4. Acronyms & Roman numerals uppercase.
Input: "${trimmed}"
Return ONLY the formatted title.`;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(500), // strict 500ms cap so game clock never hitches
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 25,
        },
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const output = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (
        output &&
        output.length > 0 &&
        output.length <= trimmed.length + 10
      ) {
        const cleaned = output.replace(/^["'“”`]+|["'“”`]+$/g, "").trim();
        capitalizationCache.set(key, cleaned);
        return cleaned;
      }
    }
  } catch {
    // 500ms timeout or network hiccup - local fallback used seamlessly
  }

  capitalizationCache.set(key, localFallback);
  return localFallback;
}
