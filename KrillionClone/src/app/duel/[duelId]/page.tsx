"use client";

import React, { useState, useEffect, useRef, use } from "react";
import Link from "next/link";
import OceanCanvas, { DescendingAnswerVisual, GhostSubmarineVisual } from "@/components/OceanCanvas";
import { NotificationBell } from "@/components/NotificationBell";
import SettingsModal, { LKrillionSettings } from "@/components/SettingsModal";
import { TierId } from "@/lib/game/constants";
import { getDescentAudio, playSfx, playTierSfx } from "@/lib/media/sfx";

interface DuelData {
  id: string;
  date: string;
  dayNumber: number;
  status: "pending" | "active" | "completed" | "expired";
  isChallenger: boolean;
  isOpponent: boolean;
  challenger: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
    score: number;
    depth: number;
  };
  opponent: {
    id: string | null;
    displayName: string | null;
    avatarUrl: string | null;
    score: number | null;
    depth: number | null;
  } | null;
  winnerId: string | null;
  expiresAt: number;
  createdAt: number;
  prompts: {
    id: string;
    roundIndex: number;
    text: string;
    category?: string;
  }[];
  challengerSnapshots: {
    roundIndex: number;
    submittedAnswer: string;
    matchedCanonical: string | null;
    tier: TierId;
    score: number;
  }[];
  opponentSnapshots: {
    roundIndex: number;
    submittedAnswer: string;
    matchedCanonical: string | null;
    tier: TierId;
    score: number;
  }[];
}

interface RoundResult {
  roundIndex: number;
  submittedAnswer: string;
  matchedCanonical: string | null;
  tier: TierId;
  score: number;
}

const DEFAULT_SETTINGS: LKrillionSettings = {
  lowPower: false,
  colorblind: false,
  answerCorrections: true,
  clearRejected: false,
  shareLink: false,
  weatherSounds: true,
  ambientSounds: true,
  keyboardSounds: false,
};

function PixelGoogleIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="inline-block shrink-0"
    >
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
        fill="#EA4335"
      />
    </svg>
  );
}

export default function DuelGamePage({
  params,
}: {
  params: Promise<{ duelId: string }>;
}) {
  const { duelId } = use(params);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [duel, setDuel] = useState<DuelData | null>(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  // Gameplay state
  const [gameStarted, setGameStarted] = useState(false);
  const [currentRound, setCurrentRound] = useState(0);
  const [myScore, setMyScore] = useState(0);
  const [myDepth, setMyDepth] = useState(0);
  const [inputAnswer, setInputAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [roundResults, setRoundResults] = useState<RoundResult[]>([]);
  const [lastTier, setLastTier] = useState<TierId | null>(null);
  const [descendingAnswer, setDescendingAnswer] = useState<DescendingAnswerVisual | null>(null);

  // Visuals & Settings
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<LKrillionSettings>(DEFAULT_SETTINGS);
  const hasPlayedDuelResultSfxRef = useRef(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("lkrillion-settings");
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<LKrillionSettings>;
        const merged = { ...DEFAULT_SETTINGS, ...parsed };
        setSettings(merged);
        getDescentAudio().setWeatherSoundsEnabled(merged.weatherSounds);
        getDescentAudio().setAmbientSoundsEnabled(merged.ambientSounds);
        getDescentAudio().setKeyboardSoundsEnabled(merged.keyboardSounds);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleToggleSetting = (key: keyof LKrillionSettings) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (key === "weatherSounds") {
        getDescentAudio().setWeatherSoundsEnabled(next.weatherSounds);
      }
      if (key === "ambientSounds") {
        getDescentAudio().setAmbientSoundsEnabled(next.ambientSounds);
      }
      if (key === "keyboardSounds") {
        getDescentAudio().setKeyboardSoundsEnabled(next.keyboardSounds);
      }
      try {
        localStorage.setItem("lkrillion-settings", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (duel?.status === "completed" && !hasPlayedDuelResultSfxRef.current) {
      hasPlayedDuelResultSfxRef.current = true;
      const myId = duel.isChallenger ? duel.challenger.id : duel.opponent?.id;
      if (duel.winnerId === myId) {
        playSfx("duel_victory");
      } else if (!duel.winnerId) {
        playSfx("duel_tie");
      } else {
        playSfx("duel_defeat");
      }
    }
  }, [duel?.status, duel?.winnerId, duel?.isChallenger, duel?.challenger.id, duel?.opponent?.id]);

  // Fetch initial duel data
  const loadDuel = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/duel/${encodeURIComponent(duelId)}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Duel challenge not found");
        return;
      }
      setDuel(data.duel);
      setIsLoggedIn(Boolean(data.isLoggedIn));

      if (data.duel.status === "completed") {
        setMyScore(data.duel.opponent?.score ?? 0);
        setMyDepth(data.duel.opponent?.depth ?? 0);
        setRoundResults(data.duel.opponentSnapshots ?? []);
      }
    } catch {
      setError("Failed to load duel. Check network connection.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDuel();
  }, [duelId]);

  // Start Duel Action
  const handleStartDuel = async () => {
    if (!isLoggedIn) {
      window.location.href = `/api/auth/google?returnTo=${encodeURIComponent(`/duel/${duelId}`)}`;
      return;
    }
    try {
      setLoading(true);
      const res = await fetch(`/api/duel/${encodeURIComponent(duelId)}/start`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not accept duel");
        return;
      }
      setGameStarted(true);
      setCurrentRound(0);
      setMyScore(0);
      setMyDepth(0);
      setRoundResults([]);
      playSfx("descend");
    } catch {
      setError("Failed to start duel match.");
    } finally {
      setLoading(false);
    }
  };

  // Submit Answer
  const handleSubmitAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputAnswer.trim() || submitting || !duel) return;

    setSubmitting(true);
    const roundIdx = currentRound;
    const prompt = duel.prompts[roundIdx];

    try {
      const res = await fetch(`/api/duel/${encodeURIComponent(duelId)}/check-answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roundIndex: roundIdx,
          promptId: prompt.id,
          answer: inputAnswer.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Evaluation failed");
        setSubmitting(false);
        return;
      }

      const tier = data.tier as TierId;
      const score = data.score as number;
      const newScore = data.totalScore as number;
      const newDepth = data.totalDepth as number;

      setLastTier(tier);
      playTierSfx(tier);

      setDescendingAnswer({
        text: inputAnswer.trim().toUpperCase(),
        tier,
      });

      const nextResults = [
        ...roundResults,
        {
          roundIndex: roundIdx,
          submittedAnswer: inputAnswer.trim(),
          matchedCanonical: data.matchedCanonical,
          tier,
          score,
        },
      ];
      setRoundResults(nextResults);
      setMyScore(newScore);
      setMyDepth(newDepth);
      setInputAnswer("");

      // Brief animation pause before next prompt
      setTimeout(() => {
        setDescendingAnswer(null);
        if (data.isCompleted) {
          // Duel is complete!
          void loadDuel();
        } else {
          setCurrentRound((r) => r + 1);
        }
        setSubmitting(false);
      }, 1400);
    } catch {
      setError("Failed to submit answer.");
      setSubmitting(false);
    }
  };

  // Running cumulative depth of challenger up to current round
  let challengerRunningDepth = 0;
  if (duel && duel.challengerSnapshots.length > 0) {
    const upToCurrent = duel.challengerSnapshots.slice(0, currentRound + 1);
    const scoreSum = upToCurrent.reduce((acc, s) => acc + s.score, 0);
    challengerRunningDepth = scoreSum * 10;
  }

  const ghostSub: GhostSubmarineVisual | null = duel
    ? {
        depth: challengerRunningDepth,
        displayName: duel.challenger.displayName,
        maskedText: "••••••••",
      }
    : null;

  const leadMeters = myDepth - challengerRunningDepth;
  const roundStartDepth = roundResults
    .slice(0, currentRound)
    .reduce((acc, r) => acc + r.score * 10, 0);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#050a14] text-[#e8f1ff] font-mono select-none flex flex-col items-center justify-between p-4">
      {/* Background Ocean & Holographic Ghost */}
      <OceanCanvas
        targetDepth={myDepth}
        isLanding={!gameStarted && duel?.status !== "completed"}
        lowPower={settings.lowPower}
        isTypingStage={gameStarted && duel?.status !== "completed"}
        lowTimeUrgent={false}
        lastTier={lastTier}
        descendingAnswer={descendingAnswer}
        showLandingLine={false}
        roundStartDepth={roundStartDepth}
        ghostSub={gameStarted ? ghostSub : null}
      />

      <div className="crt-scanlines fixed inset-0 z-40 pointer-events-none" />

      {/* Top HUD Controls */}
      <header className="w-full max-w-4xl flex items-center justify-between z-50">
        <Link
          href="/"
          className="px-3 py-1.5 bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-xs tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff] transition-colors"
        >
          ← DAILY DIVE
        </Link>

        {/* Live Head-to-Head Split Lead Tracker */}
        {gameStarted && duel && duel.status !== "completed" && (
          <div className="bg-[#081120]/95 border-2 border-[#1b2c47] px-4 py-1.5 text-center flex items-center gap-3 shadow-[0_0_16px_rgba(0,0,0,0.8)]">
            <div className="text-xs">
              <span className="text-[#7d93b8]">YOU: </span>
              <span className="text-[#4de3ff] font-bold">-{myDepth.toLocaleString()}m</span>
            </div>
            <span className="text-[#3b5275]">⚔</span>
            <div className="text-xs">
              <span className="text-[#7d93b8]">{duel.challenger.displayName.toUpperCase()}: </span>
              <span className="text-[#7d93b8]">-{challengerRunningDepth.toLocaleString()}m</span>
            </div>
            <div
              className={`text-xs px-2 py-0.5 rounded font-bold ${
                leadMeters >= 0
                  ? "bg-[#4de3ff]/20 text-[#4de3ff] border border-[#4de3ff]/40"
                  : "bg-[#ff5d8f]/20 text-[#ff5d8f] border border-[#ff5d8f]/40"
              }`}
            >
              {leadMeters >= 0 ? `+${leadMeters}m LEAD` : `${leadMeters}m TRAILING`}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          <NotificationBell isLoggedIn={isLoggedIn} />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="w-9 h-9 bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-[#9eb4d4] flex items-center justify-center cursor-pointer"
          >
            ⚙
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="w-full max-w-xl z-20 my-auto">
        {loading ? (
          <div className="bg-[#081120]/95 border-2 border-[#1b2c47] p-8 text-center">
            <div className="text-xl tracking-[0.25em] text-[#4de3ff] animate-pulse">
              CONNECTING TO DUEL TRENCH...
            </div>
          </div>
        ) : error ? (
          <div className="bg-[#081120]/95 border-2 border-[#ff5d8f] p-8 text-center shadow-[0_0_24px_rgba(255,93,143,0.3)]">
            <h2 className="text-2xl text-[#ff5d8f] tracking-widest mb-3">TRANSMISSION ERROR</h2>
            <p className="text-[#7d93b8] mb-6">{error}</p>
            <Link
              href="/"
              className="inline-block px-6 py-2.5 bg-[#101d33] border border-[#4de3ff] hover:bg-[#1b2c47] text-[#4de3ff] text-sm tracking-widest"
            >
              RETURN TO SURFACE
            </Link>
          </div>
        ) : !isLoggedIn ? (
          /* Login Required to Accept Duel */
          <div className="bg-[#081120]/95 border-2 border-[#4de3ff] p-8 text-center shadow-[0_0_32px_rgba(77,227,255,0.25)]">
            <div className="text-3xl mb-3">⚔</div>
            <h1 className="text-2xl text-[#e8f1ff] tracking-[0.2em] mb-2">
              HEAD-TO-HEAD DUEL CHALLENGE
            </h1>
            <p className="text-base text-[#7d93b8] mb-4">
              <strong className="text-[#4de3ff]">{duel?.challenger.displayName}</strong> has
              challenged you to a 7-round trench duel based on today's Daily Dive!
            </p>
            <div className="bg-[#050a14] border border-[#1b2c47] p-3 mb-6 text-xs text-[#7d93b8] text-left leading-relaxed">
              • 7 Rounds against {duel?.challenger.displayName}'s holographic ghost submarine
              <br />
              • Independent run: does NOT affect your daily streak
              <br />• 12-hour link expiration
            </div>
            <a
              href={`/api/auth/google?returnTo=${encodeURIComponent(`/duel/${duelId}`)}`}
              className="w-full py-4 bg-[#101d33] border-2 border-[#4de3ff] hover:border-[#ff5d8f] text-xl tracking-[0.2em] text-[#e8f1ff] hover:bg-[#1b2c47] inline-flex items-center justify-center gap-3 transition-colors shadow-[0_0_24px_rgba(77,227,255,0.22)]"
            >
              <PixelGoogleIcon size={22} />
              <span>LOGIN WITH GOOGLE TO ACCEPT ⚔</span>
            </a>
          </div>
        ) : duel?.status === "completed" ? (
          /* Duel Showdown Screen (Completed Match) */
          <div className="bg-[#081120]/95 border-2 border-[#4de3ff] p-6 shadow-[0_0_36px_rgba(77,227,255,0.35)] animate-in fade-in zoom-in-95">
            <div className="text-center border-b border-[#1b2c47] pb-4 mb-4">
              <div className="text-xs text-[#7d93b8] tracking-[0.3em] uppercase mb-1">
                DUEL SHOWDOWN FINAL RESULTS
              </div>
              <h1
                className={`text-3xl tracking-[0.25em] font-bold ${
                  duel.winnerId === (duel.isChallenger ? duel.challenger.id : duel.opponent?.id)
                    ? "text-[#4de3ff] shadow-[0_0_12px_#4de3ff]"
                    : !duel.winnerId
                    ? "text-[#ffd700]"
                    : "text-[#ff5d8f]"
                }`}
              >
                {duel.winnerId === (duel.isChallenger ? duel.challenger.id : duel.opponent?.id)
                  ? "🏆 VICTORY!"
                  : !duel.winnerId
                  ? "⚓ STALEMATE TIE"
                  : "💀 CRUSHED IN THE ABYSS"}
              </h1>
            </div>

            {/* Final Depth Cards */}
            <div className="grid grid-cols-2 gap-3 mb-6 text-center">
              <div className="bg-[#0b1626] border border-[#1b2c47] p-3">
                <div className="text-xs text-[#7d93b8]">
                  {duel.challenger.displayName.toUpperCase()}
                  {duel.isChallenger && " (YOU)"}
                </div>
                <div className="text-2xl text-[#4de3ff] font-bold mt-1">
                  -{duel.challenger.depth.toLocaleString()}m
                </div>
                <div className="text-xs text-[#7d93b8]">{duel.challenger.score} pts</div>
              </div>

              <div className="bg-[#0b1626] border border-[#1b2c47] p-3">
                <div className="text-xs text-[#7d93b8]">
                  {duel.opponent?.displayName?.toUpperCase() || "OPPONENT"}
                  {duel.isOpponent && " (YOU)"}
                </div>
                <div className="text-2xl text-[#ff5d8f] font-bold mt-1">
                  -{(duel.opponent?.depth ?? 0).toLocaleString()}m
                </div>
                <div className="text-xs text-[#7d93b8]">{duel.opponent?.score ?? 0} pts</div>
              </div>
            </div>

            {/* Side-by-Side Round Breakdown */}
            <div className="max-h-60 overflow-y-auto divide-y divide-[#1b2c47] border border-[#1b2c47] bg-[#050a14] mb-5">
              {duel.prompts.map((p, idx) => {
                const cSnap = duel.challengerSnapshots.find((s) => s.roundIndex === idx);
                const oSnap = duel.opponentSnapshots.find((s) => s.roundIndex === idx);

                return (
                  <div key={p.id} className="p-2 text-xs flex flex-col gap-1">
                    <div className="text-[#7d93b8] text-[10px] truncate">{p.text}</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="truncate">
                        <span className="text-[#4de3ff] font-semibold">
                          {cSnap?.submittedAnswer || "—"}
                        </span>{" "}
                        <span className="text-[10px] text-[#7d93b8]">
                          ({cSnap?.tier?.toUpperCase() || "MISS"})
                        </span>
                      </div>
                      <div className="truncate text-right">
                        <span className="text-[#ff5d8f] font-semibold">
                          {oSnap?.submittedAnswer || "—"}
                        </span>{" "}
                        <span className="text-[10px] text-[#7d93b8]">
                          ({oSnap?.tier?.toUpperCase() || "MISS"})
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex gap-3">
              <Link
                href="/account"
                className="flex-1 py-3 bg-[#101d33] border border-[#4de3ff] hover:bg-[#1b2c47] text-[#4de3ff] text-center text-sm tracking-widest transition-colors"
              >
                VIEW DUEL HISTORY
              </Link>
              <Link
                href="/"
                className="flex-1 py-3 bg-[#4de3ff] border border-[#4de3ff] text-[#050a14] font-bold text-center text-sm tracking-widest hover:bg-[#ff5d8f] hover:border-[#ff5d8f] transition-colors"
              >
                RETURN HOME
              </Link>
            </div>
          </div>
        ) : !gameStarted ? (
          /* Challenger Waiting or Opponent Accept Landing */
          <div className="bg-[#081120]/95 border-2 border-[#4de3ff] p-8 text-center shadow-[0_0_32px_rgba(77,227,255,0.25)]">
            <div className="text-3xl mb-2">⚔</div>
            <h1 className="text-2xl text-[#e8f1ff] tracking-[0.2em] mb-2">
              DUEL TRENCH READY
            </h1>

            {duel?.isChallenger ? (
              <div>
                <p className="text-sm text-[#7d93b8] mb-4">
                  You created this duel! Share the link with your opponent.
                </p>
                <div className="bg-[#050a14] border border-[#1b2c47] p-3 text-xs text-[#4de3ff] mb-6 select-all font-sans">
                  {typeof window !== "undefined" ? window.location.href : ""}
                </div>
                <div className="text-xs text-[#3b5275]">
                  Status: Waiting for opponent to enter the trench...
                </div>
              </div>
            ) : (
              <div>
                <p className="text-base text-[#7d93b8] mb-6">
                  Ready to race against{" "}
                  <strong className="text-[#4de3ff]">{duel?.challenger.displayName}</strong>
                  's ghost submarine?
                </p>
                <button
                  type="button"
                  onClick={handleStartDuel}
                  className="w-full py-4 bg-[#101d33] border-2 border-[#4de3ff] hover:border-[#ff5d8f] text-2xl tracking-[0.25em] text-[#e8f1ff] hover:bg-[#1b2c47] shadow-[0_0_24px_rgba(77,227,255,0.25)] hover:shadow-[0_0_28px_rgba(255,93,143,0.4)] transition-all cursor-pointer"
                >
                  ▼ ACCEPT CHALLENGE & DIVE ▼
                </button>
              </div>
            )}
          </div>
        ) : (
          /* Active Gameplay Card */
          <div className="bg-[#081120]/95 border-2 border-[#4de3ff] p-6 shadow-[0_0_32px_rgba(77,227,255,0.22)]">
            <div className="flex items-center justify-between text-xs text-[#7d93b8] mb-3">
              <span className="tracking-widest">
                ROUND {currentRound + 1} OF {duel?.prompts.length || 7}
              </span>
              <span className="text-[#4de3ff]">
                SCORE: {myScore} pts &nbsp;|&nbsp; DEPTH: -{myDepth.toLocaleString()}m
              </span>
            </div>

            {/* Prompt Text */}
            <div className="min-h-24 flex items-center justify-center text-center my-4">
              <p className="text-xl md:text-2xl text-[#e8f1ff] font-bold leading-relaxed">
                {duel?.prompts[currentRound]?.text}
              </p>
            </div>

            {/* Answer Input */}
            <form onSubmit={handleSubmitAnswer} className="flex gap-2">
              <input
                type="text"
                autoFocus
                disabled={submitting}
                value={inputAnswer}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" || e.key.length === 1) {
                    playSfx("keystroke");
                  }
                }}
                onChange={(e) => setInputAnswer(e.target.value)}
                placeholder="TYPE YOUR ANSWER..."
                className="flex-1 bg-[#050a14] border-2 border-[#1b2c47] focus:border-[#4de3ff] px-4 py-3 text-lg text-[#e8f1ff] uppercase tracking-wider outline-none placeholder:text-[#3b5275] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={submitting || !inputAnswer.trim()}
                className="px-6 py-3 bg-[#4de3ff] hover:bg-[#ff5d8f] text-[#050a14] text-lg font-bold tracking-widest disabled:opacity-40 transition-colors cursor-pointer"
              >
                {submitting ? "..." : "DIVE ↵"}
              </button>
            </form>
          </div>
        )}
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onToggle={handleToggleSetting}
        isLoggedIn={isLoggedIn}
      />
    </main>
  );
}
