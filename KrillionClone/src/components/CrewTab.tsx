"use client";

import { useEffect, useState } from "react";
import BuddyAvatar from "@/components/BuddyAvatar";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";
import { formatCallsignLabel } from "@/lib/game/callsigns";
import { useI18n } from "@/lib/i18n/I18nProvider";

interface CrewMilestone {
  tier: number;
  depth: number;
  callsignKey: string;
  name: string;
}

interface CrewData {
  id: string;
  name: string;
  inviteCode: string;
  captainId: string;
  createdAt: number;
  isCaptain: boolean;
  userRole: string;
  memberCount: number;
  maxMembers: number;
  weeklyDepthMeters: number;
  currentTier: number;
  nextMilestone: CrewMilestone | null;
  milestones: CrewMilestone[];
}

interface CrewMemberItem {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  activeCallsign: string | null;
  role: string;
  joinedAt: number;
  isCurrentUser: boolean;
  todayScore: number;
  todayDepth: number;
  hasCompletedToday: boolean;
}

interface CrewResponse {
  isLoggedIn: boolean;
  inCrew: boolean;
  crew?: CrewData;
  roster?: CrewMemberItem[];
}

export default function CrewTab() {
  const { messages, t, formatter } = useI18n();
  const [data, setData] = useState<CrewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);

  // Form states
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [createNameInput, setCreateNameInput] = useState("");
  const [renameInput, setRenameInput] = useState("");
  const [isRenaming, setIsRenaming] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [duelCreatingFor, setDuelCreatingFor] = useState<string | null>(null);
  const [duelLinkResult, setDuelLinkResult] = useState<{
    displayName: string;
    url: string;
  } | null>(null);

  const fetchCrew = async () => {
    try {
      const res = await fetch("/api/crew", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as CrewResponse;
        setData(json);
        if (json.crew?.name) {
          setRenameInput(json.crew.name);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchCrew();
  }, []);

  const handleJoinCrew = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setSubmittingAction(true);
    try {
      const res = await fetch("/api/crew/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: joinCodeInput.trim() }),
      });
      const body = await res.json();
      if (!res.ok) {
        setActionError(body.error ?? messages.api.crewJoinFailed);
        return;
      }
      setJoinCodeInput("");
      await fetchCrew();
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCreateCrew = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setSubmittingAction(true);
    try {
      const res = await fetch("/api/crew", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: createNameInput.trim() }),
      });
      const body = await res.json();
      if (!res.ok) {
        setActionError(body.error ?? messages.api.crewCreateFailed);
        return;
      }
      setCreateNameInput("");
      await fetchCrew();
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRenameCrew = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setSubmittingAction(true);
    try {
      const res = await fetch("/api/crew", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: renameInput.trim() }),
      });
      const body = await res.json();
      if (!res.ok) {
        setActionError(body.error ?? messages.api.crewRenameFailed);
        return;
      }
      setIsRenaming(false);
      await fetchCrew();
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleLeaveCrew = async () => {
    setActionError(null);
    setSubmittingAction(true);
    try {
      const res = await fetch("/api/crew/leave", { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setActionError(body.error ?? messages.api.crewLeaveFailed);
        return;
      }
      setConfirmLeave(false);
      await fetchCrew();
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleKickMember = async (userId: string, displayName: string) => {
    if (!window.confirm(t("crew.kickConfirm", { name: displayName }))) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/crew/members/${userId}`, { method: "DELETE" });
      const body = await res.json();
      if (!res.ok) {
        setActionError(body.error ?? messages.api.crewKickFailed);
        return;
      }
      await fetchCrew();
    } catch {
      setActionError(messages.api.crewKickFailed);
    }
  };

  const handleChallengeMember = async (member: CrewMemberItem) => {
    setDuelCreatingFor(member.userId);
    setActionError(null);
    try {
      const res = await fetch("/api/duel/create", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setActionError(json.error ?? messages.api.crewChallengeNeedDaily);
        return;
      }
      setDuelLinkResult({
        displayName: member.displayName,
        url: json.shareUrl ?? `${window.location.origin}/duel/${json.duelId}`,
      });
    } catch {
      setActionError(messages.api.crewChallengeFailed);
    } finally {
      setDuelCreatingFor(null);
    }
  };

  const copyInviteCode = () => {
    if (!data?.crew?.inviteCode) return;
    navigator.clipboard.writeText(data.crew.inviteCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-drift tracking-widest animate-pulse">
        {messages.crew.scanningRadar}
      </div>
    );
  }

  // 1. Not logged in
  if (!data?.isLoggedIn) {
    return (
      <div className="bg-surface border border-line-light p-8 text-center flex flex-col items-center gap-4 max-w-lg mx-auto">
        <span className="text-4xl">⚓</span>
        <h2 className="text-2xl tracking-[0.2em] text-foam">
          {messages.crew.privateCrewsTitle}
        </h2>
        <p className="text-base text-drift leading-relaxed max-w-md">
          {messages.crew.privateCrewsDesc}
        </p>
        <a
          href="/api/auth/google"
          className="mt-2 px-6 py-3 bg-shallow border-2 border-lumen-cyan hover:border-lumen-pink text-lg tracking-[0.2em] text-foam inline-flex items-center gap-2.5 transition-colors"
        >
          <PixelGoogleIcon size={18} color="currentColor" className="text-lumen-cyan" />
          <span>{messages.crew.loginToJoin}</span>
        </a>
      </div>
    );
  }

  // 2. Logged in, not in a crew
  if (!data.inCrew) {
    return (
      <div className="flex flex-col gap-6 max-w-xl mx-auto">
        {actionError && (
          <div className="bg-[#1a0b14] border border-lumen-pink text-lumen-pink text-sm p-3 text-center">
            {actionError}
          </div>
        )}

        {/* Join Crew Card */}
        <section className="bg-surface border border-line-light p-6 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xl tracking-[0.2em] text-lumen-cyan">
            <span>⚓</span>
            <span>{messages.crew.joinCrewTitle}</span>
          </div>
          <p className="text-sm text-drift">
            {messages.crew.joinCrewDesc}
          </p>
          <form onSubmit={handleJoinCrew} className="flex gap-2 mt-1">
            <input
              type="text"
              maxLength={6}
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              placeholder={messages.crew.joinPlaceholder}
              className="flex-1 bg-abyss border-2 border-line focus:border-lumen-cyan px-4 py-2 text-2xl text-foam uppercase tracking-widest focus:outline-none"
            />
            <button
              type="submit"
              disabled={submittingAction || joinCodeInput.trim().length !== 6}
              className="px-6 py-2 bg-lumen-cyan hover:bg-[#3ec4dd] disabled:opacity-50 text-abyss font-bold text-lg tracking-wider cursor-pointer"
            >
              {submittingAction ? messages.crew.joining : messages.crew.joinBtn}
            </button>
          </form>
        </section>

        {/* Create Crew Card */}
        <section className="bg-surface border border-line-light p-6 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xl tracking-[0.2em] text-krillion">
            <span>👑</span>
            <span>{messages.crew.createCrewTitle}</span>
          </div>
          <p className="text-sm text-drift">
            {messages.crew.createCrewDesc}
          </p>
          <form onSubmit={handleCreateCrew} className="flex gap-2 mt-1">
            <input
              type="text"
              maxLength={20}
              value={createNameInput}
              onChange={(e) => setCreateNameInput(e.target.value)}
              placeholder={messages.crew.createPlaceholder}
              className="flex-1 bg-abyss border-2 border-line focus:border-krillion px-4 py-2 text-lg text-foam tracking-wider focus:outline-none"
            />
            <button
              type="submit"
              disabled={submittingAction || createNameInput.trim().length < 3}
              className="px-6 py-2 bg-krillion hover:bg-[#e0b852] disabled:opacity-50 text-abyss font-bold text-lg tracking-wider cursor-pointer"
            >
              {submittingAction ? messages.crew.creating : messages.crew.createBtn}
            </button>
          </form>
        </section>
      </div>
    );
  }

  // 3. Logged in and active in a crew
  const crew = data.crew!;
  const roster = data.roster ?? [];

  return (
    <div className="flex flex-col gap-6 max-w-3xl mx-auto">
      {actionError && (
        <div className="bg-[#1a0b14] border border-lumen-pink text-lumen-pink text-sm p-3 text-center">
          {actionError}
        </div>
      )}

      {/* Duel Link Popover Modal */}
      {duelLinkResult && (
        <div className="bg-[#0b2133] border-2 border-lumen-cyan p-4 flex flex-col gap-2 shadow-[0_0_25px_rgba(77,227,255,0.3)]">
          <div className="flex items-center justify-between">
            <span className="text-base text-lumen-cyan tracking-wider font-bold">
              {messages.crew.duelGenerated}
            </span>
            <button
              type="button"
              onClick={() => setDuelLinkResult(null)}
              className="text-drift hover:text-foam text-sm"
            >
              ✕
            </button>
          </div>
          <p className="text-xs text-foam">
            {t("crew.sendLinkTo", { name: duelLinkResult.displayName })}
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={duelLinkResult.url}
              className="flex-1 bg-abyss border border-line px-3 py-1.5 text-xs text-drift"
            />
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(duelLinkResult.url);
                alert(messages.common.copiedLink);
              }}
              className="px-3 py-1.5 bg-lumen-cyan text-abyss text-xs font-bold cursor-pointer hover:bg-[#3ec4dd]"
            >
              {messages.common.copy}
            </button>
          </div>
        </div>
      )}

      {/* Crew Overview Card */}
      <section className="bg-surface border border-line-light p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4 border-b border-line pb-3">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-2xl">⚓</span>
              <h2 className="text-2xl tracking-[0.2em] text-foam font-bold">
                {crew.name}
              </h2>
              {crew.isCaptain && (
                <span className="text-xs bg-krillion/20 text-krillion border border-krillion/40 px-2 py-0.5 tracking-wider">
                  {messages.crew.captainBadge}
                </span>
              )}
            </div>
            <p className="text-xs text-drift tracking-widest mt-1">
              {t("crew.diversActive", {
                count: formatter.number(crew.memberCount),
                max: formatter.number(crew.maxMembers),
              })}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyInviteCode}
              className="px-3 py-1.5 bg-shallow border border-lumen-cyan hover:bg-line text-xs text-lumen-cyan tracking-wider cursor-pointer transition-colors"
              title={messages.crew.copyCodeTitle}
            >
              {copiedCode
                ? messages.common.copied
                : t("crew.codeLabel", { code: crew.inviteCode })}
            </button>

            {crew.isCaptain && !isRenaming && (
              <button
                type="button"
                onClick={() => setIsRenaming(true)}
                className="px-2.5 py-1.5 bg-shallow border border-line-light hover:border-krillion text-xs text-drift hover:text-krillion cursor-pointer"
              >
                {messages.crew.rename}
              </button>
            )}

            {!confirmLeave ? (
              <button
                type="button"
                onClick={() => setConfirmLeave(true)}
                className="px-2.5 py-1.5 bg-[#1a0b14] border border-lumen-pink/50 hover:border-lumen-pink text-xs text-lumen-pink cursor-pointer"
              >
                {messages.crew.leave}
              </button>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleLeaveCrew}
                  disabled={submittingAction}
                  className="px-2 py-1 bg-lumen-pink text-abyss text-xs font-bold cursor-pointer"
                >
                  {messages.crew.confirmLeave}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLeave(false)}
                  className="px-2 py-1 border border-line-light text-drift text-xs cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Rename Input (Captain Only) */}
        {isRenaming && (
          <form onSubmit={handleRenameCrew} className="flex gap-2 p-2 bg-abyss border border-krillion">
            <input
              type="text"
              maxLength={20}
              value={renameInput}
              onChange={(e) => setRenameInput(e.target.value)}
              className="flex-1 bg-transparent px-2 text-sm text-foam focus:outline-none"
            />
            <button
              type="submit"
              disabled={submittingAction || renameInput.trim().length < 3}
              className="px-3 py-1 bg-krillion text-abyss text-xs font-bold cursor-pointer"
            >
              {messages.crew.save}
            </button>
            <button
              type="button"
              onClick={() => setIsRenaming(false)}
              className="px-2 py-1 border border-line-light text-drift text-xs cursor-pointer"
            >
              {messages.common.cancel}
            </button>
          </form>
        )}

        {/* Weekly Collective Depth Gauge */}
        <div className="bg-abyss border border-line p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs text-drift uppercase tracking-wider block">
                {messages.crew.weeklyDepth}
              </span>
              <span className="text-2xl text-lumen-cyan font-bold">
                {formatter.depth(crew.weeklyDepthMeters, true)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs text-drift uppercase tracking-wider block">
                {messages.crew.nextMilestone}
              </span>
              <span className="text-sm text-krillion font-bold">
                {crew.nextMilestone
                  ? `${crew.nextMilestone.name} (${formatter.depth(crew.nextMilestone.depth, true)})`
                  : messages.crew.maxTierReached}
              </span>
            </div>
          </div>

          {/* Milestone Tier Ladder */}
          <div className="grid grid-cols-4 gap-2 pt-1 text-center">
            {crew.milestones.map((m) => {
              const reached = crew.weeklyDepthMeters >= m.depth;
              return (
                <div
                  key={m.tier}
                  className={`p-2 border transition-colors ${
                    reached
                      ? "bg-[#0b2133] border-lumen-cyan text-lumen-cyan"
                      : "bg-surface border-line text-drift/60"
                  }`}
                >
                  <div className="text-[10px] tracking-wider uppercase font-bold">
                    T{formatter.number(m.tier)} · {m.name}
                  </div>
                  <div className="text-xs mt-0.5">
                    -{formatter.number(m.depth / 1000)}k m
                  </div>
                  <div className="flex justify-center my-1">
                    <BuddyAvatar
                      callsignKey={m.callsignKey}
                      size="sm"
                      animated={reached}
                    />
                  </div>
                  <div className="text-[10px] text-krillion mt-0.5 uppercase truncate">
                    [{formatCallsignLabel(m.callsignKey)}]
                  </div>
                  <div className="text-[10px] mt-0.5 font-bold">
                    {reached ? messages.crew.unlocked : messages.crew.locked}
                  </div>
                </div>
              );
            })}
          </div>
          <span className="text-[11px] text-drift/70 text-center tracking-wider">
            {messages.crew.poolFooter}
          </span>
        </div>
      </section>

      {/* Private Crew Daily Leaderboard */}
      <section className="bg-surface border border-line-light p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-line pb-2">
          <div className="flex items-center gap-2">
            <span className="text-xl text-lumen-cyan">⚔</span>
            <span className="text-lg tracking-[0.2em] text-foam">
              {messages.crew.todaysDescent}
            </span>
          </div>
          <span className="text-xs text-drift">
            {t("crew.divesLogged", {
              done: formatter.number(roster.filter((r) => r.hasCompletedToday).length),
              total: formatter.number(roster.length),
            })}
          </span>
        </div>

        <div className="flex flex-col gap-2">
          {roster.map((member, idx) => (
            <div
              key={member.userId}
              className={`p-3 border flex items-center justify-between gap-3 transition-colors ${
                member.isCurrentUser
                  ? "bg-[#0b2133]/60 border-lumen-cyan"
                  : "bg-abyss border-line hover:border-line-light"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-5 text-center text-sm font-bold text-drift">
                  {formatter.number(idx + 1)}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 truncate">
                    {member.activeCallsign && (
                      <>
                        <BuddyAvatar callsignKey={member.activeCallsign} size="sm" />
                        <span className="text-xs text-lumen-cyan tracking-wider uppercase shrink-0">
                          [{formatCallsignLabel(member.activeCallsign)}]
                        </span>
                      </>
                    )}
                    <span
                      className={`text-base font-bold truncate ${
                        member.isCurrentUser ? "text-lumen-cyan" : "text-foam"
                      }`}
                    >
                      {member.displayName}
                    </span>
                    {member.role === "captain" && (
                      <span className="text-[10px] text-krillion shrink-0">
                        👑
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-drift">
                    {member.hasCompletedToday ? (
                      <span className="text-lumen-cyan">
                        {formatter.depth(member.todayDepth, true)} ({formatter.number(member.todayScore)} {messages.leaderboards.ptsLabel})
                      </span>
                    ) : (
                      <span className="text-drift/50">{messages.crew.noDiveToday}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Action column */}
              <div className="flex items-center gap-2 shrink-0">
                {!member.isCurrentUser && (
                  <button
                    type="button"
                    disabled={duelCreatingFor === member.userId}
                    onClick={() => handleChallengeMember(member)}
                    className="px-2.5 py-1 bg-shallow border border-lumen-cyan/60 hover:border-lumen-cyan hover:bg-line text-xs text-lumen-cyan font-bold tracking-wider cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    {duelCreatingFor === member.userId ? "..." : messages.crew.duelBtn}
                  </button>
                )}

                {crew.isCaptain && !member.isCurrentUser && (
                  <button
                    type="button"
                    onClick={() => handleKickMember(member.userId, member.displayName)}
                    className="w-6 h-6 border border-line-light text-drift hover:text-lumen-pink hover:border-lumen-pink flex items-center justify-center text-xs cursor-pointer transition-colors"
                    title={messages.crew.kickTitle}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
