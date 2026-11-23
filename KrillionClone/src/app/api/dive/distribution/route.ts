import { NextResponse } from "next/server";
import { getPlayerDistribution } from "@/lib/game/distribution";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET(req: Request) {
  const { messages } = await resolveServerI18n();
  const ip = getClientIp(req);
  const rl = await checkRateLimit("distribution_read", ip, {
    limit: 120,
    windowSec: 60,
    jailMultiplier: 2,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date") ?? undefined;
  const mode = (searchParams.get("mode") as "daily" | "unlimited") ?? "daily";
  const userScore = Number(searchParams.get("score") ?? "0");

  try {
    const data = await getPlayerDistribution({
      date,
      mode,
      userScore: isNaN(userScore) ? 0 : userScore,
    });

    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "public, s-maxage=10, stale-while-revalidate=30",
      },
    });
  } catch (err) {
    console.error("[API Distribution] Failed to get distribution:", err);
    return NextResponse.json(
      { error: messages.api.distributionFailed },
      { status: 500 }
    );
  }
}
