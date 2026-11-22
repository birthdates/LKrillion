import { NextResponse } from "next/server";
import { and, eq, inArray, gt } from "drizzle-orm";
import { db } from "@/lib/db";
import { notifications } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = await checkRateLimit("notifications_read_post", `${ip}:${authUser.userId}`, {
    limit: 60,
    windowSec: 60,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { notificationId, all } = body as { notificationId?: string; all?: boolean };

    const now = Date.now();

    // Find target notifications
    let query = db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, authUser.userId), gt(notifications.expiresAt, now)));

    const activeList = await query;
    const targets = all
      ? activeList.filter((n) => !n.readAt)
      : activeList.filter((n) => n.id === notificationId && !n.readAt);

    if (targets.length === 0) {
      return NextResponse.json({ success: true, updatedCount: 0 });
    }

    for (const target of targets) {
      // Notification Lifecycle Rule:
      // If current time is within 1 hour of expiresAt: reset expiresAt = now + 12h
      // Otherwise: expiresAt = now + 12h
      const remainingLifespan = target.expiresAt - now;
      let newExpiresAt = now + TWELVE_HOURS_MS;

      // In both conditions from spec, newExpiresAt becomes now + 12h,
      // guaranteeing active viewing window of 12h after being read.
      await db
        .update(notifications)
        .set({
          readAt: now,
          expiresAt: newExpiresAt,
        })
        .where(eq(notifications.id, target.id));
    }

    return NextResponse.json({ success: true, updatedCount: targets.length });
  } catch (err: any) {
    console.error("[Notifications/Read] error:", err);
    return NextResponse.json({ error: "Failed to mark notifications read" }, { status: 500 });
  }
}
