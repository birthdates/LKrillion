import { TierId } from "../game/constants";

export interface JudgeResult {
  valid: boolean;
  canonical: string;
  tier: Exclude<TierId, "miss" | "krillion">;
}

const ALLOWED_FALLBACK_TIERS = new Set([
  "plankton",
  "tooclever",
  "schooler",
  "rare",
  "deepcut",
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
If valid, return its clean canonical display name and assign an obscurity tier:
- "plankton": top obvious answer anyone thinks of
- "tooclever": cliché "trying to be obscure" answer
- "schooler": common/well-known answer
- "rare": uncommon valid answer
- "deepcut": genuinely obscure valid answer

Return ONLY JSON: {"valid": boolean, "canonical": string, "tier": "plankton"|"tooclever"|"schooler"|"rare"|"deepcut"}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(3500),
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
      : "rare";

    return {
      valid: true,
      canonical: String(parsed.canonical).trim(),
      tier,
    };
  } catch {
    return null;
  }
}
