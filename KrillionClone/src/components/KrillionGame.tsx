"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ASSETS, GAME_CONFIG, TIERS, TierId } from "@/lib/game/constants";
import { getLocalizedRevealFeedback } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/I18nProvider";
import { getDescentAudio, playSfx, playTierSfx } from "@/lib/media/sfx";
import { DailyWeather, getDailyWeather } from "@/lib/media/weather";
import OceanCanvas, { DescendingAnswerVisual } from "./OceanCanvas";
import ResultsLog, { RevealLogItem } from "./ResultsLog";
import SettingsModal, { LKrillionSettings } from "./SettingsModal";
import { NotificationBell } from "./NotificationBell";

interface PromptItem {
  id: string;
  roundIndex: number;
  text: string;
  category?: string | null;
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
  weatherSounds: true,
  ambientSounds: true,
  keyboardSounds: false,
};

export default function KrillionGame({
  initialDate,
}: {
  initialDate?: string;
} = {}) {
  const { t, messages, formatter } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [activeCallsign, setActiveCallsign] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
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
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    typed: string;
    suggested: string;
  } | null>(null);
  const [revealed, setRevealed] = useState<RevealLogItem[] | null>(null);
  const [descendingAnswer, setDescendingAnswer] =
    useState<DescendingAnswerVisual | null>(null);
  const [lastScoreAdded, setLastScoreAdded] = useState<number | null>(null);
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
  const [isSurfacing, setIsSurfacing] = useState(false);
  const [isSurfaced, setIsSurfaced] = useState(false);
  const [extraVisualDepth, setExtraVisualDepth] = useState(0);
  const [surfacingDepth, setSurfacingDepth] = useState<number | null>(null);
  const [speedBurst, setSpeedBurst] = useState<{
    tier: TierId;
    triggerId: number;
  } | null>(null);
  const [isIntermissionDescending, setIsIntermissionDescending] =
    useState(false);
  const [isInitialDescending, setIsInitialDescending] = useState(false);

  useEffect(() => {
    setWeather(getDailyWeather(new Date()));
  }, []);

  const autoSubmittedRoundRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const answerRef = useRef("");
  answerRef.current = answer;
  const rejectedGuessRef = useRef<string | null>(null);
  rejectedGuessRef.current = rejectedGuess;
  const [isEchoing, setIsEchoing] = useState(false);
  const rejectedGuessesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    rejectedGuessesRef.current.clear();
  }, [session?.currentRound]);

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
        activeCallsign?: string | null;
        playerId?: string | null;
        date: string;
        dayNumber: number;
        resetsAt?: string | null;
        prompts: PromptItem[];
        session: SessionState | null;
      };
      setIsLoggedIn(Boolean(data.isLoggedIn));
      setDisplayName(data.displayName ?? null);
      setActiveCallsign(data.activeCallsign ?? null);
      setPlayerId(data.playerId ?? null);
      setDate(data.date);
      setDayNumber(data.dayNumber);
      setResetsAt(data.resetsAt ?? null);
      setPrompts(data.prompts);
      setSession(data.session);
      if (data.session?.status === "completed") {
        setIsSurfaced(true);
        setExtraVisualDepth(0);
      } else {
        setIsSurfaced(false);
        setExtraVisualDepth((data.session?.currentRound ?? 0) * 50);
      }
      setIsSurfacing(false);
      setIsIntermissionDescending(false);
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
        getDescentAudio().setWeatherSoundsEnabled(merged.weatherSounds);
        getDescentAudio().setAmbientSoundsEnabled(merged.ambientSounds);
        getDescentAudio().setKeyboardSoundsEnabled(merged.keyboardSounds);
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
    async (value: string, isTimeout = false) => {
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

      const trimmed = value.trim();
      const normInput = trimmed.toLowerCase();
      const isConfirming = !!pendingConfirmation;

      // 0ms Client-side Instant Rejection for empty, single char, or repeat misses
      if (!isTimeout) {
        if (!trimmed || trimmed.length < 2) {
          playSfx("reject");
          setRejectedGuess(trimmed || "—");
          return;
        }

        if (!isConfirming && rejectedGuessesRef.current.has(normInput)) {
          playSfx("reject");
          setRejectedGuess(trimmed);
          return;
        }
      }

      setSubmitting(true);
      setIsEchoing(true);
      playSfx(trimmed ? "submit" : "submit_soft");

      try {
        const res = await fetch("/api/check-answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date,
            runId: session.runId,
            promptId: currentPrompt.id,
            answer: value,
            confirmCorrections: isConfirming ? false : settings.answerCorrections,
            isTimeout,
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
          submittedAnswer?: string;
          roundIndex: number;
          promptId: string;
          matchedCanonical?: string | null;
          tier: TierId;
          score: number;
          totalScore: number;
          currentRound: number;
          roundExpiresAt: number | null;
          completed: boolean;
        };

        if (data.rejected) {
          playSfx("reject");
          if (normInput) {
            rejectedGuessesRef.current.add(normInput);
          }
          setRejectedGuess(data.submittedAnswer || value);
          setPendingConfirmation(null);
          if (settings.clearRejected) setAnswer("");
          setTimeout(() => inputRef.current?.focus(), 30);
          return;
        }

        if (data.needsConfirmation && data.suggestedCanonical) {
          setRejectedGuess(null);
          setPendingConfirmation({
            typed: data.submittedAnswer || value,
            suggested: data.suggestedCanonical,
          });
          setAnswer(data.suggestedCanonical);
          playSfx("correction");
          setTimeout(() => inputRef.current?.focus(), 30);
          return;
        }

        setRejectedGuess(null);
        setPendingConfirmation(null);

        const result: RoundResult = {
          roundIndex: data.roundIndex,
          promptId: data.promptId,
          submittedAnswer: data.submittedAnswer ?? value,
          matchedCanonical: data.matchedCanonical ?? null,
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
          // Fast Rare+ Speed-Burst (00:42 Parity)
          const isFastSubmission =
            session.roundExpiresAt !== null &&
            session.roundExpiresAt - Date.now() >=
              GAME_CONFIG.PROMPT_DURATION_MS - 5000;
          const isHighTier =
            data.tier === "rare" ||
            data.tier === "deepcut" ||
            data.tier === "krillion";

          if (isFastSubmission && isHighTier) {
            setSpeedBurst({ tier: data.tier, triggerId: Date.now() });
            playSfx("fast_burst");
          }

          const label = data.matchedCanonical ?? data.submittedAnswer ?? value;
          setDescendingAnswer({ text: label, tier: data.tier });
          setLastScoreAdded(data.score);
          setKrillMotion("descending");
          playSfx("sink");
          const descentDuration = data.tier === "krillion" ? 3600 : 2800;
          setTimeout(() => {
            setDescendingAnswer(null);
            setLastScoreAdded(null);
            setKrillMotion("idle");
            playTierSfx(data.tier);
            setPendingReveal({ result, isFinal: data.completed });
          }, descentDuration);
        }
      } finally {
        setIsEchoing(false);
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
      pendingReveal ||
      isSurfacing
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
        setDescentCountdown((prev) => {
          if (prev !== dSec && dSec > 0 && dSec <= 3) {
            playSfx("countdown_ping");
          }
          return dSec;
        });
        setSecondsLeft(GAME_CONFIG.PROMPT_DURATION_SECONDS);
        setTimerProgress(1);
        return;
      }

      setDescentCountdown((prev) => {
        if (prev > 0) {
          setTimeout(() => inputRef.current?.focus(), 40);
        }
        return 0;
      });
      setTimerProgress(
        Math.max(0, Math.min(1, remainingMs / GAME_CONFIG.PROMPT_DURATION_MS))
      );
      const sec = Math.ceil(remainingMs / 1000);
      setSecondsLeft((prev) => {
        if (sec !== prev && sec <= 5 && sec > 0) {
          playSfx("urgent_tick");
        }
        return sec;
      });

      if (remainingMs <= 0 && autoSubmittedRoundRef.current !== round) {
        autoSubmittedRoundRef.current = round;
        const fallback =
          inputRef.current?.value?.trim() ||
          answerRef.current?.trim() ||
          rejectedGuessRef.current?.trim() ||
          "";
        void submitAnswer(fallback, true);
      }
    };

    tick();
    const id = setInterval(tick, 50);
    return () => clearInterval(id);
  }, [session, pendingReveal, submitAnswer]);

  const handleAdvanceFromReveal = useCallback(() => {
    if (!pendingReveal) return;
    autoSubmittedRoundRef.current = null;
    setAnswer("");
    setRejectedGuess(null);
    if (pendingReveal.isFinal) {
      setPendingReveal(null);
      setIsSurfacing(true);
      setKrillMotion("ascending");
      playSfx("surface");
      playSfx("ascend");

      const startDepth = totalDepth + extraVisualDepth;
      setSurfacingDepth(startDepth);
      const surfacingDuration = 3200;
      const startTime = performance.now();
      const interval = setInterval(() => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1, elapsed / surfacingDuration);
        const curr = Math.round(startDepth * (1 - Math.pow(progress, 1.6)));
        setSurfacingDepth(curr);
        if (progress >= 1) {
          clearInterval(interval);
          setSurfacingDepth(0);
        }
      }, 30);

      setTimeout(() => {
        clearInterval(interval);
        setIsSurfacing(false);
        setIsSurfaced(true);
        setKrillMotion("idle");
        setSurfacingDepth(null);
        playSfx("game_end");
      }, 3300);
    } else {
      playSfx("descend");
      setKrillMotion("descending");
      setPendingReveal(null);
      setRejectedGuess(null);
      setExtraVisualDepth((prev) => prev + 50);

      const nextExpiresAt =
        Date.now() +
        GAME_CONFIG.DESCENT_COUNTDOWN_MS +
        GAME_CONFIG.PROMPT_DURATION_MS;
      setSession((prev) =>
        prev ? { ...prev, roundExpiresAt: nextExpiresAt } : null
      );

      void fetch("/api/dive/next-round", { method: "POST" }).catch(() => {});

      setTimeout(() => {
        setKrillMotion("idle");
        setDescentCountdown(0);
        inputRef.current?.focus();
      }, GAME_CONFIG.DESCENT_COUNTDOWN_MS);
    }
  }, [pendingReveal]);

  const handleBeginDescent = async () => {
    setIsInitialDescending(true);
    setKrillMotion("descending");
    void getDescentAudio().unlock();
    playSfx("begin");
    playSfx("descend");

    try {
      const res = await fetch("/api/dive/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date }),
      });
      if (!res.ok) throw new Error("Failed to start dive");
      const data = (await res.json()) as SessionState;
      setSession(data);
      setTimeout(() => inputRef.current?.focus(), 80);
    } catch (err) {
      console.error("Failed to start dive session:", err);
    } finally {
      setIsInitialDescending(false);
      setKrillMotion("idle");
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


  if (error) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center bg-abyss p-6 text-center">
        <p className="text-2xl text-lumen-pink mb-2">{error}</p>
        <p className="text-lg text-drift">{t("game.loadErrorHint")}</p>
      </main>
    );
  }

  const totalScore = session?.totalScore ?? 0;
  const totalDepth = totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
  const visualDepth = totalDepth + extraVisualDepth;
  const displayDepth =
    isSurfacing && surfacingDepth !== null ? surfacingDepth : visualDepth;
  const currentPrompt =
    session?.status === "active" ? prompts[session.currentRound] : null;
  const isLanding = !session && !isInitialDescending;
  const isTypingStage =
    session?.status === "active" &&
    !pendingReveal &&
    !descendingAnswer &&
    !isSurfacing &&
    !isSurfaced &&
    !isIntermissionDescending &&
    !isInitialDescending &&
    descentCountdown === 0 &&
    Boolean(currentPrompt);
  const lowTimeUrgent = isTypingStage && secondsLeft <= 5 && secondsLeft > 0;

  // Immediately focus the answer input whenever isTypingStage becomes active
  useEffect(() => {
    if (isTypingStage) {
      inputRef.current?.focus();
      const t1 = setTimeout(() => inputRef.current?.focus(), 25);
      const t2 = setTimeout(() => inputRef.current?.focus(), 80);
      const t3 = setTimeout(() => inputRef.current?.focus(), 200);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
        clearTimeout(t3);
      };
    }
  }, [isTypingStage, session?.currentRound]);
  const hasKrillion = Boolean(
    session?.results.some((r) => r.tier === "krillion") ||
    pendingReveal?.result.tier === "krillion" ||
    descendingAnswer?.tier === "krillion" ||
    lastTier === "krillion"
  );

  const isResultsShown =
    !isLanding && session?.status === "completed" && isSurfaced;

  return (
    <main className="flex-1 flex flex-col min-h-screen relative bg-abyss overflow-hidden select-none">
      <OceanCanvas
        targetDepth={isSurfaced || isSurfacing ? 0 : visualDepth}
        isLanding={isLanding || isSurfaced}
        isSurfacing={isSurfacing}
        speedBurst={speedBurst}
        lowPower={settings.lowPower}
        isTypingStage={isTypingStage}
        lowTimeUrgent={lowTimeUrgent}
        lastTier={lastTier}
        descendingAnswer={descendingAnswer}
        showLandingLine={Boolean(pendingReveal)}
        roundStartDepth={
          pendingReveal
            ? Math.max(0, visualDepth - pendingReveal.result.score * 10)
            : descendingAnswer
              ? Math.max(0, visualDepth - (session?.results[session.results.length - 1]?.score ?? 0) * 10)
              : visualDepth
        }
        krillMotion={krillMotion}
        hasKrillion={hasKrillion}
        blurred={isResultsShown}
      />

      {!settings.lowPower && <div className="crt-scanlines fixed inset-0 z-40" />}

      {/* Top Corner Pixel Controls */}
      <button
        type="button"
        aria-label={t("game.openMenuAria")}
        onClick={() => setSettingsOpen(true)}
        className="fixed top-4 left-4 z-50 w-9 h-9 bg-[#2c3b50]/90 border border-line hover:border-lumen-cyan text-drift-light flex items-center justify-center cursor-pointer"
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
          aria-label={muted ? t("game.unmuteAria") : t("game.muteAria")}
          className="w-9 h-9 bg-[#2c3b50]/90 border border-line hover:border-lumen-cyan text-drift-light flex items-center justify-center cursor-pointer"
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

        <NotificationBell isLoggedIn={isLoggedIn} />

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label={t("game.openSettingsAria")}
          className="w-9 h-9 bg-[#2c3b50]/90 border border-line hover:border-lumen-cyan text-drift-light flex items-center justify-center cursor-pointer"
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
                textShadow:
                  "2px 0 0 #ffffff, -1px 0 0 #ffffff, 0 1px 0 #ffffff, -5px 4px 0 #ff4d7d, 6px -4px 0 #4de3ff",
              }}
            >
              {t("common.appName")}
            </h1>
            <p
              className={`text-3xl sm:text-4xl tracking-[0.28em] mt-4 ${
                weather?.isNight
                  ? "text-lumen-cyan drop-shadow-[0_0_8px_rgba(77,227,255,0.45)]"
                  : weather?.isGoldenHour || weather?.precipitation === "storm" || weather?.precipitation === "blizzard"
                    ? "text-foam drop-shadow-[0_1px_3px_rgba(5,10,20,0.9)]"
                    : "text-[#35c8f0] drop-shadow-[0_2px_0_rgba(24,78,108,0.55)]"
              }`}
            >
              {t("landing.dailyDiveTitle")}
            </p>
            <p
              className={`text-xl sm:text-2xl mt-2.5 tracking-wide ${
                weather?.isNight
                  ? "text-drift-colorblind"
                  : weather?.isGoldenHour || weather?.precipitation === "storm" || weather?.precipitation === "blizzard"
                    ? "text-foam drop-shadow-[0_1px_3px_rgba(5,10,20,0.9)]"
                    : "text-line"
              }`}
            >
              {t("landing.subtitle")}
            </p>
          </div>

          <div className="w-full mt-auto pt-40 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setHowToPlayOpen((v) => !v)}
                className="px-3 py-1 bg-abyss/75 border border-line text-sm tracking-[0.2em] text-foam hover:border-lumen-cyan cursor-pointer"
              >
                {howToPlayOpen ? t("landing.howToPlayOpen") : t("landing.howToPlayClosed")}
              </button>
              <Link
                href="/privacy"
                className="px-3 py-1 bg-abyss/75 border border-line text-sm tracking-[0.2em] text-drift hover:text-foam hover:border-lumen-cyan"
              >
                {t("nav.privacy")}
              </Link>
            </div>
            {howToPlayOpen && (
              <div className="mt-1 bg-surface/95 border border-line p-4 text-base text-drift-colorblind leading-relaxed">
                {t("landing.howToPlayBody")}
              </div>
            )}

            <button
              type="button"
              onClick={handleBeginDescent}
              disabled={loading || isInitialDescending}
              className="w-full py-5 bg-surface/90 border-2 border-lumen-pink hover:border-lumen-cyan text-2xl sm:text-3xl tracking-[0.28em] text-lumen-pink hover:text-foam hover:bg-shallow shadow-[0_0_24px_rgba(255,93,143,0.35)] hover:shadow-[0_0_28px_rgba(77,227,255,0.4)] cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
            >
              {loading ? t("landing.preparingDive") : t("landing.beginDescent")}
            </button>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-sm tracking-[0.2em] text-drift-light">
                {t("landing.dailyDiveLabel")} <span className="text-lumen-cyan drop-shadow-[0_0_8px_rgba(77,227,255,0.45)]">#{dayNumber}</span>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {isLoggedIn ? (
                  <Link
                    href="/leaderboards"
                    className="px-3.5 py-1.5 bg-surface/90 border border-line hover:border-lumen-cyan text-sm tracking-[0.18em] text-[#93a7c8] hover:text-foam"
                  >
                    {t("nav.leaderboards")}
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled
                    title={t("landing.loginForLeaderboards")}
                    className="px-3.5 py-1.5 bg-[#060c16]/80 border border-[#1b2537] text-sm tracking-[0.18em] text-[#4d5f7a] cursor-not-allowed opacity-50"
                  >
                    {t("nav.leaderboards")}
                  </button>
                )}
                <Link
                  href="/archive"
                  className="px-3.5 py-1.5 bg-surface/90 border border-line hover:border-lumen-cyan text-sm tracking-[0.18em] text-[#93a7c8] hover:text-foam"
                >
                  {t("nav.archive")}
                </Link>
                <Link
                  href="/unlimited"
                  className="px-3.5 py-1.5 bg-surface/90 border border-line hover:border-lumen-cyan text-sm tracking-[0.18em] text-[#93a7c8] hover:text-foam"
                >
                  {t("nav.unlimited")}
                </Link>
                <Link
                  href="/crew"
                  className="px-3.5 py-1.5 bg-surface/90 border border-line hover:border-lumen-cyan text-sm tracking-[0.18em] text-[#93a7c8] hover:text-foam"
                >
                  {t("nav.flotilla")}
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Active Dive, Tier Reveal & Surfacing Views */}
      {!isLanding && (!isSurfaced || pendingReveal || descendingAnswer || isSurfacing || isIntermissionDescending || isInitialDescending) && (
        <div className="flex-1 flex flex-col items-center justify-between w-full max-w-2xl mx-auto px-4 py-4 z-10">
          {/* Top HUD */}
          <header className="w-full flex items-start justify-between px-10">
            <div className="bg-surface/90 border border-line px-4 py-1.5">
              <div className="text-xs uppercase tracking-widest text-drift">
                {t("game.depth")}
              </div>
              <div className="text-2xl text-lumen-cyan leading-none">
                {formatter.depth(displayDepth)}
              </div>
            </div>

            {/* 7-Round Progress Squares with pulsing red active square */}
            <div className="flex flex-col items-center gap-1 pt-1">
              <div className="flex items-center gap-1.5">
                {prompts.map((p, idx) => {
                  const done = session?.results?.[idx];
                  const isCurrent =
                    session?.status === "active" &&
                    !pendingReveal &&
                    idx === session?.currentRound;
                  return (
                    <div
                      key={p.id}
                      className={`w-4 h-4 border transition-transform ${
                        isCurrent || (isInitialDescending && idx === 0)
                          ? "border-lumen-pink bg-lumen-pink animate-pulse scale-125 shadow-[0_0_10px_#ff5d8f]"
                          : "border-line"
                      }`}
                      style={
                        isCurrent || (isInitialDescending && idx === 0)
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
              <div className="text-xs tracking-[0.2em] text-drift">
                {pendingReveal?.isFinal
                  ? t("game.diveComplete")
                  : t("game.promptProgress", {
                      current: (session?.currentRound ?? 0) + 1,
                      total: prompts.length,
                    })}
              </div>
            </div>

            <div className="bg-surface/90 border border-line px-4 py-1.5 text-right">
              <div className="text-xs uppercase tracking-widest text-drift">
                {t("game.score")}
              </div>
              <div className="text-2xl text-lumen-pink leading-none flex items-center justify-end gap-2">
                <span>{totalScore}</span>
                {descendingAnswer && lastScoreAdded !== null && lastScoreAdded > 0 && (
                  <span className="text-base text-krillion animate-pulse">
                    +{lastScoreAdded}
                  </span>
                )}
              </div>
            </div>
          </header>

          {/* Center Stage */}
          <section className="w-full max-w-xl my-auto py-6">
            {/* Tier Reveal Screen with Angler Fish Lantern Glow + Dashed Tier Line */}
            {descendingAnswer ? (
              <div className="h-48" />
            ) : isSurfacing ? (
              <div className="flex flex-col items-center justify-center py-16 gap-6 pointer-events-none">
                <div className="text-sm tracking-[0.35em] text-drift-light uppercase animate-pulse font-mono">
                  {t("game.checkingResult")}
                </div>
                <div className="relative w-16 h-16 flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full bg-lumen-pink/20 blur-xl animate-ping" />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={ASSETS.tiers.krillion}
                    alt="Pulsing Krill"
                    className="w-12 h-12 object-contain animate-bounce"
                  />
                </div>
              </div>
            ) : pendingReveal ? (
              <div className="relative flex flex-col items-center text-center gap-4 py-8">
                {(() => {
                  const r = pendingReveal.result;
                  const isMiss = r.tier === "miss";
                  const info = r.tier === "miss" ? null : TIERS[r.tier];
                  const tierColor = info ? info.cssVar : "#7d93b8";
                  const feedback = getLocalizedRevealFeedback(
                    messages,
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
                            : r.tier === "tooclever"
                              ? ASSETS.tiers.tooclever
                              : r.tier === "plankton"
                                ? ASSETS.tiers.plankton
                                : null;

                  return (
                    <>
                      <div className="relative flex flex-col items-center mb-1">
                        <div
                          className="w-40 h-40 rounded-full flex items-center justify-center relative"
                          style={{
                            background: `radial-gradient(circle, ${info ? info.color : "#7d93b8"}55 0%, ${info ? info.color : "#7d93b8"}22 45%, rgba(5,10,20,0) 72%)`,
                          }}
                        >
                          {/* Rising micro-bubbles around glowing creature */}
                          <div className="absolute inset-0 pointer-events-none overflow-hidden">
                            <span className="absolute bottom-2 left-6 w-2 h-2 rounded-full border border-white/60 animate-bounce" style={{ animationDuration: "2.4s" }} />
                            <span className="absolute top-3 right-8 w-1.5 h-1.5 rounded-full border border-white/50 animate-bounce" style={{ animationDuration: "1.8s" }} />
                            <span className="absolute top-8 left-8 w-2.5 h-2.5 rounded-full border border-white/70 animate-bounce" style={{ animationDuration: "2.8s" }} />
                          </div>

                          {tierSprite ? (
                            <img
                              src={tierSprite}
                              alt={messages.tiers[r.tier].name}
                              className="w-24 h-24 object-contain animate-float-bob"
                              style={{
                                filter: `drop-shadow(0 0 14px ${info ? info.color : "#7d93b8"}) drop-shadow(0 0 28px ${info ? info.color : "#7d93b8"}bb)`,
                              }}
                            />
                          ) : (
                            <div className="w-6 h-6 rounded-full bg-[#3d4f6e] shadow-[0_0_16px_#3d4f6e]" />
                          )}
                        </div>
                      </div>

                      <h2
                        className="text-5xl sm:text-6xl tracking-[0.28em] font-bold"
                        style={{
                          color: tierColor,
                          textShadow: `0 0 24px ${tierColor}`,
                        }}
                      >
                        {isMiss ? t("game.nothingLanded") : messages.tiers[r.tier].name.toUpperCase()}
                      </h2>

                      <div className="text-3xl text-foam font-medium tracking-wide">
                        {isMiss
                          ? r.submittedAnswer?.trim()
                            ? `“${r.submittedAnswer.trim()}”`
                            : "—"
                          : `“${r.matchedCanonical ?? r.submittedAnswer}”`}
                      </div>

                      <div className="text-2xl tracking-wider">
                        <span style={{ color: tierColor }}>
                          +{r.score} {t("game.pointsSuffix")}
                        </span>
                        {!isMiss && (
                          <span className="text-drift-light">
                            {" "}
                            · {t("game.sinkMeters", { meters: formatter.number(r.score * 10) })}
                          </span>
                        )}
                      </div>

                      <p className="text-lg sm:text-xl text-drift-colorblind tracking-wide">
                        {feedback.motivation}
                      </p>
                      {!isMiss && (
                        <p className="text-base text-drift tracking-wide max-w-lg">
                          {feedback.fact}
                        </p>
                      )}

                      <button
                        type="button"
                        onClick={handleAdvanceFromReveal}
                        className={
                          pendingReveal.isFinal
                            ? "mt-4 px-10 py-3 bg-surface/90 border-2 border-lumen-pink hover:border-lumen-cyan text-xl tracking-[0.25em] text-lumen-pink hover:text-lumen-cyan hover:bg-shallow shadow-[0_0_24px_rgba(255,93,143,0.4)] cursor-pointer transition-all"
                            : "mt-4 px-10 py-3 bg-surface/90 border-2 border-lumen-cyan hover:border-lumen-pink text-xl tracking-[0.25em] text-foam hover:bg-shallow shadow-[0_0_20px_rgba(77,227,255,0.28)] hover:shadow-[0_0_24px_rgba(255,93,143,0.4)] cursor-pointer transition-all"
                        }
                      >
                        {pendingReveal.isFinal ? t("game.surface") : t("game.descend")}
                      </button>
                    </>
                  );
                })()}
              </div>
            ) : session?.status === "active" && currentPrompt ? (
              <div className="flex flex-col gap-5">
                <div className="bg-surface/90 border border-line p-6 text-center">
                  <div className="flex items-center justify-center gap-3 mb-2 flex-wrap">
                    <p className="text-sm tracking-[0.25em] text-lumen-pink">
                      {t("game.promptProgress", {
                        current: session.currentRound + 1,
                        total: prompts.length,
                      })}
                    </p>
                    {currentPrompt.category && (
                      <span className="px-2.5 py-0.5 text-xs font-mono tracking-[0.15em] uppercase rounded border border-lumen-cyan/40 bg-lumen-cyan/10 text-lumen-cyan">
                        {currentPrompt.category}
                      </span>
                    )}
                  </div>
                  <h1 className="text-3xl sm:text-4xl text-foam leading-snug">
                    {currentPrompt.text}
                  </h1>
                  <p className="text-sm text-drift mt-3 tracking-widest">
                    {t("game.rarerSinkDeeper")}
                  </p>
                </div>

                {descentCountdown > 0 ? (
                  <div className="flex items-center justify-center py-6">
                    <div className="bg-surface/95 border border-line px-7 py-3 text-xl tracking-[0.18em] text-drift-light shadow-[0_0_24px_rgba(0,0,0,0.65)]">
                      {t("game.descendingClockStarts")}{" "}
                      <span className="text-lumen-cyan text-2xl font-bold">
                        {descentCountdown}
                      </span>
                    </div>
                  </div>
                ) : (
                  <>

                {rejectedGuess && !pendingConfirmation && (
                  <div className="text-center text-lg text-lumen-pink tracking-wide animate-shake select-none">
                    {t("game.noEcho", { guess: rejectedGuess })}
                  </div>
                )}

                {pendingConfirmation && (
                  <div className="flex flex-col items-center justify-center text-center py-2.5 px-6 mx-auto bg-[#0a1628]/85 rounded-2xl border border-[#1f375a] shadow-[0_4px_24px_rgba(0,0,0,0.65)] backdrop-blur-md select-none -mb-2">
                    <div className="text-2xl sm:text-3xl tracking-[0.08em] flex items-center justify-center">
                      <span className="text-drift-colorblind">&ldquo;{pendingConfirmation.typed}&rdquo;</span>
                      <span className="text-drift mx-2.5">→</span>
                      <span className="text-lumen-cyan font-bold">&ldquo;{pendingConfirmation.suggested}&rdquo;</span>
                    </div>
                    <div className="text-xs sm:text-sm tracking-[0.2em] text-drift mt-0.5 font-mono-ui">
                      {t("game.submitToConfirm")}
                    </div>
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
                        ? "border-lumen-pink text-lumen-pink"
                        : "border-lumen-cyan text-lumen-cyan"
                    } bg-abyss/90`}
                  >
                    {secondsLeft}
                  </div>
                  <div className="flex-1 flex flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        ref={inputRef}
                        type="text"
                        autoFocus
                        value={answer}
                        onKeyDown={(e) => {
                          if (e.key === "Backspace" || e.key.length === 1) {
                            playSfx("keystroke");
                          }
                        }}
                        onChange={(e) => {
                          setAnswer(e.target.value);
                          if (rejectedGuess) setRejectedGuess(null);
                          if (pendingConfirmation) {
                            setPendingConfirmation(null);
                          }
                        }}
                        placeholder={isEchoing ? t("game.echoing") : t("game.typeOneAnswer")}
                        className={`flex-1 bg-abyss/90 border-2 px-4 py-3 text-2xl text-foam placeholder:text-drift/60 focus:outline-none transition-all ${
                          isEchoing
                            ? "border-white animate-echo-pulse text-lumen-cyan"
                            : "border-lumen-cyan"
                        }`}
                      />
                      <button
                        type="submit"
                        disabled={submitting}
                        className={`px-6 py-3 text-abyss text-2xl tracking-widest cursor-pointer transition-all ${
                          isEchoing
                            ? "bg-lumen-cyan shadow-[0_0_20px_#4de3ff] animate-pulse"
                            : "bg-lumen-pink hover:opacity-90 disabled:opacity-50"
                        }`}
                      >
                        {isEchoing ? t("game.echoButton") : t("game.diveButton")}
                      </button>
                    </div>
                    <div className="w-full h-1 bg-shallow overflow-hidden">
                      <div
                        className="h-full bg-lumen-cyan transition-[width] duration-75"
                        style={{ width: `${timerProgress * 100}%` }}
                      />
                    </div>
                  </div>
                </form>
              </>
            )}
          </div>
        ) : null}
          </section>

          <footer className="text-sm text-drift/70 tracking-widest">
            {t("common.tagline")}
          </footer>
        </div>
      )}

      {/* Completed Daily Dive Results Screen (only shown after surfacing) */}
      {!isLanding && session && session.status === "completed" && isSurfaced && (
        <div className="fixed inset-0 z-20 flex flex-col items-center justify-start overflow-y-auto px-4 py-8 sm:py-12 bg-abyss/60 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-2xl my-auto animate-slide-up-fade">
            <ResultsLog
              mode="daily"
              titleLabel={`DAILY DIVE #${dayNumber}`}
              displayName={displayName}
              activeCallsign={activeCallsign}
              diveDate={date}
              resetsAt={resetsAt}
              totalScore={totalScore}
              results={session.results}
              prompts={prompts}
              revealed={revealed}
              shareLink={settings.shareLink}
              isLoggedIn={isLoggedIn}
              isOwnGame={true}
              hasPlayedToday={session.status === "completed"}
              playerId={playerId}
              onDailyReset={() => {
                setIsSurfaced(false);
                setIsSurfacing(false);
                setExtraVisualDepth(0);
                setIsIntermissionDescending(false);
                void loadToday();
              }}
            />
            <footer className="text-center text-sm text-drift/70 tracking-widest mt-6">
              {t("common.tagline")}
            </footer>
          </div>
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
