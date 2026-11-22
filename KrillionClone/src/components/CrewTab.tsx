"use client";

import { useEffect, useState } from "react";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";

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
        setActionError(body.error ?? "Failed to join crew.");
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
        setActionError(body.error ?? "Failed to create crew.");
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
        setActionError(body.error ?? "Failed to rename crew.");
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
        setActionError(body.error ?? "Failed to leave crew.");
        return;
      }
      setConfirmLeave(false);
      await fetchCrew();
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleKickMember = async (userId: string, displayName: string) => {
    if (!window.confirm(`Kick ${displayName} from the crew?`)) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/crew/members/${userId}`, { method: "DELETE" });
      const body = await res.json();
      if (!res.ok) {
        setActionError(body.error ?? "Failed to kick member.");
        return;
      }
      await fetchCrew();
    } catch {
      setActionError("Failed to kick member.");
    }
  };

  const handleChallengeMember = async (member: CrewMemberItem) => {
    setDuelCreatingFor(member.userId);
    setActionError(null);
    try {
      const res = await fetch("/api/duel/create", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setActionError(json.error ?? "Complete today's Daily Dive first to challenge!");
        return;
      }
      setDuelLinkResult({
        displayName: member.displayName,
        url: json.shareUrl ?? `${window.location.origin}/duel/${json.duelId}`,
      });
    } catch {
      setActionError("Failed to generate challenge link.");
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
      <div className="py-12 text-center text-[#7d93b8] tracking-widest animate-pulse">
        SCANNING FLOTILLA RADAR...
      </div>
    );
  }

  // 1. Not logged in
  if (!data?.isLoggedIn) {
    return (
      <div className="bg-[#081120] border border-[#2a3c5a] p-8 text-center flex flex-col items-center gap-4 max-w-lg mx-auto">
        <span className="text-4xl">⚓</span>
        <h2 className="text-2xl tracking-[0.2em] text-[#e8f1ff]">
          PRIVATE CREWS (FLOTILLAS)
        </h2>
        <p className="text-base text-[#7d93b8] leading-relaxed max-w-md">
          Join or commission a 15-diver crew with a 6-character invite code.
          Compete on a private daily leaderboard, launch 1-click ghost duels, and
          pool weekly depth to unlock exclusive callsigns.
        </p>
        <a
          href="/api/auth/google"
          className="mt-2 px-6 py-3 bg-[#101d33] border-2 border-[#4de3ff] hover:border-[#ff5d8f] text-lg tracking-[0.2em] text-[#e8f1ff] inline-flex items-center gap-2.5 transition-colors"
        >
          <PixelGoogleIcon size={18} color="currentColor" className="text-[#4de3ff]" />
          <span>LOGIN WITH GOOGLE TO JOIN</span>
        </a>
      </div>
    );
  }

  // 2. Logged in, not in a crew
  if (!data.inCrew) {
    return (
      <div className="flex flex-col gap-6 max-w-xl mx-auto">
        {actionError && (
          <div className="bg-[#1a0b14] border border-[#ff5d8f] text-[#ff5d8f] text-sm p-3 text-center">
            {actionError}
          </div>
        )}

        {/* Join Crew Card */}
        <section className="bg-[#081120] border border-[#2a3c5a] p-6 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xl tracking-[0.2em] text-[#4de3ff]">
            <span>⚓</span>
            <span>JOIN A CREW</span>
          </div>
          <p className="text-sm text-[#7d93b8]">
            Enter the 6-character invite code shared by your Captain or friend.
          </p>
          <form onSubmit={handleJoinCrew} className="flex gap-2 mt-1">
            <input
              type="text"
              maxLength={6}
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              placeholder="e.g. ABYSS7"
              className="flex-1 bg-[#050a14] border-2 border-[#1b2c47] focus:border-[#4de3ff] px-4 py-2 text-xl font-mono text-[#e8f1ff] uppercase tracking-widest focus:outline-none"
            />
            <button
              type="submit"
              disabled={submittingAction || joinCodeInput.trim().length !== 6}
              className="px-6 py-2 bg-[#4de3ff] hover:bg-[#3ec4dd] disabled:opacity-50 text-[#050a14] font-bold text-lg tracking-wider cursor-pointer"
            >
              {submittingAction ? "JOINING..." : "JOIN →"}
            </button>
          </form>
        </section>

        {/* Create Crew Card */}
        <section className="bg-[#081120] border border-[#2a3c5a] p-6 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xl tracking-[0.2em] text-[#ffd166]">
            <span>👑</span>
            <span>COMMISSION A NEW CREW</span>
          </div>
          <p className="text-sm text-[#7d93b8]">
            Create a custom 15-diver crew and invite friends via a shareable code.
          </p>
          <form onSubmit={handleCreateCrew} className="flex gap-2 mt-1">
            <input
              type="text"
              maxLength={20}
              value={createNameInput}
              onChange={(e) => setCreateNameInput(e.target.value)}
              placeholder="Crew Name (3-20 chars)"
              className="flex-1 bg-[#050a14] border-2 border-[#1b2c47] focus:border-[#ffd166] px-4 py-2 text-lg text-[#e8f1ff] tracking-wider focus:outline-none"
            />
            <button
              type="submit"
              disabled={submittingAction || createNameInput.trim().length < 3}
              className="px-6 py-2 bg-[#ffd166] hover:bg-[#e0b852] disabled:opacity-50 text-[#050a14] font-bold text-lg tracking-wider cursor-pointer"
            >
              {submittingAction ? "CREATING..." : "CREATE →"}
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
        <div className="bg-[#1a0b14] border border-[#ff5d8f] text-[#ff5d8f] text-sm p-3 text-center">
          {actionError}
        </div>
      )}

      {/* Duel Link Popover Modal */}
      {duelLinkResult && (
        <div className="bg-[#0b2133] border-2 border-[#4de3ff] p-4 flex flex-col gap-2 shadow-[0_0_25px_rgba(77,227,255,0.3)]">
          <div className="flex items-center justify-between">
            <span className="text-base text-[#4de3ff] tracking-wider font-bold">
              ⚔ DUEL CHALLENGE GENERATED!
            </span>
            <button
              type="button"
              onClick={() => setDuelLinkResult(null)}
              className="text-[#7d93b8] hover:text-[#e8f1ff] text-sm"
            >
              ✕
            </button>
          </div>
          <p className="text-xs text-[#e8f1ff]">
            Send this 12-hour challenge link to <strong>{duelLinkResult.displayName}</strong>:
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={duelLinkResult.url}
              className="flex-1 bg-[#050a14] border border-[#1b2c47] px-3 py-1.5 text-xs font-mono text-[#7d93b8]"
            />
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(duelLinkResult.url);
                alert("Challenge link copied to clipboard!");
              }}
              className="px-3 py-1.5 bg-[#4de3ff] text-[#050a14] text-xs font-bold cursor-pointer hover:bg-[#3ec4dd]"
            >
              COPY
            </button>
          </div>
        </div>
      )}

      {/* Crew Overview Card */}
      <section className="bg-[#081120] border border-[#2a3c5a] p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4 border-b border-[#1b2c47] pb-3">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-2xl">⚓</span>
              <h2 className="text-2xl tracking-[0.2em] text-[#e8f1ff] font-bold">
                {crew.name}
              </h2>
              {crew.isCaptain && (
                <span className="text-xs bg-[#ffd166]/20 text-[#ffd166] border border-[#ffd166]/40 px-2 py-0.5 tracking-wider">
                  CAPTAIN
                </span>
              )}
            </div>
            <p className="text-xs text-[#7d93b8] tracking-widest mt-1">
              {crew.memberCount}/{crew.maxMembers} DIVERS ACTIVE
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyInviteCode}
              className="px-3 py-1.5 bg-[#101d33] border border-[#4de3ff] hover:bg-[#1b2c47] text-xs text-[#4de3ff] tracking-wider font-mono cursor-pointer transition-colors"
              title="Click to copy 6-character invite code"
            >
              {copiedCode ? "COPIED! ✓" : `CODE: ${crew.inviteCode} ⎘`}
            </button>

            {crew.isCaptain && !isRenaming && (
              <button
                type="button"
                onClick={() => setIsRenaming(true)}
                className="px-2.5 py-1.5 bg-[#101d33] border border-[#2a3c5a] hover:border-[#ffd166] text-xs text-[#7d93b8] hover:text-[#ffd166] cursor-pointer"
              >
                RENAME
              </button>
            )}

            {!confirmLeave ? (
              <button
                type="button"
                onClick={() => setConfirmLeave(true)}
                className="px-2.5 py-1.5 bg-[#1a0b14] border border-[#ff5d8f]/50 hover:border-[#ff5d8f] text-xs text-[#ff5d8f] cursor-pointer"
              >
                LEAVE
              </button>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleLeaveCrew}
                  disabled={submittingAction}
                  className="px-2 py-1 bg-[#ff5d8f] text-[#050a14] text-xs font-bold cursor-pointer"
                >
                  CONFIRM LEAVE
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLeave(false)}
                  className="px-2 py-1 border border-[#2a3c5a] text-[#7d93b8] text-xs cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Rename Input (Captain Only) */}
        {isRenaming && (
          <form onSubmit={handleRenameCrew} className="flex gap-2 p-2 bg-[#050a14] border border-[#ffd166]">
            <input
              type="text"
              maxLength={20}
              value={renameInput}
              onChange={(e) => setRenameInput(e.target.value)}
              className="flex-1 bg-transparent px-2 text-sm text-[#e8f1ff] focus:outline-none"
            />
            <button
              type="submit"
              disabled={submittingAction || renameInput.trim().length < 3}
              className="px-3 py-1 bg-[#ffd166] text-[#050a14] text-xs font-bold cursor-pointer"
            >
              SAVE
            </button>
            <button
              type="button"
              onClick={() => setIsRenaming(false)}
              className="px-2 py-1 border border-[#2a3c5a] text-[#7d93b8] text-xs cursor-pointer"
            >
              CANCEL
            </button>
          </form>
        )}

        {/* Weekly Collective Depth Gauge */}
        <div className="bg-[#050a14] border border-[#1b2c47] p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs text-[#7d93b8] uppercase tracking-wider block">
                WEEKLY COLLECTIVE DEPTH
              </span>
              <span className="text-2xl text-[#4de3ff] font-bold">
                -{crew.weeklyDepthMeters.toLocaleString()}m
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs text-[#7d93b8] uppercase tracking-wider block">
                NEXT MILESTONE
              </span>
              <span className="text-sm text-[#ffd166] font-bold">
                {crew.nextMilestone
                  ? `${crew.nextMilestone.name} (-${crew.nextMilestone.depth.toLocaleString()}m)`
                  : "MAX TIER REACHED ⭐"}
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
                      ? "bg-[#0b2133] border-[#4de3ff] text-[#4de3ff]"
                      : "bg-[#081120] border-[#1b2c47] text-[#7d93b8]/60"
                  }`}
                >
                  <div className="text-[10px] tracking-wider uppercase font-bold">
                    T{m.tier} · {m.name}
                  </div>
                  <div className="text-xs font-mono mt-0.5">
                    -{m.depth / 1000}k m
                  </div>
                  <div className="text-[10px] text-[#ffd166] mt-1 font-mono truncate">
                    [{m.callsignKey}]
                  </div>
                  <div className="text-[10px] mt-0.5 font-bold">
                    {reached ? "✓ UNLOCKED" : "LOCKED"}
                  </div>
                </div>
              );
            })}
          </div>
          <span className="text-[11px] text-[#7d93b8]/70 text-center tracking-wider">
            All crew members' Daily Dives pool together · Resets Sunday 11:59 PM EST
          </span>
        </div>
      </section>

      {/* Private Crew Daily Leaderboard */}
      <section className="bg-[#081120] border border-[#2a3c5a] p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-[#1b2c47] pb-2">
          <div className="flex items-center gap-2">
            <span className="text-xl text-[#4de3ff]">⚔</span>
            <span className="text-lg tracking-[0.2em] text-[#e8f1ff]">
              TODAY'S CREW DESCENT
            </span>
          </div>
          <span className="text-xs text-[#7d93b8]">
            {roster.filter((r) => r.hasCompletedToday).length}/{roster.length} DIVES LOGGED
          </span>
        </div>

        <div className="flex flex-col gap-2">
          {roster.map((member, idx) => (
            <div
              key={member.userId}
              className={`p-3 border flex items-center justify-between gap-3 transition-colors ${
                member.isCurrentUser
                  ? "bg-[#0b2133]/60 border-[#4de3ff]"
                  : "bg-[#050a14] border-[#1b2c47] hover:border-[#2a3c5a]"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-5 text-center text-sm font-bold text-[#7d93b8]">
                  {idx + 1}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 truncate">
                    {member.activeCallsign && (
                      <span className="font-mono text-xs text-[#4de3ff] tracking-wider shrink-0">
                        [{member.activeCallsign}]
                      </span>
                    )}
                    <span
                      className={`text-base font-bold truncate ${
                        member.isCurrentUser ? "text-[#4de3ff]" : "text-[#e8f1ff]"
                      }`}
                    >
                      {member.displayName}
                    </span>
                    {member.role === "captain" && (
                      <span className="text-[10px] text-[#ffd166] shrink-0">
                        👑
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#7d93b8] font-mono">
                    {member.hasCompletedToday ? (
                      <span className="text-[#4de3ff]">
                        -{member.todayDepth.toLocaleString()}m ({member.todayScore} pts)
                      </span>
                    ) : (
                      <span className="text-[#7d93b8]/50">No dive yet today</span>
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
                    className="px-2.5 py-1 bg-[#101d33] border border-[#4de3ff]/60 hover:border-[#4de3ff] hover:bg-[#1b2c47] text-xs text-[#4de3ff] font-bold tracking-wider cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    {duelCreatingFor === member.userId ? "..." : "⚔ DUEL"}
                  </button>
                )}

                {crew.isCaptain && !member.isCurrentUser && (
                  <button
                    type="button"
                    onClick={() => handleKickMember(member.userId, member.displayName)}
                    className="w-6 h-6 border border-[#2a3c5a] text-[#7d93b8] hover:text-[#ff5d8f] hover:border-[#ff5d8f] flex items-center justify-center text-xs cursor-pointer transition-colors"
                    title="Kick member from crew"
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
