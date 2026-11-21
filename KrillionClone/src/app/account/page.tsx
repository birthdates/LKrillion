"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";
import { ASSETS } from "@/lib/game/constants";
import { validateDisplayNameLocal } from "@/lib/auth/display-name";
import { encodeResultToken, PackedResultPayload } from "@/lib/game/result-codec";

interface AccountData {
  googleConfigured: boolean;
  user: {
    id: string;
    email: string;
    name: string | null;
    displayName: string | null;
    displayNameUpdatedAt?: number | null;
    displayNameCanChange?: boolean;
    displayNameRemainingDays?: number;
    displayNameNextChangeDate?: string | null;
    avatarUrl: string | null;
    createdAt: number;
  } | null;
  dailyStats: {
    played: number;
    bestScore: number;
    bestDepth: number;
    avgScore: number;
    recent: {
      runId: string;
      date: string;
      status: string;
      score: number;
      depth: number;
    }[];
  };
  unlimitedStats: {
    played: number;
    bestScore: number;
    bestDepth: number;
    avgScore: number;
    historyCount: number;
    maxHistory: number;
    globalPoolCount: number;
    recent: {
      runId: string;
      gameId: string;
      status: string;
      score: number;
      depth: number;
      startedAt: number;
    }[];
  };
  savedArchive?: {
    id: string;
    mode: string;
    titleLabel: string;
    diveDate: string | null;
    totalScore: number;
    depth: number;
    payload: PackedResultPayload;
    savedAt: number;
  }[];
}

export default function AccountPage() {
  const [data, setData] = useState<AccountData | null>(null);
  const [loading, setLoading] = useState(true);
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [displayNameSuccess, setDisplayNameSuccess] = useState<string | null>(
    null
  );
  const [savingName, setSavingName] = useState(false);

  const fetchAccount = async () => {
    try {
      const res = await fetch("/api/account", { cache: "no-store" });
      if (res.ok) {
        const parsed = (await res.json()) as AccountData;
        setData(parsed);
        if (parsed.user?.displayName) {
          setDisplayNameInput(parsed.user.displayName);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAccount();
  }, []);

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    setDisplayNameError(null);
    setDisplayNameSuccess(null);

    // Strip leading/trailing spaces on client before any check
    const check = validateDisplayNameLocal(displayNameInput);
    setDisplayNameInput(check.trimmed);
    if (!check.valid) {
      setDisplayNameError(check.error ?? "Invalid display name.");
      return;
    }

    setSavingName(true);
    try {
      const res = await fetch("/api/account/display-name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: check.trimmed }),
      });
      const body = (await res.json()) as { error?: string; displayName?: string };
      if (!res.ok) {
        setDisplayNameError(body.error ?? "Could not save display name.");
        return;
      }
      setDisplayNameSuccess(
        `Display name saved as "${body.displayName}". You now appear on Daily Leaderboards!`
      );
      await fetchAccount();
    } finally {
      setSavingName(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    await fetchAccount();
  };

  return (
    <main className="flex-1 flex flex-col items-center min-h-screen bg-[#050a14] px-4 py-8 relative">
      <div className="crt-scanlines fixed inset-0 z-40" />

      <div className="w-full max-w-2xl flex flex-col gap-6 z-10">
        <header className="flex items-center justify-between border-b border-[#1b2c47] pb-4">
          <Link
            href="/"
            className="px-3 py-1.5 bg-[#101d33] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
          >
            ← DAILY DIVE
          </Link>
          <h1
            className="text-3xl tracking-[0.22em] text-[#e8f1ff]"
            style={{ textShadow: "-2px 0 0 #4de3ff, 2px 0 0 #ff5d8f" }}
          >
            MY LKRILLION
          </h1>
          <div className="flex items-center gap-2">
            <Link
              href="/leaderboards"
              className="px-3 py-1.5 bg-[#101d33] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#4de3ff]"
            >
              LEADERBOARDS
            </Link>
            <Link
              href="/unlimited"
              className="px-3 py-1.5 bg-[#101d33] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
            >
              UNLIMITED ∞
            </Link>
          </div>
        </header>

        {loading ? (
          <div className="py-20 text-center text-2xl text-[#7d93b8]">
            loading profile...
          </div>
        ) : (
          <>
            {/* Profile / Google Login Card */}
            <section className="bg-[#081120] border border-[#2a3b59] p-6">
              {data?.user ? (
                <div className="flex flex-col gap-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      {data.user.avatarUrl ? (
                        <img
                          src={data.user.avatarUrl}
                          alt={data.user.name ?? "Avatar"}
                          className="w-14 h-14 border-2 border-[#4de3ff]"
                        />
                      ) : (
                        <img
                          src={ASSETS.tiers.krillion}
                          alt="Krill"
                          className="w-14 h-14"
                        />
                      )}
                      <div>
                        <div className="text-2xl text-[#e8f1ff]">
                          {data.user.displayName ?? data.user.name ?? "Diver"}
                        </div>
                        <div className="text-base text-[#4de3ff]">
                          {data.user.email}
                        </div>
                        <div className="text-xs text-[#7d93b8] mt-1 tracking-wider">
                          ID: {data.user.id} · Single active session enforced
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="px-4 py-2 bg-[#101d33] border border-[#ff5d8f]/60 hover:border-[#ff5d8f] text-sm tracking-[0.2em] text-[#ff5d8f] cursor-pointer"
                    >
                      SIGN OUT
                    </button>
                  </div>

                  {/* Leaderboard Display Name Form */}
                  <form
                    onSubmit={handleSaveDisplayName}
                    className="border-t border-[#1b2c47] pt-4 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="displayNameInput"
                        className="text-sm tracking-[0.18em] text-[#ffd166]"
                      >
                        LEADERBOARD DISPLAY NAME
                      </label>
                      <span className="text-xs text-[#7d93b8]">
                        3–16 chars · unique · once every 30 days
                      </span>
                    </div>

                    {!data.user.displayNameCanChange && (
                      <div className="px-3 py-2 bg-[#101d33] border border-[#ffd166]/40 text-xs tracking-wider text-[#ffd166] flex items-center justify-between">
                        <span>
                          NAME LOCKED: next change in{" "}
                          <strong>
                            {data.user.displayNameRemainingDays} day
                            {data.user.displayNameRemainingDays === 1
                              ? ""
                              : "s"}
                          </strong>{" "}
                          ({data.user.displayNameNextChangeDate})
                        </span>
                        <span className="text-[10px] text-[#7d93b8] uppercase">
                          30-day cooldown
                        </span>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="displayNameInput"
                        type="text"
                        value={displayNameInput}
                        disabled={!data.user.displayNameCanChange}
                        onChange={(e) => {
                          setDisplayNameInput(e.target.value);
                          setDisplayNameError(null);
                          setDisplayNameSuccess(null);
                        }}
                        maxLength={24}
                        placeholder="e.g. ABYSSAL_KRILL"
                        className="flex-1 bg-[#050a14] border border-[#2a3b59] focus:border-[#4de3ff] px-3 py-2 text-lg text-[#e8f1ff] focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                      <button
                        type="submit"
                        disabled={savingName || !data.user.displayNameCanChange}
                        className="px-5 py-2 bg-[#101d33] border border-[#4de3ff] hover:bg-[#1b2c47] text-base tracking-[0.18em] text-[#e8f1ff] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#101d33]"
                      >
                        {savingName
                          ? "CHECKING..."
                          : !data.user.displayNameCanChange
                          ? "LOCKED"
                          : "SAVE NAME"}
                      </button>
                    </div>
                    {displayNameError && (
                      <p className="text-sm text-[#ff5d8f]">
                        {displayNameError}
                      </p>
                    )}
                    {displayNameSuccess && (
                      <p className="text-sm text-[#4de3ff]">
                        {displayNameSuccess}
                      </p>
                    )}
                    {!data.user.displayName && !displayNameError && (
                      <p className="text-xs text-[#7d93b8]">
                        You must set a display name to appear on Daily
                        Leaderboards. (Once set, it is locked for 30 days).
                      </p>
                    )}
                  </form>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-2xl text-[#e8f1ff]">
                      GUEST DIVER
                    </div>
                    <p className="text-base text-[#7d93b8] mt-1">
                      Sign in with Google to save your Daily &amp; Unlimited
                      records under a permanent ID. Logging in signs out any
                      other active session for that email.
                    </p>
                    {!data?.googleConfigured && (
                      <p className="text-sm text-[#ff9f43] mt-2">
                        Add GOOGLE_CLIENT_ID &amp; GOOGLE_CLIENT_SECRET to
                        .env.local to enable Google Sign-In.
                      </p>
                    )}
                  </div>
                  <a
                    href="/api/auth/google"
                    className="shrink-0 px-5 py-3 bg-[#101d33] border-2 border-[#4de3ff] hover:border-[#ff5d8f] text-lg tracking-[0.18em] text-[#e8f1ff] hover:bg-[#1b2c47] text-center inline-flex items-center justify-center gap-2.5 transition-colors"
                  >
                    <PixelGoogleIcon size={18} />
                    <span>LOGIN WITH GOOGLE</span>
                  </a>
                </div>
              )}
            </section>

            {/* Two Separate Records: Daily vs Unlimited */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Daily Dive Record */}
              <section className="bg-[#081120] border border-[#2a3b59] p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-[#1b2c47] pb-2">
                  <h2 className="text-xl tracking-[0.2em] text-[#4de3ff]">
                    DAILY DIVES
                  </h2>
                  <span className="text-sm text-[#7d93b8]">
                    {data?.dailyStats.played ?? 0} completed
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-[#050a14] border border-[#1b2c47] p-2">
                    <div className="text-xs text-[#7d93b8]">BEST</div>
                    <div className="text-2xl text-[#ffd166]">
                      {data?.dailyStats.bestScore ?? 0}
                    </div>
                  </div>
                  <div className="bg-[#050a14] border border-[#1b2c47] p-2">
                    <div className="text-xs text-[#7d93b8]">MAX DEPTH</div>
                    <div className="text-2xl text-[#4de3ff]">
                      {data?.dailyStats.bestDepth
                        ? `-${data.dailyStats.bestDepth.toLocaleString()}m`
                        : "0m"}
                    </div>
                  </div>
                  <div className="bg-[#050a14] border border-[#1b2c47] p-2">
                    <div className="text-xs text-[#7d93b8]">AVG</div>
                    <div className="text-2xl text-[#e8f1ff]">
                      {data?.dailyStats.avgScore ?? 0}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 text-sm">
                  {data?.dailyStats.recent.length ? (
                    data.dailyStats.recent.slice(0, 6).map((r) => (
                      <div
                        key={r.runId}
                        className="flex justify-between border-b border-[#7d93b825] pb-1"
                      >
                        <span className="text-[#7d93b8]">{r.date}</span>
                        <span className="text-[#e8f1ff]">
                          {r.score} pts (
                          {r.depth > 0 ? `-${r.depth.toLocaleString()}m` : "0m"})
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-[#7d93b8]">No daily dives recorded yet.</p>
                  )}
                </div>
              </section>

              {/* Unlimited Dive Record */}
              <section className="bg-[#081120] border border-[#2a3b59] p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-[#1b2c47] pb-2">
                  <h2 className="text-xl tracking-[0.2em] text-[#ff5d8f]">
                    UNLIMITED ∞
                  </h2>
                  <span className="text-sm text-[#7d93b8]">
                    {data?.unlimitedStats.played ?? 0} completed
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-[#050a14] border border-[#1b2c47] p-2">
                    <div className="text-xs text-[#7d93b8]">BEST</div>
                    <div className="text-2xl text-[#ffd166]">
                      {data?.unlimitedStats.bestScore ?? 0}
                    </div>
                  </div>
                  <div className="bg-[#050a14] border border-[#1b2c47] p-2">
                    <div className="text-xs text-[#7d93b8]">MAX DEPTH</div>
                    <div className="text-2xl text-[#4de3ff]">
                      {data?.unlimitedStats.bestDepth
                        ? `-${data.unlimitedStats.bestDepth.toLocaleString()}m`
                        : "0m"}
                    </div>
                  </div>
                  <div className="bg-[#050a14] border border-[#1b2c47] p-2">
                    <div className="text-xs text-[#7d93b8]">AVG</div>
                    <div className="text-2xl text-[#e8f1ff]">
                      {data?.unlimitedStats.avgScore ?? 0}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-[#7d93b8] tracking-wider flex justify-between bg-[#050a14] border border-[#1b2c47] px-3 py-1.5">
                  <span>
                    HISTORY: {data?.unlimitedStats.historyCount ?? 0} /{" "}
                    {data?.unlimitedStats.maxHistory ?? 1000}
                  </span>
                  <span>
                    POOL: {data?.unlimitedStats.globalPoolCount ?? 0} / 50,000
                  </span>
                </div>

                <div className="flex flex-col gap-1.5 text-sm">
                  {data?.unlimitedStats.recent.length ? (
                    data.unlimitedStats.recent.slice(0, 6).map((r, idx) => (
                      <div
                        key={r.runId}
                        className="flex justify-between border-b border-[#7d93b825] pb-1"
                      >
                        <span className="text-[#7d93b8]">
                          Run #{idx + 1} ({r.status})
                        </span>
                        <span className="text-[#e8f1ff]">
                          {r.score} pts (
                          {r.depth > 0 ? `-${r.depth.toLocaleString()}m` : "0m"})
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-[#7d93b8]">
                      No unlimited dives recorded yet.
                    </p>
                  )}
                </div>
              </section>
            </div>

            {/* Saved Game Archive (Max 100 FIFO) */}
            {data?.user && (
              <section className="bg-[#081120] border border-[#2a3b59] p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-[#1b2c47] pb-2">
                  <h2 className="text-xl tracking-[0.2em] text-[#ffd166]">
                    SAVED ARCHIVE
                  </h2>
                  <span className="text-sm text-[#7d93b8]">
                    {data.savedArchive?.length ?? 0} / 100 saved
                  </span>
                </div>
                {data.savedArchive && data.savedArchive.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                    {data.savedArchive.map((g) => {
                      const token = encodeResultToken(g.payload);
                      return (
                        <Link
                          key={g.id}
                          href={`/result?r=${encodeURIComponent(token)}`}
                          className="flex items-center justify-between bg-[#050a14] border border-[#1b2c47] hover:border-[#4de3ff] px-3 py-2"
                        >
                          <span className="text-[#e8f1ff] tracking-wider">
                            {g.titleLabel}
                          </span>
                          <span className="text-[#4de3ff]">
                            {g.totalScore} pts (–{g.depth.toLocaleString()}m)
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-[#7d93b8]">
                    No games archived yet. Press ARCHIVE ⟲ on any completed
                    end screen to save up to 100 dives.
                  </p>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
