"use client";

import { useEffect, useRef } from "react";
import { ASSETS, TIERS, TierId } from "@/lib/game/constants";
import { getDescentAudio, playSfx } from "@/lib/media/sfx";
import { getDailyWeather } from "@/lib/media/weather";

export interface DescendingAnswerVisual {
  text: string;
  tier: TierId;
}

export interface GhostSubmarineVisual {
  depth: number;
  displayName: string;
  maskedText?: string;
}

interface OceanCanvasProps {
  /** Target depth in meters (e.g. 0, 600, 1800) */
  targetDepth: number;
  /** True when on landing screen or round 1 near surface */
  isLanding: boolean;
  /** True when low-power mode is enabled */
  lowPower: boolean;
  /** True when user is actively typing / prompt is shown */
  isTypingStage: boolean;
  /** Pulses red edges when <= 5s remain */
  lowTimeUrgent: boolean;
  /** Last answer rarity color for angler fish glow & dotted depth line */
  lastTier?: TierId | null;
  /** Active descending answer pill ("GREAT PYRENEES" ▼) */
  descendingAnswer?: DescendingAnswerVisual | null;
  /** True when answer has landed and dotted line should draw to YOU meter */
  showLandingLine?: boolean;
  /** Depth in meters at the start of the current round (for tier milestone lines) */
  roundStartDepth?: number;
  /** Krill motion state */
  krillMotion?: "idle" | "descending" | "ascending";
  /** True when player has achieved a One in a LKrillion in this dive */
  hasKrillion?: boolean;
  /** True when background should be blurred (e.g. results screen) */
  blurred?: boolean;
  /** True when surfacing from dive to sea level */
  isSurfacing?: boolean;
  /** Fast Rare+ submission speed-burst explosion (video @ 00:42 parity) */
  speedBurst?: { tier: TierId; triggerId: number } | null;
  /** Opponent's holographic ghost submarine during Duels */
  ghostSub?: GhostSubmarineVisual | null;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

interface Bubble {
  x: number;
  y: number;
  r: number;
  speed: number;
}

interface Dust {
  x: number;
  y: number;
  size: number;
  alpha: number;
}

interface PixelCloud {
  x: number;
  yRatio: number;
  scale: number;
  speed: number;
  opacity: number;
  variant: 0 | 1 | 2;
}

interface WeatherDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  drift: number;
}

interface Star {
  xRatio: number;
  yRatio: number;
  size: number;
  twinkleOffset: number;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface RainSplash {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface LightningBolt {
  segments: { x: number; y: number }[];
  life: number;
  maxLife: number;
}

interface SwarmBubble {
  x: number;
  y: number;
  r: number;
  speed: number;
  drift: number;
  alpha: number;
  maxLife: number;
  life: number;
  isHollow: boolean;
}

interface GoldSparkle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
}

interface SwarmKrillConfig {
  xRatio: number;
  yOffset: number;
  size: number;
  baseRot: number;
  wiggleSpeed: number;
  bobFreq: number;
  bobAmp: number;
  phase: number;
}

const SWARM_KRILL_SPECS: SwarmKrillConfig[] = [
  // 1. Large leader near top right (matches big krill in Image 2)
  { xRatio: 0.32, yOffset: -38, size: 34, baseRot: -0.12, wiggleSpeed: 8.5, bobFreq: 3.2, bobAmp: 5, phase: 0.1 },
  // 2. Far left above quotes
  { xRatio: -0.46, yOffset: -24, size: 16, baseRot: -0.06, wiggleSpeed: 10.2, bobFreq: 4.1, bobAmp: 4, phase: 1.2 },
  // 3. Left tip near edge
  { xRatio: -0.52, yOffset: -6, size: 13, baseRot: -0.15, wiggleSpeed: 9.1, bobFreq: 3.8, bobAmp: 3, phase: 2.3 },
  // 4. Left below edge
  { xRatio: -0.40, yOffset: 24, size: 14, baseRot: 0.04, wiggleSpeed: 8.8, bobFreq: 3.5, bobAmp: 4, phase: 3.4 },
  // 5. Above first word
  { xRatio: -0.28, yOffset: -22, size: 18, baseRot: -0.08, wiggleSpeed: 9.7, bobFreq: 4.3, bobAmp: 4, phase: 0.8 },
  // 6. Overlapping first word letters
  { xRatio: -0.22, yOffset: 4, size: 15, baseRot: 0.02, wiggleSpeed: 11.0, bobFreq: 4.8, bobAmp: 3, phase: 4.1 },
  // 7. Middle top cluster
  { xRatio: -0.12, yOffset: -30, size: 19, baseRot: -0.10, wiggleSpeed: 9.3, bobFreq: 3.9, bobAmp: 5, phase: 1.7 },
  // 8. Middle right on text
  { xRatio: -0.04, yOffset: -2, size: 16, baseRot: -0.04, wiggleSpeed: 10.5, bobFreq: 4.5, bobAmp: 3, phase: 2.9 },
  // 9. Middle bottom
  { xRatio: -0.02, yOffset: 28, size: 15, baseRot: 0.06, wiggleSpeed: 8.9, bobFreq: 3.6, bobAmp: 4, phase: 5.2 },
  // 10. Mid-right top
  { xRatio: 0.10, yOffset: -26, size: 17, baseRot: -0.09, wiggleSpeed: 9.8, bobFreq: 4.0, bobAmp: 4, phase: 0.5 },
  // 11. Mid-right bottom
  { xRatio: 0.14, yOffset: 22, size: 14, baseRot: 0.05, wiggleSpeed: 10.1, bobFreq: 3.7, bobAmp: 3, phase: 3.8 },
  // 12. Guarding leader
  { xRatio: 0.22, yOffset: -22, size: 17, baseRot: -0.05, wiggleSpeed: 9.4, bobFreq: 4.2, bobAmp: 4, phase: 2.1 },
  // 13. Overlapping right text
  { xRatio: 0.26, yOffset: 6, size: 13, baseRot: 0.01, wiggleSpeed: 11.2, bobFreq: 4.9, bobAmp: 3, phase: 4.7 },
  // 14. Near arrow
  { xRatio: 0.42, yOffset: 12, size: 15, baseRot: 0.08, wiggleSpeed: 9.6, bobFreq: 3.8, bobAmp: 4, phase: 1.4 },
  // 15. Right bottom
  { xRatio: 0.46, yOffset: 28, size: 12, baseRot: 0.05, wiggleSpeed: 10.8, bobFreq: 4.4, bobAmp: 3, phase: 5.9 },
];

function tierHexColor(tier: TierId | null | undefined): string {
  if (!tier || tier === "miss") return "#7d93b8";
  return TIERS[tier].color;
}

export default function OceanCanvas({
  targetDepth,
  isLanding,
  lowPower,
  isTypingStage,
  lowTimeUrgent,
  lastTier = null,
  descendingAnswer = null,
  showLandingLine = false,
  roundStartDepth = 0,
  krillMotion = "idle",
  hasKrillion = false,
  blurred = false,
  isSurfacing = false,
  speedBurst = null,
  ghostSub = null,
}: OceanCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetDepthRef = useRef(targetDepth);
  const displayDepthRef = useRef(targetDepth);
  const last100mRef = useRef(Math.floor(targetDepth / 100));
  const pingFlashMapRef = useRef<Map<number, number>>(new Map());
  const isTypingRef = useRef(isTypingStage);
  const isLandingRef = useRef(isLanding);
  const isSurfacingRef = useRef(isSurfacing);
  const speedBurstRef = useRef(speedBurst);
  const lowPowerRef = useRef(lowPower);
  const lastTierRef = useRef<TierId | null>(lastTier);
  const descendingAnswerRef = useRef<DescendingAnswerVisual | null>(
    descendingAnswer
  );
  const showLandingLineRef = useRef(showLandingLine);
  const roundStartDepthRef = useRef(roundStartDepth);
  const krillMotionRef = useRef(krillMotion);
  const hasKrillionRef = useRef(Boolean(hasKrillion));
  const ghostSubRef = useRef<GhostSubmarineVisual | null>(ghostSub);
  const ghostDisplayDepthRef = useRef<number>(ghostSub?.depth ?? 0);
  const lastGhostDepthRef = useRef<number>(ghostSub?.depth ?? 0);
  const burstParticlesRef = useRef<BurstParticle[]>([]);
  const shakeTimerRef = useRef(0);
  const lastTriggeredBurstIdRef = useRef(0);
  const hasPlayedSurfaceSplashRef = useRef(false);
  const hasPlayedPlungeSplashRef = useRef(false);
  const nextCreakTimeRef = useRef(0);
  const passedTiersRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    ghostSubRef.current = ghostSub ?? null;
    if (ghostSub) {
      if (ghostDisplayDepthRef.current === 0) {
        ghostDisplayDepthRef.current = ghostSub.depth;
      }
      if (ghostSub.depth > lastGhostDepthRef.current) {
        playSfx("ghost_sonar_ping");
      }
      lastGhostDepthRef.current = ghostSub.depth;
    }
  }, [ghostSub]);

  useEffect(() => {
    isSurfacingRef.current = isSurfacing;
    if (!isSurfacing) {
      hasPlayedSurfaceSplashRef.current = false;
    } else {
      hasPlayedPlungeSplashRef.current = false;
    }
  }, [isSurfacing]);

  useEffect(() => {
    speedBurstRef.current = speedBurst;
    if (speedBurst && speedBurst.triggerId !== lastTriggeredBurstIdRef.current) {
      lastTriggeredBurstIdRef.current = speedBurst.triggerId;
      shakeTimerRef.current = 0.32;

      const colors =
        speedBurst.tier === "krillion"
          ? ["#ffd700", "#4de3ff", "#ffffff", "#ffbe0b"]
          : speedBurst.tier === "deepcut"
          ? ["#c084fc", "#e879f9", "#ffffff", "#818cf8"]
          : ["#ff5d8f", "#4de3ff", "#ffffff", "#ff85a1"];

      const canvas = canvasRef.current;
      const w = canvas ? canvas.width : 800;
      const h = canvas ? canvas.height : 600;
      const originX = w / 2;
      const originY = h * 0.44;

      const newParticles: BurstParticle[] = [];
      for (let i = 0; i < 45; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 2 + Math.random() * 8.5;
        const life = 0.6 + Math.random() * 0.5;
        newParticles.push({
          x: originX + (Math.random() - 0.5) * 40,
          y: originY + (Math.random() - 0.5) * 20,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.5,
          size: 2 + Math.random() * 3,
          color: colors[Math.floor(Math.random() * colors.length)],
          alpha: 1,
          life,
          maxLife: life,
        });
      }
      burstParticlesRef.current = newParticles;
    }
  }, [speedBurst]);

  useEffect(() => {
    if (
      hasKrillion ||
      lastTier === "krillion" ||
      descendingAnswer?.tier === "krillion"
    ) {
      hasKrillionRef.current = true;
    }
  }, [hasKrillion, lastTier, descendingAnswer]);

  useEffect(() => {
    targetDepthRef.current = targetDepth;
    getDescentAudio().updateUnderwaterDepth(targetDepth, !isLanding);
  }, [targetDepth, isLanding]);

  useEffect(() => {
    isTypingRef.current = isTypingStage;
  }, [isTypingStage]);

  useEffect(() => {
    isLandingRef.current = isLanding;
    getDescentAudio().updateUnderwaterDepth(targetDepth, !isLanding);
  }, [isLanding, targetDepth]);

  useEffect(() => {
    lowPowerRef.current = lowPower;
  }, [lowPower]);

  useEffect(() => {
    lastTierRef.current = lastTier;
  }, [lastTier]);

  useEffect(() => {
    descendingAnswerRef.current = descendingAnswer;
    if (descendingAnswer) {
      passedTiersRef.current.clear();
    }
  }, [descendingAnswer]);

  useEffect(() => {
    showLandingLineRef.current = showLandingLine;
  }, [showLandingLine]);

  useEffect(() => {
    roundStartDepthRef.current = roundStartDepth;
  }, [roundStartDepth]);

  useEffect(() => {
    krillMotionRef.current = krillMotion;
  }, [krillMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const krillImg = new Image();
    krillImg.src = ASSETS.tiers.krillion;

    const krillGoldImg = new Image();
    krillGoldImg.src = ASSETS.tiers.krillionGold;

    const deepcutImg = new Image();
    deepcutImg.src = ASSETS.tiers.deepcut;

    const rareImg = new Image();
    rareImg.src = ASSETS.tiers.rare;

    const schoolerImg = new Image();
    schoolerImg.src = ASSETS.tiers.schooler;

    const toocleverImg = new Image();
    toocleverImg.src = ASSETS.tiers.tooclever;

    const planktonImg = new Image();
    planktonImg.src = ASSETS.tiers.plankton;

    let animId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const weather = getDailyWeather(new Date());
    void getDescentAudio().startWeatherAmbience(weather);

    const isStorm = weather.precipitation === "storm";
    const isBlizzard = weather.precipitation === "blizzard";
    const isRain = weather.precipitation === "rain" || isStorm;
    const isSnow = weather.precipitation === "snow" || isBlizzard;
    const isGentleSnow = weather.precipitation === "snow";

    // Pixel clouds drifting right (same direction as wave phase)
    const clouds: PixelCloud[] = [
      {
        x: width * 0.08,
        yRatio: 0.14,
        scale: 1.25,
        speed: 12,
        opacity: 0.92,
        variant: 0,
      },
      {
        x: width * 0.52,
        yRatio: 0.1,
        scale: 0.95,
        speed: 9,
        opacity: 0.88,
        variant: 1,
      },
      {
        x: width * 0.28,
        yRatio: 0.44,
        scale: 1.35,
        speed: 15,
        opacity: 0.72,
        variant: 2,
      },
      {
        x: width * 0.85,
        yRatio: 0.36,
        scale: 1.0,
        speed: 11,
        opacity: 0.82,
        variant: 1,
      },
      {
        x: -180,
        yRatio: 0.24,
        scale: 0.8,
        speed: 8,
        opacity: 0.65,
        variant: 0,
      },
    ];

    const stars: Star[] = Array.from({ length: 48 }, (_, i) => ({
      xRatio: ((i * 73) % 100) / 100,
      yRatio: ((i * 41) % 88) / 100,
      size: i % 4 === 0 ? 3 : 2,
      twinkleOffset: i * 0.7,
    }));

    const dropCount = isStorm
      ? 150
      : isBlizzard
        ? 160
        : isRain
          ? 80
          : isGentleSnow
            ? 85
            : 0;

    const drops: WeatherDrop[] = Array.from({ length: dropCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      len: isBlizzard
        ? 3 + Math.random() * 3
        : isGentleSnow
          ? 2.5 + Math.random() * 2.5
          : isStorm
            ? 16 + Math.random() * 8
            : 12 + Math.random() * 4,
      speed: isBlizzard
        ? 180 + Math.random() * 125
        : isGentleSnow
          ? 20 + Math.random() * 22
          : isStorm
            ? 380 + Math.random() * 100
            : 280 + Math.random() * 55,
      drift: isBlizzard
        ? 195 + Math.random() * 100
        : isGentleSnow
          ? 8 + Math.random() * 12
          : isStorm
            ? 60 + Math.random() * 25
            : 25 + Math.random() * 10,
    }));

    // More bubbles (48) so deeper biomes & fast descents show dense small packs
    const initWaterY = isLandingRef.current ? height * 0.52 + 30 : 20;
    const bubbles: Bubble[] = Array.from({ length: 48 }, (_, i) => ({
      x: Math.random() * width,
      y: initWaterY + Math.random() * Math.max(100, height - initWaterY),
      r: i % 3 === 0 ? 1.5 + Math.random() * 1.4 : 2.2 + Math.random() * 2.2,
      speed: 22 + Math.random() * 34,
    }));

    const dust: Dust[] = Array.from({ length: 75 }, () => ({
      x: Math.random() * width,
      y: initWaterY + Math.random() * Math.max(100, height - initWaterY),
      size: Math.random() < 0.7 ? 2 : 3,
      alpha: 0.15 + Math.random() * 0.4,
    }));

    let activeMeteor: Meteor | null = null;
    let nextMeteorAt = performance.now() + 2500;

    const splashes: RainSplash[] = [];
    let activeBolt: LightningBolt | null = null;
    let nextLightningAt = performance.now() + 3500 + Math.random() * 4000;

    const swarmBubbles: SwarmBubble[] = [];
    const goldSparkles: GoldSparkle[] = [];

    let krillX = width * 0.14;
    let krillY = height * 0.72;
    let krillClickSwimStartTime = 0;
    let krillClickSwimDuration = 3.8;
    let prevKrillX = krillX;
    let prevKrillY = krillY;
    let isKrillHovered = false;

    const handleWindowMouseMove = (e: MouseEvent) => {
      // Don't show cursor or track on landing or vertical phone displays (width < 640 && height > width)
      const isVerticalPhone = width < 640 && height >= width;
      if (isLandingRef.current || isVerticalPhone) {
        if (isKrillHovered) {
          document.body.style.cursor = "";
          isKrillHovered = false;
        }
        return;
      }
      const dx = e.clientX - krillX;
      const dy = e.clientY - krillY;
      const hovering = Math.hypot(dx, dy) <= 60;
      if (hovering !== isKrillHovered) {
        isKrillHovered = hovering;
        document.body.style.cursor = hovering ? "pointer" : "";
      }
    };
    window.addEventListener("mousemove", handleWindowMouseMove, { passive: true });

    const handleWindowClick = (e: MouseEvent | TouchEvent) => {
      const isVerticalPhone = width < 640 && height >= width;
      if (isLandingRef.current || isVerticalPhone) return;
      const clientX = "touches" in e ? e.touches[0]?.clientX ?? 0 : e.clientX;
      const clientY = "touches" in e ? e.touches[0]?.clientY ?? 0 : e.clientY;
      const dx = clientX - krillX;
      const dy = clientY - krillY;
      // Hitbox around the krill (approx 65px radius)
      if (Math.hypot(dx, dy) <= 65) {
        krillClickSwimStartTime = performance.now();
        playSfx("sink");
      }
    };
    window.addEventListener("click", handleWindowClick);
    window.addEventListener("touchstart", handleWindowClick, { passive: true });
    let lastTime = performance.now();
    let descStartTime = 0;
    let lastDescText = "";
    let depthAnimStart = targetDepthRef.current;
    let depthAnimTarget = targetDepthRef.current;
    let depthAnimStartTime = performance.now();
    let depthAnimDuration = 2.8;

    // Smooth continuous sea level / surface position (eye-level on landing, fully submerged during dives)
    let currentSurfaceY = isLandingRef.current
      ? height * 0.52
      : -160 - targetDepthRef.current * 2.6;

    const drawPixelCloud = (
      cx: number,
      cy: number,
      s: number,
      alpha: number,
      variant: 0 | 1 | 2
    ) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      const p = 8;

      const mainColor = weather.isNight
        ? `rgba(145, 175, 210, ${alpha * 0.55})`
        : weather.isGoldenHour
          ? `rgba(255, 224, 195, ${alpha * 0.92})`
          : isStorm
            ? `rgba(170, 192, 215, ${alpha * 0.9})`
            : `rgba(255, 255, 255, ${alpha})`;
      const shadeColor = weather.isNight
        ? `rgba(85, 112, 150, ${alpha * 0.5})`
        : weather.isGoldenHour
          ? `rgba(235, 155, 130, ${alpha * 0.85})`
          : isStorm
            ? `rgba(120, 145, 175, ${alpha * 0.85})`
            : `rgba(218, 238, 248, ${alpha * 0.92})`;

      const blocks: [number, number, number, number][] =
        variant === 0
          ? [
              [0, 2, 22, 2],
              [2, 1, 16, 1],
              [5, 0, 7, 1],
              [13, 0, 4, 1],
            ]
          : variant === 1
            ? [
                [0, 2, 16, 2],
                [3, 1, 10, 1],
                [6, 0, 5, 1],
              ]
            : [
                [0, 3, 28, 2],
                [3, 2, 20, 1],
                [7, 1, 11, 1],
                [10, 0, 5, 1],
              ];

      ctx.fillStyle = shadeColor;
      for (const [bx, by, bw, bh] of blocks) {
        ctx.fillRect(bx * p, (by + 0.6) * p, bw * p, bh * p);
      }

      ctx.fillStyle = mainColor;
      for (const [bx, by, bw, bh] of blocks) {
        ctx.fillRect(bx * p, by * p, bw * p, bh * p);
      }
      ctx.restore();
    };

    const drawPixelMoon = (mx: number, my: number, phase: number) => {
      const r = 34;
      const step = 2; // Crisp pixel radius

      // Soft lunar atmospheric glow
      const glow = ctx.createRadialGradient(mx, my, 18, mx, my, 130);
      glow.addColorStop(0, "rgba(220, 238, 255, 0.42)");
      glow.addColorStop(0.5, "rgba(160, 200, 245, 0.14)");
      glow.addColorStop(1, "rgba(160, 200, 245, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(mx, my, 130, 0, Math.PI * 2);
      ctx.fill();

      // Astronomical lunar illumination:
      // In orthographic projection of a sphere illuminated by the sun:
      // angle = phase * 2 * PI
      // When waxing (0 <= phase <= 0.5): illuminated limb is on the right (+x).
      // The terminator is an elliptical arc x = cos(angle) * sqrt(r^2 - y^2).
      // Points with nx >= cos(angle) are sunlit.
      // When waning (0.5 < phase < 1.0): illuminated limb is on the left (-x).
      // Points with nx <= -cos(angle) are sunlit.
      const angle = phase * Math.PI * 2;
      const waxing = phase <= 0.5;
      const cosPhase = Math.cos(angle);

      // Lunar Maria (dark basaltic volcanic plains)
      const maria = [
        { cx: -8, cy: -10, rx: 9, ry: 7 }, // Mare Imbrium
        { cx: 8, cy: -6, rx: 7, ry: 6 }, // Mare Serenitatis
        { cx: 12, cy: 3, rx: 8, ry: 7 }, // Mare Tranquillitatis
        { cx: -14, cy: 2, rx: 11, ry: 10 }, // Oceanus Procellarum
        { cx: 2, cy: 12, rx: 7, ry: 6 }, // Mare Nubium
      ];

      const isMare = (px: number, py: number) => {
        for (let i = 0; i < maria.length; i++) {
          const m = maria[i];
          const dx = (px - m.cx) / m.rx;
          const dy = (py - m.cy) / m.ry;
          if (dx * dx + dy * dy <= 1) return true;
        }
        return false;
      };

      for (let py = -r; py <= r; py += step) {
        const span = Math.sqrt(Math.max(1, r * r - py * py));
        for (let px = -r; px <= r; px += step) {
          if (px * px + py * py > r * r) continue;
          const nx = px / span;
          const lit = waxing ? nx >= cosPhase : nx <= -cosPhase;

          if (lit) {
            // Sunlit lunar surface: bright highlands (#f4f8ff) vs basalt maria (#ccd7e6)
            ctx.fillStyle = isMare(px, py) ? "#ccd7e6" : "#f4f8ff";
            ctx.fillRect(mx + px, my + py, step, step);
          } else {
            // Earthshine (unlit side faintly visible in dark night sky)
            ctx.fillStyle = "rgba(10, 20, 36, 0.85)";
            ctx.fillRect(mx + px, my + py, step, step);
          }
        }
      }
    };

    const drawPixelAurora = (skyH: number, t: number) => {
      ctx.save();
      // Additive screen blend mode produces brilliant ethereal glow where rays & curtains overlap
      ctx.globalCompositeOperation = "screen";

      // 1. Soft atmospheric diffuse backdrop wash
      const ambientGrad = ctx.createLinearGradient(0, 0, 0, skyH * 0.85);
      ambientGrad.addColorStop(0, "rgba(90, 45, 140, 0.12)");
      ambientGrad.addColorStop(0.35, "rgba(45, 215, 160, 0.10)");
      ambientGrad.addColorStop(0.7, "rgba(30, 180, 220, 0.06)");
      ambientGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = ambientGrad;
      ctx.fillRect(0, 0, width, skyH);

      // 2. Two majestic dancing aurora ribbon curtains
      const ribbons = [
        // Ribbon 1: High background sweeping veil (deep emerald into violet tips)
        {
          yBaseRatio: 0.18,
          baseHeight: 90,
          waveFreq1: 0.0035,
          waveSpeed1: 0.28,
          waveAmp1: 26,
          waveFreq2: 0.0085,
          waveSpeed2: -0.18,
          waveAmp2: 15,
          fluteFreq: 0.016,
          fluteSpeed: 0.45,
          shimmerSpeed: 0.9,
          colorBottom: "rgba(35, 245, 155, ",
          colorMid: "rgba(55, 220, 255, ",
          colorTop: "rgba(185, 80, 255, ",
          alphaMul: 0.38,
        },
        // Ribbon 2: Foreground energetic folding curtain (neon mint/cyan with vivid magenta pleats)
        {
          yBaseRatio: 0.30,
          baseHeight: 110,
          waveFreq1: 0.0042,
          waveSpeed1: 0.38,
          waveAmp1: 30,
          waveFreq2: 0.011,
          waveSpeed2: 0.22,
          waveAmp2: 18,
          fluteFreq: 0.022,
          fluteSpeed: 0.65,
          shimmerSpeed: 1.4,
          colorBottom: "rgba(60, 255, 175, ",
          colorMid: "rgba(75, 230, 255, ",
          colorTop: "rgba(225, 95, 255, ",
          alphaMul: 0.48,
        },
      ];

      const step = 4; // 4px smooth vertical ray flutes

      for (const r of ribbons) {
        const yBase = skyH * r.yBaseRatio;

        for (let x = 0; x < width + step; x += step) {
          // Compound sinusoidal waves simulating magnetic curtain drift & folding
          const w1 = Math.sin(x * r.waveFreq1 - t * r.waveSpeed1) * r.waveAmp1;
          const w2 = Math.sin(x * r.waveFreq2 + t * r.waveSpeed2) * r.waveAmp2;
          const w3 = Math.cos(x * 0.0018 - t * 0.12) * 10;
          const bottomY = yBase + w1 + w2 + w3 + 30;

          // Variable curtain height with breathing swells
          const heightMod =
            Math.sin(x * 0.0055 - t * 0.25) * 20 +
            Math.cos(x * 0.013 + t * 0.35) * 12;
          const curtainH = Math.max(35, r.baseHeight + heightMod);
          const rawTopY = bottomY - curtainH;
          // Ensure smooth top margin so rays fade completely before the viewport top boundary
          const topY = Math.max(0, rawTopY);
          const effectiveH = bottomY - topY;
          if (effectiveH <= 4) continue;

          // Continuous curtain with luminous magnetic pleats (guaranteed unbroken veil across sky)
          const flute =
            Math.sin(x * r.fluteFreq + t * r.fluteSpeed) *
            Math.cos(x * 0.007 - t * 0.3);
          const pleat = 0.5 + 0.5 * flute;
          const shimmer = Math.sin(x * 0.035 + t * r.shimmerSpeed) * 0.12;
          // Floor of 0.32 guarantees the ribbon is an unbroken, continuous curtain across the horizon
          const rayIntensity = Math.min(1.0, 0.32 + 0.68 * Math.pow(Math.max(0, pleat + shimmer), 1.3));
          const alpha = Math.min(0.85, rayIntensity * r.alphaMul);

          // Vertical atmospheric ionization gradient (emerald -> cyan -> electric violet -> fade)
          const rayGrad = ctx.createLinearGradient(0, bottomY, 0, topY);
          rayGrad.addColorStop(0, `${r.colorBottom}0)`);
          rayGrad.addColorStop(0.12, `${r.colorBottom}${alpha})`);
          rayGrad.addColorStop(0.48, `${r.colorMid}${alpha * 0.85})`);
          rayGrad.addColorStop(0.82, `${r.colorTop}${alpha * 0.65})`);
          rayGrad.addColorStop(1, `${r.colorTop}0)`);

          ctx.fillStyle = rayGrad;
          ctx.fillRect(x, topY, step + 1, effectiveH);
        }
      }

      ctx.restore();
    };

    const drawBoat = (x: number, y: number, tiltRad: number) => {
      const t = performance.now() / 1000;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tiltRad);

      const hullDark = "#081220";
      const cabinDark = "#0c1a2e";

      // Hull - lower keel
      ctx.fillStyle = hullDark;
      ctx.fillRect(-52, 4, 98, 8);
      // Hull - main body
      ctx.fillRect(-64, -8, 124, 14);
      // Hull - raised transom at stern (left)
      ctx.fillRect(-68, -16, 16, 10);
      // Hull - raised prow at bow (right)
      ctx.fillRect(50, -16, 16, 10);
      ctx.fillRect(60, -20, 10, 6);

      // Cabin / Wheelhouse
      ctx.fillStyle = cabinDark;
      ctx.fillRect(-18, -34, 44, 26);
      // Cabin roof overhang
      ctx.fillStyle = hullDark;
      ctx.fillRect(-22, -37, 52, 4);

      // Pixel snow dusting on boat during snowy weather
      if (isSnow) {
        ctx.fillStyle = "rgba(240, 248, 255, 0.88)";
        ctx.fillRect(-22, -39, 52, 2); // roof dusting
        ctx.fillRect(-68, -17, 16, 2); // stern transom dusting
        ctx.fillRect(50, -17, 18, 2); // prow dusting
      }

      // Cabin window (glowing yellow at night, bright cyan/white in day)
      ctx.fillStyle = weather.isNight ? "#ffd166" : "#4de3ff";
      ctx.fillRect(-4, -28, 14, 14);
      // Window frame divider
      ctx.fillStyle = cabinDark;
      ctx.fillRect(2, -28, 2, 14);

      // Mast rising tall above cabin
      ctx.fillStyle = "#0a1526";
      ctx.fillRect(6, -80, 4, 44);

      // Pink flag on mast (#ff5d8f) fluttering with weather intensity
      const flagSpeed = isBlizzard ? 17 : isStorm ? 13 : 7;
      const flagAmp = isBlizzard ? 4.5 : isStorm ? 3.8 : 2.5;
      const flagFlutter = Math.sin(t * flagSpeed) * flagAmp;
      ctx.fillStyle = "#ff5d8f";
      ctx.fillRect(-26 + flagFlutter, -78, 32, 14);
      ctx.fillRect(-30 + flagFlutter, -76, 6, 10);
      ctx.fillRect(-34 + flagFlutter, -74, 5, 6);

      ctx.restore();
    };

    const drawFish = (x: number, y: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = "rgba(5, 10, 20, 0.72)";
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.lineTo(-14, -4);
      ctx.lineTo(-14, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    /**
     * Draw 500m biome pixel-art trench walls on left & right sides
     * (Mesopelagic Shelf, Bathypelagic Pillars, Midnight Cavern, Abyssal Canyon, Thermal Vents, Hadal Trench).
     */
    const drawDepthBiomeWalls = (currDepth: number, surfaceY: number) => {
      if (currDepth < 380) return;
      const biome = Math.floor(currDepth / 500);
      const fadeIn = Math.min(1, (currDepth - 380) / 140);
      const block = 14;
      const scrollY = (currDepth * 2.6) % (block * 24);
      const wallBaseW = Math.min(width * 0.24, 90 + Math.min(biome, 6) * 22);

      const palette =
        biome <= 1
          ? { wall: "#091322", edge: "#132642", speckA: "#4de3ff", speckB: "#2a4a6e" }
          : biome === 2
            ? { wall: "#070f1b", edge: "#122138", speckA: "#4de3ff", speckB: "#9d7bff" }
            : biome === 3
              ? { wall: "#070c17", edge: "#141d30", speckA: "#4de3ff", speckB: "#7d93b8" }
              : biome === 4
                ? { wall: "#090b18", edge: "#1a1736", speckA: "#9d7bff", speckB: "#4de3ff" }
                : biome === 5
                  ? { wall: "#0a0c16", edge: "#1d1a2c", speckA: "#ff9f43", speckB: "#ff5d8f" }
                  : { wall: "#060b14", edge: "#142033", speckA: "#ff5d8f", speckB: "#4de3ff" };

      ctx.save();
      ctx.globalAlpha = fadeIn * 0.92;
      const startY = Math.max(0, surfaceY + 60);

      for (let row = -2; row < Math.ceil(height / block) + 4; row++) {
        const y = row * block - (scrollY % block);
        const worldRow = Math.floor((row * block + currDepth * 2.6) / block);
        const wave =
          Math.sin(worldRow * 0.35 + biome) * 26 +
          Math.cos(worldRow * 0.17) * 18;
        const leftW = Math.max(28, wallBaseW + wave);
        const rightW = Math.max(28, wallBaseW - wave * 0.85);

        if (y + block < startY) continue;

        // Left rocky wall + stepped edge
        ctx.fillStyle = palette.wall;
        ctx.fillRect(0, y, leftW, block + 1);
        ctx.fillStyle = palette.edge;
        ctx.fillRect(leftW - 8, y, 8, block + 1);

        // Right rocky wall + stepped edge
        ctx.fillStyle = palette.wall;
        ctx.fillRect(width - rightW, y, rightW, block + 1);
        ctx.fillStyle = palette.edge;
        ctx.fillRect(width - rightW, y, 8, block + 1);

        // Mineral / bioluminescent specks in deeper trenches (like Image 3 at 3,500m)
        if (biome >= 2 && Math.abs(worldRow * 17) % 7 === 0) {
          ctx.fillStyle =
            Math.abs(worldRow) % 2 === 0 ? palette.speckA : palette.speckB;
          ctx.fillRect(
            Math.max(8, leftW - 34 - ((worldRow * 13) % 24)),
            y + 4,
            4,
            4
          );
          ctx.fillRect(
            width - Math.max(12, rightW - 28 - ((worldRow * 19) % 26)),
            y + 5,
            4,
            4
          );
        }
      }

      // Bathypelagic center-side silhouettes at 1,000m-1,500m (Image 1)
      if (biome === 2) {
        ctx.fillStyle = "rgba(8, 15, 28, 0.75)";
        ctx.fillRect(width * 0.22, height * 0.36, 36, height * 0.64);
        ctx.fillRect(width * 0.22 + 8, height * 0.28, 20, height * 0.1);
        ctx.fillRect(width * 0.74, height * 0.32, 42, height * 0.68);
        ctx.fillRect(width * 0.74 + 10, height * 0.24, 22, height * 0.1);
      }

      ctx.restore();
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now / 1000;

      const target = targetDepthRef.current;
      const prevDepth = displayDepthRef.current;

      if (target !== depthAnimTarget) {
        depthAnimStart = prevDepth;
        depthAnimTarget = target;
        depthAnimStartTime = now;
        const isAscending = target < depthAnimStart;
        depthAnimDuration = isAscending
          ? 3.2
          : descendingAnswerRef.current?.tier === "krillion"
            ? 3.6
            : descendingAnswerRef.current
              ? 2.8
              : Math.abs(target - depthAnimStart) <= 60
                ? 1.2
                : 2.4;
      }

      if (depthAnimDuration > 0 && Math.abs(depthAnimTarget - displayDepthRef.current) > 0.05) {
        const elapsed = (now - depthAnimStartTime) / 1000;
        const progress = Math.min(1, Math.max(0, elapsed / depthAnimDuration));
        // Ken Perlin smootherstep (6p^5 - 15p^4 + 10p^3) for butter-smooth fluid water physics
        const ease =
          progress >= 1
            ? 1
            : progress * progress * progress * (progress * (progress * 6 - 15) + 10);
        displayDepthRef.current =
          depthAnimStart + (depthAnimTarget - depthAnimStart) * ease;
      } else {
        displayDepthRef.current = depthAnimTarget;
      }

      const currDepth = displayDepthRef.current;

      if (ghostSubRef.current) {
        const targetGDepth = ghostSubRef.current.depth;
        const gDiff = targetGDepth - ghostDisplayDepthRef.current;
        if (Math.abs(gDiff) > 0.5) {
          ghostDisplayDepthRef.current += gDiff * Math.min(1, dt * 3.5);
        } else {
          ghostDisplayDepthRef.current = targetGDepth;
        }
      }

      // Pressure hull creaks in deep abyss
      if (currDepth > 2500) {
        if (nextCreakTimeRef.current === 0) {
          nextCreakTimeRef.current = now + 18000 + Math.random() * 12000;
        } else if (now >= nextCreakTimeRef.current) {
          playSfx("hull_creak");
          nextCreakTimeRef.current = now + 20000 + Math.random() * 15000;
        }
      } else {
        nextCreakTimeRef.current = 0;
      }

      // Tier milestone chimes during descent
      if (descendingAnswerRef.current) {
        const delta = currDepth - roundStartDepthRef.current;
        if (delta >= 100 && !passedTiersRef.current.has("plankton")) {
          passedTiersRef.current.add("plankton");
          playSfx("tierline_plankton");
        }
        if (delta >= 300 && !passedTiersRef.current.has("schooler")) {
          passedTiersRef.current.add("schooler");
          playSfx("tierline_schooler");
        }
        if (delta >= 600 && !passedTiersRef.current.has("rare")) {
          passedTiersRef.current.add("rare");
          playSfx("tierline_rare");
        }
        if (delta >= 850 && !passedTiersRef.current.has("deepcut")) {
          passedTiersRef.current.add("deepcut");
          playSfx("tierline_deepcut");
        }
        if (delta >= 1000 && !passedTiersRef.current.has("krillion")) {
          passedTiersRef.current.add("krillion");
          playSfx("tierline_krillion");
        }
      }

      const curr100 = Math.floor(currDepth / 100);
      if (curr100 > last100mRef.current) {
        for (let m = last100mRef.current + 1; m <= curr100; m++) {
          pingFlashMapRef.current.set(m * 100, now);
        }
        last100mRef.current = curr100;
        if (!descendingAnswerRef.current) {
          playSfx("tierline");
        }
      } else if (curr100 < last100mRef.current) {
        last100mRef.current = curr100;
      }

      const depthVelocity =
        Math.abs(currDepth - prevDepth) / Math.max(dt, 0.001);

      // 1. Deep ocean background
      const darkness = Math.min(1, currDepth / 1400);
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      if (currDepth < 260) {
        grad.addColorStop(
          0,
          `rgba(${Math.round(22 * (1 - darkness) + 5 * darkness)}, ${Math.round(
            58 * (1 - darkness) + 10 * darkness
          )}, ${Math.round(92 * (1 - darkness) + 20 * darkness)}, 1)`
        );
        grad.addColorStop(1, "#050a14");
      } else {
        grad.addColorStop(0, "#070f1d");
        grad.addColorStop(1, "#03060d");
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      const pxPerMeter = 2.6;
      // Target surface level: eye-level horizon (52%) when surfaced/landing/ascending near 0m, submerged (-160px) during dives
      const isSurfacingNearTop = isSurfacingRef.current && currDepth <= 450;
      const targetSurfaceY = (isLandingRef.current || isSurfacingNearTop)
        ? height * 0.52
        : -160 - currDepth * pxPerMeter;

      const surfaceDiff = targetSurfaceY - currentSurfaceY;
      if (Math.abs(surfaceDiff) > 0.5) {
        // Fast physics spring plunge when diving underwater; smooth upward float when surfacing
        const surfaceSpeed = isSurfacingRef.current ? 4.4 : surfaceDiff < 0 ? 4.8 : 3.2;
        currentSurfaceY += surfaceDiff * Math.min(1, dt * surfaceSpeed);
      } else {
        currentSurfaceY = targetSurfaceY;
      }

      if (isSurfacingRef.current && currDepth <= 15 && !hasPlayedSurfaceSplashRef.current) {
        hasPlayedSurfaceSplashRef.current = true;
        playSfx("air_break_splash");
      }

      if (!isLandingRef.current && !isSurfacingRef.current && currDepth > 15 && !hasPlayedPlungeSplashRef.current) {
        hasPlayedPlungeSplashRef.current = true;
        playSfx("water_plunge_splash");
      } else if (currDepth <= 5) {
        hasPlayedPlungeSplashRef.current = false;
      }

      const surfaceY = currentSurfaceY;
      const isPlungingUnderwater = surfaceDiff < -15 && currentSurfaceY > -140;

      // Screen shake translation for fast Rare+ speed burst
      ctx.save();
      if (shakeTimerRef.current > 0) {
        shakeTimerRef.current -= dt;
        const shakeAmp = Math.min(1, shakeTimerRef.current / 0.32) * 4.5;
        ctx.translate(
          (Math.random() - 0.5) * shakeAmp,
          (Math.random() - 0.5) * shakeAmp
        );
      }

      // Distinct wave equations for each weather condition
      let waveYAt: (x: number) => number;

      if (isStorm) {
        // --- 1. THUNDERSTORM / RAIN STORM ---
        // Trochoidal steepened wave profile with traveling wave packet modulation
        // (uneven peaks: surging rogue crests up to 38px and deep troughs, plus turbulent cross-seas chop)
        waveYAt = (x: number) => {
          const theta1 = x * 0.0092 - t * 2.38;
          // Trochoidal harmonic steepening: sharp pointed crests, broad deep troughs
          const steepCrest =
            Math.sin(theta1) +
            0.44 * Math.sin(theta1 * 2) -
            0.18 * Math.sin(theta1 * 3);
          // Wave packet envelope creates uneven peaks (surging sets vs intermediate waves)
          const envelope = 0.68 + 0.44 * Math.sin(x * 0.0031 - t * 0.52);
          // Turbulent secondary cross-seas and chaotic chop
          const crossChop =
            Math.sin(x * 0.022 + t * 2.94) * Math.cos(x * 0.011 - t * 1.47) * 6.5 +
            Math.sin(x * 0.045 - t * 4.2) * 2.8;

          return surfaceY + envelope * 32 * steepCrest + crossChop;
        };
      } else if (isBlizzard) {
        // --- 2. SNOW STORM / BLIZZARD ---
        // Wind-shear asymmetric leaning sawtooth waves driven by gale-force arctic winds
        // (steep breaking leeward face, gust surge modulation, and high-frequency frozen spray chop)
        waveYAt = (x: number) => {
          const theta = x * 0.0084 - t * 2.15;
          // Skewed phase angle creates asymmetric leaning waves (wind-shear Stokes drift)
          const thetaSkew = theta + 0.46 * Math.sin(theta);
          const windWave =
            Math.sin(thetaSkew) + 0.35 * Math.cos(thetaSkew * 1.75);
          // Gust envelope surges
          const gust = 0.72 + 0.38 * Math.sin(x * 0.0038 - t * 0.66);
          // High-frequency frozen slush/spray chop
          const freezeChop =
            Math.sin(x * 0.034 - t * 3.36) * 5.2 +
            Math.sin(x * 0.068 + t * 2.45) * 2.8;

          return surfaceY + gust * 26 * windWave + freezeChop;
        };
      } else if (isRain) {
        // --- 3. STEADY RAIN ---
        // Moderate accelerated swells with raindrop surface dimpling ripples
        waveYAt = (x: number) => {
          const swell =
            Math.sin(x * 0.0095 - t * 1.36) * 17 +
            Math.sin(x * 0.0048 + t * 0.59) * 6.5;
          const rainRipples =
            Math.sin(x * 0.042 - t * 2.52) *
            Math.cos(x * 0.021 + t * 1.26) *
            3.2;
          return surfaceY + swell + rainRipples;
        };
      } else if (isGentleSnow) {
        // --- 4. GENTLE SNOW ---
        // Serene, glassy arctic rollers with long wavelength and slow, hypnotic rhythm
        // (reflective canvas for the aurora borealis dancing overhead)
        waveYAt = (x: number) =>
          surfaceY +
          Math.sin(x * 0.0062 - t * 0.66) * 12 +
          Math.sin(x * 0.0125 + t * 0.31) * 4.5;
      } else {
        // --- 5. CALM / CLEAR / GOLDEN HOUR / NIGHT (DEFAULT) ---
        // Classic dual undulating rolling ocean swells
        waveYAt = (x: number) =>
          surfaceY +
          Math.sin(x * 0.0095 - t * 0.88) * 14 +
          Math.sin(x * 0.0045 + t * 0.43) * 5.3;
      }

      const boatX = width * 0.19;
      const boatY = waveYAt(boatX) + 2;
      const boatTilt =
        Math.atan2(waveYAt(boatX + 24) - waveYAt(boatX - 24), 48) * 0.85;

      const isPointInBoat = (px: number, py: number, padding = 3) => {
        if (surfaceY < -120 || boatY < -120 || boatY > height + 100) return false;
        const dx = px - boatX;
        const dy = py - boatY;
        if (Math.abs(dx) > 100 || Math.abs(dy) > 120) return false;

        const cos = Math.cos(-boatTilt);
        const sin = Math.sin(-boatTilt);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;

        // Boat footprint in local rotated coordinates:
        // 1. Keel + Hull body:
        if (
          lx >= -72 - padding &&
          lx <= 74 + padding &&
          ly >= -24 - padding &&
          ly <= 14 + padding
        ) {
          return true;
        }
        // 2. Wheelhouse cabin + mast + flag:
        if (
          lx >= -40 - padding &&
          lx <= 34 + padding &&
          ly >= -84 - padding &&
          ly <= -18
        ) {
          return true;
        }
        return false;
      };

      // 2. Sky, Sun/Moon, Aurora, Meteors, Clouds, Boat, & Weather
      if (surfaceY > -40) {
        const skyH = Math.max(0, surfaceY + 14);
        const skyGrad = ctx.createLinearGradient(0, 0, 0, Math.max(10, skyH));

        if (weather.isNight) {
          skyGrad.addColorStop(
            0,
            isStorm ? "#040812" : isBlizzard ? "#071224" : "#071022"
          );
          skyGrad.addColorStop(
            1,
            isStorm ? "#0c172b" : isBlizzard ? "#13233e" : "#112545"
          );
        } else if (weather.isGoldenHour) {
          skyGrad.addColorStop(0, "#4a4e8c");
          skyGrad.addColorStop(0.55, "#e07a6b");
          skyGrad.addColorStop(1, "#ffd18a");
        } else if (isStorm) {
          skyGrad.addColorStop(0, "#4b627a");
          skyGrad.addColorStop(1, "#7c94ab");
        } else if (isBlizzard) {
          skyGrad.addColorStop(0, "#637d96");
          skyGrad.addColorStop(1, "#9bb5cc");
        } else if (isRain || weather.fog) {
          skyGrad.addColorStop(0, "#85adc4");
          skyGrad.addColorStop(1, "#bed7e6");
        } else if (isSnow) {
          skyGrad.addColorStop(0, "#92b6cb");
          skyGrad.addColorStop(1, "#c8dfed");
        } else {
          skyGrad.addColorStop(0, "#a8d8ee");
          skyGrad.addColorStop(1, "#dcf0fa");
        }

        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, width, skyH);

        if (weather.aurora && !lowPowerRef.current) {
          drawPixelAurora(skyH, t);
        }

        if (weather.isNight && !isStorm && !isBlizzard) {
          for (const st of stars) {
            const tw = 0.45 + 0.55 * Math.sin(t * 1.8 + st.twinkleOffset);
            ctx.fillStyle = `rgba(232, 241, 255, ${tw * 0.8})`;
            ctx.fillRect(st.xRatio * width, st.yRatio * skyH, st.size, st.size);
          }
        }

        if (weather.meteors && !lowPowerRef.current) {
          if (!activeMeteor && now >= nextMeteorAt) {
            activeMeteor = {
              x: width * (0.2 + Math.random() * 0.6),
              y: skyH * (0.05 + Math.random() * 0.25),
              vx: 260,
              vy: 120,
              life: 0,
              maxLife: 0.75,
            };
          }
          if (activeMeteor) {
            activeMeteor.life += dt;
            activeMeteor.x += activeMeteor.vx * dt;
            activeMeteor.y += activeMeteor.vy * dt;
            const alpha = Math.max(
              0,
              1 - activeMeteor.life / activeMeteor.maxLife
            );
            ctx.fillStyle = `rgba(232, 241, 255, ${alpha})`;
            for (let k = 0; k < 5; k++) {
              ctx.fillRect(
                activeMeteor.x - k * 5,
                activeMeteor.y - k * 2.3,
                4,
                4
              );
            }
            if (activeMeteor.life >= activeMeteor.maxLife) {
              activeMeteor = null;
              nextMeteorAt = now + 3500 + Math.random() * 4500;
            }
          }
        }

        const orbX = width * 0.84;
        const orbY = weather.isGoldenHour
          ? Math.max(60, surfaceY * 0.62)
          : Math.max(44, surfaceY * 0.17);

        if (weather.isNight) {
          drawPixelMoon(orbX, orbY, weather.moonPhase);
        } else if (!isStorm) {
          const sunGlow = ctx.createRadialGradient(
            orbX,
            orbY,
            20,
            orbX,
            orbY,
            125
          );
          sunGlow.addColorStop(
            0,
            weather.isGoldenHour
              ? "rgba(255, 195, 100, 0.96)"
              : "rgba(255, 224, 130, 0.94)"
          );
          sunGlow.addColorStop(0.45, "rgba(255, 200, 120, 0.3)");
          sunGlow.addColorStop(1, "rgba(255, 224, 130, 0)");
          ctx.fillStyle = sunGlow;
          ctx.beginPath();
          ctx.arc(orbX, orbY, 125, 0, Math.PI * 2);
          ctx.fill();
        }

        for (const cl of clouds) {
          if (!lowPowerRef.current) {
            cl.x += cl.speed * (isStorm || isBlizzard ? 1.25 : 1) * dt;
            if (cl.x > width + 60) cl.x = -260;
          }
          drawPixelCloud(
            cl.x,
            surfaceY * cl.yRatio,
            cl.scale,
            cl.opacity,
            cl.variant
          );
        }


        if (!lowPowerRef.current && !isStorm) {
          ctx.save();
          const rayColor = weather.isNight
            ? "rgba(160, 200, 255, 0.08)"
            : weather.isGoldenHour
              ? "rgba(255, 190, 120, 0.14)"
              : "rgba(180, 235, 255, 0.11)";
          for (let r = 0; r < 5; r++) {
            const rx = width * (0.2 + r * 0.15);
            const rayGrad = ctx.createLinearGradient(
              rx,
              surfaceY,
              rx - 70,
              surfaceY + 420
            );
            rayGrad.addColorStop(0, rayColor);
            rayGrad.addColorStop(1, "rgba(180, 235, 255, 0)");
            ctx.fillStyle = rayGrad;
            ctx.beginPath();
            ctx.moveTo(rx, surfaceY);
            ctx.lineTo(rx + 46, surfaceY);
            ctx.lineTo(rx - 30, surfaceY + 420);
            ctx.lineTo(rx - 86, surfaceY + 420);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }

        // Deep water gradient body following the rolling sine wave
        const waterGrad = ctx.createLinearGradient(
          0,
          surfaceY - 20,
          0,
          surfaceY + 480
        );
        if (weather.isNight) {
          waterGrad.addColorStop(0, "#0c233c");
          waterGrad.addColorStop(0.2, "#08192e");
          waterGrad.addColorStop(1, "#050a14");
        } else if (weather.isGoldenHour) {
          waterGrad.addColorStop(0, "#22476d");
          waterGrad.addColorStop(0.25, "#142d4a");
          waterGrad.addColorStop(1, "#050a14");
        } else if (isStorm) {
          waterGrad.addColorStop(0, "#132b40");
          waterGrad.addColorStop(0.3, "#0c1b29");
          waterGrad.addColorStop(1, "#050a14");
        } else if (isBlizzard) {
          waterGrad.addColorStop(0, weather.isNight ? "#0d2035" : "#1a3956");
          waterGrad.addColorStop(0.3, weather.isNight ? "#081422" : "#0e2235");
          waterGrad.addColorStop(1, "#050a14");
        } else {
          waterGrad.addColorStop(0, "#14416a");
          waterGrad.addColorStop(0.25, "#0b2642");
          waterGrad.addColorStop(1, "#050a14");
        }

        ctx.fillStyle = waterGrad;
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width + 12; x += 6) {
          ctx.lineTo(x, waveYAt(x));
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fill();

        // Wave surface crest highlight (customized per weather condition)
        ctx.strokeStyle = isStorm
          ? "rgba(180, 235, 255, 0.85)"
          : isBlizzard
            ? "rgba(240, 248, 255, 0.9)"
            : isSnow
              ? weather.isNight
                ? weather.aurora
                  ? "rgba(110, 255, 215, 0.82)"
                  : "rgba(140, 205, 240, 0.6)"
                : "rgba(215, 240, 255, 0.7)"
              : weather.isNight
                ? weather.aurora
                  ? "rgba(110, 255, 215, 0.78)"
                  : "rgba(100, 160, 215, 0.45)"
                : weather.isGoldenHour
                  ? "rgba(255, 215, 165, 0.55)"
                  : "rgba(135, 210, 255, 0.6)";
        ctx.lineWidth = isStorm ? 3.2 : isBlizzard ? 2.8 : 2.4;
        ctx.beginPath();
        for (let x = 0; x <= width + 12; x += 6) {
          if (x === 0) ctx.moveTo(x, waveYAt(x));
          else ctx.lineTo(x, waveYAt(x));
        }
        ctx.stroke();

        // Boat floating on the animated sine wave
        drawBoat(boatX, boatY, boatTilt);

        // Water ripples / wake around the boat's hull
        ctx.strokeStyle = weather.isNight
          ? "rgba(120, 175, 225, 0.38)"
          : "rgba(160, 225, 255, 0.45)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(boatX - 74, waveYAt(boatX - 74) + 1);
        ctx.lineTo(boatX - 48, waveYAt(boatX - 48) + 1);
        ctx.moveTo(boatX + 48, waveYAt(boatX + 48) + 1);
        ctx.lineTo(boatX + 74, waveYAt(boatX + 74) + 1);
        ctx.stroke();

        if (weather.bioluminescence && !lowPowerRef.current) {
          for (let x = 16; x < width; x += 28) {
            const pulse = Math.sin(t * 3.5 + x * 0.09);
            if (pulse > 0.25) {
              ctx.fillStyle =
                x % 56 === 16
                  ? `rgba(77, 227, 255, ${pulse * 0.85})`
                  : `rgba(255, 93, 143, ${pulse * 0.75})`;
              ctx.fillRect(x, waveYAt(x) + 2, 3, 3);
            }
          }
        }

        if (weather.aurora && !lowPowerRef.current) {
          ctx.save();
          ctx.globalCompositeOperation = "screen";
          for (let x = 8; x < width; x += 16) {
            const refPulse =
              Math.sin(t * 1.6 + x * 0.012) * Math.cos(x * 0.028 - t * 0.8);
            if (refPulse > 0.15) {
              const alpha = (refPulse - 0.15) * 0.35;
              ctx.fillStyle = `rgba(75, 245, 195, ${alpha})`;
              ctx.fillRect(x, waveYAt(x) + 1, 10, 2);
            }
          }
          ctx.restore();
        }

        if (!lowPowerRef.current) {
          for (let i = 0; i < 9; i++) {
            const progress = ((t * 44 + i * 95) % (width + 240)) - 120;
            const fy =
              surfaceY + 135 + Math.sin(progress * 0.012 + 0.6) * 28;
            drawFish(progress, fy);
          }
        }

        if (weather.fog) {
          const fogGrad = ctx.createLinearGradient(
            0,
            surfaceY - 90,
            0,
            surfaceY + 70
          );
          fogGrad.addColorStop(0, "rgba(210, 228, 242, 0)");
          fogGrad.addColorStop(
            0.5,
            weather.isNight
              ? "rgba(120, 150, 185, 0.36)"
              : "rgba(225, 238, 248, 0.55)"
          );
          fogGrad.addColorStop(1, "rgba(210, 228, 242, 0)");
          ctx.fillStyle = fogGrad;
          ctx.fillRect(0, surfaceY - 90, width, 160);
        }

        // Storm lightning bolt + sky flash + synced thunder SFX
        if (isStorm && !lowPowerRef.current) {
          if (!activeBolt && now >= nextLightningAt) {
            const startX = width * (0.15 + Math.random() * 0.7);
            const segs: { x: number; y: number }[] = [{ x: startX, y: 0 }];
            let curX = startX;
            let curY = 0;
            const targetY = Math.max(40, surfaceY - 4);
            const steps = 8;
            for (let s = 1; s <= steps; s++) {
              curY = (targetY * s) / steps;
              curX += (Math.random() - 0.5) * 38;
              segs.push({ x: curX, y: curY });
            }
            activeBolt = { segments: segs, life: 0, maxLife: 0.34 };
            nextLightningAt = now + 6000 + Math.random() * 7500;
            setTimeout(() => {
              playSfx("thunder");
            }, 320);
          }

          if (activeBolt) {
            activeBolt.life += dt;
            const alpha = Math.max(0, 1 - activeBolt.life / activeBolt.maxLife);
            if (activeBolt.life < 0.14) {
              ctx.fillStyle = `rgba(220, 240, 255, ${alpha * 0.24})`;
              ctx.fillRect(0, 0, width, skyH);
            }
            ctx.save();
            ctx.strokeStyle = `rgba(232, 245, 255, ${alpha})`;
            ctx.lineWidth = 3;
            ctx.shadowColor = "#4de3ff";
            ctx.shadowBlur = 14;
            ctx.beginPath();
            activeBolt.segments.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            });
            ctx.stroke();
            ctx.restore();
            if (activeBolt.life >= activeBolt.maxLife) {
              activeBolt = null;
            }
          }
        }

        // Whiteout windblown haze in blizzard
        if (isBlizzard && !lowPowerRef.current) {
          const hazeGrad = ctx.createLinearGradient(
            0,
            surfaceY - 70,
            0,
            surfaceY + 50
          );
          hazeGrad.addColorStop(0, "rgba(220, 235, 250, 0)");
          hazeGrad.addColorStop(0.5, "rgba(220, 240, 255, 0.2)");
          hazeGrad.addColorStop(1, "rgba(220, 235, 250, 0)");
          ctx.fillStyle = hazeGrad;
          ctx.fillRect(0, surfaceY - 70, width, 120);
        }

        if (!lowPowerRef.current && drops.length > 0) {
          ctx.save();
          for (const d of drops) {
            d.y += d.speed * dt;
            if (isGentleSnow) {
              // Gentle horizontal waver for soft snowflakes
              d.x += (d.drift + Math.sin(t * 1.5 + d.y * 0.04) * 12) * dt;
            } else {
              d.x += d.drift * dt;
            }
            const waterTop = waveYAt(d.x);
            if (d.y > waterTop) {
              if (isRain && splashes.length < 70 && Math.random() < 0.45) {
                splashes.push({
                  x: d.x,
                  y: waterTop,
                  vx: (Math.random() - 0.5) * 42,
                  vy: -(24 + Math.random() * 28),
                  life: 0,
                  maxLife: 0.24,
                });
              } else if (isBlizzard && splashes.length < 50 && Math.random() < 0.25) {
                // Windblown icy spray when gale snow impacts crests
                splashes.push({
                  x: d.x,
                  y: waterTop,
                  vx: (32 + Math.random() * 45) * 0.7,
                  vy: -(12 + Math.random() * 18) * 0.7,
                  life: 0,
                  maxLife: 0.2,
                });
              }
              d.y = -10;
              d.x = Math.random() * width;
            }
            if (d.x > width) d.x -= width;
            if (d.x < 0) d.x += width;

            if (isBlizzard) {
              ctx.fillStyle = "rgba(240, 248, 255, 0.9)";
              // Diagonal windblown snow streaks
              ctx.fillRect(d.x, d.y, d.len * 1.5, d.len * 0.7);
            } else if (isGentleSnow) {
              ctx.fillStyle = "rgba(240, 248, 255, 0.88)";
              ctx.fillRect(d.x, d.y, d.len, d.len);
            } else {
              ctx.strokeStyle = weather.isNight
                ? "rgba(140, 190, 235, 0.45)"
                : "rgba(195, 230, 255, 0.55)";
              ctx.lineWidth = isStorm ? 1.8 : 1;
              ctx.beginPath();
              ctx.moveTo(d.x, d.y);
              ctx.lineTo(d.x + d.drift * 0.03, d.y + d.len);
              ctx.stroke();
            }
          }
          ctx.restore();
        }

        // Render small pixel rain splashes on the water surface
        if (!lowPowerRef.current && splashes.length > 0) {
          for (let i = splashes.length - 1; i >= 0; i--) {
            const sp = splashes[i];
            sp.life += dt;
            if (sp.life >= sp.maxLife) {
              splashes.splice(i, 1);
              continue;
            }
            sp.x += sp.vx * dt;
            sp.y += sp.vy * dt;
            sp.vy += 150 * dt;
            const a = 1 - sp.life / sp.maxLife;
            ctx.fillStyle = `rgba(210, 240, 255, ${a * 0.85})`;
            ctx.fillRect(sp.x, sp.y, 2, 2);
            ctx.fillRect(sp.x - sp.vx * 0.05, sp.y + 1, 2, 2);
          }
        }
      }

      // 2b. 500m Biome Trench Walls
      if (!isLandingRef.current) {
        drawDepthBiomeWalls(currDepth, surfaceY);
      }

      // 3. Ambient dust (marine snow strictly in water)
      ctx.fillStyle = "#7d93b8";
      for (const d of dust) {
        d.y -= (10 + depthVelocity * 0.35) * dt;
        const waterTop = waveYAt(d.x);
        if (d.y <= waterTop + 2) {
          d.y = height + 10 + Math.random() * 20;
          d.x = Math.random() * width;
        } else if (d.y > height + 40) {
          d.y = waterTop + 20 + Math.random() * 30;
        }
        if (d.y > waterTop + 2 && !isPointInBoat(d.x, d.y, 2)) {
          ctx.globalAlpha = d.alpha;
          ctx.fillRect(d.x, d.y, d.size, d.size);
        }
      }
      ctx.globalAlpha = 1;

      // 4. Rising bubbles (denser & smaller at deeper depths, fast descent, or initial surface plunge)
      if (!lowPowerRef.current) {
        const activeCount =
          currDepth >= 500 || depthVelocity > 30 || isPlungingUnderwater
            ? bubbles.length
            : 18;
        ctx.strokeStyle = "rgba(180, 230, 255, 0.58)";
        ctx.lineWidth = 1;
        for (let i = 0; i < activeCount; i++) {
          const b = bubbles[i];
          const isAscending = krillMotionRef.current === "ascending";
          const boost = isAscending
            ? -340
            : isPlungingUnderwater
              ? 340
              : depthVelocity * 0.65;
          b.y -= (b.speed + boost) * dt;

          const waterTop = waveYAt(b.x);
          const hitWaterSurface = b.y - b.r <= waterTop + 1.5;
          const hitBoat = isPointInBoat(b.x, b.y, b.r + 2);

          if (isAscending) {
            if (b.y > height + 20) {
              b.y = Math.max(0, waterTop) + 15 + Math.random() * 25;
              b.x = Math.random() * width;
              if (isPointInBoat(b.x, b.y, b.r + 4)) {
                b.x += b.x < boatX ? -80 : 80;
              }
            }
          } else {
            if (hitWaterSurface || hitBoat) {
              // Bubble pops at the water surface or bottom of the boat hull
              b.y = height + 10 + Math.random() * 25;
              b.x = Math.random() * width;
            } else if (b.y > height + 40) {
              b.y = Math.max(0, waterTop) + 20 + Math.random() * 40;
            }
          }

          // Strict rendering check:
          // Center and radius must be strictly underwater below the wave crest highlight,
          // AND outside the boat bounding box
          if (
            b.y - b.r > waterTop + 1.5 &&
            !isPointInBoat(b.x, b.y, b.r + 1) &&
            b.y <= height + b.r + 10
          ) {
            ctx.beginPath();
            ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        // Spawn extra splash bubbles when plunging into the ocean from surface
        if (isPlungingUnderwater && bubbles.length < 56 && Math.random() < 0.45) {
          bubbles.push({
            x: Math.random() * width,
            y: Math.max(10, currentSurfaceY + 20 + Math.random() * 50),
            r: 1.5 + Math.random() * 2.8,
            speed: 160 + Math.random() * 220,
          });
        }
      }

      // 5. Active Answer & Krillion State
      const desc = descendingAnswerRef.current;
      const isGoldKrill =
        hasKrillionRef.current ||
        desc?.tier === "krillion" ||
        lastTierRef.current === "krillion";

      // 6. Descending Answer Pill ("GREAT PYRENEES" ▼) + Krillion companion / Swarm
      if (desc && !isLandingRef.current) {
        const isKrillion = desc.tier === "krillion";
        const pillColor = tierHexColor(desc.tier);

        if (desc.text !== lastDescText) {
          descStartTime = now;
          lastDescText = desc.text;
        }
        const animDur = isKrillion ? 3.6 : 2.8;
        const elapsed = (now - descStartTime) / 1000;
        const progress = Math.min(1, Math.max(0, elapsed / animDur));
        const ease =
          progress >= 1
            ? 1
            : progress * progress * progress * (progress * (progress * 6 - 15) + 10);

        const pillX = width * 0.44 + Math.sin(t * 3.2) * 5;
        const pillY =
          height * 0.32 + ease * (height * 0.22) + Math.sin(t * 5.5) * 3;

        // Dynamic wake bubble trail rising from behind the descending answer pill
        // Bubble density and spawn rate scale with answer tier / speed:
        // Plankton: light trickle | Schooler: steady trail | Rare/Deep Cut: dense stream | LKRILLION: voluminous swarm
        if (!lowPowerRef.current && ease < 0.98) {
          const tierBubbleDensity =
            desc.tier === "krillion"
              ? { maxCount: 55, rate: 0.95, count: 3, speed: 85 }
              : desc.tier === "deepcut"
              ? { maxCount: 42, rate: 0.85, count: 2, speed: 75 }
              : desc.tier === "rare"
              ? { maxCount: 34, rate: 0.75, count: 2, speed: 65 }
              : desc.tier === "schooler"
              ? { maxCount: 24, rate: 0.60, count: 1, speed: 55 }
              : { maxCount: 16, rate: 0.40, count: 1, speed: 45 };

          if (swarmBubbles.length < tierBubbleDensity.maxCount && Math.random() < tierBubbleDensity.rate) {
            for (let k = 0; k < tierBubbleDensity.count; k++) {
              swarmBubbles.push({
                x: pillX + (Math.random() - 0.5) * (desc.tier === "krillion" ? 180 : 120),
                // Emitted from the top/trailing edge of the sinking pill
                y: pillY - 24 + (Math.random() - 0.5) * 12,
                r: 1.5 + Math.random() * (desc.tier === "krillion" ? 3.5 : 2.4),
                speed: tierBubbleDensity.speed + Math.random() * 40,
                drift: (Math.random() - 0.5) * 16,
                alpha: 0.9,
                life: 0,
                maxLife: 1.2 + Math.random() * 1.0,
                isHollow: true,
              });
            }
          }
        }

        ctx.save();
        ctx.translate(pillX, pillY);
        ctx.rotate(-0.06);
        ctx.font = '26px "VT323", monospace';
        const label = `“${desc.text.toUpperCase()}”  ▼`;
        const textW = ctx.measureText(label).width;
        const boxW = Math.max(180, textW + 40);

        ctx.fillStyle = "rgba(13, 24, 44, 0.95)";
        ctx.fillRect(-boxW / 2, -24, boxW, 48);
        ctx.strokeStyle = pillColor;
        ctx.lineWidth = isKrillion ? 2.5 : 2;
        ctx.shadowColor = pillColor;
        ctx.shadowBlur = isKrillion ? 16 : 10;
        ctx.strokeRect(-boxW / 2, -24, boxW, 48);

        ctx.fillStyle = pillColor;
        ctx.shadowColor = pillColor;
        ctx.shadowBlur = isKrillion ? 14 : 10;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, 0, 1);

        // Schooler answer companion fish (Real Krillion video frames 13 & 22)
        if (desc.tier === "schooler" && schoolerImg.complete) {
          const schoolerSpecs = [
            { xRatio: 0.38, yOffset: -18, size: 20, bobFreq: 3.8, bobAmp: 4, phase: 0.2 },
            { xRatio: 0.44, yOffset: 6, size: 16, bobFreq: 4.2, bobAmp: 3, phase: 1.1 },
            { xRatio: 0.32, yOffset: 16, size: 18, bobFreq: 3.5, bobAmp: 4, phase: 2.3 },
            { xRatio: 0.48, yOffset: -12, size: 14, bobFreq: 4.6, bobAmp: 3, phase: 3.0 },
            { xRatio: -0.42, yOffset: -14, size: 17, bobFreq: 4.0, bobAmp: 3.5, phase: 1.8 },
          ];
          for (let i = 0; i < schoolerSpecs.length; i++) {
            const spec = schoolerSpecs[i];
            const fx = spec.xRatio * boxW + Math.cos(t * spec.bobFreq + spec.phase) * 4;
            const fy = spec.yOffset + Math.sin(t * spec.bobFreq + spec.phase) * spec.bobAmp;
            ctx.save();
            ctx.translate(fx, fy);
            ctx.shadowColor = "rgba(77, 227, 255, 0.85)";
            ctx.shadowBlur = 8;
            ctx.drawImage(
              schoolerImg,
              -spec.size / 2,
              -spec.size / 2,
              spec.size,
              spec.size
            );
            ctx.restore();
          }
        }

        // One in a LKrillion answer swarm (Image 2)
        if (isKrillion && krillImg.complete) {
          for (let i = 0; i < SWARM_KRILL_SPECS.length; i++) {
            const spec = SWARM_KRILL_SPECS[i];
            const kx = spec.xRatio * boxW + Math.cos(t * spec.bobFreq + spec.phase) * 5;
            const ky = spec.yOffset + Math.sin(t * spec.bobFreq + spec.phase) * spec.bobAmp;
            const rot = spec.baseRot + Math.sin(t * spec.wiggleSpeed + spec.phase) * 0.16;

            ctx.save();
            ctx.translate(kx, ky);
            ctx.rotate(rot);
            ctx.shadowColor = "rgba(255, 93, 143, 0.85)";
            ctx.shadowBlur = 10;
            ctx.drawImage(
              krillImg,
              -spec.size / 2,
              -spec.size / 2,
              spec.size,
              spec.size
            );
            ctx.restore();
          }
        }
        ctx.restore();

        // Render rising wake bubbles trailing up behind descending answer pill in world coordinates
        if (!lowPowerRef.current && swarmBubbles.length > 0) {
          ctx.save();
          for (let i = swarmBubbles.length - 1; i >= 0; i--) {
            const b = swarmBubbles[i];
            b.life += dt;
            const waterTop = waveYAt(b.x);
            if (
              b.life >= b.maxLife ||
              b.y - b.r <= waterTop + 1.5 ||
              isPointInBoat(b.x, b.y, b.r + 1)
            ) {
              swarmBubbles.splice(i, 1);
              continue;
            }
            b.y -= b.speed * dt;
            b.x += b.drift * dt + Math.sin(t * 6 + b.r) * 0.4;
            const a = Math.max(0, 1 - b.life / b.maxLife);

            if (
              b.y - b.r > waterTop + 1.5 &&
              !isPointInBoat(b.x, b.y, b.r + 1)
            ) {
              if (b.isHollow) {
                // Bioluminescent hollow ring bubble matching answer's rarity glow
                ctx.strokeStyle = `rgba(180, 235, 255, ${a * 0.85})`;
                ctx.lineWidth = 1.2;
                ctx.shadowColor = "rgba(77, 227, 255, 0.6)";
                ctx.shadowBlur = 4;
                ctx.beginPath();
                ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
                ctx.stroke();
              } else {
                ctx.fillStyle = `rgba(220, 245, 255, ${a * 0.85})`;
                ctx.fillRect(b.x - b.r / 2, b.y - b.r / 2, b.r, b.r);
              }
            }
          }
          ctx.restore();
        }
      } else {
        lastDescText = "";
      }

      // 7. Roaming / Descending / Ascending Krill buddy (turns into Golden Krill when player gets a Krillion)
      // On vertical phone displays (portrait orientation with width < 640 && height >= width), omit the floating krillion
      const isVerticalPhone = width < 640 && height >= width;
      if (!isVerticalPhone && !isLandingRef.current && (krillImg.complete || krillGoldImg.complete)) {
        const activeImg = isGoldKrill && krillGoldImg.complete ? krillGoldImg : krillImg;
        const motion = krillMotionRef.current;

        // Check if user clicked the Krill to perform an interactive swim loop around the center UI
        const clickSwimElapsed = (now - krillClickSwimStartTime) / 1000;
        const isClickSwimming = clickSwimElapsed >= 0 && clickSwimElapsed < krillClickSwimDuration;

        let targetKrillX: number;
        let targetKrillY: number;

        if (isClickSwimming) {
          // Playful squircle orbit strictly encircling the center UI (prompt box / reveal card)
          const swimP = clickSwimElapsed / krillClickSwimDuration;
          const loopAngle = swimP * Math.PI * 2;
          const centerX = width * 0.5;

          // State 2: Tier Reveal Screen (pendingReveal / showLandingLine active)
          // State 1: Active Prompt & Answer Input Card
          const isRevealScreen = Boolean(showLandingLineRef.current);
          const centerY = height * (isRevealScreen ? 0.48 : 0.44);

          // Clearances designed so krill swims generously around the boxes without clipping
          const boxHalfWidth = Math.min(width * 0.46, 320);
          const boxHalfHeight = isRevealScreen
            ? Math.min(height * 0.42, 290)
            : Math.min(height * 0.28, 200);

          // Squircle / superellipse curve with gentle boundary clearance
          const rx = boxHalfWidth + 45;
          const ry = boxHalfHeight + 35;
          const cosA = Math.cos(loopAngle);
          const sinA = Math.sin(loopAngle);
          const squircleX = Math.sign(cosA) * Math.pow(Math.abs(cosA), 0.65) * rx;
          const squircleY = Math.sign(sinA) * Math.pow(Math.abs(sinA), 0.65) * ry;

          // Gentle undulating swim ripple
          const ripple = Math.sin(swimP * Math.PI * 6) * 6;

          targetKrillX = Math.max(30, Math.min(width - 60, centerX + squircleX));
          targetKrillY = Math.max(45, Math.min(height - 45, centerY + squircleY + ripple));
        } else {
          targetKrillX = desc
            ? width * 0.56
            : Math.max(
                75,
                isTypingRef.current
                  ? width * 0.14 + Math.sin(t * 0.8) * 32
                  : width * 0.22 + Math.cos(t * 0.9) * 24
              );
          targetKrillY = desc
            ? height * 0.36 + Math.sin(t * 4) * 6
            : motion === "ascending"
              ? Math.max(40, height * 0.15)
              : isTypingRef.current
                ? height * 0.72 + Math.cos(t * 1.4) * 14
                : height * 0.28 + Math.sin(t * 1.3) * 12;
        }

        const lerpSpeed = isClickSwimming ? 5.2 : 3.5;
        krillX += (targetKrillX - krillX) * Math.min(1, dt * lerpSpeed);
        krillY += (targetKrillY - krillY) * Math.min(1, dt * lerpSpeed);

        const dKrillX = krillX - prevKrillX;
        const dKrillY = krillY - prevKrillY;
        prevKrillX = krillX;
        prevKrillY = krillY;

        const tilt = isClickSwimming
          ? Math.atan2(dKrillY, dKrillX) * 0.7
          : motion === "descending" || desc
            ? 0.35
            : motion === "ascending"
              ? -0.45
              : 0;

        ctx.save();
        ctx.translate(krillX, krillY);
        ctx.rotate(tilt);

        if (isGoldKrill) {
          // Warm circular golden spotlight in the dark (Image 6)
          const auraRadius = currDepth >= 100 ? 150 : 96;
          const pulse = 1 + Math.sin(t * 3.5) * 0.08;
          const aura = ctx.createRadialGradient(0, 0, 12, 0, 0, auraRadius * pulse);
          aura.addColorStop(0, "rgba(255, 225, 135, 0.62)");
          aura.addColorStop(0.35, "rgba(255, 195, 75, 0.38)");
          aura.addColorStop(0.68, "rgba(220, 155, 45, 0.16)");
          aura.addColorStop(1, "rgba(5, 10, 20, 0)");
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(0, 0, auraRadius * pulse, 0, Math.PI * 2);
          ctx.fill();

          ctx.shadowColor = "rgba(255, 209, 102, 0.95)";
          ctx.shadowBlur = 36;
        } else {
          ctx.shadowColor = "rgba(255, 93, 143, 0.75)";
          ctx.shadowBlur = 32;
        }

        ctx.drawImage(activeImg, -60, -60, 120, 120);
        ctx.restore();

        // Golden stardust sparkles drifting behind the Golden Krill
        if (isGoldKrill && !lowPowerRef.current && goldSparkles.length < 20 && Math.random() < 0.45) {
          goldSparkles.push({
            x: krillX + (Math.random() - 0.5) * 36,
            y: krillY + (Math.random() - 0.5) * 36,
            vx: (Math.random() - 0.5) * 16,
            vy: (Math.random() - 0.5) * 16 - 8,
            size: Math.random() < 0.6 ? 2 : 3,
            life: 0,
            maxLife: 0.7 + Math.random() * 0.6,
          });
        }
      }

      // Update & render trailing gold sparkles (from Golden Krill)
      if (!lowPowerRef.current && goldSparkles.length > 0) {
        for (let i = goldSparkles.length - 1; i >= 0; i--) {
          const sp = goldSparkles[i];
          sp.life += dt;
          if (sp.life >= sp.maxLife) {
            goldSparkles.splice(i, 1);
            continue;
          }
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          const a = 1 - sp.life / sp.maxLife;
          ctx.fillStyle =
            i % 2 === 0
              ? `rgba(255, 209, 102, ${a * 0.9})`
              : `rgba(255, 245, 200, ${a * 0.95})`;
          ctx.fillRect(sp.x, sp.y, sp.size, sp.size);
        }
      }

      // 8. Right-edge Depth Ruler + 100m White Ping Flash + Dotted Landing Line
      if (!isLandingRef.current) {
        const rulerX = width - 16;
        const youY = height * 0.26;

        // Vertical ruler axis line
        ctx.strokeStyle = "rgba(125, 147, 184, 0.4)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(rulerX, 0);
        ctx.lineTo(rulerX, height);
        ctx.stroke();

        // 10 smaller ticks between each 100m gray depth marker (every 10m):
        // Each 100m interval has ticks at 10, 20, 30, 40, 50, 60, 70, 80, 90, 100m.
        const minMeter = Math.max(
          0,
          Math.floor((currDepth - youY / pxPerMeter) / 10) * 10
        );
        const maxMeter =
          Math.ceil((currDepth + (height - youY) / pxPerMeter) / 10) * 10;

        ctx.font = '16px "VT323", monospace';
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";

        for (let m = minMeter; m <= maxMeter; m += 10) {
          const y = youY + (m - currDepth) * pxPerMeter;
          if (y < 10 || y > height - 10) continue;

          const isMajor = m % 100 === 0;
          const isMid = m % 50 === 0 && !isMajor;
          const pingAt = isMajor ? pingFlashMapRef.current.get(m) : undefined;
          const pingAge = pingAt ? (now - pingAt) / 480 : 1;
          const isPinging = isMajor && pingAt !== undefined && pingAge < 1;

          if (isPinging) {
            const alpha = 1 - pingAge;
            ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.85})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(rulerX, y);
            ctx.stroke();
          }

          // Tick width: 16px for 100m major ticks, 10px for 50m mid ticks, 6px for 10m minor ticks
          const tickLen = isMajor ? 16 : isMid ? 10 : 6;
          ctx.strokeStyle = isPinging
            ? "#ffffff"
            : isMajor
              ? "rgba(180, 205, 240, 0.85)"
              : isMid
                ? "rgba(140, 165, 200, 0.55)"
                : "rgba(125, 147, 184, 0.32)";
          ctx.lineWidth = isPinging ? 2 : isMajor ? 1.5 : 1;
          ctx.beginPath();
          ctx.moveTo(rulerX - tickLen, y);
          ctx.lineTo(rulerX, y);
          ctx.stroke();

          // Depth text on 100m intervals: crisp, legible with high-contrast text shadow (Image 2)
          if (isMajor) {
            // If the YOU marker line is right over or near this depth label (within 10px),
            // hide the gray label so the rarity-colored YOU depth / marker takes precedence
            const isNearYou = Math.abs(y - youY) < 10;
            if (!isNearYou) {
              ctx.save();
              ctx.fillStyle = isPinging ? "#ffffff" : "#9fb8db";
              ctx.shadowColor = "rgba(4, 9, 18, 0.95)";
              ctx.shadowBlur = 4;
              const label = m === 0 ? "0m" : `-${m.toLocaleString()}m`;
              ctx.fillText(label, rulerX - 22, y);
              ctx.restore();
            }
          }
        }

        // Environmental Depth Lore & Midnight Zone (Real Krillion video)
        const DEPTH_LORE_MARKS = [
          { m: 500, text: "emperor penguins dive this deep" },
          { m: 670, text: "pressure: 67x the surface" },
          { m: 800, text: "siphonophore drift zone" },
          { m: 1000, text: "THE MIDNIGHT ZONE" },
          { m: 1250, text: "anglerfish territory" },
          { m: 1900, text: "giant squid territory" },
          { m: 2500, text: "the water is 2°C and utterly black" },
        ];
        for (const lore of DEPTH_LORE_MARKS) {
          const ly = youY + (lore.m - currDepth) * pxPerMeter;
          if (ly < 20 || ly > height - 20) continue;
          ctx.save();
          if (lore.m === 1000) {
            ctx.strokeStyle = "rgba(77, 227, 255, 0.35)";
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(width * 0.2, ly);
            ctx.lineTo(rulerX - 20, ly);
            ctx.stroke();

            ctx.font = '14px "VT323", monospace';
            ctx.fillStyle = "#4de3ff";
            ctx.textAlign = "right";
            ctx.fillText(lore.text, rulerX - 60, ly - 3);
          } else {
            ctx.font = '13px "VT323", monospace';
            ctx.fillStyle = "rgba(125, 147, 184, 0.75)";
            ctx.textAlign = "right";
            ctx.fillText(lore.text, rulerX - 60, ly - 2);
          }
          ctx.restore();
        }

        // Tier milestone dashed lines (Plankton, Too Clever, Schooler, Rare, Deep Cut, Krillion)
        if (!isLandingRef.current && (descendingAnswerRef.current || showLandingLineRef.current)) {
          const baseD = roundStartDepthRef.current;
          const activeTier = descendingAnswerRef.current?.tier ?? lastTierRef.current;
          const tierMarkers: {
            id: Exclude<TierId, "miss">;
            label: string;
            img: HTMLImageElement;
            color: string;
            offsetM: number;
          }[] = [
            { id: "plankton", label: "PLANKTON", img: planktonImg, color: TIERS.plankton.color, offsetM: 100 },
            { id: "tooclever", label: "TOO CLEVER", img: toocleverImg, color: TIERS.tooclever.color, offsetM: 150 },
            { id: "schooler", label: "SCHOOLER", img: schoolerImg, color: TIERS.schooler.color, offsetM: 300 },
            { id: "rare", label: "RARE", img: rareImg, color: TIERS.rare.color, offsetM: 600 },
            { id: "deepcut", label: "DEEP CUT", img: deepcutImg, color: TIERS.deepcut.color, offsetM: 850 },
            { id: "krillion", label: "LKRILLION", img: krillGoldImg.complete ? krillGoldImg : krillImg, color: TIERS.krillion.color, offsetM: 1000 },
          ];

          for (const tm of tierMarkers) {
            const markerDepth = baseD + tm.offsetM;
            const ty = youY + (markerDepth - currDepth) * pxPerMeter;
            if (ty < 20 || ty > height - 20) continue;

            const isTargetLanded = showLandingLineRef.current && activeTier === tm.id;
            const isPassed = currDepth >= markerDepth;

            // Tier creature sprite + label right next to YOU text (Image 1 & 3)
            // Layout calculated strictly right-to-left:
            // [Ruler Indicator] -> [YOU text] -> [Tier Label] -> [Creature Icon] -> [Dotted Line Segment]
            ctx.save();
            ctx.font = '16px "VT323", monospace';
            const youWidth = ctx.measureText("YOU").width; // ~24px
            // Right-align tier label leaving a clean 16px safety gutter from YOU
            const tierLabelRightX = rulerX - 28 - youWidth - 16;
            const textWidth = ctx.measureText(tm.label).width;
            const tierLabelLeftX = tierLabelRightX - textWidth;

            // 24x24 creature sprite placed to the left of the label
            const iconSize = 24;
            const iconGap = 8;
            const iconLeftX = tierLabelLeftX - iconGap - iconSize;
            const iconY = ty - iconSize + 4;

            // Dotted line ends cleanly before the icon so it NEVER collides with or cuts behind icon or text
            const lineEndX = iconLeftX - 10;
            // Get rid of excess line on left: start line closer to the right (short clean segment)
            const lineStartX = Math.max(width * 0.38, lineEndX - 220);

            // Draw dotted line segment
            if (isTargetLanded) {
              ctx.save();
              ctx.strokeStyle = tm.color;
              ctx.lineWidth = 1.8;
              ctx.setLineDash([4, 5]);
              ctx.beginPath();
              ctx.moveTo(lineStartX, ty);
              ctx.lineTo(lineEndX, ty);
              ctx.stroke();
              ctx.restore();
            } else if (descendingAnswerRef.current) {
              // During descent, draw subtle milestone lines only on the right near ruler
              ctx.save();
              ctx.strokeStyle = isPassed ? `${tm.color}55` : "rgba(125, 147, 184, 0.25)";
              ctx.lineWidth = 1;
              ctx.setLineDash([3, 4]);
              ctx.beginPath();
              ctx.moveTo(Math.max(lineStartX, lineEndX - 80), ty);
              ctx.lineTo(lineEndX, ty);
              ctx.stroke();
              ctx.restore();
            }

            // Draw creature sprite
            if (tm.img.complete) {
              ctx.save();
              if (isTargetLanded) {
                ctx.shadowColor = tm.color;
                ctx.shadowBlur = 8;
              }
              ctx.globalAlpha = isTargetLanded ? 1 : isPassed ? 0.85 : 0.65;
              ctx.drawImage(tm.img, iconLeftX, iconY, iconSize, iconSize);
              ctx.restore();
            }

            // Draw tier label
            ctx.globalAlpha = isTargetLanded ? 1 : isPassed ? 0.85 : 0.65;
            ctx.textAlign = "right";
            ctx.textBaseline = "middle";
            ctx.fillStyle = isTargetLanded || isPassed ? tm.color : "rgba(180, 205, 240, 0.7)";
            ctx.fillText(tm.label, tierLabelRightX, ty);
            ctx.restore();
          }
        }

        // Dotted line for target landed answer is handled above with exact right-to-left bounds.
        // For miss or non-tier landed lines, only draw if not already handled by a tier marker:
        const lineColor = tierHexColor(lastTierRef.current);
        if (!isLandingRef.current && showLandingLineRef.current && lastTierRef.current === "miss") {
          ctx.save();
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([4, 5]);
          ctx.beginPath();
          ctx.moveTo(Math.max(width * 0.38, rulerX - 260), youY);
          ctx.lineTo(rulerX - 60, youY);
          ctx.stroke();
          ctx.restore();
        }

        const youColor = showLandingLineRef.current ? lineColor : "#ff5d8f";
        ctx.strokeStyle = youColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rulerX - 24, youY);
        ctx.lineTo(rulerX, youY);
        ctx.stroke();

        ctx.fillStyle = youColor;
        ctx.beginPath();
        ctx.moveTo(rulerX + 1, youY);
        ctx.lineTo(rulerX + 9, youY - 4);
        ctx.lineTo(rulerX + 9, youY + 4);
        ctx.closePath();
        ctx.fill();

        ctx.save();
        ctx.font = '16px "VT323", monospace';
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillStyle = youColor;
        ctx.shadowColor = "rgba(4, 9, 18, 0.95)";
        ctx.shadowBlur = 4;
        ctx.fillText("YOU", rulerX - 28, youY);
        ctx.restore();

        // Holographic Ghost Submarine & Ruler Tracker (Head-to-head Duels)
        const activeGhost = ghostSubRef.current;
        if (activeGhost && !isLandingRef.current) {
          const ghostDepth = ghostDisplayDepthRef.current;
          const ghostY = youY + (ghostDepth - currDepth) * pxPerMeter;

          if (ghostY >= 10 && ghostY <= height - 10) {
            ctx.save();
            const ghostPulse = Math.sin(t * 5) * 0.15 + 0.85;

            // Ruler marker for Ghost
            ctx.strokeStyle = `rgba(77, 227, 255, ${0.85 * ghostPulse})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(rulerX - 24, ghostY);
            ctx.lineTo(rulerX, ghostY);
            ctx.stroke();

            ctx.fillStyle = `rgba(77, 227, 255, ${0.9 * ghostPulse})`;
            ctx.beginPath();
            ctx.moveTo(rulerX + 1, ghostY);
            ctx.lineTo(rulerX + 9, ghostY - 4);
            ctx.lineTo(rulerX + 9, ghostY + 4);
            ctx.closePath();
            ctx.fill();

            ctx.font = '13px "VT323", monospace';
            ctx.textAlign = "right";
            ctx.textBaseline = "middle";
            ctx.fillStyle = `rgba(77, 227, 255, ${0.95 * ghostPulse})`;
            ctx.fillText(activeGhost.displayName.toUpperCase(), rulerX - 28, ghostY);

            // Holographic Submarine on Right-Side (x = width * 0.72)
            const ghostX = width * 0.72;
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = `rgba(77, 227, 255, ${0.35 * ghostPulse})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(ghostX, ghostY);
            ctx.lineTo(rulerX - 24, ghostY);
            ctx.stroke();
            ctx.setLineDash([]);

            // Holographic ghost submarine body
            ctx.save();
            ctx.translate(ghostX, ghostY);
            ctx.shadowColor = "#4de3ff";
            ctx.shadowBlur = 10 * ghostPulse;

            // Hull
            ctx.fillStyle = `rgba(77, 227, 255, ${0.28 * ghostPulse})`;
            ctx.strokeStyle = `rgba(77, 227, 255, ${0.85 * ghostPulse})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.ellipse(0, 0, 24, 11, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Conning tower
            ctx.beginPath();
            ctx.rect(-6, -16, 12, 7);
            ctx.fill();
            ctx.stroke();

            // Periscope
            ctx.beginPath();
            ctx.moveTo(0, -16);
            ctx.lineTo(0, -21);
            ctx.lineTo(4, -21);
            ctx.stroke();

            // Propeller
            ctx.beginPath();
            ctx.moveTo(-24, -5);
            ctx.lineTo(-24, 5);
            ctx.stroke();

            // Scanlines inside hull
            ctx.strokeStyle = `rgba(77, 227, 255, ${0.45 * ghostPulse})`;
            ctx.lineWidth = 1;
            for (let sl = -8; sl <= 8; sl += 4) {
              ctx.beginPath();
              ctx.moveTo(-16, sl);
              ctx.lineTo(16, sl);
              ctx.stroke();
            }

            // Name & masked text
            ctx.font = '12px "VT323", monospace';
            ctx.textAlign = "center";
            ctx.fillStyle = "#4de3ff";
            ctx.fillText(`${activeGhost.displayName.toUpperCase()} (GHOST)`, 0, -26);

            if (activeGhost.maskedText) {
              ctx.font = '11px "VT323", monospace';
              ctx.fillStyle = "rgba(77, 227, 255, 0.7)";
              ctx.fillText(activeGhost.maskedText, 0, 19);
            }

            ctx.restore();
            ctx.restore();
          }
        }
      }

      // Render fast Rare+ speed burst pixel particles
      const burstList = burstParticlesRef.current;
      if (burstList.length > 0) {
        ctx.save();
        for (let i = burstList.length - 1; i >= 0; i--) {
          const p = burstList[i];
          p.life -= dt;
          if (p.life <= 0) {
            burstList.splice(i, 1);
            continue;
          }
          p.x += p.vx * dt * 60;
          p.y += p.vy * dt * 60;
          p.vy += 0.22; // gravity
          p.vx *= 0.96; // air drag
          const progress = p.life / p.maxLife;
          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, progress * 1.3));
          ctx.fillStyle = p.color;
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 8;
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
          ctx.restore();
        }
        ctx.restore();
      }

      // Restore screen shake coordinate space
      ctx.restore();

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", handleWindowMouseMove);
      window.removeEventListener("click", handleWindowClick);
      window.removeEventListener("touchstart", handleWindowClick);
      document.body.style.cursor = "";
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        className={`fixed inset-0 w-full h-full pointer-events-none z-0 transition-[filter,transform] duration-700 ease-out will-change-[filter,transform] ${
          blurred
            ? "blur-[12px] brightness-[0.70] saturate-[0.75] scale-[1.03]"
            : "blur-0 brightness-100 scale-100"
        }`}
      />
      {lowTimeUrgent && (
        <div
          className="fixed inset-0 pointer-events-none z-30 animate-pulse"
          style={{
            boxShadow:
              "inset 48px 0 64px -24px rgba(255, 93, 143, 0.55), inset -48px 0 64px -24px rgba(255, 93, 143, 0.55)",
          }}
        />
      )}
    </>
  );
}
