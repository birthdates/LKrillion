"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ASSETS,
  GAME_CONFIG,
  TIERS,
  TierId,
  bandFor,
} from "@/lib/constants";
import { getDescentAudio, playSfx } from "@/lib/sfx";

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
  const [lastFeedback, setLastFeedback] = useState<RoundResult | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<string | null>(
    null
  );
  const [answerCorrections, setAnswerCorrections] = useState(true);
  const [revealed, setRevealed] = useState<
    { krillionGems: { canonical: string }[] }[] | null
  >(null);

  const autoSubmittedRoundRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const startUnlimited = useCallback(async (forceNew = false) => {
    setLoading(true);
    setError(null);
    setRevealed(null);
    setLastFeedback(null);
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
    try {
      const saved = localStorage.getItem("lkrillion-settings");
      if (saved) {
        const parsed = JSON.parse(saved) as { answerCorrections?: boolean };
        if (typeof parsed.answerCorrections === "boolean") {
          setAnswerCorrections(parsed.answerCorrections);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (session?.status !== "completed") return;
    fetch(`/api/unlimited/reveal?runId=${encodeURIComponent(session.runId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { prompts?: { krillionGems: { canonical: string }[] }[] } | null) => {
        if (d?.prompts) setRevealed(d.prompts);
      })
      .catch(() => {});
  }, [session?.status, session?.runId]);

  const submitAnswer = useCallback(
    async (value: string) => {
      if (!session || session.status !== "active" || submitting) return;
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

        if (data.needsConfirmation && data.suggestedCanonical) {
          setPendingConfirmation(data.suggestedCanonical);
          setAnswer(data.suggestedCanonical);
          playSfx("submit_soft");
          return;
        }

        setPendingConfirmation(null);

        const result: RoundResult = {
          roundIndex: data.roundIndex,
          promptId: data.promptId,
          submittedAnswer: data.submittedAnswer,
          matchedCanonical: data.matchedCanonical,
          tier: data.tier,
          score: data.score,
        };
        setLastFeedback(result);
        setAnswer("");

        if (data.tier === "krillion") playSfx("krillion");
        else if (data.tier === "deepcut" || data.tier === "rare")
          playSfx("land_big");
        else if (data.tier === "miss") playSfx("miss");
        else playSfx("land_small");

        if (data.completed) setTimeout(() => playSfx("surface"), 350);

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
        setTimeout(() => inputRef.current?.focus(), 50);
      }
    },
    [session, submitting, prompts, answerCorrections]
  );

  useEffect(() => {
    if (!session || session.status !== "active" || !session.roundExpiresAt) {
      return;
    }
    const expiresAt = session.roundExpiresAt;
    const round = session.currentRound;

    const tick = () => {
      const remainingMs = Math.max(0, expiresAt - Date.now());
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
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [session, submitAnswer]);

  const totalScore = session?.totalScore ?? 0;
  const totalDepth = totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
  const currentPrompt =
    session?.status === "active" ? prompts[session.currentRound] : null;
  const band = bandFor(totalScore);

  return (
    <main
      className="flex-1 flex flex-col items-center justify-between min-h-screen relative px-4 py-6 bg-cover bg-center bg-[#050a14]"
      style={{
        backgroundImage: `linear-gradient(180deg, rgba(5,10,20,0.45), rgba(5,10,20,0.92)), url(${ASSETS.backgrounds.mid})`,
      }}
    >
      <div className="crt-scanlines fixed inset-0 z-40" />

      <header className="w-full max-w-2xl flex items-center justify-between z-10">
        <Link
          href="/"
          className="px-3 py-1.5 bg-[#101d33]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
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
        <div className="bg-[#101d33]/90 border border-[#1b2c47] px-4 py-1.5 text-right">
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

        {session?.status === "active" && currentPrompt && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-center gap-2">
              {prompts.map((p, idx) => {
                const done = session.results[idx];
                const isCurrent = idx === session.currentRound;
                return (
                  <div
                    key={p.id}
                    className="w-5 h-5 border border-[#1b2c47]"
                    style={{
                      backgroundColor: done
                        ? done.tier === "miss"
                          ? "var(--tier-miss)"
                          : TIERS[done.tier].cssVar
                        : isCurrent
                          ? "#ff5d8f"
                          : "#101d33",
                    }}
                  />
                );
              })}
            </div>

            <div className="bg-[#050a14]/90 border border-[#1b2c47] p-6 text-center">
              <p className="text-sm tracking-[0.25em] text-[#ff5d8f] mb-2">
                PROMPT {session.currentRound + 1} OF {prompts.length}
              </p>
              <h2 className="text-3xl sm:text-4xl text-[#e8f1ff] leading-snug">
                {currentPrompt.text}
              </h2>
            </div>

            {pendingConfirmation && (
              <div className="text-center text-lg text-[#4de3ff] tracking-wide">
                Did you mean <strong>{pendingConfirmation}</strong>? Submit
                again to confirm
              </div>
            )}

            {lastFeedback && !pendingConfirmation && (
              <div className="text-center text-xl">
                {lastFeedback.tier === "miss" ? (
                  <span className="text-[#7d93b8]">⬛ Miss (+0m)</span>
                ) : (
                  <span style={{ color: TIERS[lastFeedback.tier].cssVar }}>
                    {TIERS[lastFeedback.tier].emoji}{" "}
                    {lastFeedback.matchedCanonical} —{" "}
                    {TIERS[lastFeedback.tier].name} (+{lastFeedback.score} pts)
                  </span>
                )}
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
              <input
                ref={inputRef}
                type="text"
                value={answer}
                onChange={(e) => {
                  setAnswer(e.target.value);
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
            </form>
          </div>
        )}

        {session?.status === "completed" && (
          <div className="bg-[#050a14]/90 border border-[#1b2c47] p-6 flex flex-col gap-5">
            <div className="flex items-baseline justify-between border-b border-[#7d93b838] pb-4">
              <div>
                <div className="text-5xl text-[#e8f1ff]">{totalScore}</div>
                <div className="text-lg text-[#7d93b8]">
                  {totalDepth > 0 ? `-${totalDepth.toLocaleString()}m` : "0m"} ·{" "}
                  {band.verdict}
                </div>
              </div>
              <img
                src={ASSETS.tiers.krillion}
                alt="LKrillion"
                className="w-12 h-12"
              />
            </div>

            <div className="flex flex-col gap-2">
              {session.results.map((r, idx) => {
                const rev = revealed?.[idx];
                const tierInfo = r.tier === "miss" ? null : TIERS[r.tier];
                return (
                  <div
                    key={r.promptId}
                    className="border-b border-[#7d93b838] pb-2 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between text-lg">
                      <span className="text-[#e8f1ff]">
                        {idx + 1}.{" "}
                        {r.matchedCanonical ??
                          (r.submittedAnswer || "(timed out)")}
                      </span>
                      <span
                        style={{
                          color: tierInfo
                            ? tierInfo.cssVar
                            : "var(--tier-miss)",
                        }}
                      >
                        {tierInfo
                          ? `${tierInfo.emoji} ${tierInfo.name} (+${r.score})`
                          : "⬛ Miss (+0)"}
                      </span>
                    </div>
                    {rev && rev.krillionGems.length > 0 && (
                      <div className="text-sm text-[#ffd166]">
                        🌟 Krillion gem:{" "}
                        {rev.krillionGems.map((g) => g.canonical).join(", ")}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void startUnlimited(true)}
              className="w-full py-3 bg-[#101d33] border-2 border-[#4de3ff] text-xl tracking-[0.22em] text-[#e8f1ff] hover:bg-[#1b2c47] cursor-pointer"
            >
              {loading ? "LOADING NEXT DIVE..." : "PLAY AGAIN ∞"}
            </button>
          </div>
        )}
      </section>

      <footer className="text-sm text-[#7d93b8]/70 tracking-widest z-10">
        one in a krillion · unlimited pool
      </footer>
    </main>
  );
}
