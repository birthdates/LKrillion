"use client";

import { useState } from "react";
import { UserBountyItem } from "@/lib/game/bounties";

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
  const [collapsed, setCollapsed] = useState(false);

  const completedCount = bounties.filter((b) => b.isCompleted).length;

  return (
    <div className="w-full max-w-xl bg-[#081120]/95 border border-[#2a3c5a] p-4 text-left shadow-[0_0_30px_rgba(5,10,20,0.8)] backdrop-blur-md">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#1b2c47] pb-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-[#4de3ff] text-xl">🎯</span>
          <span className="text-lg tracking-[0.2em] text-[#e8f1ff]">
            BOUNTY BOARD
          </span>
          <span className="text-xs px-2 py-0.5 bg-[#4de3ff]/20 text-[#4de3ff] border border-[#4de3ff]/30 tracking-wider">
            {completedCount}/3 COMPLETED
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs tracking-widest text-[#7d93b8]">
            LIFETIME: <strong className="text-[#ffd166]">{lifetimeBounties}</strong>
          </span>
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="text-xs px-2 py-0.5 border border-[#2a3c5a] text-[#7d93b8] hover:text-[#4de3ff] hover:border-[#4de3ff] transition-colors"
          >
            {collapsed ? "EXPAND ▼" : "COLLAPSE ▲"}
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
                    ? "bg-[#0b2133]/50 border-[#4de3ff]/60"
                    : "bg-[#050a14] border-[#1b2c47]"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#7d93b8] font-mono">
                        [{b.bountyIndex + 1}]
                      </span>
                      <span
                        className={`text-base tracking-[0.16em] uppercase font-bold ${
                          isDone ? "text-[#4de3ff]" : "text-[#e8f1ff]"
                        }`}
                      >
                        {b.title}
                      </span>
                      {b.isRerolled && (
                        <span className="text-[10px] text-[#ffd166] tracking-wider uppercase border border-[#ffd166]/40 px-1 py-0.2">
                          Rerolled
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-[#7d93b8] mt-0.5 leading-snug">
                      {b.description}
                    </p>
                  </div>

                  {/* Actions / Status */}
                  <div className="flex items-center gap-2 shrink-0">
                    {isDone ? (
                      <span className="text-xs font-bold px-2 py-1 bg-[#4de3ff]/20 text-[#4de3ff] border border-[#4de3ff]">
                        ✓ CLAIMED
                      </span>
                    ) : (
                      <>
                        <span className="text-xs font-mono text-[#7d93b8]">
                          {b.currentValue}/{b.targetValue}
                        </span>
                        {isLoggedIn && !hasRerolledToday && onReroll && (
                          <button
                            type="button"
                            disabled={loadingReroll === b.bountyIndex}
                            onClick={() => onReroll(b.bountyIndex)}
                            className="text-[11px] px-2 py-1 bg-[#101d33] border border-[#2a3c5a] hover:border-[#ffd166] hover:text-[#ffd166] text-[#7d93b8] transition-colors cursor-pointer disabled:opacity-40"
                            title="Reroll this contract for today (1 free per day)"
                          >
                            {loadingReroll === b.bountyIndex ? "..." : "REROLL ⟳"}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                {!isDone && (
                  <div className="w-full h-1 bg-[#101d33] mt-2 overflow-hidden">
                    <div
                      className="h-full bg-[#4de3ff] transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}

          <div className="flex items-center justify-between text-[11px] text-[#7d93b8]/70 pt-1 tracking-wider">
            <span>Progress updates live in Unlimited Dives</span>
            <span>
              {hasRerolledToday ? "Daily reroll used" : "1 free reroll available"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
