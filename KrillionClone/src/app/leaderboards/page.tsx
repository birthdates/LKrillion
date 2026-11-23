"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";
import CrewTab from "@/components/CrewTab";

type TabId = "today" | "average" | "streak" | "perfectStreak" | "duels" | "crew";
type TimeframeId = "7d" | "30d" | "1y";

interface TodayEntry {
  rank: number;
  displayName: string;
  activeCallsign?: string | null;
  score: number;
  depth: number;
  isCurrentUser: boolean;
}

interface DuelLeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  activeCallsign?: string | null;
  wins: number;
  losses: number;
  ties: number;
  totalMatches: number;
  winRate: number;
  totalDepth: number;
  isCurrentUser?: boolean;
}

interface AverageEntry {
  rank: number;
  displayName: string;
  activeCallsign?: string | null;
  avgScore: number;
  avgDepth: number;
  played: number;
  bestScore: number;
  isCurrentUser: boolean;
}

interface StreakEntry {
  rank: number;
  displayName: string;
  activeCallsign?: string | null;
  longestStreak: number;
  currentStreak: number;
  played?: number;
  perfectGames?: number;
  isCurrentUser: boolean;
}

interface LeaderboardsResponse {
  timeframe: TimeframeId;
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
  duels: DuelLeaderboardEntry[];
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
  const [timeframe, setTimeframe] = useState<TimeframeId>("30d");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search);
      const t = p.get("tab") as TabId | null;
      if (t && ["today", "average", "streak", "perfectStreak", "duels", "crew"].includes(t)) {
        setTab(t);
      }
      const tf = p.get("timeframe") as TimeframeId | null;
      if (tf && ["7d", "30d", "1y"].includes(tf)) {
        setTimeframe(tf);
      }
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/leaderboards?timeframe=${timeframe}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: LeaderboardsResponse | null) => {
        if (d) setData(d);
      })
      .finally(() => setLoading(false));
  }, [timeframe]);

  const timeframeLabel =
    timeframe === "7d" ? "LAST 7 DAYS" : timeframe === "30d" ? "LAST 30 DAYS" : "PAST YEAR (1Y)";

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

            {/* 6 Tabs */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {(
                [
                  { id: "today", label: "TODAY'S DIVE" },
                  { id: "average", label: "BEST AVERAGE" },
                  { id: "streak", label: "STREAK" },
                  { id: "perfectStreak", label: "PERFECT" },
                  { id: "duels", label: "DUELS ⚔" },
                  { id: "crew", label: "CREW ⚓" },
                ] as const
              ).map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`py-2.5 px-2 border text-xs sm:text-sm tracking-[0.14em] cursor-pointer transition-colors ${
                      active
                        ? "bg-[#101d33] border-[#4de3ff] text-[#4de3ff] shadow-[0_0_14px_rgba(77,227,255,0.2)] font-bold"
                        : "bg-[#081120] border-[#1b2c47] text-[#7d93b8] hover:border-[#4de3ff]/50 hover:text-[#e8f1ff]"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Timeframe Selector for all leaderboards */}
            {tab !== "crew" && (
              <div className="flex items-center justify-between bg-[#081120] border border-[#1b2c47] p-2.5 px-4">
                <span className="text-xs text-[#7d93b8] uppercase tracking-wider font-mono">
                  Timeframe: <span className="text-[#4de3ff] font-bold">{timeframeLabel}</span>
                </span>
                <div className="flex gap-1.5">
                  {(["7d", "30d", "1y"] as const).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={`px-3 py-1 text-xs tracking-wider uppercase font-bold border transition-colors cursor-pointer ${
                        timeframe === tf
                          ? "bg-[#4de3ff] text-[#050a14] border-[#4de3ff]"
                          : "bg-[#101d33] text-[#7d93b8] border-[#1b2c47] hover:text-[#e8f1ff]"
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === "crew" ? (
              <CrewTab />
            ) : (
              <>
                {/* Rule note per tab */}
                <div className="text-xs tracking-[0.18em] text-[#7d93b8] px-1">
                  {tab === "today" &&
                    `RANKED BY SCORE ON DIVE #${data?.dayNumber ?? "—"} (${data?.diveDate ?? "—"})`}
                  {tab === "average" &&
                    `HIGHEST AVERAGE DAILY SCORE ACROSS COMPLETED DIVES IN THE ${timeframeLabel}`}
                  {tab === "streak" &&
                    `CONSECUTIVE DAILY DIVES COMPLETED (TOTAL SCORE > 0) IN THE ${timeframeLabel}`}
                  {tab === "perfectStreak" &&
                    `CONSECUTIVE 7/7 PERFECT DIVES (EACH ROUND > 0 PTS) IN THE ${timeframeLabel}`}
                  {tab === "duels" &&
                    `TOP SUBMARINERS BY HEAD-TO-HEAD DUEL VICTORIES IN THE ${timeframeLabel}`}
                </div>

                {/* Leaderboard Table */}
                <section className="bg-[#081120]/92 border border-[#1b2c47] p-4 sm:p-5 flex flex-col gap-2.5">
                  {loading ? (
                    <div className="py-14 text-center text-2xl text-[#7d93b8] animate-pulse">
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
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                {r.activeCallsign && (
                                  <span className="font-mono text-xs text-[#4de3ff] tracking-wider shrink-0">
                                    [{r.activeCallsign}]
                                  </span>
                                )}
                                <span className="text-xl text-[#e8f1ff] truncate">
                                  {r.displayName}
                                </span>
                              </div>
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
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                {r.activeCallsign && (
                                  <span className="font-mono text-xs text-[#4de3ff] tracking-wider shrink-0">
                                    [{r.activeCallsign}]
                                  </span>
                                )}
                                <span className="text-xl text-[#e8f1ff] truncate">
                                  {r.displayName}
                                </span>
                              </div>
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
                        No ranked daily averages recorded in this timeframe yet.
                      </p>
                    )
                  ) : tab === "duels" ? (
                    data?.duels.length ? (
                      data.duels.map((r) => {
                        const color = rankColor(r.rank);
                        return (
                          <div
                            key={r.userId}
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
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                {r.activeCallsign && (
                                  <span className="font-mono text-xs text-[#4de3ff] tracking-wider shrink-0">
                                    [{r.activeCallsign}]
                                  </span>
                                )}
                                <span className="text-xl text-[#e8f1ff] truncate">
                                  {r.displayName}
                                </span>
                              </div>
                              {r.isCurrentUser && (
                                <span className="text-xs px-1.5 py-0.5 border border-[#ff5d8f] text-[#ff5d8f]">
                                  YOU
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-4 text-right shrink-0">
                              <span className="text-sm text-[#7d93b8]">
                                {r.wins}W – {r.losses}L {r.ties > 0 && `(${r.ties}T)`}
                              </span>
                              <span className="text-lg text-[#ffd700] font-bold w-14">
                                {r.winRate}%
                              </span>
                              <span className="text-lg text-[#4de3ff] font-bold w-24">
                                –{r.totalDepth.toLocaleString()}m
                              </span>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="py-10 text-center text-lg text-[#7d93b8]">
                        No completed duels recorded in this timeframe yet.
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
                              ? "No perfect 7/7 daily streaks recorded in this timeframe yet."
                              : "No active daily streaks recorded in this timeframe yet."}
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
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                {r.activeCallsign && (
                                  <span className="font-mono text-xs text-[#4de3ff] tracking-wider shrink-0">
                                    [{r.activeCallsign}]
                                  </span>
                                )}
                                <span className="text-xl text-[#e8f1ff] truncate">
                                  {r.displayName}
                                </span>
                              </div>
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
          </>
        )}
      </div>
    </main>
  );
}
