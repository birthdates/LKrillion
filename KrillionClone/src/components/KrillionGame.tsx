"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ASSETS, GAME_CONFIG, TIERS, TierId, getRevealFeedback } from "@/lib/game/constants";
import { getDescentAudio, playSfx, playTierSfx } from "@/lib/media/sfx";
import { DailyWeather, getDailyWeather } from "@/lib/media/weather";
import OceanCanvas, { DescendingAnswerVisual } from "./OceanCanvas";
import ResultsLog, { RevealLogItem } from "./ResultsLog";
import SettingsModal, { LKrillionSettings } from "./SettingsModal";

interface PromptItem {
  id: string;
  roundIndex: number;
  text: string;
}

interface RoundResult {
  roundIndex: number;
  promptId: string;
  submittedAnswer: string;
  matchedCanonical: string | null;
  tier: TierId;
  score: number;
}

interface SessionState {
  runId: string;
  status: "active" | "completed";
  currentRound: number;
  roundExpiresAt: number | null;
  totalScore: number;
  results: RoundResult[];
}

interface RevealPrompt {
  id: string;
  roundIndex: number;
  text: string;
  krillionGems: { canonical: string; score: number }[];
  deepCuts: { canonical: string; score: number }[];
  plankton: { canonical: string; score: number }[];
}

const DEFAULT_SETTINGS: LKrillionSettings = {
  lowPower: false,
  colorblind: false,
  answerCorrections: true,
  clearRejected: false,
  shareLink: false,
};

export default function KrillionGame({
  initialDate,
}: {
  initialDate?: string;
} = {}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [dayNumber, setDayNumber] = useState(0);
  const [prompts, setPrompts] = useState<PromptItem[]>([]);
  const [session, setSession] = useState<SessionState | null>(null);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(
    GAME_CONFIG.PROMPT_DURATION_SECONDS
  );
  const [timerProgress, setTimerProgress] = useState(1);
  const [descentCountdown, setDescentCountdown] = useState<number>(0);
  const [rejectedGuess, setRejectedGuess] = useState<string | null>(null);
  const [pendingReveal, setPendingReveal] = useState<{
    result: RoundResult;
    isFinal: boolean;
  } | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<string | null>(
    null
  );
  const [revealed, setRevealed] = useState<RevealLogItem[] | null>(null);
  const [descendingAnswer, setDescendingAnswer] =
    useState<DescendingAnswerVisual | null>(null);
  const [krillMotion, setKrillMotion] = useState<
    "idle" | "descending" | "ascending"
  >("idle");
  const [lastTier, setLastTier] = useState<TierId | null>(null);
  const [muted, setMuted] = useState(false);
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<LKrillionSettings>(DEFAULT_SETTINGS);
  const [weather, setWeather] = useState<DailyWeather | null>(null);
  const [resetsAt, setResetsAt] = useState<string | null>(null);

  useEffect(() => {
    setWeather(getDailyWeather(new Date()));
  }, []);

  const autoSubmittedRoundRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadToday = useCallback(async () => {
    try {
      const url = initialDate
        ? `/api/today?date=${encodeURIComponent(initialDate)}`
        : "/api/today";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "Failed to load daily dive");
      }
      const data = (await res.json()) as {
        isLoggedIn?: boolean;
        displayName?: string | null;
        date: string;
        dayNumber: number;
        resetsAt?: string | null;
        prompts: PromptItem[];
        session: SessionState | null;
      };
      setIsLoggedIn(Boolean(data.isLoggedIn));
      setDisplayName(data.displayName ?? null);
      setDate(data.date);
      setDayNumber(data.dayNumber);
      setResetsAt(data.resetsAt ?? null);
      setPrompts(data.prompts);
      setSession(data.session);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [initialDate]);

  useEffect(() => {
    void loadToday();
    try {
      const saved = localStorage.getItem("lkrillion-settings");
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<LKrillionSettings>;
        const merged = { ...DEFAULT_SETTINGS, ...parsed };
        setSettings(merged);
        document.documentElement.classList.toggle(
          "colorblind",
          merged.colorblind
        );
      } else if (localStorage.getItem("krillion-contrast") === "1") {
        setSettings((prev) => ({ ...prev, colorblind: true }));
      }
      const savedMute = localStorage.getItem("lkrillion-muted") === "1";
      setMuted(savedMute);
      getDescentAudio().setMuted(savedMute);
    } catch {
      // ignore
    }
  }, [loadToday]);

  useEffect(() => {
    if (session?.status !== "completed" || !date) return;
    fetch(`/api/reveal?date=${encodeURIComponent(date)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { prompts?: RevealPrompt[] } | null) => {
        if (d?.prompts) setRevealed(d.prompts);
      })
      .catch(() => {});
  }, [session?.status, date]);

  const submitAnswer = useCallback(
    async (value: string) => {
      if (
        !session ||
        session.status !== "active" ||
        submitting ||
        pendingReveal
      ) {
        return;
      }
      const currentPrompt = prompts[session.currentRound];
      if (!currentPrompt) return;

      setSubmitting(true);
      playSfx(value.trim() ? "submit" : "submit_soft");

      try {
        const res = await fetch("/api/check-answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date,
            runId: session.runId,
            promptId: currentPrompt.id,
            answer: value,
            confirmCorrections: settings.answerCorrections,
          }),
        });

        if (!res.ok) {
          await loadToday();
          return;
        }

        const data = (await res.json()) as {
          rejected?: boolean;
          needsConfirmation?: boolean;
          suggestedCanonical?: string;
          roundIndex: number;
          promptId: string;
          submittedAnswer: string;
          matchedCanonical: string | null;
          tier: TierId;
          score: number;
          totalScore: number;
          currentRound: number;
          roundExpiresAt: number | null;
          completed: boolean;
        };

        if (data.rejected) {
          playSfx("reject");
          setRejectedGuess(data.submittedAnswer || value);
          setPendingConfirmation(null);
          if (settings.clearRejected) setAnswer("");
          setTimeout(() => inputRef.current?.focus(), 30);
          return;
        }

        if (data.needsConfirmation && data.suggestedCanonical) {
          setRejectedGuess(null);
          setPendingConfirmation(data.suggestedCanonical);
          setAnswer(data.suggestedCanonical);
          playSfx("correction");
          return;
        }

        setRejectedGuess(null);
        setPendingConfirmation(null);

        const result: RoundResult = {
          roundIndex: data.roundIndex,
          promptId: data.promptId,
          submittedAnswer: data.submittedAnswer,
          matchedCanonical: data.matchedCanonical,
          tier: data.tier,
          score: data.score,
        };

        setAnswer("");
        setLastTier(data.tier);

        setSession((prev) =>
          prev
            ? {
                ...prev,
                status: data.completed ? "completed" : "active",
                currentRound: data.currentRound,
                roundExpiresAt: data.roundExpiresAt,
                totalScore: data.totalScore,
                results: [...prev.results, result],
              }
            : null
        );

        if (data.tier === "miss") {
          playTierSfx("miss");
          setPendingReveal({ result, isFinal: data.completed });
        } else {
          const label = data.matchedCanonical ?? data.submittedAnswer;
          setDescendingAnswer({ text: label, tier: data.tier });
          setKrillMotion("descending");
          playSfx("sink");
          const descentDuration = data.tier === "krillion" ? 2200 : 1250;
          setTimeout(() => {
            setDescendingAnswer(null);
            setKrillMotion("idle");
            playTierSfx(data.tier);
            setPendingReveal({ result, isFinal: data.completed });
          }, descentDuration);
        }
      } finally {
        setSubmitting(false);
      }
    },
    [
      session,
      submitting,
      pendingReveal,
      prompts,
      date,
      loadToday,
      settings.answerCorrections,
      settings.clearRejected,
    ]
  );

  // Authoritative 3s descent + 30s clock
  useEffect(() => {
    if (
      !session ||
      session.status !== "active" ||
      !session.roundExpiresAt ||
      pendingReveal
    ) {
      return;
    }

    const expiresAt = session.roundExpiresAt;
    const round = session.currentRound;

    const tick = () => {
      const remainingMs = Math.max(0, expiresAt - Date.now());
      if (remainingMs > GAME_CONFIG.PROMPT_DURATION_MS) {
        const dSec = Math.ceil(
          (remainingMs - GAME_CONFIG.PROMPT_DURATION_MS) / 1000
        );
        setDescentCountdown(dSec);
        setSecondsLeft(GAME_CONFIG.PROMPT_DURATION_SECONDS);
        setTimerProgress(1);
        return;
      }

      setDescentCountdown(0);
      setTimerProgress(
        Math.max(0, Math.min(1, remainingMs / GAME_CONFIG.PROMPT_DURATION_MS))
      );
      const sec = Math.ceil(remainingMs / 1000);
      setSecondsLeft((prev) => {
        if (sec !== prev && sec <= 5 && sec > 0) {
          playSfx("tick");
        }
        return sec;
      });

      if (remainingMs <= 0 && autoSubmittedRoundRef.current !== round) {
        autoSubmittedRoundRef.current = round;
        void submitAnswer("");
      }
    };

    tick();
    const id = setInterval(tick, 50);
    return () => clearInterval(id);
  }, [session, pendingReveal, submitAnswer]);

  const handleAdvanceFromReveal = () => {
    if (!pendingReveal) return;
    if (pendingReveal.isFinal) {
      playSfx("surface");
      playSfx("game_end");
      setKrillMotion("ascending");
      setTimeout(() => setKrillMotion("idle"), 1400);
    } else {
      playSfx("descend");
      setKrillMotion("descending");
      setTimeout(() => setKrillMotion("idle"), 900);
    }
    setPendingReveal(null);
    setRejectedGuess(null);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handleBeginDescent = async () => {
    await getDescentAudio().unlock();
    playSfx("begin");
    const res = await fetch("/api/dive/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date }),
    });
    if (res.ok) {
      const data = (await res.json()) as SessionState;
      setSession(data);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      getDescentAudio().setMuted(next);
      try {
        localStorage.setItem("lkrillion-muted", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleToggleSetting = (key: keyof LKrillionSettings) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (key === "colorblind") {
        document.documentElement.classList.toggle("colorblind", next.colorblind);
        try {
          localStorage.setItem(
            "krillion-contrast",
            next.colorblind ? "1" : "0"
          );
        } catch {
          // ignore
        }
      }
      try {
        localStorage.setItem("lkrillion-settings", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  if (loading) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center bg-[#050a14] text-2xl tracking-widest">
        <img
          src={ASSETS.tiers.krillion}
          alt="Krill"
          className="w-16 h-16 animate-bounce mb-4"
        />
        <p className="text-[#7d93b8]">descending...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center bg-[#050a14] p-6 text-center">
        <p className="text-2xl text-[#ff5d8f] mb-2">{error}</p>
        <p className="text-lg text-[#7d93b8]">
          Run{" "}
          <code className="text-[#4de3ff]">npm run db:push && npm run seed</code>{" "}
          to initialize SQLite.
        </p>
      </main>
    );
  }

  const totalScore = session?.totalScore ?? 0;
  const totalDepth = totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
  const currentPrompt =
    session?.status === "active" ? prompts[session.currentRound] : null;
  const isLanding = !session;
  const isTypingStage =
    session?.status === "active" &&
    !pendingReveal &&
    !descendingAnswer &&
    descentCountdown === 0 &&
    Boolean(currentPrompt);
  const lowTimeUrgent = isTypingStage && secondsLeft <= 5 && secondsLeft > 0;
  const hasKrillion = Boolean(
    session?.results.some((r) => r.tier === "krillion") ||
    pendingReveal?.result.tier === "krillion" ||
    descendingAnswer?.tier === "krillion" ||
    lastTier === "krillion"
  );

  return (
    <main className="flex-1 flex flex-col min-h-screen relative bg-[#050a14] overflow-hidden select-none">
      <OceanCanvas
        targetDepth={totalDepth}
        isLanding={isLanding}
        lowPower={settings.lowPower}
        isTypingStage={isTypingStage}
        lowTimeUrgent={lowTimeUrgent}
        lastTier={lastTier}
        descendingAnswer={descendingAnswer}
        showLandingLine={Boolean(pendingReveal)}
        roundStartDepth={
          pendingReveal
            ? Math.max(0, totalDepth - pendingReveal.result.score * 10)
            : descendingAnswer
              ? Math.max(0, totalDepth - (session?.results[session.results.length - 1]?.score ?? 0) * 10)
              : totalDepth
        }
        krillMotion={krillMotion}
        hasKrillion={hasKrillion}
      />

      {!settings.lowPower && <div className="crt-scanlines fixed inset-0 z-40" />}

      {/* Top Corner Pixel Controls */}
      <button
        type="button"
        aria-label="Open menu"
        onClick={() => setSettingsOpen(true)}
        className="fixed top-4 left-4 z-50 w-9 h-9 bg-[#2c3b50]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-[#9eb4d4] flex items-center justify-center cursor-pointer"
      >
        <svg
          viewBox="0 0 20 20"
          fill="currentColor"
          shapeRendering="crispEdges"
          className="w-5 h-5"
        >
          <path d="M2 3h16v3H2zm0 6h16v3H2zm0 6h16v3H2z" />
        </svg>
      </button>

      <div className="fixed top-4 right-4 z-50 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? "Unmute sound" : "Mute sound"}
          className="w-9 h-9 bg-[#2c3b50]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-[#9eb4d4] flex items-center justify-center cursor-pointer"
        >
          {muted ? (
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              shapeRendering="crispEdges"
              className="w-5 h-5"
            >
              <path d="M3 7h4l5-4v14l-5-4H3V7zm11 0h2v2h-2V7zm4 0h2v2h-2V7zm-2 2h2v2h-2V9zm-2 2h2v2h-2v-2zm4 0h2v2h-2v-2z" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              shapeRendering="crispEdges"
              className="w-5 h-5"
            >
              <path d="M3 7h4l5-4v14l-5-4H3V7zm11 2h2v2h-2V9zm3-3h2v8h-2V6z" />
            </svg>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Open settings"
          className="w-9 h-9 bg-[#2c3b50]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-[#9eb4d4] flex items-center justify-center cursor-pointer"
        >
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            shapeRendering="crispEdges"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M6 4H14V6H16V14H14V16H6V14H4V6H6Z M8 1H12V4H8Z M8 16H12V19H8Z M1 8H4V12H1Z M16 8H19V12H16Z M3 3H6V6H3Z M14 3H17V6H14Z M3 14H6V17H3Z M14 14H17V17H14Z M8 8H12V12H8Z"
            />
          </svg>
        </button>
      </div>

      {/* Landing View */}
      {isLanding && (
        <div className="flex-1 flex flex-col items-center justify-between w-full max-w-2xl mx-auto px-4 pt-14 pb-8 z-10">
          <div className="text-center mt-4">
            <h1
              className="text-7xl sm:text-8xl tracking-[0.18em] text-white leading-none select-none"
              style={{
                textShadow: "-3px 0 0 #4de3ff, 3px 0 0 #ff5d8f",
              }}
            >
              LKRILLION
            </h1>
            <p
              className={`text-2xl sm:text-3xl tracking-[0.28em] mt-3 ${
                weather?.isNight
                  ? "text-[#4de3ff] drop-shadow-[0_0_8px_rgba(77,227,255,0.45)]"
                  : weather?.isGoldenHour || weather?.precipitation === "storm"
                    ? "text-[#e8f1ff] drop-shadow-[0_1px_3px_rgba(5,10,20,0.9)]"
                    : "text-[#2892b5]"
              }`}
            >
              THE DAILY DIVE
            </p>
            <p
              className={`text-lg sm:text-xl mt-2 tracking-wide ${
                weather?.isNight
                  ? "text-[#dbe5f5]"
                  : weather?.isGoldenHour || weather?.precipitation === "storm"
                    ? "text-[#e8f1ff] drop-shadow-[0_1px_3px_rgba(5,10,20,0.9)]"
                    : "text-[#1b2c47]"
              }`}
            >
              7 prompts · 30 seconds each · rarer answers sink deeper
            </p>
          </div>

          <div className="w-full mt-auto pt-40 flex flex-col gap-3">
            <div>
              <button
                type="button"
                onClick={() => setHowToPlayOpen((v) => !v)}
                className="px-3 py-1 bg-[#050a14]/75 border border-[#1b2c47] text-sm tracking-[0.2em] text-[#e8f1ff] hover:border-[#4de3ff] cursor-pointer"
              >
                {howToPlayOpen ? "▾ HOW TO PLAY" : "▸ HOW TO PLAY"}
              </button>
              {howToPlayOpen && (
                <div className="mt-2 bg-[#081120]/95 border border-[#1b2c47] p-4 text-base text-[#dbe5f5] leading-relaxed">
                  Answer 7 daily prompts with 30 seconds each. Obvious answers
                  score low (Plankton, 10 pts) while obscure valid answers sink
                  you deeper—up to 100 pts for a One in a LKrillion gem.
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleBeginDescent}
              className="w-full py-5 bg-[#081120]/90 border-2 border-[#4de3ff] hover:border-[#ff5d8f] text-2xl sm:text-3xl tracking-[0.28em] text-[#e8f1ff] hover:bg-[#101d33] shadow-[0_0_24px_rgba(77,227,255,0.22)] hover:shadow-[0_0_28px_rgba(255,93,143,0.4)] cursor-pointer transition-all"
            >
              ▼ BEGIN DESCENT ▼
            </button>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-sm tracking-[0.2em] text-[#9eb4d4]">
                DIVE #{dayNumber}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/leaderboards"
                  className="px-3.5 py-1.5 bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.18em] text-[#93a7c8] hover:text-[#e8f1ff]"
                >
                  LEADERBOARDS
                </Link>
                <Link
                  href="/archive"
                  className="px-3.5 py-1.5 bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.18em] text-[#93a7c8] hover:text-[#e8f1ff]"
                >
                  ARCHIVE ⟲
                </Link>
                <Link
                  href="/unlimited"
                  className="px-3.5 py-1.5 bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.18em] text-[#93a7c8] hover:text-[#e8f1ff]"
                >
                  UNLIMITED ∞
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Active Dive & Tier Reveal Views */}
      {!isLanding && session.status === "active" && (
        <div className="flex-1 flex flex-col items-center justify-between w-full max-w-2xl mx-auto px-4 py-4 z-10">
          {/* Top HUD */}
          <header className="w-full flex items-start justify-between px-10">
            <div className="bg-[#081120]/90 border border-[#1b2c47] px-4 py-1.5">
              <div className="text-xs uppercase tracking-widest text-[#7d93b8]">
                DEPTH
              </div>
              <div className="text-2xl text-[#4de3ff] leading-none">
                {totalDepth > 0 ? `${totalDepth.toLocaleString()}m` : "0m"}
              </div>
            </div>

            {/* 7-Round Progress Squares with pulsing red active square */}
            <div className="flex flex-col items-center gap-1 pt-1">
              <div className="flex items-center gap-1.5">
                {prompts.map((p, idx) => {
                  const done = session.results[idx];
                  const isCurrent =
                    session.status === "active" &&
                    !pendingReveal &&
                    idx === session.currentRound;
                  return (
                    <div
                      key={p.id}
                      className={`w-4 h-4 border transition-transform ${
                        isCurrent
                          ? "border-[#ff5d8f] bg-[#ff5d8f] animate-pulse scale-125 shadow-[0_0_10px_#ff5d8f]"
                          : "border-[#1b2c47]"
                      }`}
                      style={
                        isCurrent
                          ? undefined
                          : {
                              backgroundColor: done
                                ? done.tier === "miss"
                                  ? "var(--tier-miss)"
                                  : TIERS[done.tier].cssVar
                                : "#101d33",
                            }
                      }
                    />
                  );
                })}
              </div>
              <div className="text-xs tracking-[0.2em] text-[#7d93b8]">
                {pendingReveal?.isFinal
                  ? "DIVE COMPLETE"
                  : `PROMPT ${session.currentRound + 1} OF ${prompts.length}`}
              </div>
            </div>

            <div className="bg-[#081120]/90 border border-[#1b2c47] px-4 py-1.5 text-right">
              <div className="text-xs uppercase tracking-widest text-[#7d93b8]">
                SCORE
              </div>
              <div className="text-2xl text-[#ff5d8f] leading-none">
                {totalScore}
              </div>
            </div>
          </header>

          {/* Center Stage */}
          <section className="w-full max-w-xl my-auto py-6">
            {/* Tier Reveal Screen with Angler Fish Lantern Glow + Dashed Tier Line */}
            {descendingAnswer ? (
              <div className="h-48" />
            ) : pendingReveal ? (
              <div className="relative flex flex-col items-center text-center gap-4 py-8">
                {(() => {
                  const r = pendingReveal.result;
                  const isMiss = r.tier === "miss";
                  const info = r.tier === "miss" ? null : TIERS[r.tier];
                  const tierColor = info ? info.cssVar : "#7d93b8";
                  const feedback = getRevealFeedback(
                    r.tier,
                    r.matchedCanonical ?? r.submittedAnswer
                  );
                  const tierSprite =
                    r.tier === "krillion"
                      ? ASSETS.tiers.krillionGold
                      : r.tier === "deepcut"
                        ? ASSETS.tiers.deepcut
                        : r.tier === "rare"
                          ? ASSETS.tiers.rare
                          : r.tier === "schooler"
                            ? ASSETS.tiers.schooler
                            : ASSETS.tiers.fossil;

                  return (
                    <>
                      <div className="relative flex flex-col items-center mb-1">
                        <div
                          className="w-28 h-28 rounded-full flex items-center justify-center"
                          style={{
                            background: `radial-gradient(circle, ${info ? info.color : "#7d93b8"}33 0%, rgba(5,10,20,0) 70%)`,
                          }}
                        >
                          <img
                            src={tierSprite}
                            alt={info ? info.name : "Miss"}
                            className="w-14 h-14 drop-shadow-[0_0_12px_rgba(255,255,255,0.25)]"
                          />
                        </div>
                      </div>

                      <h2
                        className="text-4xl sm:text-5xl tracking-[0.28em]"
                        style={{
                          color: tierColor,
                          textShadow: `0 0 18px ${tierColor}`,
                        }}
                      >
                        {isMiss ? "NOTHING LANDED" : info!.name.toUpperCase()}
                      </h2>

                      <div className="text-2xl text-[#e8f1ff]">
                        {isMiss
                          ? "—"
                          : `“${r.matchedCanonical ?? r.submittedAnswer}”`}
                      </div>

                      <div className="text-xl tracking-wider">
                        <span style={{ color: tierColor }}>
                          +{r.score} PTS
                        </span>
                        {!isMiss && (
                          <span className="text-[#9eb4d4]">
                            {" "}
                            · sink {(r.score * 10).toLocaleString()}m
                          </span>
                        )}
                      </div>

                      <p className="text-base text-[#dbe5f5] tracking-wide">
                        {feedback.motivation}
                      </p>
                      <p className="text-sm text-[#7d93b8] tracking-wide max-w-md">
                        {feedback.fact}
                      </p>

                      <button
                        type="button"
                        onClick={handleAdvanceFromReveal}
                        className="mt-4 px-10 py-3 bg-[#081120]/90 border-2 border-[#4de3ff] hover:border-[#ff5d8f] text-xl tracking-[0.25em] text-[#e8f1ff] hover:bg-[#101d33] shadow-[0_0_20px_rgba(77,227,255,0.28)] hover:shadow-[0_0_24px_rgba(255,93,143,0.4)] cursor-pointer transition-all"
                      >
                        {pendingReveal.isFinal ? "SURFACE ▲" : "DESCEND ▼"}
                      </button>
                    </>
                  );
                })()}
              </div>
            ) : session?.status === "active" && descentCountdown > 0 ? (
              <div className="flex items-center justify-center py-20">
                <div className="bg-[#081120]/95 border border-[#1b2c47] px-7 py-3 text-xl tracking-[0.18em] text-[#9eb4d4] shadow-[0_0_24px_rgba(0,0,0,0.65)]">
                  descending · the clock starts in{" "}
                  <span className="text-[#4de3ff] text-2xl">
                    {descentCountdown}
                  </span>
                </div>
              </div>
            ) : session?.status === "active" && currentPrompt ? (
              <div className="flex flex-col gap-5">
                <div className="bg-[#081120]/90 border border-[#1b2c47] p-6 text-center">
                  <p className="text-sm tracking-[0.25em] text-[#ff5d8f] mb-2">
                    PROMPT {session.currentRound + 1} OF {prompts.length}
                  </p>
                  <h1 className="text-3xl sm:text-4xl text-[#e8f1ff] leading-snug">
                    {currentPrompt.text}
                  </h1>
                  <p className="text-sm text-[#7d93b8] mt-3 tracking-widest">
                    ▼ rarer answers sink deeper ▼
                  </p>
                </div>

                {rejectedGuess && !pendingConfirmation && (
                  <div className="text-center text-lg text-[#ff9f43] tracking-wide">
                    &ldquo;{rejectedGuess}&rdquo;: no echo. try again
                  </div>
                )}

                {pendingConfirmation && (
                  <div className="text-center text-lg text-[#4de3ff] tracking-wide bg-[#081120]/85 border border-[#4de3ff]/40 py-2 px-4">
                    Did you mean <strong>{pendingConfirmation}</strong>? submit
                    again to confirm · or edit
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitAnswer(answer);
                  }}
                  className="flex items-center gap-3"
                >
                  <div
                    className={`w-14 h-14 shrink-0 rounded-full border-2 flex items-center justify-center text-2xl ${
                      secondsLeft <= 5
                        ? "border-[#ff5d8f] text-[#ff5d8f]"
                        : "border-[#4de3ff] text-[#4de3ff]"
                    } bg-[#050a14]/90`}
                  >
                    {secondsLeft}
                  </div>
                  <div className="flex-1 flex flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        ref={inputRef}
                        type="text"
                        value={answer}
                        onChange={(e) => {
                          setAnswer(e.target.value);
                          if (rejectedGuess) setRejectedGuess(null);
                          if (
                            pendingConfirmation &&
                            e.target.value !== pendingConfirmation
                          ) {
                            setPendingConfirmation(null);
                          }
                        }}
                        placeholder="type one answer..."
                        disabled={submitting}
                        className="flex-1 bg-[#050a14]/90 border-2 border-[#4de3ff] px-4 py-3 text-2xl text-[#e8f1ff] placeholder:text-[#7d93b8]/60 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-6 py-3 bg-[#ff5d8f] text-[#050a14] text-2xl tracking-widest hover:opacity-90 cursor-pointer disabled:opacity-50"
                      >
                        DIVE
                      </button>
                    </div>
                    <div className="w-full h-1 bg-[#101d33] overflow-hidden">
                      <div
                        className="h-full bg-[#4de3ff] transition-[width] duration-75"
                        style={{ width: `${timerProgress * 100}%` }}
                      />
                    </div>
                  </div>
                </form>
              </div>
            ) : null}
          </section>

          <footer className="text-sm text-[#7d93b8]/70 tracking-widest">
            one in a lkrillion
          </footer>
        </div>
      )}

      {/* Completed Daily Dive Results Screen (Image 2) */}
      {!isLanding && session.status === "completed" && (
        <div className="flex-1 flex flex-col items-center w-full max-w-2xl mx-auto px-4 pt-8 pb-12 z-10">
          <ResultsLog
            mode="daily"
            titleLabel={`DIVE #${dayNumber}`}
            displayName={displayName}
            diveDate={date}
            resetsAt={resetsAt}
            totalScore={totalScore}
            results={session.results}
            prompts={prompts}
            revealed={revealed}
            shareLink={settings.shareLink}
          />
          <footer className="text-sm text-[#7d93b8]/70 tracking-widest mt-6">
            one in a lkrillion
          </footer>
        </div>
      )}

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
