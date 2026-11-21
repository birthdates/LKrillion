"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ASSETS, GAME_CONFIG, TIERS, TierId } from "@/lib/constants";
import { getDescentAudio, playSfx } from "@/lib/sfx";
import OceanCanvas from "@/components/OceanCanvas";
import ResultsLog from "@/components/ResultsLog";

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

interface UnlimitedSession {
  runId: string;
  status: "active" | "completed";
  currentRound: number;
  roundExpiresAt: number | null;
  totalScore: number;
  results: RoundResult[];
}

export default function UnlimitedPage() {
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
  const [pendingConfirmation, setPendingConfirmation] = useState<string | null>(
    null
  );
  const [answerCorrections, setAnswerCorrections] = useState(true);
  const [clearRejected, setClearRejected] = useState(false);
  const [shareLink, setShareLink] = useState(false);
  const [lowPower, setLowPower] = useState(false);
  const [revealed, setRevealed] = useState<
    { id: string; krillionGems: { canonical: string }[] }[] | null
  >(null);

  const autoSubmittedRoundRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("lkrillion-settings");
      if (saved) {
        const parsed = JSON.parse(saved) as {
          answerCorrections?: boolean;
          clearRejected?: boolean;
          shareLink?: boolean;
          lowPower?: boolean;
        };
        if (typeof parsed.answerCorrections === "boolean")
          setAnswerCorrections(parsed.answerCorrections);
        if (typeof parsed.clearRejected === "boolean")
          setClearRejected(parsed.clearRejected);
        if (typeof parsed.shareLink === "boolean")
          setShareLink(parsed.shareLink);
        if (typeof parsed.lowPower === "boolean") setLowPower(parsed.lowPower);
      }
    } catch {
      // ignore
    }
  }, []);

  const startUnlimited = useCallback(async (forceNew = false) => {
    setLoading(true);
    setError(null);
    setRevealed(null);
    setPendingReveal(null);
    setPendingConfirmation(null);
    setRejectedGuess(null);
    autoSubmittedRoundRef.current = null;

    try {
      await getDescentAudio().unlock();
      playSfx("begin");
      const res = await fetch("/api/unlimited/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceNew }),
      });
      const data = (await res.json()) as {
        error?: string;
        prompts?: PromptItem[];
        session?: UnlimitedSession;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Could not start Unlimited dive");
      }
      setPrompts(data.prompts ?? []);
      setSession(data.session ?? null);
      setTimeout(() => inputRef.current?.focus(), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to start");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.status !== "completed") return;
    fetch(`/api/unlimited/reveal?runId=${encodeURIComponent(session.runId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          d: {
            prompts?: { id: string; krillionGems: { canonical: string }[] }[];
          } | null
        ) => {
          if (d?.prompts) setRevealed(d.prompts);
        }
      )
      .catch(() => {});
  }, [session?.status, session?.runId]);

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
        const res = await fetch("/api/unlimited/check-answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            runId: session.runId,
            promptId: currentPrompt.id,
            answer: value,
            confirmCorrections: answerCorrections,
          }),
        });
        if (!res.ok) return;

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
          if (clearRejected) setAnswer("");
          setTimeout(() => inputRef.current?.focus(), 30);
          return;
        }

        if (data.needsConfirmation && data.suggestedCanonical) {
          setRejectedGuess(null);
          setPendingConfirmation(data.suggestedCanonical);
          setAnswer(data.suggestedCanonical);
          playSfx("submit_soft");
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

        if (data.tier === "krillion") playSfx("krillion");
        else if (data.tier === "deepcut" || data.tier === "rare")
          playSfx("land_big");
        else if (data.tier === "miss") playSfx("miss");
        else playSfx("land_small");

        setPendingReveal({ result, isFinal: data.completed });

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
      } finally {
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
        if (sec !== prev && sec <= 5 && sec > 0) playSfx("tick");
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
    } else {
      playSfx("descend");
    }
    setPendingReveal(null);
    setRejectedGuess(null);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const totalScore = session?.totalScore ?? 0;
  const totalDepth = totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
  const currentPrompt =
    session?.status === "active" ? prompts[session.currentRound] : null;
  const isTypingStage =
    session?.status === "active" &&
    !pendingReveal &&
    descentCountdown === 0 &&
    Boolean(currentPrompt);
  const lowTimeUrgent = isTypingStage && secondsLeft <= 5 && secondsLeft > 0;

  return (
    <main className="flex-1 flex flex-col items-center justify-between min-h-screen relative px-4 py-6 bg-[#050a14] overflow-hidden">
      <OceanCanvas
        targetDepth={totalDepth}
        isLanding={!session}
        lowPower={lowPower}
        isTypingStage={isTypingStage}
        lowTimeUrgent={lowTimeUrgent}
      />

      {!lowPower && <div className="crt-scanlines fixed inset-0 z-40" />}

      <header className="w-full max-w-2xl flex items-center justify-between z-10">
        <Link
          href="/"
          className="px-3 py-1.5 bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
        >
          ← DAILY
        </Link>
        <div className="text-center">
          <div
            className="text-3xl tracking-[0.2em] text-[#e8f1ff]"
            style={{ textShadow: "-2px 0 0 #4de3ff, 2px 0 0 #ff5d8f" }}
          >
            LKRILLION ∞
          </div>
          <div className="text-sm text-[#7d93b8] tracking-widest">
            UNLIMITED MODE
          </div>
        </div>
        <div className="bg-[#081120]/90 border border-[#1b2c47] px-4 py-1.5 text-right">
          <div className="text-xs text-[#7d93b8]">DEPTH / SCORE</div>
          <div className="text-xl text-[#4de3ff] leading-none">
            {totalDepth > 0 ? `-${totalDepth.toLocaleString()}m` : "0m"} ·{" "}
            <span className="text-[#ff5d8f]">{totalScore}</span>
          </div>
        </div>
      </header>

      <section className="w-full max-w-xl my-auto py-8 z-10">
        {!session && (
          <div className="bg-[#081120]/90 border-2 border-[#4de3ff] p-8 text-center">
            <h1 className="text-3xl text-[#e8f1ff] tracking-[0.2em] mb-2">
              ENDLESS TRENCH
            </h1>
            <p className="text-lg text-[#7d93b8] mb-6">
              Random 7-prompt dives pooled across players. Your last 1,000 games
              never repeat.
            </p>
            {error && <p className="text-base text-[#ff5d8f] mb-4">{error}</p>}
            <button
              type="button"
              disabled={loading}
              onClick={() => void startUnlimited(false)}
              className="w-full py-4 bg-[#101d33] border-2 border-[#4de3ff] text-2xl tracking-[0.25em] text-[#e8f1ff] hover:bg-[#1b2c47] cursor-pointer disabled:opacity-50"
            >
              {loading ? "GENERATING POOL..." : "▼ BEGIN UNLIMITED DIVE ▼"}
            </button>
          </div>
        )}

        {pendingReveal && session && (
          <div className="relative flex flex-col items-center text-center gap-4 py-8">
            {(() => {
              const r = pendingReveal.result;
              const isMiss = r.tier === "miss";
              const info = r.tier === "miss" ? null : TIERS[r.tier];
              const tierColor = info ? info.cssVar : "#7d93b8";

              return (
                <>
                  <div
                    className="w-screen border-t-2 border-dashed opacity-70 mb-2"
                    style={{ borderColor: tierColor }}
                  />
                  <div className="relative flex flex-col items-center -mt-12 mb-1">
                    <div
                      className="w-36 h-36 rounded-full flex flex-col items-center justify-center"
                      style={{
                        background:
                          "radial-gradient(circle, rgba(255,209,102,0.22) 0%, rgba(5,10,20,0) 70%)",
                      }}
                    >
                      <img
                        src={ASSETS.tiers.deepcut}
                        alt="Angler fish"
                        className="w-12 h-12 -mb-2 opacity-90"
                      />
                      <img
                        src={ASSETS.tiers.krillion}
                        alt="Krill"
                        className="w-12 h-12 drop-shadow-[0_0_12px_rgba(255,93,143,0.75)]"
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
                    <span style={{ color: tierColor }}>+{r.score} PTS</span>
                    {!isMiss && (
                      <span className="text-[#9eb4d4]">
                        {" "}
                        · sink {(r.score * 10).toLocaleString()}m
                      </span>
                    )}
                  </div>
                  <p className="text-base text-[#7d93b8] tracking-wide">
                    {isMiss ? "the clock beat you to it." : info!.blurb}
                  </p>
                  <button
                    type="button"
                    onClick={handleAdvanceFromReveal}
                    className="mt-4 px-10 py-3 bg-[#081120]/90 border-2 border-[#4de3ff] text-xl tracking-[0.25em] text-[#e8f1ff] hover:bg-[#101d33] shadow-[0_0_20px_rgba(77,227,255,0.28)] cursor-pointer"
                  >
                    {pendingReveal.isFinal ? "SURFACE ▲" : "DESCEND ▼"}
                  </button>
                </>
              );
            })()}
          </div>
        )}

        {!pendingReveal &&
          session?.status === "active" &&
          descentCountdown > 0 && (
            <div className="flex items-center justify-center py-20">
              <div className="bg-[#081120]/95 border border-[#1b2c47] px-7 py-3 text-xl tracking-[0.18em] text-[#9eb4d4] shadow-[0_0_24px_rgba(0,0,0,0.65)]">
                descending · the clock starts in{" "}
                <span className="text-[#4de3ff] text-2xl">
                  {descentCountdown}
                </span>
              </div>
            </div>
          )}

        {!pendingReveal &&
          descentCountdown === 0 &&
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

              <div className="bg-[#081120]/90 border border-[#1b2c47] p-6 text-center">
                <p className="text-sm tracking-[0.25em] text-[#ff5d8f] mb-2">
                  PROMPT {session.currentRound + 1} OF {prompts.length}
                </p>
                <h2 className="text-3xl sm:text-4xl text-[#e8f1ff] leading-snug">
                  {currentPrompt.text}
                </h2>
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
          )}

        {!pendingReveal && session?.status === "completed" && (
          <ResultsLog
            titleLabel="UNLIMITED ∞"
            totalScore={totalScore}
            results={session.results}
            revealed={revealed}
            shareLink={shareLink}
            onPlayAgain={() => void startUnlimited(true)}
            playAgainLabel={loading ? "LOADING..." : "PLAY AGAIN ∞"}
          />
        )}
      </section>

      <footer className="text-sm text-[#7d93b8]/70 tracking-widest z-10">
        one in a krillion · unlimited pool
      </footer>
    </main>
  );
}
