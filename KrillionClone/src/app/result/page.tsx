"use client";

import Link from "next/link";
import { Suspense, useMemo, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import OceanCanvas from "@/components/OceanCanvas";
import ResultsLog, { RevealLogItem } from "@/components/ResultsLog";
import { GAME_CONFIG } from "@/lib/game/constants";
import { decodeResultToken } from "@/lib/game/result-codec";

function ResultViewInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("r") ?? "";

  const [viewer, setViewer] = useState<{
    isLoggedIn: boolean;
    hasPlayedToday: boolean;
    playerId: string | null;
  }>({
    isLoggedIn: false,
    hasPlayedToday: false,
    playerId: null,
  });

  useEffect(() => {
    async function checkViewer() {
      try {
        const res = await fetch("/api/today", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          setViewer({
            isLoggedIn: Boolean(data.isLoggedIn),
            hasPlayedToday: data.session?.status === "completed",
            playerId: data.playerId ?? null,
          });
        }
      } catch {
        // ignore
      }
    }
    void checkViewer();
  }, []);

  const payload = useMemo(() => {
    if (!token) return null;
    return decodeResultToken(token);
  }, [token]);

  if (!payload) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center min-h-screen bg-[#050a14] px-4 text-center">
        <h1 className="text-3xl text-[#ff5d8f] tracking-[0.2em] mb-3">
          INVALID RESULT LINK
        </h1>
        <p className="text-lg text-[#7d93b8] mb-6">
          This packed dive link is incomplete or corrupted.
        </p>
        <Link
          href="/"
          className="px-6 py-3 bg-[#101d33] border-2 border-[#4de3ff] hover:border-[#ff5d8f] text-xl tracking-[0.2em] text-[#e8f1ff] hover:bg-[#1b2c47] transition-colors"
        >
          GO TO DAILY DIVE →
        </Link>
      </main>
    );
  }

  const totalDepth = payload.totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;

  const results = payload.rounds.map((r, idx) => ({
    roundIndex: r.i ?? idx,
    promptId: `shared-${idx}`,
    promptText: r.p,
    submittedAnswer: r.a,
    matchedCanonical: r.m,
    tier: r.t,
    score: r.s,
  }));

  const prompts = payload.rounds.map((r, idx) => ({
    id: `shared-${idx}`,
    roundIndex: r.i ?? idx,
    text: r.p,
  }));

  const revealed: RevealLogItem[] | null = payload.revealed
    ? payload.revealed.map((rev, idx) => ({
        id: `shared-${idx}`,
        roundIndex: rev.roundIndex ?? idx,
        text: payload.rounds[idx]?.p,
        krillionGems: rev.krillionGems ?? [],
        deepCuts: rev.deepCuts ?? [],
        rare: rev.rare ?? [],
        schooler: rev.schooler ?? [],
        plankton: rev.plankton ?? [],
      }))
    : null;

  const isOwnGame = Boolean(
    payload.playerId &&
    viewer.playerId &&
    payload.playerId === viewer.playerId
  );

  return (
    <main className="flex-1 flex flex-col items-center min-h-screen relative bg-[#050a14] px-4 py-6 overflow-hidden">
      <OceanCanvas
        targetDepth={totalDepth}
        isLanding={false}
        lowPower={false}
        isTypingStage={false}
        lowTimeUrgent={false}
        hasKrillion={Boolean(results?.some((r) => r.tier === "krillion"))}
        blurred={true}
      />
      <div className="crt-scanlines fixed inset-0 z-40" />

      <div className="fixed inset-0 z-20 flex flex-col items-center justify-start overflow-y-auto px-4 py-8 sm:py-12 bg-[#050a14]/55 backdrop-blur-md">
        <div className="w-full max-w-2xl my-auto">
          <ResultsLog
            mode={payload.mode}
            titleLabel={payload.titleLabel}
            displayName={payload.displayName}
            diveDate={payload.diveDate}
            totalScore={payload.totalScore}
            results={results}
            prompts={prompts}
            revealed={revealed}
            isSharedView={true}
            isOwnGame={isOwnGame}
            isLoggedIn={viewer.isLoggedIn}
            hasPlayedToday={viewer.hasPlayedToday}
            playerId={payload.playerId}
          />
          <footer className="text-center text-sm text-[#7d93b8]/70 tracking-widest mt-6">
            <Link href="/" className="hover:text-[#4de3ff] transition-colors">
              {viewer.hasPlayedToday
                ? "← RETURN TO TODAY'S DAILY DIVE"
                : "← PLAY TODAY'S DAILY DIVE"}
            </Link>
          </footer>
        </div>
      </div>
    </main>
  );
}

export default function ResultPage() {
  return (
    <Suspense
      fallback={
        <main className="flex-1 flex items-center justify-center min-h-screen bg-[#050a14] text-2xl text-[#7d93b8]">
          unpacking dive...
        </main>
      }
    >
      <ResultViewInner />
    </Suspense>
  );
}
