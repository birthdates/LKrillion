"use client";

import { ASSETS, TierId } from "@/lib/game/constants";

interface TierRevealVfxProps {
  tier: TierId;
  lowPower?: boolean;
}

/**
 * Pixel-art VFX overlay for the tier reveal badge using `public/buddy-fx/*`.
 * Automatically disabled in Low-Power Mode or on misses/plankton.
 */
export default function TierRevealVfx({
  tier,
  lowPower = false,
}: TierRevealVfxProps) {
  if (lowPower || tier === "miss" || tier === "plankton") {
    return null;
  }

  const isKrillion = tier === "krillion";
  const isDeepCut = tier === "deepcut";
  const isRare = tier === "rare";
  const isSchoolerOrClever = tier === "schooler" || tier === "tooclever";

  const glintSrc = isKrillion
    ? ASSETS.buddyFx.glintGold
    : isSchoolerOrClever
      ? ASSETS.buddyFx.glintAbyss
      : ASSETS.buddyFx.glint;

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 pointer-events-none select-none flex items-center justify-center"
    >
      {/* Swirling vortex for Deep Cut & One in a LKrillion */}
      {(isKrillion || isDeepCut) && (
        <img
          src={isKrillion ? ASSETS.buddyFx.maelstromGold : ASSETS.buddyFx.maelstrom}
          alt=""
          className="absolute w-36 h-36 object-contain opacity-65 animate-spin-slow"
        />
      )}

      {/* Orbiting wisps ring for Rare, Deep Cut & One in a LKrillion */}
      {(isKrillion || isDeepCut || isRare) && (
        <img
          src={isKrillion ? ASSETS.buddyFx.wispsGold : ASSETS.buddyFx.wisps}
          alt=""
          className="absolute w-40 h-40 object-contain opacity-85 animate-spin-reverse-slow"
        />
      )}

      {/* One-shot impact burst on Rare+ */}
      {(isKrillion || isDeepCut || isRare) && (
        <img
          src={isKrillion ? ASSETS.buddyFx.impactGold : ASSETS.buddyFx.impact}
          alt=""
          className="absolute w-36 h-36 object-contain animate-impact-pop"
        />
      )}

      {/* Twinkling corner glints */}
      <img
        src={glintSrc}
        alt=""
        className="absolute top-2 right-3 w-6 h-6 object-contain animate-glint-twinkle"
      />
      {(isKrillion || isDeepCut || isRare) && (
        <img
          src={glintSrc}
          alt=""
          className="absolute bottom-3 left-3 w-5 h-5 object-contain animate-glint-twinkle"
          style={{ animationDelay: "0.75s" }}
        />
      )}
    </div>
  );
}
