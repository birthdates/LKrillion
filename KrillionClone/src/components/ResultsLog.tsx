"use client";

import { useState } from "react";
import {
  ASSETS,
  GAME_CONFIG,
  SCORE_BANDS,
  TIERS,
  TierId,
  bandFor,
} from "@/lib/constants";

export interface ResultLogItem {
  roundIndex: number;
  promptId: string;
  submittedAnswer: string;
  matchedCanonical: string | null;
  tier: TierId;
  score: number;
}

export interface RevealLogItem {
  id: string;
  krillionGems: { canonical: string }[];
}

interface ResultsLogProps {
  titleLabel: string; // e.g. "DIVE #128" or "UNLIMITED ∞"
  totalScore: number;
  results: ResultLogItem[];
  revealed: RevealLogItem[] | null;
  shareLink: boolean;
  onPlayAgain?: () => void;
  playAgainLabel?: string;
}

/**
 * Standard normal CDF approximation for smooth percentile calculation
 * (mean = 295, std = 95 across 0..700 max daily score).
 */
function computePercentile(score: number): number {
  const z = (score - 295) / 95;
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
  titleLabel,
  totalScore,
  results,
  revealed,
  shareLink,
  onPlayAgain,
  playAgainLabel = "PLAY AGAIN ∞",
}: ResultsLogProps) {
  const [copied, setCopied] = useState(false);

  const totalDepth = totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
  const band = bandFor(totalScore);
  const percentile = computePercentile(totalScore);

  // Build bell curve SVG path across 0..700
  const svgW = 520;
  const svgH = 120;
  const padX = 24;
  const baseY = 96;
  const plotW = svgW - padX * 2;
  const mean = 295;
  const std = 95;

  const scoreToX = (s: number) =>
    padX + (Math.max(0, Math.min(700, s)) / 700) * plotW;

  const gaussianY = (s: number) => {
    const z = (s - mean) / std;
    const density = Math.exp(-0.5 * z * z);
    return baseY - density * 74;
  };

  const curvePoints: string[] = [];
  for (let s = 0; s <= 700; s += 10) {
    curvePoints.push(`${scoreToX(s).toFixed(1)},${gaussianY(s).toFixed(1)}`);
  }
  const linePath = `M ${curvePoints.join(" L ")}`;
  const areaPath = `${linePath} L ${scoreToX(700).toFixed(1)},${baseY} L ${scoreToX(0).toFixed(1)},${baseY} Z`;

  const youX = scoreToX(totalScore);
  const youY = gaussianY(totalScore);

  const handleCopy = async () => {
    const emojis = results
      .map((r) =>
        r.tier === "miss" ? GAME_CONFIG.MISS_EMOJI : TIERS[r.tier].emoji
      )
      .join(" ");
    const depthText =
      totalDepth > 0 ? `-${totalDepth.toLocaleString()}m` : "0m";
    const lines = [
      `LKrillion ${titleLabel} · ${totalScore}/700 (${depthText})`,
      emojis,
    ];
    if (shareLink && typeof window !== "undefined") {
      lines.push(window.location.origin);
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="bg-[#050a14]/92 border border-[#1b2c47] p-5 sm:p-6 flex flex-col gap-6">
      {/* Score & Bell Curve Percentile */}
      <div>
        <div className="flex items-baseline justify-between mb-2">
          <div className="flex items-baseline gap-3">
            <span className="text-5xl text-[#e8f1ff] leading-none">
              {totalScore}
            </span>
            <span className="text-lg text-[#7d93b8]">
              {totalDepth > 0 ? `-${totalDepth.toLocaleString()}m` : "0m"}
            </span>
          </div>
          <img
            src={ASSETS.tiers.krillion}
            alt="LKrillion"
            className="w-10 h-10"
          />
        </div>

        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto overflow-visible"
        >
          <defs>
            <linearGradient id="bellFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4de3ff" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#4de3ff" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          <path d={areaPath} fill="url(#bellFill)" />
          <path
            d={linePath}
            fill="none"
            stroke="#4de3ff"
            strokeWidth="2"
          />

          {/* Baseline + ticks */}
          <line
            x1={padX}
            y1={baseY}
            x2={svgW - padX}
            y2={baseY}
            stroke="#1b2c47"
            strokeWidth="1"
          />
          {[0, 100, 200, 300, 400, 500, 600, 700].map((tick) => (
            <text
              key={tick}
              x={scoreToX(tick)}
              y={baseY + 14}
              textAnchor="middle"
              fill="#7d93b8"
              fontSize="11"
            >
              {tick}
            </text>
          ))}

          {/* YOU marker */}
          <line
            x1={youX}
            y1={youY}
            x2={youX}
            y2={baseY}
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
          >
            YOU
          </text>
        </svg>

        <p className="text-sm tracking-[0.2em] text-[#4de3ff] mt-1">
          BETTER THAN {percentile}% OF PLAYERS
        </p>
      </div>

      {/* 7-Round Visual Dive Log Plot */}
      <div className="border-t border-[#7d93b838] pt-4">
        <div className="flex items-center justify-between text-xs tracking-[0.22em] text-[#7d93b8] mb-2">
          <span>DIVE LOG</span>
          <span>DEEPER = RARER</span>
        </div>

        <svg viewBox="0 0 520 135" className="w-full h-auto">
          {[0, 25, 50, 75, 100].map((pt) => {
            const y = 14 + (pt / 100) * 96;
            return (
              <g key={pt}>
                <line
                  x1="36"
                  y1={y}
                  x2="500"
                  y2={y}
                  stroke="#1b2c47"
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
            const dropY = 14 + (r.score / 100) * 96;
            const color =
              r.tier === "miss" ? "#3d4f6e" : TIERS[r.tier].color;

            return (
              <g key={r.promptId}>
                <line
                  x1={x}
                  y1={14}
                  x2={x}
                  y2={dropY}
                  stroke={color}
                  strokeOpacity="0.65"
                  strokeWidth="1.5"
                />
                <circle cx={x} cy={dropY} r="5" fill={color} />
                <text
                  x={x}
                  y={128}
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

        {/* Per-Round Answer Breakdown */}
        <div className="flex flex-col gap-2 mt-3">
          {results.map((r, idx) => {
            const rev = revealed?.[idx];
            const tierInfo = r.tier === "miss" ? null : TIERS[r.tier];
            return (
              <div
                key={r.promptId}
                className="border-b border-[#7d93b838] pb-1.5 flex flex-col gap-0.5"
              >
                <div className="flex items-center justify-between text-base">
                  <span className="text-[#e8f1ff]">
                    {idx + 1}.{" "}
                    {r.matchedCanonical ?? (r.submittedAnswer || "(timed out)")}
                  </span>
                  <span
                    style={{
                      color: tierInfo ? tierInfo.cssVar : "var(--tier-miss)",
                    }}
                  >
                    {tierInfo
                      ? `${tierInfo.emoji} ${tierInfo.name} (+${r.score})`
                      : "⬛ Miss (+0)"}
                  </span>
                </div>
                {rev && rev.krillionGems.length > 0 && (
                  <div className="text-xs text-[#ffd166]">
                    🌟 Krillion gem:{" "}
                    {rev.krillionGems.map((g) => g.canonical).join(", ")}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* The Bearing */}
      <div className="border-t border-[#7d93b838] pt-3">
        <p className="text-xs tracking-[0.22em] text-[#7d93b8] uppercase mb-2">
          THE BEARING
        </p>
        <div className="grid grid-cols-1 gap-1 text-sm">
          {SCORE_BANDS.map((b) => (
            <div
              key={b.min}
              className="flex justify-between gap-3"
              style={{
                color:
                  b.min === band.min ? "#e8f1ff" : "rgba(125,147,184,0.65)",
              }}
            >
              <span className="shrink-0">{b.range}</span>
              <span className="text-right">{b.verdict}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-col sm:flex-row gap-3 pt-1">
        <button
          type="button"
          onClick={handleCopy}
          className="flex-1 py-3 bg-[#101d33] border-2 border-[#4de3ff] text-xl tracking-[0.2em] text-[#e8f1ff] hover:bg-[#1b2c47] cursor-pointer"
        >
          {copied ? "Copied ✓" : "Copy result"}
        </button>
        {onPlayAgain && (
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex-1 py-3 bg-[#ff5d8f] text-[#050a14] text-xl tracking-[0.2em] hover:opacity-90 cursor-pointer"
          >
            {playAgainLabel}
          </button>
        )}
      </div>
    </div>
  );
}
