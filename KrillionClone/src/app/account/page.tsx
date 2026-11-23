"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BuddyAvatar from "@/components/BuddyAvatar";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";
import { ASSETS } from "@/lib/game/constants";
import { validateDisplayNameLocal } from "@/lib/auth/display-name";
import { encodeResultToken, PackedResultPayload } from "@/lib/game/result-codec";
import { formatCallsignLabel } from "@/lib/game/callsigns";
import { useI18n } from "@/lib/i18n/I18nProvider";
import { formatShortDate, MS_PER_DAY } from "@/lib/time";

const DISPLAY_NAME_COOLDOWN_MS = 30 * MS_PER_DAY;

const SAVED_ARCHIVE_PAGE_SIZE = 10;
const DISPLAY_NAME_MAX_LENGTH = 16;
const MAX_VISIBLE_PAGE_BUTTONS = 5;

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
}

interface SavedArchiveGame {
  id: string;
  mode: string;
  titleLabel: string;
  diveDate: string | null;
  totalScore: number;
  depth: number;
  payload: PackedResultPayload;
  savedAt: number;
}

interface SavedArchiveResponse {
  games: SavedArchiveGame[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    maxSaved: number;
  };
}

function buildPaginationItems(
  currentPage: number,
  totalPages: number
): (number | "ellipsis")[] {
  if (totalPages <= MAX_VISIBLE_PAGE_BUTTONS) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  const items: (number | "ellipsis")[] = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) items.push("ellipsis");
  for (let p = start; p <= end; p++) {
    items.push(p);
  }
  if (end < totalPages - 1) items.push("ellipsis");
  items.push(totalPages);
  return items;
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
  const { locale, messages, t, formatter } = useI18n();
  const [data, setData] = useState<AccountData | null>(null);
  const [duelsData, setDuelsData] = useState<{
    summary: DuelSummary;
    duels: DuelRecord[];
  } | null>(null);
  const [callsignsData, setCallsignsData] = useState<{
    activeCallsign: string | null;
    callsigns: CallsignItem[];
  } | null>(null);
  const [archiveData, setArchiveData] = useState<SavedArchiveResponse | null>(
    null
  );
  const [archiveLoading, setArchiveLoading] = useState(false);
  const archiveReqIdRef = useRef(0);
  const [equippingCallsign, setEquippingCallsign] = useState(false);
  const [loading, setLoading] = useState(true);
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [displayNameFocused, setDisplayNameFocused] = useState(false);
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [displayNameSuccess, setDisplayNameSuccess] = useState<string | null>(
    null
  );
  const [savingName, setSavingName] = useState(false);

  const fetchArchivePage = useCallback(async (page: number) => {
    const reqId = ++archiveReqIdRef.current;
    setArchiveLoading(true);
    try {
      const res = await fetch(
        `/api/account/archive?page=${page}&limit=${SAVED_ARCHIVE_PAGE_SIZE}`,
        { cache: "no-store" }
      );
      if (reqId !== archiveReqIdRef.current) return;
      if (res.ok) {
        const parsed = (await res.json()) as SavedArchiveResponse;
        setArchiveData(parsed);
      } else {
        setArchiveData(null);
      }
    } finally {
      if (reqId === archiveReqIdRef.current) {
        setArchiveLoading(false);
      }
    }
  }, []);

  const fetchAccount = useCallback(async () => {
    try {
      const [accRes, duelRes, callsignRes, archiveRes] = await Promise.all([
        fetch("/api/account", { cache: "no-store" }),
        fetch("/api/account/duels", { cache: "no-store" }),
        fetch("/api/account/callsign", { cache: "no-store" }),
        fetch(`/api/account/archive?page=1&limit=${SAVED_ARCHIVE_PAGE_SIZE}`, {
          cache: "no-store",
        }),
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
      if (archiveRes.ok) {
        const archiveJson = (await archiveRes.json()) as SavedArchiveResponse;
        setArchiveData(archiveJson);
      } else {
        setArchiveData(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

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
  }, [fetchAccount]);

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    setDisplayNameError(null);
    setDisplayNameSuccess(null);

    // Strip leading/trailing spaces on client before any check
    const check = validateDisplayNameLocal(displayNameInput, t);
    setDisplayNameInput(check.trimmed);
    if (!check.valid) {
      setDisplayNameError(check.error ?? messages.api.displayNameInvalid);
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
        setDisplayNameError(body.error ?? messages.api.displayNameSaveFailed);
        return;
      }
      setDisplayNameSuccess(
        t("account.displayNameSaved", { name: body.displayName ?? "" })
      );
      await fetchAccount();
    } finally {
      setSavingName(false);
    }
  };

  const lastUpdated = data?.user?.displayNameUpdatedAt ?? null;
  const isCooldown = Boolean(data?.user && !data.user.displayNameCanChange);
  const nextAllowedDate = useMemo(
    () =>
      isCooldown && lastUpdated
        ? formatShortDate(lastUpdated + DISPLAY_NAME_COOLDOWN_MS, locale)
        : data?.user?.displayNameNextChangeDate ?? null,
    [isCooldown, lastUpdated, locale, data?.user?.displayNameNextChangeDate]
  );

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
            {messages.archive.backDaily}
          </Link>
          <h1
            className="text-3xl tracking-[0.22em] text-foam"
            style={{ textShadow: "-2px 2px 0 #ff4d7d, 2px -2px 0 #4de3ff" }}
          >
            {messages.account.title}
          </h1>
          <div className="flex items-center gap-2">
            <Link
              href="/leaderboards"
              className="px-3 py-1.5 bg-shallow border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-lumen-cyan"
            >
              {messages.nav.leaderboards}
            </Link>
            <Link
              href="/unlimited"
              className="px-3 py-1.5 bg-shallow border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-drift hover:text-foam"
            >
              {messages.nav.unlimited}
            </Link>
          </div>
        </header>

        {loading ? (
          <div className="py-20 text-center text-2xl text-drift">
            {messages.account.loading}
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
                          decoding="async"
                          className="w-14 h-14 border-2 border-lumen-cyan"
                        />
                      ) : callsignsData?.activeCallsign ? (
                        <div className="w-14 h-14 border-2 border-lumen-cyan bg-abyss flex items-center justify-center">
                          <BuddyAvatar callsignKey={callsignsData.activeCallsign} size="lg" loading="eager" />
                        </div>
                      ) : (
                        <img
                          src={ASSETS.tiers.krillion}
                          alt="Krill"
                          decoding="async"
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
                          {t("account.sessionInfo", { id: data.user.id })}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="px-4 py-2 bg-shallow border border-lumen-pink/60 hover:border-lumen-pink text-sm tracking-[0.2em] text-lumen-pink cursor-pointer"
                    >
                      {messages.account.signOut}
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
                        {messages.account.displayNameLabel}
                      </label>
                      <span className="text-xs text-drift">
                        {messages.account.displayNameRules}
                      </span>
                    </div>

                    {!data.user.displayNameCanChange && (
                      <div className="px-3 py-2 bg-shallow border border-krillion/40 text-xs tracking-wider text-krillion flex items-center justify-between">
                        <span>
                          {t("account.nameLocked", {
                            days: t(
                              data.user.displayNameRemainingDays === 1
                                ? "leaderboards.daySingleCount"
                                : "leaderboards.daysCount",
                              {
                                count: formatter.number(
                                  data.user.displayNameRemainingDays ?? 0
                                ),
                              }
                            ),
                            date: nextAllowedDate ?? "",
                          })}
                        </span>
                        <span className="text-[10px] text-drift uppercase">
                          {messages.account.cooldownBadge}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2">
                      <div
                        className="flex-1 flex items-center gap-2 bg-abyss border transition-colors"
                        style={{
                          padding: "4px 10px 4px 12px",
                          borderColor: !data.user.displayNameCanChange
                            ? "#2a3b59"
                            : displayNameFocused
                              ? "#4de3ff"
                              : "#2a3b59",
                          boxShadow:
                            data.user.displayNameCanChange && displayNameFocused
                              ? "0 0 12px rgba(77, 227, 255, 0.2)"
                              : undefined,
                        }}
                      >
                        <div className="flex-1 min-w-0 flex flex-col justify-center">
                          <input
                            id="displayNameInput"
                            type="text"
                            value={displayNameInput}
                            disabled={!data.user.displayNameCanChange}
                            onFocus={() => setDisplayNameFocused(true)}
                            onBlur={() => setDisplayNameFocused(false)}
                            onChange={(e) => {
                              setDisplayNameInput(e.target.value);
                              setDisplayNameError(null);
                              setDisplayNameSuccess(null);
                            }}
                            maxLength={24}
                            placeholder="e.g. ABYSSAL_KRILL"
                            className="w-full py-1 text-lg tracking-wider text-foam focus:outline-none disabled:opacity-55 disabled:cursor-not-allowed"
                            style={{
                              backgroundColor: "transparent",
                              borderBottom: !data.user.displayNameCanChange
                                ? "1px dashed rgba(255, 209, 102, 0.22)"
                                : displayNameFocused
                                  ? "1px dashed rgba(77, 227, 255, 0.55)"
                                  : "1px dashed rgba(125, 147, 184, 0.28)",
                            }}
                          />
                        </div>
                        <div className="flex items-center gap-2 shrink-0 select-none pointer-events-none">
                          {data.user.displayNameCanChange && (
                            <span
                              className="text-xs tracking-wider"
                              style={{
                                color:
                                  displayNameInput.trim().length >
                                  DISPLAY_NAME_MAX_LENGTH
                                    ? "#ff5d8f"
                                    : displayNameFocused
                                      ? "#4de3ff"
                                      : "#7d93b8",
                              }}
                            >
                              {displayNameInput.trim().length}/
                              {DISPLAY_NAME_MAX_LENGTH}
                            </span>
                          )}
                          <img
                            src={ASSETS.krillWriter}
                            alt=""
                            aria-hidden="true"
                            loading="lazy"
                            decoding="async"
                            className={
                              !data.user.displayNameCanChange
                                ? ""
                                : displayNameFocused
                                  ? "animate-krill-write"
                                  : "animate-krill-idle"
                            }
                            style={{
                              height: "36px",
                              width: "auto",
                              imageRendering: "pixelated",
                              opacity: data.user.displayNameCanChange ? 1 : 0.5,
                              filter: !data.user.displayNameCanChange
                                ? "grayscale(30%)"
                                : displayNameFocused
                                  ? "drop-shadow(0 0 8px rgba(255, 209, 102, 0.55))"
                                  : "drop-shadow(0 0 5px rgba(255, 93, 143, 0.35))",
                            }}
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={savingName || !data.user.displayNameCanChange}
                        className="px-5 py-2 bg-shallow border border-lumen-cyan hover:bg-line text-base tracking-[0.18em] text-foam cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-shallow"
                      >
                        {savingName
                          ? messages.account.savingName
                          : !data.user.displayNameCanChange
                            ? messages.account.lockedButton
                            : messages.account.saveName}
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
                        {messages.account.displayNameHint}
                      </p>
                    )}
                  </form>

                  {/* Diver Callsign Selector */}
                  <div className="border-t border-line pt-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm tracking-[0.18em] text-lumen-cyan">
                        {messages.account.callsignTitle}
                      </span>
                      <span className="text-xs text-drift">
                        {messages.account.callsignSubtitle}
                      </span>
                    </div>

                    <div className="flex items-center justify-between bg-abyss border border-line p-3">
                      <div className="flex items-center gap-3">
                        {callsignsData?.activeCallsign && (
                          <BuddyAvatar callsignKey={callsignsData.activeCallsign} size="md" />
                        )}
                        <div>
                          <span className="text-xs text-drift block">
                            {messages.account.equippedCallsign}
                          </span>
                          <span className="text-lg font-bold uppercase text-krillion">
                            {callsignsData?.activeCallsign
                              ? `[${formatCallsignLabel(callsignsData.activeCallsign)}]`
                              : messages.account.noneDefault}
                          </span>
                        </div>
                      </div>
                      {callsignsData?.activeCallsign && (
                        <button
                          type="button"
                          disabled={equippingCallsign}
                          onClick={() => handleEquipCallsign(null)}
                          className="px-3 py-1 bg-shallow border border-lumen-pink text-lumen-pink text-xs cursor-pointer hover:bg-line"
                        >
                          {messages.account.unequip}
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
                            <div className="flex items-center gap-2.5 min-w-0">
                              <BuddyAvatar
                                callsignKey={c.key}
                                size="md"
                                animated={c.unlocked}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="text-xl font-bold uppercase"
                                    style={{ color: c.color }}
                                  >
                                    [{c.name}]
                                  </span>
                                  {isEquipped && (
                                    <span className="text-[10px] bg-lumen-cyan/20 text-lumen-cyan px-1 py-0.2 border border-lumen-cyan/40">
                                      {messages.account.activeBadge}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-drift truncate mt-0.5">
                                  {c.unlocked
                                    ? c.description
                                    : t("account.lockedPrefix", { desc: c.description })}
                                </p>
                              </div>
                            </div>

                            {c.unlocked && !isEquipped && (
                              <button
                                type="button"
                                disabled={equippingCallsign}
                                onClick={() => handleEquipCallsign(c.key)}
                                className="px-2.5 py-1 bg-shallow border border-lumen-cyan text-lumen-cyan text-xs hover:bg-line cursor-pointer shrink-0"
                              >
                                {messages.account.equip}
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
                      {messages.account.guestDiver}
                    </div>
                    <p className="text-base text-drift mt-1">
                      {messages.account.guestDesc}
                    </p>
                    {!data?.googleConfigured && (
                      <p className="text-sm text-[#ff9f43] mt-2">
                        {messages.account.googleEnvHint}
                      </p>
                    )}
                  </div>
                  <a
                    href="/api/auth/google"
                    className="shrink-0 px-5 py-3 bg-shallow border-2 border-lumen-cyan hover:border-lumen-pink text-lg tracking-[0.18em] text-foam hover:bg-line text-center inline-flex items-center justify-center gap-2.5 transition-colors"
                  >
                    <PixelGoogleIcon size={18} />
                    <span>{messages.account.loginGoogle}</span>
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
                    {messages.account.dailyDives}
                  </h2>
                  <span className="text-sm text-drift">
                    {t("account.completedCount", {
                      count: formatter.number(data?.dailyStats.played ?? 0),
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">{messages.account.best}</div>
                    <div className="text-2xl text-krillion">
                      {formatter.number(data?.dailyStats.bestScore ?? 0)}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">{messages.account.maxDepth}</div>
                    <div className="text-2xl text-lumen-cyan">
                      {data?.dailyStats.bestDepth
                        ? formatter.depth(data.dailyStats.bestDepth, true)
                        : formatter.depth(0)}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">{messages.account.avg}</div>
                    <div className="text-2xl text-foam">
                      {formatter.number(data?.dailyStats.avgScore ?? 0)}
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
                          {formatter.number(r.score)} {messages.leaderboards.ptsLabel} (
                          {r.depth > 0 ? formatter.depth(r.depth, true) : formatter.depth(0)})
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-drift">{messages.account.noDailyRecorded}</p>
                  )}
                </div>
              </section>

              {/* Unlimited Dive Record */}
              <section className="bg-surface border border-line-muted p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-line pb-2">
                  <h2 className="text-xl tracking-[0.2em] text-lumen-pink">
                    {messages.account.unlimitedTitle}
                  </h2>
                  <span className="text-sm text-drift">
                    {t("account.completedCount", {
                      count: formatter.number(data?.unlimitedStats.played ?? 0),
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">{messages.account.best}</div>
                    <div className="text-2xl text-krillion">
                      {formatter.number(data?.unlimitedStats.bestScore ?? 0)}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">{messages.account.maxDepth}</div>
                    <div className="text-2xl text-lumen-cyan">
                      {data?.unlimitedStats.bestDepth
                        ? formatter.depth(data.unlimitedStats.bestDepth, true)
                        : formatter.depth(0)}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2">
                    <div className="text-xs text-drift">{messages.account.avg}</div>
                    <div className="text-2xl text-foam">
                      {formatter.number(data?.unlimitedStats.avgScore ?? 0)}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-drift tracking-wider flex justify-between bg-abyss border border-line px-3 py-1.5">
                  <span>
                    {t("account.historyLabel", {
                      count: formatter.number(data?.unlimitedStats.historyCount ?? 0),
                      max: formatter.number(data?.unlimitedStats.maxHistory ?? 1000),
                    })}
                  </span>
                  <span>
                    {t("account.poolLabel", {
                      count: formatter.number(data?.unlimitedStats.globalPoolCount ?? 0),
                    })}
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
                          {t("account.runLabel", {
                            num: formatter.number(idx + 1),
                            status: r.status,
                          })}
                        </span>
                        <span className="text-foam">
                          {formatter.number(r.score)} {messages.leaderboards.ptsLabel} (
                          {r.depth > 0 ? formatter.depth(r.depth, true) : formatter.depth(0)})
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-drift">
                      {messages.account.noUnlimitedRecorded}
                    </p>
                  )}
                </div>
              </section>
            </div>

            {/* Saved Game Archive (Max 100 FIFO, Server-Paginated) */}
            {data?.user &&
              (() => {
                const archiveGames = archiveData?.games ?? [];
                const archiveTotal = archiveData?.pagination.total ?? 0;
                const archivePage = archiveData?.pagination.page ?? 1;
                const archiveTotalPages =
                  archiveData?.pagination.totalPages ?? 1;
                const pageItems = buildPaginationItems(
                  archivePage,
                  archiveTotalPages
                );

                return (
                  <section className="bg-surface border border-line-muted p-5 flex flex-col gap-3">
                    <div className="flex items-center justify-between border-b border-line pb-2">
                      <h2 className="text-xl tracking-[0.2em] text-krillion">
                        {messages.account.savedArchiveTitle}
                      </h2>
                      <span className="text-sm text-drift">
                        {t("account.savedCount", {
                          count: formatter.number(archiveTotal),
                        })}
                      </span>
                    </div>

                    {archiveLoading && archiveGames.length === 0 ? (
                      <p className="py-6 text-center text-sm tracking-wider text-drift animate-pulse">
                        {messages.account.archiveLoading}
                      </p>
                    ) : archiveGames.length > 0 ? (
                      <>
                        <div
                          className={`grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm transition-opacity ${
                            archiveLoading
                              ? "opacity-50 pointer-events-none"
                              : ""
                          }`}
                        >
                          {archiveGames.map((g) => {
                            const token = encodeResultToken(g.payload);
                            return (
                              <Link
                                key={g.id}
                                href={`/result?r=${encodeURIComponent(token)}`}
                                className="flex items-center justify-between bg-abyss border border-line hover:border-lumen-cyan px-3 py-2 transition-colors"
                              >
                                <span className="text-foam tracking-wider truncate pr-2">
                                  {g.titleLabel}
                                </span>
                                <span className="text-lumen-cyan shrink-0">
                                  {formatter.number(g.totalScore)}{" "}
                                  {messages.leaderboards.ptsLabel} (
                                  {formatter.depth(g.depth, true)})
                                </span>
                              </Link>
                            );
                          })}
                        </div>

                        {archiveTotalPages > 1 && (
                          <nav
                            aria-label={messages.account.savedArchiveTitle}
                            className="border-t border-line pt-3 flex items-center justify-between gap-2"
                          >
                            <button
                              type="button"
                              disabled={archiveLoading || archivePage <= 1}
                              onClick={() =>
                                void fetchArchivePage(archivePage - 1)
                              }
                              className="px-3 py-1 bg-shallow border border-line hover:border-lumen-cyan text-xs tracking-[0.18em] text-foam cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-line"
                            >
                              {messages.account.archivePrev}
                            </button>

                            <div className="hidden sm:flex items-center gap-1">
                              {pageItems.map((item, idx) =>
                                item === "ellipsis" ? (
                                  <span
                                    key={`ellipsis-${idx}`}
                                    className="px-1.5 text-xs text-drift"
                                  >
                                    …
                                  </span>
                                ) : (
                                  <button
                                    key={item}
                                    type="button"
                                    disabled={
                                      archiveLoading || item === archivePage
                                    }
                                    onClick={() => void fetchArchivePage(item)}
                                    aria-current={
                                      item === archivePage ? "page" : undefined
                                    }
                                    className={`min-w-[28px] px-2 py-1 border text-xs tracking-wider transition-colors ${
                                      item === archivePage
                                        ? "bg-[#0b2133] border-lumen-cyan text-lumen-cyan font-bold cursor-default"
                                        : "bg-abyss border-line text-drift hover:border-lumen-cyan/60 hover:text-foam cursor-pointer disabled:opacity-50"
                                    }`}
                                  >
                                    {formatter.number(item)}
                                  </button>
                                )
                              )}
                            </div>

                            <span className="sm:hidden text-xs tracking-[0.18em] text-drift">
                              {t("account.archivePageOf", {
                                page: formatter.number(archivePage),
                                total: formatter.number(archiveTotalPages),
                              })}
                            </span>

                            <button
                              type="button"
                              disabled={
                                archiveLoading ||
                                archivePage >= archiveTotalPages
                              }
                              onClick={() =>
                                void fetchArchivePage(archivePage + 1)
                              }
                              className="px-3 py-1 bg-shallow border border-line hover:border-lumen-cyan text-xs tracking-[0.18em] text-foam cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-line"
                            >
                              {messages.account.archiveNext}
                            </button>
                          </nav>
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-drift">
                        {messages.account.noArchiveSaved}
                      </p>
                    )}
                  </section>
                );
              })()}

            {/* Duel Record & History */}
            {data?.user && (
              <section className="bg-surface border border-line-muted p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-line pb-2">
                  <h2 className="text-xl tracking-[0.2em] text-lumen-cyan flex items-center gap-2">
                    <span>⚔</span>
                    <span>{messages.account.duelRecordTitle}</span>
                  </h2>
                  <span className="text-sm text-drift">
                    {t("account.winRateSummary", {
                      wins: formatter.number(duelsData?.summary.wins ?? 0),
                      losses: formatter.number(duelsData?.summary.losses ?? 0),
                      ties:
                        (duelsData?.summary.ties ?? 0) > 0
                          ? ` – ${formatter.number(duelsData?.summary.ties ?? 0)}${messages.leaderboards.tiesShort}`
                          : "",
                      rate: formatter.number(duelsData?.summary.winRate ?? 0),
                    })}
                  </span>
                </div>

                {/* Summary Grid */}
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="bg-abyss border border-line p-2.5">
                    <div className="text-[10px] text-drift uppercase tracking-wider">
                      {messages.account.matches}
                    </div>
                    <div className="text-lg text-foam font-bold mt-0.5">
                      {formatter.number(duelsData?.summary.total ?? 0)}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2.5">
                    <div className="text-[10px] text-drift uppercase tracking-wider">
                      {messages.account.victories}
                    </div>
                    <div className="text-lg text-lumen-cyan font-bold mt-0.5">
                      {formatter.number(duelsData?.summary.wins ?? 0)}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2.5">
                    <div className="text-[10px] text-drift uppercase tracking-wider">
                      {messages.account.defeats}
                    </div>
                    <div className="text-lg text-lumen-pink font-bold mt-0.5">
                      {formatter.number(duelsData?.summary.losses ?? 0)}
                    </div>
                  </div>
                  <div className="bg-abyss border border-line p-2.5">
                    <div className="text-[10px] text-drift uppercase tracking-wider">
                      {messages.account.winRate}
                    </div>
                    <div className="text-lg text-gold font-bold mt-0.5">
                      {formatter.percent(duelsData?.summary.winRate ?? 0, false)}
                    </div>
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
                            {t("account.vsLabel", {
                              name:
                                d.opponent.displayName || messages.account.unknownDiver,
                            })}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 text-xs">
                          <span className="text-drift">
                            {formatter.depth(d.myDepth, true)} vs{" "}
                            {formatter.depth(d.opponentDepth, true)}
                          </span>
                          <span className="text-lumen-cyan font-bold">→</span>
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-drift">
                    {messages.account.noDuelsRecorded}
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
