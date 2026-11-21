"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";

type TabId = "today" | "average" | "streak" | "perfectStreak";

interface TodayEntry {
  rank: number;
  displayName: string;
  score: number;
  depth: number;
  isCurrentUser: boolean;
}

interface AverageEntry {
  rank: number;
  displayName: string;
  avgScore: number;
  avgDepth: number;
  played: number;
  bestScore: number;
  isCurrentUser: boolean;
}

interface StreakEntry {
  rank: number;
  displayName: string;
  longestStreak: number;
  currentStreak: number;
  played?: number;
  perfectGames?: number;
  isCurrentUser: boolean;
}

interface LeaderboardsResponse {
  diveDate: string | null;
  dayNumber: number;
  currentUser: {
    isLoggedIn: boolean;
    hasDisplayName: boolean;
    displayName: string | null;
  };
  today: TodayEntry[];
  average: AverageEntry[];
  streak: StreakEntry[];
  perfectStreak: StreakEntry[];
}

function rankColor(rank: number): string {
  if (rank === 1) return "#ffd166";
  if (rank === 2) return "#4de3ff";
  if (rank === 3) return "#ff5d8f";
  return "#9eb4d4";
}

function rankSuffix(rank: number): string {
  if (rank % 100 >= 11 && rank % 100 <= 13) return `${rank}th`;
  switch (rank % 10) {
    case 1:
      return `${rank}st`;
    case 2:
      return `${rank}nd`;
    case 3:
      return `${rank}rd`;
    default:
      return `${rank}th`;
  }
}

export default function LeaderboardsPage() {
  const [data, setData] = useState<LeaderboardsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabId>("today");

  useEffect(() => {
    fetch("/api/leaderboards", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: LeaderboardsResponse | null) => {
        if (d) setData(d);
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="flex-1 flex flex-col items-center min-h-screen bg-[#050a14] px-4 py-8 relative select-none">
      <div className="crt-scanlines fixed inset-0 z-40" />

      <div className="w-full max-w-3xl flex flex-col gap-5 z-10">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-[#1b2c47] pb-4">
          <Link
            href="/"
            className="px-3 py-1.5 bg-[#081120] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
          >
            ← DAILY DIVE
          </Link>
          <h1
            className="text-3xl sm:text-4xl tracking-[0.22em] text-[#e8f1ff]"
            style={{ textShadow: "-2px 0 0 #4de3ff, 2px 0 0 #ff5d8f" }}
          >
            LEADERBOARDS
          </h1>
          <Link
            href="/account"
            className="px-3 py-1.5 bg-[#081120] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
          >
            ACCOUNT
          </Link>
        </header>

        {/* Daily-only / Unlimited exclusion banner */}
        <div className="bg-[#081120]/95 border border-[#4de3ff]/50 px-4 py-2 text-center text-sm sm:text-base tracking-[0.16em] text-[#dbe5f5]">
          DAILY DIVES ONLY — UNLIMITED ∞ GAMES DO NOT COUNT TOWARD LEADERBOARD
          STATS
        </div>

        {/* Not logged in gate */}
        {!loading && data && !data.currentUser.isLoggedIn ? (
          <div className="bg-[#081120]/95 border border-[#1b2c47] p-8 text-center flex flex-col items-center gap-4 my-2">
            <p className="text-xl tracking-[0.2em] text-[#e8f1ff]">
              YOU MUST LOGIN TO VIEW LEADERBOARDS
            </p>
            <p className="text-sm text-[#7d93b8] max-w-md">
              Sign in with your Google account to view global daily rankings, streaks, and community scores.
            </p>
            <a
              href="/api/auth/google"
              className="mt-2 px-6 py-3 bg-[#101d33] border-2 border-[#4de3ff] hover:border-[#ff5d8f] hover:bg-[#1b2c47] text-lg tracking-[0.2em] text-[#e8f1ff] inline-flex items-center gap-2.5 transition-colors"
            >
              <PixelGoogleIcon size={18} color="currentColor" className="text-[#4de3ff]" />
              <span>LOGIN WITH GOOGLE →</span>
            </a>
          </div>
        ) : (
          <>
            {/* Warning if user has no display name set */}
        {data && !data.currentUser.hasDisplayName && (
          <Link
            href="/account"
            className="bg-[#1a1408]/90 border border-[#ffd166]/70 hover:border-[#ffd166] px-4 py-2.5 text-center text-sm sm:text-base tracking-[0.15em] text-[#ffd166] block"
          >
            {data.currentUser.isLoggedIn
              ? "SET A DISPLAY NAME IN MY LKRILLION TO APPEAR ON LEADERBOARDS →"
              : "SIGN IN & SET A DISPLAY NAME IN MY LKRILLION TO APPEAR ON LEADERBOARDS →"}
          </Link>
        )}

        {/* 4 Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { id: "today", label: "TODAY'S DIVE" },
              { id: "average", label: "BEST AVERAGE" },
              { id: "streak", label: "LONGEST STREAK" },
              { id: "perfectStreak", label: "PERFECT STREAK" },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`py-2.5 px-3 border text-sm sm:text-base tracking-[0.16em] cursor-pointer transition-colors ${
                  active
                    ? "bg-[#101d33] border-[#4de3ff] text-[#4de3ff] shadow-[0_0_14px_rgba(77,227,255,0.2)]"
                    : "bg-[#081120] border-[#1b2c47] text-[#7d93b8] hover:border-[#4de3ff]/50 hover:text-[#e8f1ff]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Rule note per tab */}
        <div className="text-xs tracking-[0.18em] text-[#7d93b8] px-1">
          {tab === "today" &&
            `RANKED BY SCORE ON DIVE #${data?.dayNumber ?? "—"} (${data?.diveDate ?? "—"})`}
          {tab === "average" &&
            "HIGHEST AVERAGE DAILY SCORE ACROSS COMPLETED DAILY DIVES"}
          {tab === "streak" &&
            "CONSECUTIVE DAILY DIVES COMPLETED WITH TOTAL SCORE > 0"}
          {tab === "perfectStreak" &&
            "CONSECUTIVE DAILY DIVES WHERE ALL 7 ROUNDS LANDED (EACH ROUND > 0 PTS)"}
        </div>

        {/* Leaderboard Table */}
        <section className="bg-[#081120]/92 border border-[#1b2c47] p-4 sm:p-5 flex flex-col gap-2.5">
          {loading ? (
            <div className="py-14 text-center text-2xl text-[#7d93b8]">
              loading rankings...
            </div>
          ) : tab === "today" ? (
            data?.today.length ? (
              data.today.map((r) => {
                const color = rankColor(r.rank);
                return (
                  <div
                    key={`${r.rank}-${r.displayName}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 border bg-[#050a14]/90"
                    style={{
                      borderColor: r.isCurrentUser ? "#e8f1ff" : `${color}88`,
                    }}
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span
                        className="w-10 text-xl shrink-0"
                        style={{ color }}
                      >
                        {rankSuffix(r.rank)}
                      </span>
                      <span className="text-xl text-[#e8f1ff] truncate">
                        {r.displayName}
                      </span>
                      {r.isCurrentUser && (
                        <span className="text-xs px-1.5 py-0.5 border border-[#ff5d8f] text-[#ff5d8f]">
                          YOU
                        </span>
                      )}
                    </div>
                    <div
                      className="text-xl shrink-0 tracking-wider"
                      style={{ color }}
                    >
                      {r.score} pts (–{r.depth.toLocaleString()}m)
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="py-10 text-center text-lg text-[#7d93b8]">
                No ranked players have completed today&apos;s dive yet.
              </p>
            )
          ) : tab === "average" ? (
            data?.average.length ? (
              data.average.map((r) => {
                const color = rankColor(r.rank);
                return (
                  <div
                    key={`${r.rank}-${r.displayName}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 border bg-[#050a14]/90"
                    style={{
                      borderColor: r.isCurrentUser ? "#e8f1ff" : `${color}88`,
                    }}
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span
                        className="w-10 text-xl shrink-0"
                        style={{ color }}
                      >
                        {rankSuffix(r.rank)}
                      </span>
                      <span className="text-xl text-[#e8f1ff] truncate">
                        {r.displayName}
                      </span>
                      {r.isCurrentUser && (
                        <span className="text-xs px-1.5 py-0.5 border border-[#ff5d8f] text-[#ff5d8f]">
                          YOU
                        </span>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xl" style={{ color }}>
                        {r.avgScore} avg (–{r.avgDepth.toLocaleString()}m)
                      </div>
                      <div className="text-xs text-[#7d93b8]">
                        {r.played} dive{r.played === 1 ? "" : "s"} · best{" "}
                        {r.bestScore}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="py-10 text-center text-lg text-[#7d93b8]">
                No ranked daily averages recorded yet.
              </p>
            )
          ) : (
            (() => {
              const rows =
                tab === "streak" ? data?.streak : data?.perfectStreak;
              if (!rows || rows.length === 0) {
                return (
                  <p className="py-10 text-center text-lg text-[#7d93b8]">
                    {tab === "perfectStreak"
                      ? "No perfect 7/7 daily streaks recorded yet."
                      : "No active daily streaks recorded yet."}
                  </p>
                );
              }
              return rows.map((r) => {
                const color = rankColor(r.rank);
                return (
                  <div
                    key={`${r.rank}-${r.displayName}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 border bg-[#050a14]/90"
                    style={{
                      borderColor: r.isCurrentUser ? "#e8f1ff" : `${color}88`,
                    }}
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span
                        className="w-10 text-xl shrink-0"
                        style={{ color }}
                      >
                        {rankSuffix(r.rank)}
                      </span>
                      <span className="text-xl text-[#e8f1ff] truncate">
                        {r.displayName}
                      </span>
                      {r.isCurrentUser && (
                        <span className="text-xs px-1.5 py-0.5 border border-[#ff5d8f] text-[#ff5d8f]">
                          YOU
                        </span>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xl" style={{ color }}>
                        {r.longestStreak} day{r.longestStreak === 1 ? "" : "s"}
                      </div>
                      <div className="text-xs text-[#7d93b8]">
                        current: {r.currentStreak} day
                        {r.currentStreak === 1 ? "" : "s"}
                      </div>
                    </div>
                  </div>
                );
              });
            })()
          )}
        </section>
          </>
        )}
      </div>
    </main>
  );
}
