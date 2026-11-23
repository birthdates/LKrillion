"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ASSETS, GAME_CONFIG, TIERS, TierId } from "@/lib/game/constants";
import { getDescentAudio, playSfx, playTierSfx } from "@/lib/media/sfx";
import OceanCanvas, { DescendingAnswerVisual } from "@/components/OceanCanvas";
import ResultsLog, { RevealLogItem } from "@/components/ResultsLog";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";
import BountyBoard from "@/components/BountyBoard";
import TierRevealVfx from "@/components/TierRevealVfx";
import { UserBountyItem } from "@/lib/game/bounties";
import { formatCallsignLabel } from "@/lib/game/callsigns";
import { useI18n } from "@/lib/i18n/I18nProvider";
import { getLocalizedRevealFeedback } from "@/lib/i18n";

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

interface UnlimitedSession {
  runId: string;
  status: "active" | "completed";
  currentRound: number;
  roundExpiresAt: number | null;
  totalScore: number;
  results: RoundResult[];
}

export default function UnlimitedPage() {
  const { messages, t, formatter } = useI18n();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prompts, setPrompts] = useState<PromptItem[]>([]);
  const [session, setSession] = useState<UnlimitedSession | null>(null);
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
  const [answerCorrections, setAnswerCorrections] = useState(true);
  const [clearRejected, setClearRejected] = useState(false);
  const [shareLink, setShareLink] = useState(false);
  const [lowPower, setLowPower] = useState(false);
  const [revealed, setRevealed] = useState<RevealLogItem[] | null>(null);
  const [descendingAnswer, setDescendingAnswer] =
    useState<DescendingAnswerVisual | null>(null);
  const [krillMotion, setKrillMotion] = useState<
    "idle" | "descending" | "ascending"
  >("idle");
  const [lastTier, setLastTier] = useState<TierId | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [activeCallsign, setActiveCallsign] = useState<string | null>(null);
  const [extraVisualDepth, setExtraVisualDepth] = useState(0);
  const [isSurfacing, setIsSurfacing] = useState(false);
  const [isSurfaced, setIsSurfaced] = useState(false);
  const [surfacingDepth, setSurfacingDepth] = useState<number | null>(null);
  const [speedBurst, setSpeedBurst] = useState<{
    tier: TierId;
    triggerId: number;
  } | null>(null);
  const [isIntermissionDescending, setIsIntermissionDescending] =
    useState(false);
  const [isInitialDescending, setIsInitialDescending] = useState(false);

  // Daily Bounties state
  const [bounties, setBounties] = useState<UserBountyItem[]>([]);
  const [hasRerolledToday, setHasRerolledToday] = useState(false);
  const [lifetimeBounties, setLifetimeBounties] = useState(0);
  const [loadingReroll, setLoadingReroll] = useState<number | null>(null);
  const [bountyToast, setBountyToast] = useState<{ title: string } | null>(null);
  const [callsignToast, setCallsignToast] = useState<string | null>(null);

  const fetchBounties = useCallback(async () => {
    try {
      const res = await fetch("/api/bounties", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setBounties(json.bounties || []);
        setHasRerolledToday(Boolean(json.hasRerolledToday));
        setLifetimeBounties(json.lifetimeBounties || 0);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleReroll = async (bountyIndex: number) => {
    setLoadingReroll(bountyIndex);
    try {
      const res = await fetch("/api/bounties/reroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bountyIndex }),
      });
      if (res.ok) {
        const json = await res.json();
        setBounties(json.bounties || []);
        setHasRerolledToday(Boolean(json.hasRerolledToday));
        setLifetimeBounties(json.lifetimeBounties || 0);
      }
    } finally {
      setLoadingReroll(null);
    }
  };

  useEffect(() => {
    void fetchBounties();
  }, [fetchBounties]);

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

  useEffect(() => {
    try {
      const saved = localStorage.getItem("lkrillion-settings");
      if (saved) {
        const parsed = JSON.parse(saved) as {
          answerCorrections?: boolean;
          clearRejected?: boolean;
          shareLink?: boolean;
          lowPower?: boolean;
          weatherSounds?: boolean;
          ambientSounds?: boolean;
          keyboardSounds?: boolean;
        };
        if (typeof parsed.answerCorrections === "boolean")
          setAnswerCorrections(parsed.answerCorrections);
        if (typeof parsed.clearRejected === "boolean")
          setClearRejected(parsed.clearRejected);
        if (typeof parsed.shareLink === "boolean")
          setShareLink(parsed.shareLink);
        if (typeof parsed.lowPower === "boolean") setLowPower(parsed.lowPower);
        if (typeof parsed.weatherSounds === "boolean")
          getDescentAudio().setWeatherSoundsEnabled(parsed.weatherSounds);
        if (typeof parsed.ambientSounds === "boolean")
          getDescentAudio().setAmbientSoundsEnabled(parsed.ambientSounds);
        if (typeof parsed.keyboardSounds === "boolean")
          getDescentAudio().setKeyboardSoundsEnabled(parsed.keyboardSounds);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetch("/api/account")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (d: { user?: { displayName?: string | null; activeCallsign?: string | null } | null } | null) => {
          setIsLoggedIn(Boolean(d?.user));
          setDisplayName(d?.user?.displayName ?? null);
          setActiveCallsign(d?.user?.activeCallsign ?? null);
        }
      )
      .catch(() => {
        setIsLoggedIn(false);
      })
      .finally(() => {
        setAuthChecked(true);
      });
  }, []);

  const startUnlimited = useCallback(async (forceNew = false) => {
    setLoading(true);
    setIsInitialDescending(true);
    setKrillMotion("descending");
    setError(null);
    setRevealed(null);
    setPendingReveal(null);
    setPendingConfirmation(null);
    setRejectedGuess(null);
    setExtraVisualDepth(0);
    setIsSurfaced(false);
    setIsSurfacing(false);
    setSurfacingDepth(null);
    setIsIntermissionDescending(false);
    autoSubmittedRoundRef.current = null;

    try {
      void getDescentAudio().unlock();
      playSfx("begin");
      playSfx("descend");

      const startPromise = fetch("/api/unlimited/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceNew }),
      }).then(async (res) => {
        const data = (await res.json()) as {
          error?: string;
          displayName?: string | null;
          prompts?: PromptItem[];
          session?: UnlimitedSession;
        };
        if (!res.ok) {
          throw new Error(data.error ?? messages.api.unlimitedStartFailed);
        }
        return data;
      });

      const animTimer = new Promise((resolve) => setTimeout(resolve, 1300));
      const [data] = await Promise.all([startPromise, animTimer]);

      if (data.displayName !== undefined) {
        setDisplayName(data.displayName ?? null);
      }
      setPrompts(data.prompts ?? []);
      setSession(data.session ?? null);
      setIsInitialDescending(false);
      setKrillMotion("idle");
      setTimeout(() => inputRef.current?.focus(), 80);
    } catch (e) {
      setError(e instanceof Error ? e.message : messages.api.unlimitedStartFailed);
      setIsInitialDescending(false);
      setKrillMotion("idle");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.status !== "completed") return;
    fetch(`/api/unlimited/reveal?runId=${encodeURIComponent(session.runId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { prompts?: RevealLogItem[] } | null) => {
        if (d?.prompts) setRevealed(d.prompts);
      })
      .catch(() => {});
  }, [session?.status, session?.runId]);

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
        const res = await fetch("/api/unlimited/check-answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            runId: session.runId,
            promptId: currentPrompt.id,
            answer: value,
            confirmCorrections: isConfirming ? false : answerCorrections,
            isTimeout,
          }),
        });
        if (!res.ok) return;

        const data = (await res.json()) as {
          rejected?: boolean;
          needsConfirmation?: boolean;
          suggestedCanonical?: string;
          submittedAnswer?: string;
          roundIndex: number;
          promptId: string;
          matchedCanonical: string | null;
          tier: TierId;
          score: number;
          totalScore: number;
          currentRound: number;
          roundExpiresAt: number | null;
          completed: boolean;
          bountyCompleted?: { title: string; targetValue: number } | null;
          newlyUnlockedCallsigns?: string[];
        };

        if (data.rejected) {
          playSfx("reject");
          if (normInput) {
            rejectedGuessesRef.current.add(normInput);
          }
          setRejectedGuess(data.submittedAnswer || value);
          setPendingConfirmation(null);
          if (clearRejected) setAnswer("");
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

        if (data.bountyCompleted) {
          playSfx("bounty_complete");
          setBountyToast({ title: data.bountyCompleted.title });
          setTimeout(() => setBountyToast(null), 4000);
          void fetchBounties();
        }

        if (data.newlyUnlockedCallsigns && data.newlyUnlockedCallsigns.length > 0) {
          setCallsignToast(data.newlyUnlockedCallsigns[0]);
          setTimeout(() => setCallsignToast(null), 5000);
        }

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
          setKrillMotion("descending");
          playSfx("sink");
          const descentDuration = data.tier === "krillion" ? 3600 : 2800;
          setTimeout(() => {
            setDescendingAnswer(null);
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
    [session, submitting, pendingReveal, prompts, answerCorrections, clearRejected]
  );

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

      setTimeout(() => {
        setKrillMotion("idle");
        setDescentCountdown(0);
        inputRef.current?.focus();
      }, GAME_CONFIG.DESCENT_COUNTDOWN_MS);
    }
  }, [pendingReveal]);

  const totalScore = session?.totalScore ?? 0;
  const totalDepth = totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
  const visualDepth = totalDepth + extraVisualDepth;
  const displayDepth =
    isSurfacing && surfacingDepth !== null ? surfacingDepth : visualDepth;
  const currentPrompt =
    session?.status === "active" ? prompts[session.currentRound] : null;
  const isTypingStage =
    session?.status === "active" &&
    !pendingReveal &&
    !descendingAnswer &&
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

  const isResultsShown = Boolean(
    session && session.status === "completed" && isSurfaced && !pendingReveal
  );

  return (
    <main className="flex-1 flex flex-col items-center justify-between min-h-screen relative px-4 py-6 bg-abyss overflow-hidden select-none">
      {/* Bounty Completion Toast */}
      {bountyToast && (
        <div className="fixed top-16 z-50 animate-bounce bg-surface/95 border-2 border-lumen-cyan px-6 py-3 text-lg text-lumen-cyan font-bold shadow-[0_0_30px_rgba(77,227,255,0.6)]">
          {t("unlimited.bountyCompletedToast", { title: bountyToast.title })}
        </div>
      )}
      {callsignToast && (
        <div className="fixed top-28 z-50 animate-pulse bg-surface/95 border-2 border-krillion px-6 py-3 text-lg text-krillion font-bold uppercase shadow-[0_0_30px_rgba(255,209,102,0.6)]">
          {t("unlimited.callsignUnlockedToast", {
            callsign: formatCallsignLabel(callsignToast),
          })}
        </div>
      )}
      <OceanCanvas
        targetDepth={isSurfaced || isSurfacing ? 0 : visualDepth}
        isLanding={(!session && !isInitialDescending) || isSurfaced}
        isSurfacing={isSurfacing}
        speedBurst={speedBurst}
        lowPower={lowPower}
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
        activeCallsign={activeCallsign}
        blurred={isResultsShown}
      />

      {!lowPower && <div className="crt-scanlines fixed inset-0 z-40" />}

      <header className="w-full max-w-2xl flex items-center justify-between z-10">
        <Link
          href="/"
          className="px-3 py-1.5 bg-surface/90 border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-drift hover:text-foam"
        >
          {messages.unlimited.backDaily}
        </Link>
        <div className="text-center">
          <div
            className="text-3xl tracking-[0.2em] text-foam"
            style={{ textShadow: "-2px 2px 0 #ff4d7d, 2px -2px 0 #4de3ff" }}
          >
            {messages.nav.unlimited}
          </div>
          <div className="text-sm text-drift tracking-widest">
            {messages.unlimited.subtitle}
          </div>
        </div>
        <div className="bg-surface/90 border border-line px-4 py-1.5 text-right">
          <div className="text-xs text-drift">{messages.unlimited.depthScore}</div>
          <div className="text-xl text-lumen-cyan leading-none">
            {displayDepth > 0 ? formatter.depth(displayDepth, true) : formatter.depth(0)} ·{" "}
            <span className="text-lumen-pink">{formatter.number(totalScore)}</span>
          </div>
        </div>
      </header>

      <section className="w-full max-w-xl my-auto py-8 z-10">
        {!session && !isInitialDescending && (
          <div className="bg-surface/90 border-2 border-lumen-cyan p-8 text-center">
            <h1 className="text-3xl text-foam tracking-[0.2em] mb-2">
              {messages.unlimited.endlessTrench}
            </h1>
            <p className="text-lg text-drift mb-3">
              {messages.unlimited.endlessDesc}
            </p>
            <p className="text-sm text-lumen-cyan border border-lumen-cyan/40 bg-abyss/80 px-3 py-2 mb-6 tracking-wide">
              {messages.unlimited.unrankedNote}
            </p>
            {error && <p className="text-base text-lumen-pink mb-4">{error}</p>}
            {!authChecked ? (
              <div className="w-full py-4 bg-shallow border-2 border-line text-xl tracking-[0.25em] text-drift">
                {messages.unlimited.checkingAccount}
              </div>
            ) : !isLoggedIn ? (
              <a
                href="/api/auth/google?returnTo=/unlimited"
                className="w-full py-4 bg-shallow border-2 border-lumen-pink text-2xl tracking-[0.2em] text-foam hover:bg-line inline-flex items-center justify-center gap-3 transition-colors"
              >
                <PixelGoogleIcon size={24} />
                <span>{messages.unlimited.loginGoogle}</span>
              </a>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={() => void startUnlimited(false)}
                className="w-full py-4 bg-shallow border-2 border-lumen-cyan hover:border-lumen-pink text-2xl tracking-[0.25em] text-foam hover:bg-line shadow-[0_0_24px_rgba(77,227,255,0.22)] hover:shadow-[0_0_28px_rgba(255,93,143,0.4)] cursor-pointer disabled:opacity-50 transition-all active:scale-[0.98]"
              >
                {loading ? messages.unlimited.generatingPool : messages.unlimited.beginDive}
              </button>
            )}

            {/* Unlimited Bounty Board */}
            <div className="w-full flex justify-center mt-6">
              <BountyBoard
                bounties={bounties}
                hasRerolledToday={hasRerolledToday}
                lifetimeBounties={lifetimeBounties}
                isLoggedIn={isLoggedIn}
                onReroll={handleReroll}
                loadingReroll={loadingReroll}
              />
            </div>
          </div>
        )}

        {descendingAnswer && <div className="h-48" />}

        {isInitialDescending && (
          <div className="flex items-center justify-center py-20 pointer-events-none">
            <div className="bg-surface/95 border-2 border-lumen-cyan px-8 py-4 text-2xl tracking-[0.25em] text-foam shadow-[0_0_30px_rgba(77,227,255,0.35)] animate-pulse">
              {messages.unlimited.descendingPrompt1}
            </div>
          </div>
        )}

        {isIntermissionDescending && (
          <div className="flex items-center justify-center py-20 pointer-events-none">
            <div className="bg-surface/90 border border-lumen-cyan/60 px-8 py-3 text-xl tracking-[0.25em] text-lumen-cyan shadow-[0_0_24px_rgba(77,227,255,0.25)] animate-pulse">
              {messages.unlimited.descending50m}
            </div>
          </div>
        )}

        {isSurfacing && (
          <div className="flex flex-col items-center justify-center py-20 pointer-events-none animate-fade-in">
            <div className="relative flex flex-col items-center">
              <div className="w-24 h-24 rounded-full flex items-center justify-center relative mb-4">
                <div className="absolute inset-0 rounded-full bg-lumen-pink/20 animate-ping" />
                <img
                  src={ASSETS.tiers.krillion}
                  alt="Checking"
                  className="w-16 h-16 object-contain animate-pulse filter drop-shadow-[0_0_20px_#ff5d8f]"
                />
              </div>
              <div className="bg-surface/95 border-2 border-lumen-pink px-8 py-3 text-2xl tracking-[0.25em] text-lumen-pink shadow-[0_0_30px_rgba(255,93,143,0.35)] animate-pulse">
                {messages.game.checkingResult}
              </div>
            </div>
          </div>
        )}

        {!descendingAnswer && !isIntermissionDescending && pendingReveal && session && (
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

                      <TierRevealVfx tier={r.tier} lowPower={lowPower} />

                      {tierSprite ? (
                        <img
                          src={tierSprite}
                          alt={info ? info.name : "Miss"}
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
                    {isMiss
                      ? messages.game.nothingLanded
                      : messages.tiers[r.tier].name.toUpperCase()}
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
                      +{formatter.number(r.score)} {messages.game.pointsSuffix}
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
                    {pendingReveal.isFinal ? messages.game.surface : messages.game.descend}
                  </button>
                </>
              );
            })()}
          </div>
        )}

        {!pendingReveal &&
          session?.status === "active" &&
          currentPrompt && (
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-center gap-2">
                {prompts.map((p, idx) => {
                  const done = session.results[idx];
                  const isCurrent = idx === session.currentRound;
                  return (
                    <div
                      key={p.id}
                      className={`w-4 h-4 border transition-transform ${
                        isCurrent
                          ? "border-lumen-pink bg-lumen-pink animate-pulse scale-125 shadow-[0_0_10px_#ff5d8f]"
                          : "border-line"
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

              <div className="bg-surface/90 border border-line p-6 text-center">
                <div className="flex items-center justify-center gap-3 mb-2 flex-wrap">
                  <p className="text-sm tracking-[0.25em] text-lumen-pink">
                    {t("game.promptProgress", {
                      current: formatter.number(session.currentRound + 1),
                      total: formatter.number(prompts.length),
                    })}
                  </p>
                  {currentPrompt.category && (
                    <span className="px-2.5 py-0.5 text-xs tracking-[0.15em] uppercase rounded border border-lumen-cyan/40 bg-lumen-cyan/10 text-lumen-cyan">
                      {currentPrompt.category}
                    </span>
                  )}
                </div>
                <h2 className="text-3xl sm:text-4xl text-foam leading-snug">
                  {currentPrompt.text}
                </h2>
              </div>

              {descentCountdown > 0 ? (
                <div className="flex items-center justify-center py-6">
                  <div className="bg-surface/95 border border-line px-7 py-3 text-xl tracking-[0.18em] text-drift-light shadow-[0_0_24px_rgba(0,0,0,0.65)]">
                    {messages.game.descendingClockStarts}{" "}
                    <span className="text-lumen-cyan text-2xl font-bold">
                      {formatter.number(descentCountdown)}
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
                      <div className="text-xs sm:text-sm tracking-[0.2em] text-drift mt-0.5">
                        {messages.game.submitToConfirm}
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
                      {formatter.number(secondsLeft)}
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
                          placeholder={isEchoing ? messages.game.echoing : messages.game.typeOneAnswer}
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
                          {isEchoing ? messages.game.echoButton : messages.game.diveButton}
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
          )}
      </section>

      {/* Unlimited Results Modal Overlay */}
      {isResultsShown && session && (
        <div className="fixed inset-0 z-20 flex flex-col items-center justify-start overflow-y-auto px-4 py-8 sm:py-12 bg-abyss/55 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-2xl my-auto animate-slide-up-fade">
            <ResultsLog
              mode="unlimited"
              titleLabel={messages.nav.unlimited}
              displayName={displayName}
              activeCallsign={activeCallsign}
              totalScore={totalScore}
              results={session.results}
              prompts={prompts}
              revealed={revealed}
              shareLink={shareLink}
              isLoggedIn={isLoggedIn}
              isOwnGame={true}
              onPlayAgain={() => void startUnlimited(true)}
              playAgainLabel={loading ? messages.common.loading : messages.unlimited.playAgain}
            />
            <footer className="flex items-center justify-center gap-4 text-sm text-drift/70 tracking-widest mt-6">
              <span>{messages.unlimited.footerTagline}</span>
              <Link href="/leaderboards" className="hover:text-lumen-cyan">
                {messages.nav.leaderboards}
              </Link>
              <Link href="/crew" className="hover:text-lumen-cyan">
                {messages.nav.flotilla}
              </Link>
              <Link href="/account" className="hover:text-lumen-cyan">
                {messages.nav.myLkrillion}
              </Link>
            </footer>
          </div>
        </div>
      )}

      {!isResultsShown && (
        <footer className="flex items-center gap-4 text-sm text-drift/70 tracking-widest z-10">
          <span>{messages.unlimited.footerTagline}</span>
          <Link href="/leaderboards" className="hover:text-lumen-cyan">
            {messages.nav.leaderboards}
          </Link>
          <Link href="/crew" className="hover:text-lumen-cyan">
            {messages.nav.flotilla}
          </Link>
          <Link href="/account" className="hover:text-lumen-cyan">
            {messages.nav.myLkrillion}
          </Link>
        </footer>
      )}
    </main>
  );
}
