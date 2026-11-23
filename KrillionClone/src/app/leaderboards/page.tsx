"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import BuddyAvatar from "@/components/BuddyAvatar";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";
import CrewTab from "@/components/CrewTab";
import { formatCallsignLabel } from "@/lib/game/callsigns";
import { ASSETS } from "@/lib/game/constants";
import { useI18n } from "@/lib/i18n/I18nProvider";

const PODIUM_SLOTS = 3;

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

interface PodiumItem {
  key: string;
  rank: number;
  displayName: string;
  activeCallsign?: string | null;
  isCurrentUser?: boolean;
  primaryStat: string;
  secondaryStat?: string;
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
  const { locale, messages, t, formatter } = useI18n();
  const [data, setData] = useState<LeaderboardsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabId>("today");
  const [timeframe, setTimeframe] = useState<TimeframeId>("30d");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search);
      const tParam = p.get("tab") as TabId | null;
      if (
        tParam &&
        ["today", "average", "streak", "perfectStreak", "duels", "crew"].includes(tParam)
      ) {
        setTab(tParam);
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

  const formatRank = (rank: number) =>
    locale === "en" ? rankSuffix(rank) : `#${formatter.number(rank)}`;

  const timeframeLabel =
    timeframe === "7d"
      ? messages.leaderboards.tfLabel7d
      : timeframe === "30d"
        ? messages.leaderboards.tfLabel30d
        : messages.leaderboards.tfLabel1y;

  return (
    <main className="flex-1 flex flex-col items-center min-h-screen bg-abyss px-4 py-8 relative select-none">
      <div className="crt-scanlines fixed inset-0 z-40" />

      <div className="w-full max-w-3xl flex flex-col gap-5 z-10">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-line pb-4">
          <Link
            href="/"
            className="px-3 py-1.5 bg-surface border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-drift hover:text-foam"
          >
            {messages.archive.backDaily}
          </Link>
          <h1
            className="text-3xl sm:text-4xl tracking-[0.22em] text-foam"
            style={{ textShadow: "-2px 2px 0 #ff4d7d, 2px -2px 0 #4de3ff" }}
          >
            {messages.leaderboards.title}
          </h1>
          <Link
            href="/account"
            className="px-3 py-1.5 bg-surface border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-drift hover:text-foam"
          >
            {messages.leaderboards.accountLink}
          </Link>
        </header>

        {/* Daily-only / Unlimited exclusion banner */}
        <div className="bg-surface/95 border border-lumen-cyan/50 px-4 py-2 text-center text-sm sm:text-base tracking-[0.16em] text-drift-colorblind">
          {messages.leaderboards.dailyOnlyBanner}
        </div>

        {/* Not logged in gate */}
        {!loading && data && !data.currentUser.isLoggedIn ? (
          <div className="bg-surface/95 border border-line p-8 text-center flex flex-col items-center gap-4 my-2">
            <img
              src={ASSETS.podium}
              alt=""
              aria-hidden="true"
              className="w-24 h-auto [image-rendering:pixelated] drop-shadow-[0_0_16px_rgba(255,209,102,0.35)]"
            />
            <p className="text-xl tracking-[0.2em] text-foam">
              {messages.leaderboards.loginTitle}
            </p>
            <p className="text-sm text-drift max-w-md">
              {messages.leaderboards.loginDesc}
            </p>
            <a
              href="/api/auth/google"
              className="mt-2 px-6 py-3 bg-shallow border-2 border-lumen-cyan hover:border-lumen-pink hover:bg-line text-lg tracking-[0.2em] text-foam inline-flex items-center gap-2.5 transition-colors"
            >
              <PixelGoogleIcon size={18} color="currentColor" className="text-lumen-cyan" />
              <span>{messages.leaderboards.loginGoogle}</span>
            </a>
          </div>
        ) : (
          <>
            {/* Warning if user has no display name set */}
            {data && !data.currentUser.hasDisplayName && (
              <Link
                href="/account"
                className="bg-[#1a1408]/90 border border-krillion/70 hover:border-krillion px-4 py-2.5 text-center text-sm sm:text-base tracking-[0.15em] text-krillion block"
              >
                {data.currentUser.isLoggedIn
                  ? messages.leaderboards.setDisplayNameAuth
                  : messages.leaderboards.setDisplayNameAnon}
              </Link>
            )}

            {/* 6 Tabs */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {(
                [
                  { id: "today", label: messages.leaderboards.tabToday },
                  { id: "average", label: messages.leaderboards.tabAverage },
                  { id: "streak", label: messages.leaderboards.tabStreak },
                  { id: "perfectStreak", label: messages.leaderboards.tabPerfect },
                  { id: "duels", label: messages.leaderboards.tabDuels },
                  { id: "crew", label: messages.leaderboards.tabCrew },
                ] as const
              ).map((tItem) => {
                const active = tab === tItem.id;
                return (
                  <button
                    key={tItem.id}
                    type="button"
                    onClick={() => setTab(tItem.id)}
                    className={`py-2.5 px-2 border text-xs sm:text-sm tracking-[0.14em] cursor-pointer transition-colors ${
                      active
                        ? "bg-shallow border-lumen-cyan text-lumen-cyan shadow-[0_0_14px_rgba(77,227,255,0.2)] font-bold"
                        : "bg-surface border-line text-drift hover:border-lumen-cyan/50 hover:text-foam"
                    }`}
                  >
                    {tItem.label}
                  </button>
                );
              })}
            </div>

            {/* Timeframe Selector for all leaderboards */}
            {tab !== "crew" && (
              <div className="flex items-center justify-between bg-surface border border-line p-2.5 px-4">
                <span className="text-xs text-drift uppercase tracking-wider">
                  {messages.leaderboards.timeframeLabel}{" "}
                  <span className="text-lumen-cyan font-bold">{timeframeLabel}</span>
                </span>
                <div className="flex gap-1.5">
                  {(["7d", "30d", "1y"] as const).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={`px-3 py-1 text-xs tracking-wider uppercase font-bold border transition-colors cursor-pointer ${
                        timeframe === tf
                          ? "bg-lumen-cyan text-abyss border-lumen-cyan"
                          : "bg-shallow text-drift border-line hover:text-foam"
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
                <div className="text-xs tracking-[0.18em] text-drift px-1">
                  {tab === "today" &&
                    t("leaderboards.ruleToday", {
                      day: data?.dayNumber ? formatter.number(data.dayNumber) : "—",
                      date: data?.diveDate ?? "—",
                    })}
                  {tab === "average" &&
                    t("leaderboards.ruleAverage", { timeframe: timeframeLabel })}
                  {tab === "streak" &&
                    t("leaderboards.ruleStreak", { timeframe: timeframeLabel })}
                  {tab === "perfectStreak" &&
                    t("leaderboards.rulePerfect", { timeframe: timeframeLabel })}
                  {tab === "duels" &&
                    t("leaderboards.ruleDuels", { timeframe: timeframeLabel })}
                </div>

                {/* Top 3 Podium Showcase */}
                {!loading && (() => {
                  let podiumItems: PodiumItem[] = [];
                  if (tab === "today" && data?.today.length) {
                    podiumItems = data.today.slice(0, PODIUM_SLOTS).map((r) => ({
                      key: `${r.rank}-${r.displayName}`,
                      rank: r.rank,
                      displayName: r.displayName,
                      activeCallsign: r.activeCallsign,
                      isCurrentUser: r.isCurrentUser,
                      primaryStat: `${formatter.number(r.score)} ${messages.leaderboards.ptsLabel}`,
                      secondaryStat: formatter.depth(r.depth, true),
                    }));
                  } else if (tab === "average" && data?.average.length) {
                    podiumItems = data.average.slice(0, PODIUM_SLOTS).map((r) => ({
                      key: `${r.rank}-${r.displayName}`,
                      rank: r.rank,
                      displayName: r.displayName,
                      activeCallsign: r.activeCallsign,
                      isCurrentUser: r.isCurrentUser,
                      primaryStat: `${formatter.number(r.avgScore)} ${messages.leaderboards.avgLabel}`,
                      secondaryStat: formatter.depth(r.avgDepth, true),
                    }));
                  } else if (tab === "duels" && data?.duels.length) {
                    podiumItems = data.duels.slice(0, PODIUM_SLOTS).map((r) => ({
                      key: r.userId,
                      rank: r.rank,
                      displayName: r.displayName,
                      activeCallsign: r.activeCallsign,
                      isCurrentUser: r.isCurrentUser,
                      primaryStat: `${formatter.number(r.wins)}${messages.leaderboards.winsShort} – ${formatter.number(r.losses)}${messages.leaderboards.lossesShort}`,
                      secondaryStat: `${formatter.percent(r.winRate, false)} · ${formatter.depth(r.totalDepth, true)}`,
                    }));
                  } else if (tab === "streak" || tab === "perfectStreak") {
                    const rows = tab === "streak" ? data?.streak : data?.perfectStreak;
                    if (rows?.length) {
                      podiumItems = rows.slice(0, PODIUM_SLOTS).map((r) => ({
                        key: `${r.rank}-${r.displayName}`,
                        rank: r.rank,
                        displayName: r.displayName,
                        activeCallsign: r.activeCallsign,
                        isCurrentUser: r.isCurrentUser,
                        primaryStat: t(
                          r.longestStreak === 1
                            ? "leaderboards.daySingleCount"
                            : "leaderboards.daysCount",
                          { count: formatter.number(r.longestStreak) }
                        ),
                        secondaryStat: t("leaderboards.currentStreakLabel", {
                          count: t(
                            r.currentStreak === 1
                              ? "leaderboards.daySingleCount"
                              : "leaderboards.daysCount",
                            { count: formatter.number(r.currentStreak) }
                          ),
                        }),
                      }));
                    }
                  }

                  if (podiumItems.length === 0) return null;

                  const byRank = new Map(podiumItems.map((item) => [item.rank, item]));
                  const podiumLayout = [
                    { rank: 2, orderClass: "order-2 sm:order-1", heightClass: "sm:min-h-[112px]", accent: "#4de3ff" },
                    { rank: 1, orderClass: "order-1 sm:order-2", heightClass: "sm:min-h-[132px]", accent: "#ffd166" },
                    { rank: 3, orderClass: "order-3 sm:order-3", heightClass: "sm:min-h-[100px]", accent: "#ff5d8f" },
                  ] as const;

                  return (
                    <section className="relative bg-surface/95 border border-krillion/40 px-4 pt-4 pb-4 overflow-hidden">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_at_top,rgba(255,209,102,0.16),transparent_70%)]"
                      />
                      <div className="relative flex flex-col items-center gap-3">
                        <img
                          src={ASSETS.podium}
                          alt=""
                          aria-hidden="true"
                          className="w-24 sm:w-28 h-auto [image-rendering:pixelated] drop-shadow-[0_0_16px_rgba(255,209,102,0.4)]"
                        />
                        <div className="w-full grid grid-cols-1 sm:grid-cols-3 items-end gap-2.5">
                          {podiumLayout.map(({ rank, orderClass, heightClass, accent }) => {
                            const item = byRank.get(rank);
                            return (
                              <div
                                key={rank}
                                className={`${orderClass} ${heightClass} flex flex-col justify-between bg-abyss/95 border px-3 py-2.5 text-center transition-colors`}
                                style={{
                                  borderColor: item?.isCurrentUser
                                    ? "#e8f1ff"
                                    : item
                                      ? `${accent}88`
                                      : "#1b2c47",
                                  boxShadow:
                                    rank === 1 && item
                                      ? "0 0 18px rgba(255,209,102,0.14)"
                                      : undefined,
                                }}
                              >
                                <div className="flex items-center justify-center gap-1.5">
                                  <span
                                    className="text-base sm:text-lg font-bold tracking-[0.16em]"
                                    style={{ color: item ? accent : "#3b5275" }}
                                  >
                                    {formatRank(rank)}
                                  </span>
                                  {item?.isCurrentUser && (
                                    <span className="text-[10px] px-1 py-0.2 border border-lumen-pink text-lumen-pink">
                                      {messages.common.you}
                                    </span>
                                  )}
                                </div>
                                {item ? (
                                  <>
                                    <div className="my-1 flex flex-col items-center min-w-0">
                                      {item.activeCallsign && (
                                        <div className="flex items-center justify-center gap-1 mb-0.5">
                                          <BuddyAvatar callsignKey={item.activeCallsign} size="sm" />
                                          <span className="text-[10px] text-lumen-cyan tracking-wider uppercase truncate">
                                            [{formatCallsignLabel(item.activeCallsign)}]
                                          </span>
                                        </div>
                                      )}
                                      <span className="text-lg sm:text-xl text-foam truncate max-w-full">
                                        {item.displayName}
                                      </span>
                                    </div>
                                    <div className="border-t border-line/70 pt-1.5">
                                      <div
                                        className="text-base sm:text-lg tracking-wider"
                                        style={{ color: accent }}
                                      >
                                        {item.primaryStat}
                                      </div>
                                      {item.secondaryStat && (
                                        <div className="text-xs text-drift truncate">
                                          {item.secondaryStat}
                                        </div>
                                      )}
                                    </div>
                                  </>
                                ) : (
                                  <div className="py-4 text-sm text-dusk tracking-widest">—</div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </section>
                  );
                })()}

                {/* Leaderboard Table */}
                <section className="bg-surface/92 border border-line p-4 sm:p-5 flex flex-col gap-2.5">
                  {loading ? (
                    <div className="py-14 text-center text-2xl text-drift animate-pulse">
                      {messages.leaderboards.loadingRankings}
                    </div>
                  ) : tab === "today" ? (
                    data?.today.length ? (
                      data.today.map((r) => {
                        const color = rankColor(r.rank);
                        return (
                          <div
                            key={`${r.rank}-${r.displayName}`}
                            className="flex items-center justify-between gap-3 px-4 py-2.5 border bg-abyss/90"
                            style={{
                              borderColor: r.isCurrentUser ? "#e8f1ff" : `${color}88`,
                            }}
                          >
                            <div className="flex items-center gap-4 min-w-0">
                              <span
                                className="w-10 text-xl shrink-0"
                                style={{ color }}
                              >
                                {formatRank(r.rank)}
                              </span>
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                {r.activeCallsign && (
                                  <>
                                    <BuddyAvatar callsignKey={r.activeCallsign} size="sm" />
                                    <span className="text-xs text-lumen-cyan tracking-wider uppercase shrink-0">
                                      [{formatCallsignLabel(r.activeCallsign)}]
                                    </span>
                                  </>
                                )}
                                <span className="text-xl text-foam truncate">
                                  {r.displayName}
                                </span>
                              </div>
                              {r.isCurrentUser && (
                                <span className="text-xs px-1.5 py-0.5 border border-lumen-pink text-lumen-pink">
                                  {messages.common.you}
                                </span>
                              )}
                            </div>
                            <div
                              className="text-xl shrink-0 tracking-wider"
                              style={{ color }}
                            >
                              {formatter.number(r.score)} {messages.leaderboards.ptsLabel} ({formatter.depth(r.depth, true)})
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="py-10 text-center text-lg text-drift">
                        {messages.leaderboards.emptyToday}
                      </p>
                    )
                  ) : tab === "average" ? (
                    data?.average.length ? (
                      data.average.map((r) => {
                        const color = rankColor(r.rank);
                        return (
                          <div
                            key={`${r.rank}-${r.displayName}`}
                            className="flex items-center justify-between gap-3 px-4 py-2.5 border bg-abyss/90"
                            style={{
                              borderColor: r.isCurrentUser ? "#e8f1ff" : `${color}88`,
                            }}
                          >
                            <div className="flex items-center gap-4 min-w-0">
                              <span
                                className="w-10 text-xl shrink-0"
                                style={{ color }}
                              >
                                {formatRank(r.rank)}
                              </span>
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                {r.activeCallsign && (
                                  <>
                                    <BuddyAvatar callsignKey={r.activeCallsign} size="sm" />
                                    <span className="text-xs text-lumen-cyan tracking-wider uppercase shrink-0">
                                      [{formatCallsignLabel(r.activeCallsign)}]
                                    </span>
                                  </>
                                )}
                                <span className="text-xl text-foam truncate">
                                  {r.displayName}
                                </span>
                              </div>
                              {r.isCurrentUser && (
                                <span className="text-xs px-1.5 py-0.5 border border-lumen-pink text-lumen-pink">
                                  {messages.common.you}
                                </span>
                              )}
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-xl" style={{ color }}>
                                {formatter.number(r.avgScore)} {messages.leaderboards.avgLabel} ({formatter.depth(r.avgDepth, true)})
                              </div>
                              <div className="text-xs text-drift">
                                {t(
                                  r.played === 1
                                    ? "leaderboards.diveSingleCount"
                                    : "leaderboards.divesCount",
                                  {
                                    count: formatter.number(r.played),
                                    best: formatter.number(r.bestScore),
                                  }
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="py-10 text-center text-lg text-drift">
                        {messages.leaderboards.emptyAverage}
                      </p>
                    )
                  ) : tab === "duels" ? (
                    data?.duels.length ? (
                      data.duels.map((r) => {
                        const color = rankColor(r.rank);
                        return (
                          <div
                            key={r.userId}
                            className="flex items-center justify-between gap-3 px-4 py-2.5 border bg-abyss/90"
                            style={{
                              borderColor: r.isCurrentUser ? "#e8f1ff" : `${color}88`,
                            }}
                          >
                            <div className="flex items-center gap-4 min-w-0">
                              <span
                                className="w-10 text-xl shrink-0"
                                style={{ color }}
                              >
                                {formatRank(r.rank)}
                              </span>
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                {r.activeCallsign && (
                                  <>
                                    <BuddyAvatar callsignKey={r.activeCallsign} size="sm" />
                                    <span className="text-xs text-lumen-cyan tracking-wider uppercase shrink-0">
                                      [{formatCallsignLabel(r.activeCallsign)}]
                                    </span>
                                  </>
                                )}
                                <span className="text-xl text-foam truncate">
                                  {r.displayName}
                                </span>
                              </div>
                              {r.isCurrentUser && (
                                <span className="text-xs px-1.5 py-0.5 border border-lumen-pink text-lumen-pink">
                                  {messages.common.you}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-4 text-right shrink-0">
                              <span className="text-sm text-drift">
                                {formatter.number(r.wins)}{messages.leaderboards.winsShort} – {formatter.number(r.losses)}{messages.leaderboards.lossesShort}{" "}
                                {r.ties > 0 && `(${formatter.number(r.ties)}${messages.leaderboards.tiesShort})`}
                              </span>
                              <span className="text-lg text-gold font-bold w-14">
                                {formatter.percent(r.winRate, false)}
                              </span>
                              <span className="text-lg text-lumen-cyan font-bold w-24">
                                {formatter.depth(r.totalDepth, true)}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="py-10 text-center text-lg text-drift">
                        {messages.leaderboards.emptyDuels}
                      </p>
                    )
                  ) : (
                    (() => {
                      const rows =
                        tab === "streak" ? data?.streak : data?.perfectStreak;
                      if (!rows || rows.length === 0) {
                        return (
                          <p className="py-10 text-center text-lg text-drift">
                            {tab === "perfectStreak"
                              ? messages.leaderboards.emptyPerfect
                              : messages.leaderboards.emptyStreak}
                          </p>
                        );
                      }
                      return rows.map((r) => {
                        const color = rankColor(r.rank);
                        return (
                          <div
                            key={`${r.rank}-${r.displayName}`}
                            className="flex items-center justify-between gap-3 px-4 py-2.5 border bg-abyss/90"
                            style={{
                              borderColor: r.isCurrentUser ? "#e8f1ff" : `${color}88`,
                            }}
                          >
                            <div className="flex items-center gap-4 min-w-0">
                              <span
                                className="w-10 text-xl shrink-0"
                                style={{ color }}
                              >
                                {formatRank(r.rank)}
                              </span>
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                {r.activeCallsign && (
                                  <>
                                    <BuddyAvatar callsignKey={r.activeCallsign} size="sm" />
                                    <span className="text-xs text-lumen-cyan tracking-wider uppercase shrink-0">
                                      [{formatCallsignLabel(r.activeCallsign)}]
                                    </span>
                                  </>
                                )}
                                <span className="text-xl text-foam truncate">
                                  {r.displayName}
                                </span>
                              </div>
                              {r.isCurrentUser && (
                                <span className="text-xs px-1.5 py-0.5 border border-lumen-pink text-lumen-pink">
                                  {messages.common.you}
                                </span>
                              )}
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-xl" style={{ color }}>
                                {t(
                                  r.longestStreak === 1
                                    ? "leaderboards.daySingleCount"
                                    : "leaderboards.daysCount",
                                  { count: formatter.number(r.longestStreak) }
                                )}
                              </div>
                              <div className="text-xs text-drift">
                                {t("leaderboards.currentStreakLabel", {
                                  count: t(
                                    r.currentStreak === 1
                                      ? "leaderboards.daySingleCount"
                                      : "leaderboards.daysCount",
                                    { count: formatter.number(r.currentStreak) }
                                  ),
                                })}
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
