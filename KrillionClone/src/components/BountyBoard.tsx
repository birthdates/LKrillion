"use client";

import { useState } from "react";
import { UserBountyItem } from "@/lib/game/bounties";
import { useI18n } from "@/lib/i18n/I18nProvider";

interface BountyBoardProps {
  bounties: UserBountyItem[];
  hasRerolledToday: boolean;
  lifetimeBounties: number;
  isLoggedIn: boolean;
  onReroll?: (bountyIndex: number) => Promise<void>;
  loadingReroll?: number | null;
}

export default function BountyBoard({
  bounties,
  hasRerolledToday,
  lifetimeBounties,
  isLoggedIn,
  onReroll,
  loadingReroll,
}: BountyBoardProps) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);

  const completedCount = bounties.filter((b) => b.isCompleted).length;

  return (
    <div className="w-full max-w-xl bg-surface/95 border border-line-light p-4 text-left shadow-[0_0_30px_rgba(5,10,20,0.8)] backdrop-blur-md">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-line pb-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-lumen-cyan text-xl">🎯</span>
          <span className="text-lg tracking-[0.2em] text-foam">
            {t("bounty.title")}
          </span>
          <span className="text-xs px-2 py-0.5 bg-lumen-cyan/20 text-lumen-cyan border border-lumen-cyan/30 tracking-wider">
            {t("bounty.completedCount", { done: completedCount })}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs tracking-widest text-drift">
            {t("bounty.lifetime")} <strong className="text-krillion">{lifetimeBounties}</strong>
          </span>
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="text-xs px-2 py-0.5 border border-line-light text-drift hover:text-lumen-cyan hover:border-lumen-cyan transition-colors"
          >
            {collapsed ? t("bounty.expand") : t("bounty.collapse")}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="flex flex-col gap-2.5">
          {bounties.map((b) => {
            const isDone = b.isCompleted;
            const progressPct = Math.min(
              100,
              Math.round((b.currentValue / b.targetValue) * 100)
            );

            return (
              <div
                key={b.id}
                className={`p-3 border transition-colors ${
                  isDone
                    ? "bg-[#0b2133]/50 border-lumen-cyan/60"
                    : "bg-abyss border-line"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-drift font-mono">
                        [{b.bountyIndex + 1}]
                      </span>
                      <span
                        className={`text-base tracking-[0.16em] uppercase font-bold ${
                          isDone ? "text-lumen-cyan" : "text-foam"
                        }`}
                      >
                        {b.title}
                      </span>
                      {b.isRerolled && (
                        <span className="text-[10px] text-krillion tracking-wider uppercase border border-krillion/40 px-1 py-0.2">
                          {t("bounty.rerolled")}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-drift mt-0.5 leading-snug">
                      {b.description}
                    </p>
                  </div>

                  {/* Actions / Status */}
                  <div className="flex items-center gap-2 shrink-0">
                    {isDone ? (
                      <span className="text-xs font-bold px-2 py-1 bg-lumen-cyan/20 text-lumen-cyan border border-lumen-cyan">
                        {t("bounty.claimed")}
                      </span>
                    ) : (
                      <>
                        <span className="text-xs font-mono text-drift">
                          {b.currentValue}/{b.targetValue}
                        </span>
                        {isLoggedIn && !hasRerolledToday && onReroll && (
                          <button
                            type="button"
                            disabled={loadingReroll === b.bountyIndex}
                            onClick={() => onReroll(b.bountyIndex)}
                            className="text-[11px] px-2 py-1 bg-shallow border border-line-light hover:border-krillion hover:text-krillion text-drift transition-colors cursor-pointer disabled:opacity-40"
                            title={t("bounty.rerollTitle")}
                          >
                            {loadingReroll === b.bountyIndex ? "..." : t("bounty.reroll")}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                {!isDone && (
                  <div className="w-full h-1 bg-shallow mt-2 overflow-hidden">
                    <div
                      className="h-full bg-lumen-cyan transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}

          <div className="flex items-center justify-between text-[11px] text-drift/70 pt-1 tracking-wider">
            <span>{t("bounty.progressLive")}</span>
            <span>
              {hasRerolledToday
                ? t("bounty.dailyRerollUsed")
                : t("bounty.freeRerollAvailable")}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
