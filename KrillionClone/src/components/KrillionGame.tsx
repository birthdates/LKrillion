"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ASSETS,
  GAME_CONFIG,
  SCORE_BANDS,
  TIERS,
  TierId,
  bandFor,
} from "@/lib/constants";
import { getDescentAudio, playSfx } from "@/lib/sfx";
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

export default function KrillionGame() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [dayNumber, setDayNumber] = useState(0);
  const [prompts, setPrompts] = useState<PromptItem[]>([]);
  const [session, setSession] = useState<SessionState | null>(null);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(
    GAME_CONFIG.PROMPT_DURATION_SECONDS
  );
  const [lastFeedback, setLastFeedback] = useState<RoundResult | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<string | null>(
    null
  );
  const [revealed, setRevealed] = useState<RevealPrompt[] | null>(null);
  const [muted, setMuted] = useState(false);
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<LKrillionSettings>(DEFAULT_SETTINGS);

  const autoSubmittedRoundRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadToday = useCallback(async () => {
    try {
      const res = await fetch("/api/today", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "Failed to load daily dive");
      }
      const data = (await res.json()) as {
        date: string;
        dayNumber: number;
        prompts: PromptItem[];
        session: SessionState | null;
      };
      setDate(data.date);
      setDayNumber(data.dayNumber);
      setPrompts(data.prompts);
      setSession(data.session);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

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
      if (!session || session.status !== "active" || submitting) return;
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

        if (data.completed) {
          setTimeout(() => playSfx("surface"), 350);
        }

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
    [session, submitting, prompts, date, loadToday, settings.answerCorrections]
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
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [session, submitAnswer]);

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
    const next = !muted;
    setMuted(next);
    getDescentAudio().setMuted(next);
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
          Run <code className="text-[#4de3ff]">npm run db:push && npm run seed</code> to initialize SQLite.
        </p>
      </main>
    );
  }

  const totalScore = session?.totalScore ?? 0;
  const totalDepth = totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
  const currentPrompt =
    session?.status === "active" ? prompts[session.currentRound] : null;
  const band = bandFor(totalScore);
  const isLanding = !session;

  return (
    <main className="flex-1 flex flex-col min-h-screen relative bg-[#050a14] overflow-hidden">
      {/* Background Layers */}
      {isLanding ? (
        <div
          className="absolute inset-0 bg-no-repeat bg-top pointer-events-none"
          style={{
            backgroundImage: `url(${ASSETS.backgrounds.sky})`,
            backgroundSize: "100% auto",
          }}
        />
      ) : (
        <div
          className="absolute inset-0 bg-cover bg-center pointer-events-none"
          style={{
            backgroundImage: `linear-gradient(180deg, rgba(5,10,20,0.42), rgba(5,10,20,0.9)), url(${
              session?.status === "completed"
                ? ASSETS.backgrounds.trench
                : ASSETS.backgrounds.top
            })`,
          }}
        />
      )}

      {!settings.lowPower && <div className="crt-scanlines fixed inset-0 z-40" />}

      {/* Top Corner Pixel Controls (exact krillion.io layout) */}
      <button
        type="button"
        aria-label="Open menu"
        onClick={() => setSettingsOpen(true)}
        className="fixed top-4 left-4 z-30 w-9 h-9 bg-[#2c3b50]/85 border border-[#1b2c47] hover:border-[#4de3ff] text-[#9eb4d4] flex items-center justify-center cursor-pointer"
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

      <div className="fixed top-14 right-4 z-30 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? "Unmute sound" : "Mute sound"}
          className="w-9 h-9 bg-[#2c3b50]/85 border border-[#1b2c47] hover:border-[#4de3ff] text-[#9eb4d4] flex items-center justify-center cursor-pointer"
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
          className="w-9 h-9 bg-[#2c3b50]/85 border border-[#1b2c47] hover:border-[#4de3ff] text-[#9eb4d4] flex items-center justify-center cursor-pointer"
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

      {/* Landing View (matches Image 2 & Image 6) */}
      {isLanding && (
        <div className="flex-1 flex flex-col items-center justify-between w-full max-w-2xl mx-auto px-4 pt-14 pb-8 z-10">
          {/* Sky Hero */}
          <div className="text-center mt-4">
            <h1
              className="text-7xl sm:text-8xl tracking-[0.18em] text-white leading-none select-none"
              style={{
                textShadow: "-3px 0 0 #4de3ff, 3px 0 0 #ff5d8f",
              }}
            >
              LKRILLION
            </h1>
            <p className="text-2xl sm:text-3xl tracking-[0.28em] text-[#3aa8c8] mt-3">
              THE DAILY DIVE
            </p>
            <p className="text-lg sm:text-xl text-[#1b2c47] mt-2 tracking-wide">
              7 prompts · 25 seconds each · rarer answers sink deeper
            </p>
          </div>

          {/* Below Waterline Controls */}
          <div className="w-full mt-auto pt-40 flex flex-col gap-3">
            <div>
              <button
                type="button"
                onClick={() => setHowToPlayOpen((v) => !v)}
                className="text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff] cursor-pointer"
              >
                {howToPlayOpen ? "▾ HOW TO PLAY" : "▸ HOW TO PLAY"}
              </button>
              {howToPlayOpen && (
                <div className="mt-2 bg-[#081120]/95 border border-[#1b2c47] p-4 text-base text-[#dbe5f5] leading-relaxed">
                  Answer 7 daily prompts with 25 seconds each. Obvious answers
                  score low (Plankton, 10 pts) while obscure valid answers sink
                  you deeper—up to 100 pts for a One in a Krillion gem.
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleBeginDescent}
              className="w-full py-5 bg-[#081120]/90 border-2 border-[#4de3ff] text-2xl sm:text-3xl tracking-[0.28em] text-[#e8f1ff] hover:bg-[#101d33] shadow-[0_0_24px_rgba(77,227,255,0.22)] cursor-pointer"
            >
              ▼ BEGIN DESCENT ▼
            </button>

            {/* Bottom Navigation Row (Image 6) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-sm tracking-[0.2em] text-[#7d93b8]">
                DIVE #{dayNumber}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/archive"
                  className="px-3.5 py-1.5 bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.18em] text-[#93a7c8] hover:text-[#e8f1ff]"
                >
                  ARCHIVE ⟲
                </Link>
                <Link
                  href="/packs"
                  className="px-3.5 py-1.5 bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.18em] text-[#93a7c8] hover:text-[#e8f1ff]"
                >
                  THEMED PACKS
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

      {/* Active Dive & Completed Views */}
      {!isLanding && (
        <div className="flex-1 flex flex-col items-center justify-between w-full max-w-2xl mx-auto px-4 py-6 z-10">
          {/* Active Dive HUD */}
          <header className="w-full flex items-center justify-between px-12">
            <div className="bg-[#101d33]/90 border border-[#1b2c47] px-4 py-1.5">
              <div className="text-xs uppercase tracking-widest text-[#7d93b8]">
                DEPTH
              </div>
              <div className="text-2xl text-[#4de3ff] leading-none">
                {totalDepth > 0 ? `-${totalDepth.toLocaleString()}m` : "0m"}
              </div>
            </div>

            <div className="text-center">
              <div
                className="text-3xl tracking-[0.2em] text-[#e8f1ff]"
                style={{ textShadow: "-2px 0 0 #4de3ff, 2px 0 0 #ff5d8f" }}
              >
                LKRILLION
              </div>
              <div className="text-sm text-[#7d93b8] tracking-widest">
                DIVE #{dayNumber} · {date}
              </div>
            </div>

            <div className="bg-[#101d33]/90 border border-[#1b2c47] px-4 py-1.5 text-right">
              <div className="text-xs uppercase tracking-widest text-[#7d93b8]">
                SCORE
              </div>
              <div className="text-2xl text-[#ff5d8f] leading-none">
                {totalScore}
              </div>
            </div>
          </header>

          <section className="w-full max-w-xl my-auto py-8">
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
                  <h1 className="text-3xl sm:text-4xl text-[#e8f1ff] leading-snug">
                    {currentPrompt.text}
                  </h1>
                  <p className="text-sm text-[#7d93b8] mt-3 tracking-widest">
                    ▼ rarer answers sink deeper ▼
                  </p>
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
                        {TIERS[lastFeedback.tier].name} (+{lastFeedback.score}{" "}
                        pts)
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
                      {totalDepth > 0 ? `-${totalDepth.toLocaleString()}m` : "0m"} · {band.verdict}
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

                <div className="border-t border-[#7d93b838] pt-3">
                  <p className="text-xs tracking-widest text-[#7d93b8] uppercase mb-2">
                    THE BEARING
                  </p>
                  <div className="grid grid-cols-1 gap-1 text-sm">
                    {SCORE_BANDS.map((b) => (
                      <div
                        key={b.min}
                        className="flex justify-between"
                        style={{
                          color:
                            b.min === band.min
                              ? "#e8f1ff"
                              : "rgba(125,147,184,0.7)",
                        }}
                      >
                        <span>{b.range}</span>
                        <span>{b.verdict}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>

          <footer className="text-sm text-[#7d93b8]/70 tracking-widest">
            one in a krillion
          </footer>
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onToggle={handleToggleSetting}
      />
    </main>
  );
}
