"use client";

import { getCallsignBuddy } from "@/lib/game/callsigns";

interface BuddyAvatarProps {
  callsignKey: string | null | undefined;
  size?: "sm" | "md" | "lg";
  gold?: boolean;
  animated?: boolean;
  loading?: "lazy" | "eager";
  className?: string;
}

const SIZE_CLASSES = {
  sm: { box: "w-7 h-7", aura: "w-7 h-7", sprite: "w-5 h-5" },
  md: { box: "w-11 h-11", aura: "w-11 h-11", sprite: "w-8 h-8" },
  lg: { box: "w-14 h-14", aura: "w-14 h-14", sprite: "w-10 h-10" },
} as const;

/**
 * Renders a callsign's paired creature buddy sprite with its `buddy-fx` aura ring.
 */
export default function BuddyAvatar({
  callsignKey,
  size = "md",
  gold = false,
  animated = true,
  loading = "lazy",
  className = "",
}: BuddyAvatarProps) {
  const buddy = getCallsignBuddy(callsignKey, gold);
  if (!buddy) return null;

  const dims = SIZE_CLASSES[size];

  return (
    <span
      title={buddy.name.toUpperCase()}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${dims.box} ${className}`}
    >
      <img
        src={buddy.aura}
        alt=""
        aria-hidden="true"
        loading={loading}
        decoding="async"
        className={`absolute inset-0 m-auto object-contain opacity-80 pointer-events-none ${dims.aura} ${
          animated ? "animate-spin-slow" : ""
        }`}
      />
      <img
        src={buddy.sprite}
        alt={buddy.name}
        loading={loading}
        decoding="async"
        className={`relative z-10 object-contain ${dims.sprite}`}
        style={{
          filter: `drop-shadow(0 0 6px ${buddy.color}99)`,
        }}
      />
    </span>
  );
}
