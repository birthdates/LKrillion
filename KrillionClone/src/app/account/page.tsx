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

interface DuelRecord {
  id: string;
  date: string;
  isChallenger: boolean;
  outcome: "victory" | "defeat" | "tie" | "pending" | "active" | "expired";
  status: string;
  myDepth: number;
  opponentDepth: number;
  myScore: number;
  opponentScore: number;
  opponent: {
    id: string | null;
    displayName: string;
    avatarUrl: string | null;
  };
  createdAt: number;
  completedAt: number | null;
  expiresAt: number;
}

interface DuelSummary {
  total: number;
  wins: number;
  losses: number;
  ties: number;
  winRate: number;
}

interface CallsignItem {
  key: string;
  name: string;
  category: "bounty" | "crew";
  threshold: number;
  description: string;
  color: string;
  unlocked: boolean;
}

export default function AccountPage() {
  const [data, setData] = useState<AccountData | null>(null);
  const [duelsData, setDuelsData] = useState<{
    summary: DuelSummary;
    duels: DuelRecord[];
  } | null>(null);
  const [callsignsData, setCallsignsData] = useState<{
    activeCallsign: string | null;
    callsigns: CallsignItem[];
  } | null>(null);
  const [equippingCallsign, setEquippingCallsign] = useState(false);
  const [loading, setLoading] = useState(true);
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [displayNameSuccess, setDisplayNameSuccess] = useState<string | null>(
    null
  );
  const [savingName, setSavingName] = useState(false);

  const fetchAccount = async () => {
    try {
      const [accRes, duelRes, callsignRes] = await Promise.all([
        fetch("/api/account", { cache: "no-store" }),
        fetch("/api/account/duels", { cache: "no-store" }),
        fetch("/api/account/callsign", { cache: "no-store" }),
      ]);
      if (accRes.ok) {
        const parsed = (await accRes.json()) as AccountData;
        setData(parsed);
        if (parsed.user?.displayName) {
          setDisplayNameInput(parsed.user.displayName);
        }
      }
      if (duelRes.ok) {
        const duelJson = await duelRes.json();
        setDuelsData(duelJson);
      }
      if (callsignRes.ok) {
        const csJson = await callsignRes.json();
        setCallsignsData(csJson);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEquipCallsign = async (key: string | null) => {
    setEquippingCallsign(true);
    try {
      const res = await fetch("/api/account/callsign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callsignKey: key }),
      });
      if (res.ok) {
        await fetchAccount();
      }
    } finally {
      setEquippingCallsign(false);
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
    <main className="flex-1 flex flex-col items-center min-h-screen bg-abyss px-4 py-8 relative">
      <div className="crt-scanlines fixed inset-0 z-40" />

      <div className="w-full max-w-2xl flex flex-col gap-6 z-10">
        <header className="flex items-center justify-between border-b border-line pb-4">
          <Link
            href="/"
            className="px-3 py-1.5 bg-shallow border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-drift hover:text-foam"
          >
            ← DAILY DIVE
          </Link>
          <h1
            className="text-3xl tracking-[0.22em] text-foam"
            style={{ textShadow: "-2px 0 0 #4de3ff, 2px 0 0 #ff5d8f" }}
          >
            MY LKRILLION
          </h1>
          <div className="flex items-center gap-2">
            <Link
              href="/leaderboards"
              className="px-3 py-1.5 bg-shallow border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-lumen-cyan"
            >
              LEADERBOARDS
            </Link>
            <Link
              href="/unlimited"
              className="px-3 py-1.5 bg-shallow border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-drift hover:text-foam"
            >
              UNLIMITED ∞
            </Link>
          </div>
        </header>

        {loading ? (
          <div className="py-20 text-center text-2xl text-drift">
            loading profile...
          </div>
        ) : (
          <>
            {/* Profile / Google Login Card */}
            <section className="bg-surface border border-line-muted p-6">
              {data?.user ? (
                <div className="flex flex-col gap-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      {data.user.avatarUrl ? (
                        <img
                          src={data.user.avatarUrl}
                          alt={data.user.name ?? "Avatar"}
                          className="w-14 h-14 border-2 border-lumen-cyan"
                        />
                      ) : (
                        <img
                          src={ASSETS.tiers.krillion}
                          alt="Krill"
                          className="w-14 h-14"
                        />
                      )}
                      <div>
                        <div className="text-2xl text-foam">
                          {data.user.displayName ?? data.user.name ?? "Diver"}
                        </div>
                        <div className="text-base text-lumen-cyan">
                          {data.user.email}
                        </div>
                        <div className="text-xs text-drift mt-1 tracking-wider">
                          ID: {data.user.id} · Single active session enforced
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="px-4 py-2 bg-shallow border border-lumen-pink/60 hover:border-lumen-pink text-sm tracking-[0.2em] text-lumen-pink cursor-pointer"
                    >
                      SIGN OUT
                    </button>
                  </div>

                  {/* Leaderboard Display Name Form */}
                  <form
                    onSubmit={handleSaveDisplayName}
                    className="border-t border-line pt-4 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="displayNameInput"
                        className="text-sm tracking-[0.18em] text-krillion"
                      >
                        LEADERBOARD DISPLAY NAME
                      </label>
                      <span className="text-xs text-drift">
                        3–16 chars · unique · once every 30 days
                      </span>
                    </div>

                    {!data.user.displayNameCanChange && (
                      <div className="px-3 py-2 bg-shallow border border-krillion/40 text-xs tracking-wider text-krillion flex items-center justify-between">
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
                        <span className="text-[10px] text-drift uppercase">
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
                        className="flex-1 bg-abyss border border-line-muted focus:border-lumen-cyan px-3 py-2 text-lg text-foam focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                      <button
                        type="submit"
                        disabled={savingName || !data.user.displayNameCanChange}
                        className="px-5 py-2 bg-shallow border border-lumen-cyan hover:bg-line text-base tracking-[0.18em] text-foam cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-shallow"
                      >
                        {savingName
                          ? "CHECKING..."
                          : !data.user.displayNameCanChange
                          ? "LOCKED"
                          : "SAVE NAME"}
                      </button>
                    </div>
                    {displayNameError && (
                      <p className="text-sm text-lumen-pink">
                        {displayNameError}
                      </p>
                    )}
                    {displayNameSuccess && (
                      <p className="text-sm text-lumen-cyan">
                        {displayNameSuccess}
                      </p>
                    )}
                    {!data.user.displayName && !displayNameError && (
                      <p className="text-xs text-drift">
                        You must set a display name to appear on Daily
                        Leaderboards. (Once set, it is locked for 30 days).
                      </p>
                    )}
                  </form>

                  {/* Diver Callsign Selector */}
                  <div className="border-t border-line pt-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm tracking-[0.18em] text-lumen-cyan">
                        DIVER CALLSIGN &amp; TITLES
                      </span>
                      <span className="text-xs text-drift">
                        Earned via Bounty Board &amp; Flotilla Depth
                      </span>
                    </div>

                    <div className="flex items-center justify-between bg-abyss border border-line p-3">
                      <div>
                        <span className="text-xs text-drift block">EQUIPPED CALLSIGN:</span>
                        <span className="text-lg font-bold font-mono text-krillion">
                          {callsignsData?.activeCallsign ? `[${callsignsData.activeCallsign}]` : "NONE (DEFAULT)"}
                        </span>
                      </div>
                      {callsignsData?.activeCallsign && (
                        <button
                          type="button"
                          disabled={equippingCallsign}
                          onClick={() => handleEquipCallsign(null)}
                          className="px-3 py-1 bg-shallow border border-lumen-pink text-lumen-pink text-xs cursor-pointer hover:bg-line"
                        >
                          UNEQUIP
                        </button>
                      )}
                    </div>

                    {/* Callsign Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                      {callsignsData?.callsigns.map((c) => {
                        const isEquipped = callsignsData.activeCallsign === c.key;
                        return (
                          <div
                            key={c.key}
                            className={`p-2.5 border flex items-center justify-between gap-2 transition-colors ${
                              isEquipped
                                ? "bg-[#0b2133] border-lumen-cyan"
                                : c.unlocked
                                ? "bg-abyss border-line hover:border-line-muted"
                                : "bg-abyss/50 border-line/40 opacity-50"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="font-mono text-sm font-bold"
                                  style={{ color: c.color }}
                                >
                                  [{c.name}]
                                </span>
                                {isEquipped && (
                                  <span className="text-[10px] bg-lumen-cyan/20 text-lumen-cyan px-1 py-0.2 border border-lumen-cyan/40">
                                    ACTIVE
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-drift truncate mt-0.5">
                                {c.unlocked ? c.description : `Locked: ${c.description}`}
                              </p>
                            </div>

                            {c.unlocked && !isEquipped && (
                              <button
                                type="button"
                                disabled={equippingCallsign}
                                onClick={() => handleEquipCallsign(c.key)}
                                className="px-2.5 py-1 bg-shallow border border-lumen-cyan text-lumen-cyan text-xs hover:bg-line cursor-pointer shrink-0"
                              >
                                EQUIP
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-2xl text-foam">
                      GUEST DIVER
                    </div>
                    <p className="text-base text-drift mt-1">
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
                    className="shrink-0 px-5 py-3 bg-shallow border-2 border-lumen-cyan hover:border-lumen-pink text-lg tracking-[0.18em] text-foam hover:bg-line text-center inline-flex items-center justify-center gap-2.5 transition-colors"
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
              <section className="bg-surface border border-line-muted p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-line pb-2">
                  <h2 className="text-xl tracking-[0.2em] text-lumen-cyan">
                    DAILY DIVES
                  </h2>
                  <span className="text-sm text-drift">
                    {data?.dailyStats.played ?? 0} completed
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">BEST</div>
                    <div className="text-2xl text-krillion">
                      {data?.dailyStats.bestScore ?? 0}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">MAX DEPTH</div>
                    <div className="text-2xl text-lumen-cyan">
                      {data?.dailyStats.bestDepth
                        ? `-${data.dailyStats.bestDepth.toLocaleString()}m`
                        : "0m"}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">AVG</div>
                    <div className="text-2xl text-foam">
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
                        <span className="text-drift">{r.date}</span>
                        <span className="text-foam">
                          {r.score} pts (
                          {r.depth > 0 ? `-${r.depth.toLocaleString()}m` : "0m"})
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-drift">No daily dives recorded yet.</p>
                  )}
                </div>
              </section>

              {/* Unlimited Dive Record */}
              <section className="bg-surface border border-line-muted p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-line pb-2">
                  <h2 className="text-xl tracking-[0.2em] text-lumen-pink">
                    UNLIMITED ∞
                  </h2>
                  <span className="text-sm text-drift">
                    {data?.unlimitedStats.played ?? 0} completed
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">BEST</div>
                    <div className="text-2xl text-krillion">
                      {data?.unlimitedStats.bestScore ?? 0}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">MAX DEPTH</div>
                    <div className="text-2xl text-lumen-cyan">
                      {data?.unlimitedStats.bestDepth
                        ? `-${data.unlimitedStats.bestDepth.toLocaleString()}m`
                        : "0m"}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">AVG</div>
                    <div className="text-2xl text-foam">
                      {data?.unlimitedStats.avgScore ?? 0}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-drift tracking-wider flex justify-between bg-abyss border border-line px-3 py-1.5">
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
                        <span className="text-drift">
                          Run #{idx + 1} ({r.status})
                        </span>
                        <span className="text-foam">
                          {r.score} pts (
                          {r.depth > 0 ? `-${r.depth.toLocaleString()}m` : "0m"})
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-drift">
                      No unlimited dives recorded yet.
                    </p>
                  )}
                </div>
              </section>
            </div>

            {/* Saved Game Archive (Max 100 FIFO) */}
            {data?.user && (
              <section className="bg-surface border border-line-muted p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-line pb-2">
                  <h2 className="text-xl tracking-[0.2em] text-krillion">
                    SAVED ARCHIVE
                  </h2>
                  <span className="text-sm text-drift">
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
                          className="flex items-center justify-between bg-abyss border border-line hover:border-lumen-cyan px-3 py-2"
                        >
                          <span className="text-foam tracking-wider">
                            {g.titleLabel}
                          </span>
                          <span className="text-lumen-cyan">
                            {g.totalScore} pts (–{g.depth.toLocaleString()}m)
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-drift">
                    No games archived yet. Press ARCHIVE ⟲ on any completed
                    end screen to save up to 100 dives.
                  </p>
                )}
              </section>
            )}

            {/* Duel Record & History */}
            {data?.user && (
              <section className="bg-surface border border-line-muted p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-line pb-2">
                  <h2 className="text-xl tracking-[0.2em] text-lumen-cyan flex items-center gap-2">
                    <span>⚔</span>
                    <span>DUEL RECORD</span>
                  </h2>
                  <span className="text-sm text-drift">
                    {duelsData?.summary.wins ?? 0}W – {duelsData?.summary.losses ?? 0}L
                    {(duelsData?.summary.ties ?? 0) > 0 && ` – ${duelsData?.summary.ties}T`}
                    {" "}({duelsData?.summary.winRate ?? 0}% WIN RATE)
                  </span>
                </div>

                {/* Summary Grid */}
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="bg-abyss border border-line p-2.5">
                    <div className="text-[10px] text-drift uppercase tracking-wider">Matches</div>
                    <div className="text-lg text-foam font-bold mt-0.5">{duelsData?.summary.total ?? 0}</div>
                  </div>
                  <div className="bg-abyss border border-line p-2.5">
                    <div className="text-[10px] text-drift uppercase tracking-wider">Victories</div>
                    <div className="text-lg text-lumen-cyan font-bold mt-0.5">{duelsData?.summary.wins ?? 0}</div>
                  </div>
                  <div className="bg-abyss border border-line p-2.5">
                    <div className="text-[10px] text-drift uppercase tracking-wider">Defeats</div>
                    <div className="text-lg text-lumen-pink font-bold mt-0.5">{duelsData?.summary.losses ?? 0}</div>
                  </div>
                  <div className="bg-abyss border border-line p-2.5">
                    <div className="text-[10px] text-drift uppercase tracking-wider">Win Rate</div>
                    <div className="text-lg text-gold font-bold mt-0.5">{duelsData?.summary.winRate ?? 0}%</div>
                  </div>
                </div>

                {/* Match List */}
                {duelsData?.duels && duelsData.duels.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {duelsData.duels.map((d) => (
                      <Link
                        key={d.id}
                        href={`/duel/${d.id}`}
                        className="flex items-center justify-between bg-abyss border border-line hover:border-lumen-cyan px-3 py-2 text-sm transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`text-[10px] px-2 py-0.5 font-bold uppercase rounded ${
                              d.outcome === "victory"
                                ? "bg-lumen-cyan/20 text-lumen-cyan border border-lumen-cyan/40"
                                : d.outcome === "defeat"
                                ? "bg-lumen-pink/20 text-lumen-pink border border-lumen-pink/40"
                                : d.outcome === "tie"
                                ? "bg-gold/20 text-gold border border-gold/40"
                                : "bg-drift/20 text-drift border border-drift/40"
                            }`}
                          >
                            {d.outcome}
                          </span>
                          <span className="text-foam truncate">
                            vs {d.opponent.displayName || "Unknown Diver"}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 text-xs">
                          <span className="text-drift">
                            -{d.myDepth.toLocaleString()}m vs -{d.opponentDepth.toLocaleString()}m
                          </span>
                          <span className="text-lumen-cyan font-bold">→</span>
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-drift">
                    No duels recorded yet. Challenge a friend from today's completed Daily Dive end screen!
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
