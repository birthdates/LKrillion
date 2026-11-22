import { NextResponse } from "next/server";
import { and, desc, eq, gt } from "drizzle-orm";
import { db } from "@/lib/db";
import { notifications } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ notifications: [], unreadCount: 0 });
  }

  const rl = await checkRateLimit("notifications_get", `${ip}:${authUser.userId}`, {
    limit: 60,
    windowSec: 60,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const now = Date.now();
  const list = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, authUser.userId), gt(notifications.expiresAt, now)))
    .orderBy(desc(notifications.createdAt))
    .limit(50);

  const unreadCount = list.filter((n) => !n.readAt).length;

  return NextResponse.json({
    notifications: list,
    unreadCount,
  });
}
