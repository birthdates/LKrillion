"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/I18nProvider";
import PixelGoogleIcon from "./PixelGoogleIcon";
import {
  ASSETS,
  GAME_CONFIG,
  SCORE_BANDS,
  TIERS,
  TierId,
  bandFor,
} from "@/lib/game/constants";
import { encodeResultToken, PackedResultPayload } from "@/lib/game/result-codec";

export interface ResultLogItem {
  roundIndex: number;
  promptId: string;
  promptText?: string;
  submittedAnswer: string;
  matchedCanonical: string | null;
  tier: TierId;
  score: number;
}

export interface RevealAnswerEntry {
  canonical: string;
  score: number;
}

export interface RevealLogItem {
  id: string;
  roundIndex?: number;
  text?: string;
  krillionGems: RevealAnswerEntry[];
  deepCuts?: RevealAnswerEntry[];
  rare?: RevealAnswerEntry[];
  schooler?: RevealAnswerEntry[];
  plankton?: RevealAnswerEntry[];
}

interface ResultsLogProps {
  mode?: "daily" | "unlimited";
  titleLabel: string; // e.g. "DIVE #128" or "UNLIMITED ∞"
  displayName?: string | null;
  activeCallsign?: string | null;
  diveDate?: string | null;
  resetsAt?: string | null;
  totalScore: number;
  results: ResultLogItem[];
  prompts?: { id: string; roundIndex: number; text: string }[];
  revealed: RevealLogItem[] | null;
  shareLink?: boolean;
  onPlayAgain?: () => void;
  playAgainLabel?: string;
  isSharedView?: boolean;
  onDailyReset?: () => void;
  isLoggedIn?: boolean;
  isOwnGame?: boolean;
  hasPlayedToday?: boolean;
  playerId?: string | null;
}

function tierIconSrc(tier: TierId): string | null {
  switch (tier) {
    case "krillion":
      return ASSETS.tiers.krillionGold;
    case "deepcut":
      return ASSETS.tiers.deepcut;
    case "rare":
      return ASSETS.tiers.rare;
    case "schooler":
      return ASSETS.tiers.schooler;
    case "tooclever":
      return ASSETS.tiers.tooclever;
    case "plankton":
      return ASSETS.tiers.plankton;
    default:
      return null;
  }
}

function bandIconSrc(tier: Exclude<TierId, "miss" | "tooclever">): string {
  switch (tier) {
    case "krillion":
      return ASSETS.tiers.krillionGold;
    case "deepcut":
      return ASSETS.tiers.deepcut;
    case "rare":
      return ASSETS.tiers.rare;
    case "schooler":
      return ASSETS.tiers.schooler;
    case "plankton":
      return ASSETS.tiers.plankton;
  }
}

function estimateOtherPlayers(tier: TierId, answer: string): number {
  if (tier === "miss") return 0;
  let hash = 2166136261;
  for (let i = 0; i < answer.length; i++) {
    hash ^= answer.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const u = (hash >>> 0) / 0xffffffff;
  switch (tier) {
    case "plankton":
      return Math.round(220_000 + u * 240_000);
    case "tooclever":
      return Math.round(110_000 + u * 90_000);
    case "schooler":
      return Math.round(45_000 + u * 185_000);
    case "rare":
      return Math.round(5_500 + u * 58_000);
    case "deepcut":
      return Math.round(650 + u * 7_500);
    case "krillion":
      return Math.round(12 + u * 380);
  }
}

/**
 * Standard normal CDF approximation for smooth percentile calculation
 * (mean = 295, std = 95 across 0..700 max daily score).
 */
function computePercentile(score: number): number {
  const z = (score - 265) / 88;
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  const cdf = z > 0 ? 1 - p : p;
  return Math.max(1, Math.min(99, Math.round(cdf * 100)));
}

export default function ResultsLog({
  mode = "daily",
  titleLabel,
  displayName = null,
  activeCallsign = null,
  diveDate = null,
  resetsAt = null,
  totalScore,
  results,
  prompts,
  revealed,
  onPlayAgain,
  playAgainLabel = "KEEP DIVING ∞",
  isSharedView = false,
  onDailyReset,
  isLoggedIn,
  isOwnGame,
  hasPlayedToday = false,
  playerId = null,
}: ResultsLogProps) {
  const { t, messages, formatter } = useI18n();
  const isOwn = isOwnGame ?? !isSharedView;
  const canArchiveAndRank = isOwn && Boolean(isLoggedIn);
  const showPlayTodaysDive = isSharedView && !hasPlayedToday;
  const [copied, setCopied] = useState(false);
  const [archiveStatus, setArchiveStatus] = useState<
    "idle" | "saving" | "saved" | "auth" | "error"
  >("idle");
  const [expandedRound, setExpandedRound] = useState<number | null>(null);
  const [catchTab, setCatchTab] = useState<"today" | "yesterday">("today");
  const [yesterdayData, setYesterdayData] = useState<{
    hasYesterday: boolean;
    hasPlayedYesterday: boolean;
    date: string | null;
    dayNumber: number | null;
    prompts?: { id: string; roundIndex: number; text: string }[];
    results: ResultLogItem[];
    revealed: RevealLogItem[];
  } | null>(null);
  const [loadingYesterday, setLoadingYesterday] = useState(false);

  // Eagerly prefetch yesterday's dive status on mount for daily mode so the tab state is known immediately
  useEffect(() => {
    if (mode === "daily" && !isSharedView && !yesterdayData && !loadingYesterday) {
      setLoadingYesterday(true);
      fetch("/api/dive/yesterday")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) setYesterdayData(data);
        })
        .catch(() => {})
        .finally(() => setLoadingYesterday(false));
    }
  }, [mode, isSharedView, yesterdayData, loadingYesterday]);
  const [countdown, setCountdown] = useState<string>("");
  const [distribution, setDistribution] = useState<{
    percentile: number;
    densities: number[];
    totalPlayers: number;
  } | null>(null);

  const [duelModalOpen, setDuelModalOpen] = useState(false);
  const [duelLink, setDuelLink] = useState<string | null>(null);
  const [isCreatingDuel, setIsCreatingDuel] = useState(false);
  const [duelError, setDuelError] = useState<string | null>(null);
  const [duelCopied, setDuelCopied] = useState(false);

  const handleCreateDuel = async () => {
    if (!isLoggedIn) {
      window.location.href = `/api/auth/google?returnTo=${encodeURIComponent(typeof window !== "undefined" ? window.location.pathname : "/")}`;
      return;
    }
    if (duelLink) {
      setDuelModalOpen(true);
      return;
    }

    setIsCreatingDuel(true);
    setDuelError(null);
    try {
      const res = await fetch("/api/duel/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: diveDate }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDuelError(data.error || "Failed to create duel challenge");
        return;
      }
      setDuelLink(data.shareUrl);
      setDuelModalOpen(true);
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(data.shareUrl);
        setDuelCopied(true);
        setTimeout(() => setDuelCopied(false), 2500);
      }
    } catch {
      setDuelError("Connection error creating duel challenge");
    } finally {
      setIsCreatingDuel(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    async function fetchDistribution() {
      try {
        const query = new URLSearchParams({
          date: diveDate ?? "",
          mode,
          score: String(totalScore),
        });
        const res = await fetch(`/api/dive/distribution?${query.toString()}`);
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data && Array.isArray(data.densities)) {
            setDistribution(data);
          }
        }
      } catch {
        // Fallback to local smooth calculation
      }
    }
    void fetchDistribution();
    return () => {
      cancelled = true;
    };
  }, [diveDate, mode, totalScore]);

  useEffect(() => {
    if (mode !== "daily" || !resetsAt) return;
    const targetMs = new Date(resetsAt).getTime();
    let triggered = false;

    const update = () => {
      const remainingMs = targetMs - Date.now();
      if (remainingMs <= 0) {
        setCountdown("00:00:00");
        if (!triggered) {
          triggered = true;
          onDailyReset?.();
        }
        return;
      }
      const totalSec = Math.floor(remainingMs / 1000);
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      setCountdown(
        `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      );
    };

    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [mode, resetsAt, onDailyReset]);

  const totalDepth = totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
  const band = bandFor(totalScore);
  const percentile = distribution?.percentile ?? computePercentile(totalScore);
  const hasOneInAKrillion = Boolean(
    results?.some((r) => r.tier?.toLowerCase() === "krillion")
  );

  // Build bell curve SVG path across 0..700
  const svgW = 520;
  const svgH = 120;
  const padX = 24;
  const baseY = 96;
  const plotW = svgW - padX * 2;
  const maxScore = 700;

  const scoreToX = (s: number) =>
    padX + (Math.max(0, Math.min(maxScore, s)) / maxScore) * plotW;

  const getY = (s: number) => {
    if (distribution?.densities && distribution.densities.length === 71) {
      const clamped = Math.max(0, Math.min(maxScore, s));
      const idx = clamped / 10;
      const low = Math.floor(idx);
      const high = Math.min(70, Math.ceil(idx));
      const frac = idx - low;
      const d0 = distribution.densities[low] ?? 0.05;
      const d1 = distribution.densities[high] ?? 0.05;
      const density = d0 + frac * (d1 - d0);
      return baseY - density * 74;
    }
    const z = (s - 265) / 88;
    const density = Math.exp(-0.5 * z * z);
    return baseY - density * 74;
  };

  const curvePoints: string[] = [];
  for (let s = 0; s <= maxScore; s += 10) {
    curvePoints.push(`${scoreToX(s).toFixed(1)},${getY(s).toFixed(1)}`);
  }
  const linePath = `M ${curvePoints.join(" L ")}`;

  // Area path: ONLY colored in from x=0 up to the player's score (Image 1 style)
  const clampedScore = Math.max(0, Math.min(maxScore, totalScore));
  const youX = scoreToX(clampedScore);
  const youY = getY(clampedScore);

  let areaPath = "";
  if (clampedScore > 0) {
    const areaPoints: string[] = [];
    areaPoints.push(`M ${scoreToX(0).toFixed(1)},${baseY}`);
    areaPoints.push(`L ${scoreToX(0).toFixed(1)},${getY(0).toFixed(1)}`);
    for (let s = 10; s <= clampedScore; s += 10) {
      areaPoints.push(`${scoreToX(s).toFixed(1)},${getY(s).toFixed(1)}`);
    }
    if (clampedScore % 10 !== 0) {
      areaPoints.push(`${youX.toFixed(1)},${youY.toFixed(1)}`);
    }
    areaPoints.push(`L ${youX.toFixed(1)},${baseY}`);
    areaPoints.push("Z");
    areaPath = areaPoints.join(" ");
  }

  const buildPayload = (): PackedResultPayload => ({
    v: 1,
    mode,
    titleLabel,
    displayName: displayName ?? null,
    diveDate,
    totalScore,
    playerId: playerId ?? null,
    rounds: results.map((r, idx) => ({
      i: r.roundIndex ?? idx,
      p:
        r.promptText ??
        prompts?.[idx]?.text ??
        revealed?.[idx]?.text ??
        `Round ${idx + 1}`,
      a: r.submittedAnswer,
      m: r.matchedCanonical,
      t: r.tier,
      s: r.score,
    })),
  });

  const buildShareUrl = (): string => {
    const token = encodeResultToken(buildPayload());
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/result?r=${encodeURIComponent(token)}`;
  };

  const handleCopyResult = async () => {
    const url = buildShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  const handleShare = async () => {
    const url = buildShareUrl();
    const depthText = formatter.depth(totalDepth, true);
    const namePrefix = activeCallsign ? `[${activeCallsign}] ` : "";
    const headline = displayName
      ? t("results.shareHeadlineNamed", {
          name: `${namePrefix}${displayName}`,
          score: totalScore,
          depth: depthText,
          title: titleLabel,
        })
      : t("results.shareHeadlineAnon", {
          score: totalScore,
          depth: depthText,
          title: titleLabel,
        });
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `LKrillion ${titleLabel}`,
          text: headline,
          url,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await handleCopyResult();
  };

  const handleArchiveSave = async () => {
    if (archiveStatus === "saving" || archiveStatus === "saved") return;
    setArchiveStatus("saving");
    try {
      const res = await fetch("/api/account/archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: buildPayload() }),
      });
      if (res.status === 401) {
        setArchiveStatus("auth");
        return;
      }
      if (!res.ok) {
        setArchiveStatus("error");
        return;
      }
      setArchiveStatus("saved");
    } catch {
      setArchiveStatus("error");
    }
  };

  const currentDive: number = parseInt(titleLabel.split("#")[1])

  return (
    <div className="bg-[#091222]/75 border border-line-light shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-md p-5 sm:p-6 flex flex-col gap-6 select-none">
      {/* Next Dive Countdown (Image 1) */}
      {mode === "daily" && countdown && (
        <div className="w-full text-center py-2 px-3 bg-[#060d1b] border border-line-light text-sm tracking-[0.24em] text-drift">
          {t("results.nextDiveIn")} <span className="text-lumen-cyan font-bold">{countdown} #{currentDive + 1}</span>
        </div>
      )}

      {/* Top Header: LKRILLION + DAILY DIVE #X COMPLETED */}
      <div className="flex items-center justify-between gap-2 border-b border-line-light/70 pb-3">
        <div className="flex items-center gap-2.5">
          <span
            className="text-2xl tracking-[0.18em] text-foam"
            style={{ textShadow: "-2px 2px 0 #ff4d7d, 2px -2px 0 #4de3ff" }}
          >
            {t("common.appName")}
          </span>
          {mode === "unlimited" && (
            <span className="text-xs px-2 py-0.5 border border-lumen-cyan/60 text-lumen-cyan tracking-[0.16em]">
              {t("results.unlimitedUnranked")}
            </span>
          )}
        </div>
        <span className="text-sm tracking-[0.22em] text-drift-light text-right">
          {activeCallsign ? (
            <span className="font-mono text-xs text-lumen-cyan tracking-wider mr-1">
              [{activeCallsign}]
            </span>
          ) : null}
          {displayName ? `${displayName} · ` : ""}
          <span className="text-lumen-cyan">
            {mode === "daily"
              ? titleLabel.startsWith("DAILY")
                ? titleLabel
                : `DAILY ${titleLabel}`
              : titleLabel}
          </span>{" "}
          {t("common.completed")}
        </span>
      </div>

      {/* SECTION 1 (Image 2): Score, Bell Curve & Dive Log */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-baseline gap-3">
            <span className="text-5xl text-foam leading-none">
              {totalScore}
            </span>
            <span className="text-lg text-lumen-cyan">
              {formatter.depth(totalDepth)}
            </span>
          </div>

          {/* Krill with subtle glow: gold if they scored a One in a Krillion, else red */}
          <div className="flex items-center justify-center select-none">
            {hasOneInAKrillion ? (
              <img
                src={ASSETS.tiers.krillionGold}
                alt="One in a Krillion"
                title="One in a LKrillion"
                className="w-10 h-10 sm:w-11 sm:h-11 object-contain pixelated pointer-events-none"
                style={{
                  filter:
                    "drop-shadow(0 0 4px rgba(255, 215, 0, 0.85)) drop-shadow(0 0 10px rgba(255, 190, 0, 0.45))",
                }}
              />
            ) : (
              <img
                src={ASSETS.tiers.krillion}
                alt="Krillion"
                title="Krillion"
                className="w-10 h-10 sm:w-11 sm:h-11 object-contain pixelated pointer-events-none"
                style={{
                  filter:
                    "drop-shadow(0 0 4px rgba(255, 60, 90, 0.85)) drop-shadow(0 0 10px rgba(255, 40, 70, 0.45))",
                }}
              />
            )}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto overflow-visible"
        >
          <defs>
            <linearGradient id="bellFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4de3ff" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#4de3ff" stopOpacity="0.04" />
            </linearGradient>
          </defs>

          {/* Shaded area: only colored in up to player's spot */}
          {areaPath && <path d={areaPath} fill="url(#bellFill)" />}
          <path d={linePath} fill="none" stroke="#4de3ff" strokeWidth="2" />

          <line
            x1={padX}
            y1={baseY}
            x2={svgW - padX}
            y2={baseY}
            stroke="#2a3c5a"
            strokeWidth="1"
          />
          {[0, 100, 200, 300, 400, 500, 600, 700].map((tick) => {
            const x = scoreToX(tick);
            const isNearYou = Math.abs(x - youX) < 18;
            return (
              <g key={tick}>
                <line
                  x1={x}
                  y1={baseY - 4}
                  x2={x}
                  y2={baseY}
                  stroke="#2a3c5a"
                  strokeWidth="1"
                />
                {!isNearYou && (
                  <text
                    x={x}
                    y={baseY + 14}
                    textAnchor="middle"
                    fill="#7d93b8"
                    fontSize="11"
                  >
                    {tick}
                  </text>
                )}
              </g>
            );
          })}

          {/* Player marker: vertical line from curve to baseline + dot + YOU */}
          <line
            x1={youX}
            y1={youY}
            x2={youX}
            y2={baseY + 3}
            stroke="#ff5d8f"
            strokeWidth="2"
          />
          <circle cx={youX} cy={youY} r="4" fill="#ff5d8f" />
          <text
            x={youX}
            y={baseY + 14}
            textAnchor="middle"
            fill="#ff5d8f"
            fontSize="12"
            fontWeight="bold"
          >
            {t("common.you")}
          </text>
        </svg>

        <p className="text-sm tracking-[0.2em] text-lumen-cyan mt-1">
          {t("results.betterThan", {
            pct: percentile,
            pool: mode === "daily" ? t("results.todaysPlayers") : t("results.allPlayers"),
          })}
        </p>
      </div>

      {/* 7-Round Visual Dive Log Plot */}
      <div className="pt-2">
        <div className="flex items-center gap-3 text-xs tracking-[0.22em] text-drift mb-2">
          <span className="text-foam">{t("results.diveLog")}</span>
          <span>{t("results.deeperRarer")}</span>
          <span className="flex-1 border-b border-dashed border-line-light" />
        </div>

        <svg viewBox="0 0 520 145" className="w-full h-auto">
          {[0, 25, 50, 75, 100].map((pt) => {
            const y = 16 + (pt / 100) * 102;
            return (
              <g key={pt}>
                <line
                  x1="36"
                  y1={y}
                  x2="500"
                  y2={y}
                  stroke="#2a3c5a"
                  strokeDasharray="3 4"
                  strokeWidth="1"
                />
                <text
                  x="28"
                  y={y + 3}
                  textAnchor="end"
                  fill="#7d93b8"
                  fontSize="11"
                >
                  {pt === 0 ? "0m" : `-${pt}`}
                </text>
              </g>
            );
          })}

          {results.map((r, idx) => {
            const x = 68 + idx * 66;
            const dropY = 16 + (r.score / 100) * 102;
            const color =
              r.tier === "miss" ? "#3d4f6e" : TIERS[r.tier].color;
            const icon = tierIconSrc(r.tier);

            return (
              <g key={r.promptId}>
                <line
                  x1={x}
                  y1={16}
                  x2={x}
                  y2={dropY}
                  stroke={color}
                  strokeOpacity="0.65"
                  strokeWidth="1.5"
                />
                {icon ? (
                  <image
                    href={icon}
                    x={x - 9}
                    y={dropY - 9}
                    width="18"
                    height="18"
                  />
                ) : (
                  <circle cx={x} cy={dropY} r="4" fill={color} />
                )}
                <text
                  x={x}
                  y={138}
                  textAnchor="middle"
                  fill="#7d93b8"
                  fontSize="12"
                >
                  {idx + 1}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* SECTION 2 (Image 3): THE BEARING & Action Buttons */}
      <div className="pt-1">
        <div className="flex items-center gap-3 text-xs tracking-[0.22em] text-drift mb-3">
          <span className="text-foam">{t("results.theBearing")}</span>
          <span className="flex-1 border-b border-dashed border-line-light" />
        </div>

        <div className="flex flex-col divide-y divide-line-light/60 text-sm">
          {SCORE_BANDS.map((b) => {
            const active = b.min === band.min;
            const tierColor = TIERS[b.tier].cssVar;
            return (
              <div
                key={b.min}
                className="flex items-center gap-4 py-2"
                style={{
                  color: active ? "#e8f1ff" : "rgba(125,147,184,0.58)",
                }}
              >
                <img
                  src={bandIconSrc(b.tier)}
                  alt={messages.tiers[b.tier].name}
                  className={`w-5 h-5 shrink-0 ${active ? "opacity-100" : "opacity-55"}`}
                />
                <span
                  className="w-20 shrink-0 tracking-wider"
                  style={{ color: tierColor, opacity: active ? 1 : 0.72 }}
                >
                  {b.range}
                </span>
                <span className="flex-1">{messages.tiers[b.tier].bandVerdict}</span>
              </div>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col gap-2.5 mt-5">
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={handleCopyResult}
              className="flex-1 py-3 bg-lumen-pink border-b-4 border-[#9e274f] text-abyss text-xl tracking-[0.22em] hover:opacity-95 cursor-pointer"
            >
              {copied ? t("common.copiedLink") : t("results.copyLink")}
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="px-5 py-3 bg-surface border border-line-light hover:border-lumen-cyan text-base tracking-[0.18em] text-foam cursor-pointer"
            >
              {t("results.shareButton")}
            </button>
          </div>

          {onPlayAgain ? (
            <button
              type="button"
              onClick={onPlayAgain}
              className="w-full py-3 bg-lumen-cyan border-b-4 border-[#1b7a91] hover:bg-lumen-pink hover:border-[#9e274f] text-abyss text-xl tracking-[0.22em] transition-colors cursor-pointer"
            >
              {playAgainLabel}
            </button>
          ) : (
            <Link
              href="/unlimited"
              className="w-full py-3 bg-lumen-cyan border-b-4 border-[#1b7a91] hover:bg-lumen-pink hover:border-[#9e274f] text-abyss text-xl tracking-[0.22em] transition-colors text-center block"
            >
              {t("results.keepDiving")}
            </Link>
          )}

          {/* Challenge a Friend Button (Daily Dives only) */}
          {mode !== "unlimited" && isOwn && (
            <div className="w-full flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={handleCreateDuel}
                disabled={isCreatingDuel || !isLoggedIn}
                title={
                  !isLoggedIn
                    ? t("results.mustLoginChallenge")
                    : t("results.challengeTooltip")
                }
                className={
                  !isLoggedIn
                    ? "w-full py-3 bg-[#060c16]/80 border-2 border-line text-[#4d5f7a] text-lg tracking-[0.22em] flex items-center justify-center gap-2 cursor-not-allowed opacity-60"
                    : "w-full py-3 bg-[#0c182c] border-2 border-lumen-cyan hover:border-lumen-pink text-lumen-cyan hover:text-lumen-pink text-lg tracking-[0.22em] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_16px_rgba(77,227,255,0.18)] hover:shadow-[0_0_20px_rgba(255,93,143,0.35)] disabled:opacity-50 active:scale-[0.99]"
                }
              >
                <span>⚔</span>
                <span>
                  {isCreatingDuel
                    ? t("results.generatingChallenge")
                    : duelLink
                    ? t("results.challengeLinkActive")
                    : t("results.challengeFriend")}
                </span>
              </button>
              {!isLoggedIn && (
                <span className="text-xs tracking-[0.16em] text-drift">
                  {t("results.loginInSettings")}
                </span>
              )}
            </div>
          )}

          {/* Bottom Action Row: Archive & Leaderboards (ONLY if isOwnGame && isLoggedIn) + Play Today's Dive (if !hasPlayedToday) */}
          {(canArchiveAndRank || showPlayTodaysDive) && (
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              {canArchiveAndRank && (
                <div className="flex flex-wrap items-start gap-4">
                  <div className="flex flex-col items-start gap-1">
                    <button
                      type="button"
                      onClick={handleArchiveSave}
                      title={t("results.saveToHistory")}
                      disabled={archiveStatus === "saving" || archiveStatus === "saved"}
                      className="px-5 py-2.5 bg-surface border border-line-light hover:border-lumen-cyan text-base tracking-[0.2em] text-foam cursor-pointer disabled:opacity-70 transition-colors"
                    >
                      {archiveStatus === "saving"
                        ? t("results.saving")
                        : archiveStatus === "saved"
                          ? t("results.archived")
                          : t("results.archiveButton")}
                    </button>
                    {archiveStatus === "auth" ? (
                      <Link
                        href="/account"
                        className="text-xs text-[#ff9f43] underline tracking-wide inline-flex items-center gap-1 hover:text-[#ffb775]"
                      >
                        <PixelGoogleIcon size={12} />
                        <span>{t("results.loginToArchive")}</span>
                      </Link>
                    ) : archiveStatus === "error" ? (
                      <p className="text-xs text-lumen-pink tracking-wide">
                        {t("results.couldNotSave")}
                      </p>
                    ) : archiveStatus === "saved" ? (
                      <p className="text-xs text-lumen-cyan tracking-wide">
                        {t("results.savedToArchive")}
                      </p>
                    ) : (
                      <p className="text-xs text-drift tracking-wide">
                        {t("results.saveToHistory")}
                      </p>
                    )}
                  </div>

                  {mode === "daily" && (
                    <div className="flex flex-col items-start gap-1">
                      <Link
                        href="/leaderboards"
                        title={t("results.viewRankings")}
                        className="px-5 py-2.5 bg-surface border border-line-light hover:border-lumen-cyan text-base tracking-[0.2em] text-lumen-cyan transition-colors"
                      >
                        {t("nav.leaderboards")}
                      </Link>
                      <p className="text-xs text-drift tracking-wide">
                        {t("results.viewRankings")}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {showPlayTodaysDive && (
                <Link
                  href="/"
                  className={
                    canArchiveAndRank
                      ? "ml-auto text-sm text-lumen-cyan hover:underline tracking-widest self-center"
                      : "w-full py-3 bg-lumen-cyan border-b-4 border-[#1b7a91] hover:bg-lumen-pink hover:border-[#9e274f] text-abyss text-xl tracking-[0.22em] transition-colors text-center block"
                  }
                >
                  {t("results.playTodaysDive")}
                </Link>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SECTION 3 (Image 1 & Image 4): THE CATCH */}
      <div className="pt-2">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <div className="flex items-center gap-3 text-xs tracking-[0.22em] text-drift">
            <span className="text-foam">{t("results.theCatch")}</span>
            <span>{t("results.tapRound")}</span>
          </div>

          {/* Daily Dive Only: TODAY & YESTERDAY Tabs */}
          {mode === "daily" && !isSharedView && (
            <div className="flex items-center bg-[#060d1b] border border-line-light p-0.5 text-xs tracking-widest font-mono">
              <button
                type="button"
                onClick={() => {
                  setCatchTab("today");
                  setExpandedRound(null);
                }}
                className={`px-3 py-1 cursor-pointer transition-colors ${
                  catchTab === "today"
                    ? "bg-lumen-cyan text-abyss font-bold"
                    : "text-drift hover:text-foam"
                }`}
              >
                {t("results.today")}
              </button>
              {(() => {
                const isPlayedYesterday = yesterdayData?.hasPlayedYesterday ?? false;
                const isYesterdayUnavailable = yesterdayData !== null && !isPlayedYesterday;

                return (
                  <button
                    type="button"
                    disabled={isYesterdayUnavailable}
                    title={
                      isYesterdayUnavailable
                        ? t("results.didNotParticipateYesterday")
                        : t("results.viewYesterdayTooltip")
                    }
                    onClick={() => {
                      if (isYesterdayUnavailable) return;
                      setCatchTab("yesterday");
                      setExpandedRound(null);
                    }}
                    className={`px-3 py-1 transition-colors ${
                      isYesterdayUnavailable
                        ? "text-[#3d4f6e] cursor-not-allowed opacity-50 bg-[#040810]"
                        : catchTab === "yesterday"
                          ? "bg-lumen-cyan text-abyss font-bold cursor-pointer"
                          : "text-drift hover:text-foam cursor-pointer"
                    }`}
                  >
                    {t("results.yesterday")}
                  </button>
                );
              })()}
            </div>
          )}
        </div>

        {catchTab === "yesterday" && loadingYesterday ? (
          <div className="py-8 text-center text-sm text-drift tracking-widest animate-pulse">
            {t("results.loadingYesterday")}
          </div>
        ) : catchTab === "yesterday" && yesterdayData && !yesterdayData.hasYesterday ? (
          <div className="py-8 text-center text-sm text-drift tracking-widest">
            {t("results.noPriorDive")}
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-line-light/60">
            {(() => {
              const activeResults: ResultLogItem[] =
                catchTab === "yesterday" && yesterdayData
                  ? yesterdayData.results.length > 0
                    ? yesterdayData.results
                    : (yesterdayData.prompts ?? []).map((p, i) => ({
                        promptId: p.id,
                        roundIndex: i,
                        submittedAnswer: "—",
                        matchedCanonical: null,
                        tier: "miss" as TierId,
                        score: 0,
                        promptText: p.text,
                      }))
                  : results;

              const activeRevealed =
                catchTab === "yesterday" && yesterdayData
                  ? yesterdayData.revealed
                  : revealed;

              const activePrompts =
                catchTab === "yesterday" && yesterdayData
                  ? yesterdayData.prompts
                  : prompts;

              return activeResults.map((r, idx) => {
                const isExpanded = expandedRound === idx;
                const tierInfo = r.tier === "miss" ? null : TIERS[r.tier];
                const tierColor = tierInfo ? tierInfo.cssVar : "#7d93b8";
                const icon = tierIconSrc(r.tier);
                const promptLabel =
                  r.promptText ??
                  activePrompts?.[idx]?.text ??
                  activeRevealed?.[idx]?.text ??
                  `Round ${idx + 1}`;
                const displayAnswer =
                  r.matchedCanonical ?? (r.submittedAnswer || "—");
                const rev = activeRevealed?.[idx];
                const othersCount = estimateOtherPlayers(r.tier, displayAnswer);

                const tierBuckets: {
                  key: string;
                  label: string;
                  icon: string;
                  color: string;
                  items: RevealAnswerEntry[];
                }[] = rev
                  ? [
                      {
                        key: "krillion",
                        label: "ONE IN A LKRILLION",
                        icon: ASSETS.tiers.krillionGold,
                        color: TIERS.krillion.cssVar,
                        items: (rev.krillionGems ?? []).slice(0, 1),
                      },
                      {
                        key: "deepcut",
                        label: "DEEP CUT",
                        icon: ASSETS.tiers.deepcut,
                        color: TIERS.deepcut.cssVar,
                        items: (rev.deepCuts ?? []).slice(0, 5),
                      },
                      {
                        key: "rare",
                        label: "RARE",
                        icon: ASSETS.tiers.rare,
                        color: TIERS.rare.cssVar,
                        items: (rev.rare ?? []).slice(0, 5),
                      },
                      {
                        key: "schooler",
                        label: "SCHOOLER",
                        icon: ASSETS.tiers.schooler,
                        color: TIERS.schooler.cssVar,
                        items: (rev.schooler ?? []).slice(0, 5),
                      },
                      {
                        key: "plankton",
                        label: "PLANKTON",
                        icon: ASSETS.tiers.fossil,
                        color: TIERS.plankton.cssVar,
                        items: (rev.plankton ?? []).slice(0, 5),
                      },
                    ]
                  : [];

                return (
                  <div key={r.promptId} className="flex flex-col">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedRound((prev) => (prev === idx ? null : idx))
                      }
                      className={`w-full text-left px-3 py-3 flex items-center gap-3 transition-colors cursor-pointer border ${
                        isExpanded
                          ? "border-lumen-cyan bg-drift/15"
                          : "border-transparent hover:bg-drift/15"
                      }`}
                    >
                      <span className="w-4 text-sm text-drift shrink-0">
                        {idx + 1}
                      </span>
                      {icon ? (
                        <img
                          src={icon}
                          alt={r.tier}
                          className="w-6 h-6 shrink-0"
                        />
                      ) : (
                        <span className="w-6 text-center text-sm shrink-0">⬛</span>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-xs tracking-[0.16em] text-drift uppercase truncate">
                          {promptLabel}
                        </div>
                        <div className="text-xl text-foam truncate">
                          {displayAnswer}
                        </div>
                        <div
                          className="text-xs tracking-wide"
                          style={{ color: tierColor }}
                        >
                          {r.tier === "miss" ? (
                            <span className="text-drift">
                              {catchTab === "yesterday" && r.submittedAnswer === "—"
                                ? t("results.unanswered")
                                : t("results.clockBeatYou")}
                            </span>
                          ) : (
                            <>
                              {formatter.number(othersCount)}{" "}
                              <span className="text-drift">
                                {t("results.otherPlayersChose")}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className="text-xl tracking-wider"
                          style={{ color: tierColor }}
                        >
                          {r.score}
                        </span>
                        <span className="text-lg text-drift">
                          {isExpanded ? "−" : "+"}
                        </span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="bg-[#060d1b]/95 border-x border-b border-line-light px-4 py-3 max-h-72 overflow-y-auto flex flex-col gap-2">
                        {tierBuckets.some((b) => b.items.length > 0) ? (
                          tierBuckets.map((bucket) =>
                            bucket.items.map((item) => (
                              <div
                                key={`${bucket.key}-${item.canonical}`}
                                className="flex items-center justify-between gap-3 py-1 border-b border-line-light/40 last:border-b-0"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <img
                                    src={bucket.icon}
                                    alt={bucket.label}
                                    className="w-4 h-4 shrink-0"
                                  />
                                  <span className="text-lg text-foam truncate">
                                    {item.canonical}
                                  </span>
                                </div>
                                <span
                                  className="text-base shrink-0 tracking-wider"
                                  style={{ color: bucket.color }}
                                >
                                  +{item.score}
                                </span>
                              </div>
                            ))
                          )
                        ) : (
                          <p className="text-sm text-drift">
                            {isSharedView
                              ? t("results.sharedOnlyOwn")
                              : mode === "daily" && catchTab === "today"
                                ? t("results.topAnswersUnlock")
                                : t("results.breakdownUnavailable")}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        )}
      </div>

      {/* Duel Challenge Popover Modal */}
      {duelModalOpen && (
        <div className="fixed inset-0 z-50 bg-abyss/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-surface border-2 border-lumen-cyan shadow-[0_0_32px_rgba(77,227,255,0.3)] p-6 font-mono text-left animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-line pb-3 mb-4">
              <div className="text-lumen-cyan text-lg font-bold tracking-widest flex items-center gap-2">
                <span>⚔</span>
                <span>{t("results.headToHeadDuel")}</span>
              </div>
              <button
                type="button"
                onClick={() => setDuelModalOpen(false)}
                className="text-drift hover:text-lumen-pink text-xl font-bold px-2 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-sm text-drift leading-relaxed mb-4">
              {t("results.duelDesc")}
            </p>

            {duelError && (
              <p className="text-xs text-lumen-pink mb-3">{duelError}</p>
            )}

            <div className="bg-abyss border border-line p-2.5 flex items-center justify-between gap-2 mb-3">
              <span className="text-xs text-lumen-cyan truncate font-sans">
                {duelLink}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (duelLink && navigator.clipboard) {
                    navigator.clipboard.writeText(duelLink);
                    setDuelCopied(true);
                    setTimeout(() => setDuelCopied(false), 2500);
                  }
                }}
                className="px-3 py-1.5 bg-lumen-cyan hover:bg-lumen-pink text-abyss text-xs font-bold tracking-wider shrink-0 transition-colors cursor-pointer"
              >
                {duelCopied ? t("common.copied") : t("common.copy")}
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] text-dusk pt-2 border-t border-line">
              <span>{t("results.duelExpires")}</span>
              <span>{t("results.independentStreakSafe")}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
