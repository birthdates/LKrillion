import { and, eq, inArray, lt, notInArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { unlimitedGames, unlimitedSessions } from "@/lib/db/schema";

/** 3 months (90 days) lifespan for pooled Unlimited games */
export const UNLIMITED_POOL_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Remove expired (> 3 months old) games from the global Unlimited pool.
 * Active in-progress sessions are skipped, and completed unlimited_sessions /
 * unlimited_results remain intact so players can always view past scores.
 */
export async function pruneExpiredUnlimitedGames(): Promise<number> {
  const cutoff = Date.now() - UNLIMITED_POOL_MAX_AGE_MS;

  const activeRows = await db
    .select({ gameId: unlimitedSessions.gameId })
    .from(unlimitedSessions)
    .where(eq(unlimitedSessions.status, "active"));

  const activeGameIds = Array.from(new Set(activeRows.map((r) => r.gameId)));

  const expired =
    activeGameIds.length > 0
      ? await db
          .select({ id: unlimitedGames.id })
          .from(unlimitedGames)
          .where(
            and(
              lt(unlimitedGames.createdAt, cutoff),
              notInArray(unlimitedGames.id, activeGameIds)
            )
          )
      : await db
          .select({ id: unlimitedGames.id })
          .from(unlimitedGames)
          .where(lt(unlimitedGames.createdAt, cutoff));

  if (expired.length === 0) return 0;

  const ids = expired.map((r) => r.id);
  await db.delete(unlimitedGames).where(inArray(unlimitedGames.id, ids));
  return ids.length;
}
