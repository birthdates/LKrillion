"use client";

import { useEffect, useRef } from "react";
import { ASSETS, TIERS, TierId } from "@/lib/game/constants";
import { getDescentAudio, playSfx } from "@/lib/media/sfx";
import { getDailyWeather } from "@/lib/media/weather";

export interface DescendingAnswerVisual {
  text: string;
  tier: TierId;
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
}: OceanCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetDepthRef = useRef(targetDepth);
  const displayDepthRef = useRef(targetDepth);
  const last100mRef = useRef(Math.floor(targetDepth / 100));
  const pingFlashMapRef = useRef<Map<number, number>>(new Map());
  const isTypingRef = useRef(isTypingStage);
  const isLandingRef = useRef(isLanding);
  const lowPowerRef = useRef(lowPower);
  const lastTierRef = useRef<TierId | null>(lastTier);
  const descendingAnswerRef = useRef<DescendingAnswerVisual | null>(
    descendingAnswer
  );
  const showLandingLineRef = useRef(showLandingLine);
  const roundStartDepthRef = useRef(roundStartDepth);
  const krillMotionRef = useRef(krillMotion);
  const hasKrillionRef = useRef(Boolean(hasKrillion));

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

    const anglerImg = new Image();
    anglerImg.src = ASSETS.tiers.deepcut;

    const rareImg = new Image();
    rareImg.src = ASSETS.tiers.rare;

    const schoolerImg = new Image();
    schoolerImg.src = ASSETS.tiers.schooler;

    const planktonImg = new Image();
    planktonImg.src = ASSETS.tiers.fossil;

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
    const isRain = weather.precipitation === "rain" || isStorm;
    const isSnow = weather.precipitation === "snow";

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

    const drops: WeatherDrop[] = Array.from(
      { length: isStorm ? 140 : isRain ? 75 : isSnow ? 55 : 0 },
      () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        len: isSnow ? 3 + Math.random() * 2 : isStorm ? 18 : 13,
        speed: isSnow ? 28 + Math.random() * 25 : isStorm ? 560 : 400,
        drift: isSnow ? 18 + Math.random() * 14 : isStorm ? 85 : 35,
      })
    );

    // More bubbles (48) so deeper biomes & fast descents show dense small packs
    const bubbles: Bubble[] = Array.from({ length: 48 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: i % 3 === 0 ? 1.5 + Math.random() * 1.4 : 2.2 + Math.random() * 2.2,
      speed: 22 + Math.random() * 34,
    }));

    const dust: Dust[] = Array.from({ length: 75 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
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
    let anglerX = width * 0.24;
    let anglerY = height * 0.36;
    let lastTime = performance.now();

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
      const step = 4;

      const glow = ctx.createRadialGradient(mx, my, 18, mx, my, 130);
      glow.addColorStop(0, "rgba(210, 230, 255, 0.38)");
      glow.addColorStop(0.5, "rgba(150, 190, 240, 0.12)");
      glow.addColorStop(1, "rgba(150, 190, 240, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(mx, my, 130, 0, Math.PI * 2);
      ctx.fill();

      const angle = phase * Math.PI * 2;
      const waxing = phase <= 0.5;
      const cosPhase = Math.cos(angle);

      for (let py = -r; py <= r; py += step) {
        for (let px = -r; px <= r; px += step) {
          if (px * px + py * py > r * r) continue;
          const nx = px / Math.sqrt(Math.max(1, r * r - py * py));
          const lit = waxing ? nx >= -cosPhase : nx <= cosPhase;
          ctx.fillStyle = lit ? "#eef5ff" : "rgba(18, 32, 58, 0.72)";
          ctx.fillRect(mx + px, my + py, step, step);
        }
      }
    };

    const drawPixelAurora = (skyH: number, t: number) => {
      const colW = 8;
      for (let x = 0; x < width; x += colW) {
        const wave = Math.sin(x * 0.008 + t * 0.6) * 18;
        const h = 44 + Math.sin(x * 0.015 - t * 0.4) * 22;
        const y = skyH * 0.18 + wave;
        const ratio = (Math.sin(x * 0.01 + t * 0.3) + 1) * 0.5;
        ctx.fillStyle =
          ratio > 0.6
            ? "rgba(77, 227, 255, 0.16)"
            : ratio > 0.3
              ? "rgba(80, 227, 137, 0.16)"
              : "rgba(157, 123, 255, 0.15)";
        ctx.fillRect(x, y, colW - 2, h);
        ctx.fillRect(x, y + h, colW - 2, 10);
      }
    };

    const drawBoat = (x: number, y: number, tiltRad: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tiltRad);
      ctx.fillStyle = "#0a1322";
      ctx.fillRect(-42, -10, 84, 12);
      ctx.fillRect(-32, 2, 64, 6);
      ctx.fillRect(38, -14, 10, 6);
      ctx.fillRect(-16, -28, 30, 18);
      ctx.fillStyle = weather.isNight ? "#ffd166" : "#4de3ff";
      ctx.fillRect(-8, -22, 6, 6);
      ctx.fillRect(2, -22, 6, 6);
      ctx.fillStyle = "#0a1322";
      ctx.fillRect(2, -58, 4, 30);
      ctx.fillStyle = "#ff5d8f";
      ctx.fillRect(-18, -56, 20, 10);
      ctx.fillRect(-22, -54, 4, 6);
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
      const diff = target - prevDepth;
      if (Math.abs(diff) > 0.25) {
        displayDepthRef.current = prevDepth + diff * Math.min(1, dt * 8.5);
      } else {
        displayDepthRef.current = target;
      }

      const currDepth = displayDepthRef.current;
      const curr100 = Math.floor(currDepth / 100);
      if (curr100 > last100mRef.current) {
        for (let m = last100mRef.current + 1; m <= curr100; m++) {
          pingFlashMapRef.current.set(m * 100, now);
        }
        last100mRef.current = curr100;
        playSfx("tierline");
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
      const baseSurfaceY = isLandingRef.current
        ? height * 0.52
        : height * 0.26;
      const surfaceY = baseSurfaceY - currDepth * pxPerMeter;

      const waveAmp = isStorm ? 12 : isRain ? 6.5 : 4.5;
      const waveSpeed = isStorm ? 2.8 : 1.5;
      const waveYAt = (x: number) =>
        surfaceY +
        Math.sin(x * 0.011 - t * waveSpeed) * waveAmp +
        Math.cos(x * 0.021 - t * waveSpeed * 0.65) * (waveAmp * 0.42);

      // 2. Sky, Sun/Moon, Aurora, Meteors, Clouds, Boat, & Weather
      if (surfaceY > -40) {
        const skyH = Math.max(0, surfaceY + 14);
        const skyGrad = ctx.createLinearGradient(0, 0, 0, Math.max(10, skyH));

        if (weather.isNight) {
          skyGrad.addColorStop(0, isStorm ? "#040812" : "#071022");
          skyGrad.addColorStop(1, isStorm ? "#0c172b" : "#112545");
        } else if (weather.isGoldenHour) {
          skyGrad.addColorStop(0, "#4a4e8c");
          skyGrad.addColorStop(0.55, "#e07a6b");
          skyGrad.addColorStop(1, "#ffd18a");
        } else if (isStorm) {
          skyGrad.addColorStop(0, "#4b627a");
          skyGrad.addColorStop(1, "#7c94ab");
        } else if (isRain || weather.fog) {
          skyGrad.addColorStop(0, "#85adc4");
          skyGrad.addColorStop(1, "#bed7e6");
        } else {
          skyGrad.addColorStop(0, "#a8d8ee");
          skyGrad.addColorStop(1, "#dcf0fa");
        }

        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, width, skyH);

        if (weather.aurora && !lowPowerRef.current) {
          drawPixelAurora(skyH, t);
        }

        if (weather.isNight && !isStorm) {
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
            cl.x += cl.speed * (isStorm ? 1.8 : 1) * dt;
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

        const boatX = width * 0.29;
        const boatY = isStorm ? waveYAt(boatX) + 2 : surfaceY + 2;
        const boatTilt = isStorm
          ? Math.atan2(waveYAt(boatX + 24) - waveYAt(boatX - 24), 48)
          : 0;
        drawBoat(boatX, boatY, boatTilt);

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

        ctx.fillStyle = weather.isNight
          ? "#0d2540"
          : weather.isGoldenHour
            ? "#204266"
            : "#164268";
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width + 20; x += 14) {
          ctx.lineTo(x, waveYAt(x));
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fill();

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

        const waterWash = ctx.createLinearGradient(
          0,
          surfaceY,
          0,
          surfaceY + 460
        );
        waterWash.addColorStop(
          0,
          weather.isNight ? "rgba(10, 26, 48, 0.4)" : "rgba(18, 56, 88, 0.35)"
        );
        waterWash.addColorStop(1, "rgba(5, 10, 20, 0.94)");
        ctx.fillStyle = waterWash;
        ctx.fillRect(0, surfaceY + 8, width, height - surfaceY);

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

        if (!lowPowerRef.current && drops.length > 0) {
          ctx.save();
          for (const d of drops) {
            d.y += d.speed * dt;
            d.x += d.drift * dt;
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
              }
              d.y = -10;
              d.x = Math.random() * width;
            }
            if (d.x > width) d.x -= width;

            if (isSnow) {
              ctx.fillStyle = "rgba(240, 248, 255, 0.85)";
              ctx.fillRect(d.x, d.y, d.len, d.len);
            } else {
              ctx.strokeStyle = weather.isNight
                ? "rgba(140, 190, 235, 0.45)"
                : "rgba(195, 230, 255, 0.55)";
              ctx.lineWidth = isStorm ? 1.5 : 1;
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

      // 3. Ambient dust
      ctx.fillStyle = "#7d93b8";
      for (const d of dust) {
        d.y -= (10 + depthVelocity * 0.35) * dt;
        if (d.y < 0) {
          d.y = height;
          d.x = Math.random() * width;
        }
        ctx.globalAlpha = d.alpha;
        ctx.fillRect(d.x, d.y, d.size, d.size);
      }
      ctx.globalAlpha = 1;

      // 4. Rising bubbles (denser & smaller at deeper depths or fast descent)
      if (!lowPowerRef.current) {
        const activeCount =
          currDepth >= 500 || depthVelocity > 30 ? bubbles.length : 18;
        ctx.strokeStyle = "rgba(180, 230, 255, 0.58)";
        ctx.lineWidth = 1;
        for (let i = 0; i < activeCount; i++) {
          const b = bubbles[i];
          const boost =
            krillMotionRef.current === "ascending"
              ? -120
              : depthVelocity * 0.65;
          b.y -= (b.speed + boost) * dt;
          if (b.y < Math.max(0, surfaceY)) {
            b.y = height - 20;
            b.x = Math.random() * width;
          } else if (b.y > height) {
            b.y = Math.max(20, surfaceY + 20);
          }
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 5. Deep Abyssal Creature: Angler Fish, or Golden Krill (glows gold in the dark & replaces angler fish)
      const desc = descendingAnswerRef.current;
      const isGoldKrill =
        hasKrillionRef.current ||
        desc?.tier === "krillion" ||
        lastTierRef.current === "krillion";

      if (!isLandingRef.current) {
        if (isGoldKrill && krillGoldImg.complete) {
          // GOLDEN KRILL REPLACES ANGLER FISH & GLOWS GOLD IN THE DARK (Image: media_1795232999491_2b574d0e.jpg)
          const motion = krillMotionRef.current;
          const targetX = desc
            ? width * 0.56 + Math.sin(t * 2.2) * 16
            : isTypingRef.current
              ? width * 0.65 + Math.sin(t * 0.8) * 20
              : width * 0.70 + Math.sin(t * 0.7) * 24;
          const targetY = desc
            ? height * 0.42 + Math.cos(t * 2.8) * 10
            : motion === "ascending"
              ? Math.max(40, height * 0.15)
              : height * 0.35 + Math.cos(t * 1.1) * 14;

          anglerX += (targetX - anglerX) * Math.min(1, dt * 3.4);
          anglerY += (targetY - anglerY) * Math.min(1, dt * 3.4);

          const tilt =
            motion === "descending" || desc
              ? 0.32
              : motion === "ascending"
                ? -0.42
                : -0.06 + Math.sin(t * 2.4) * 0.05;

          ctx.save();
          // Large circular golden spotlight in the dark (Image: media_1795232999491_2b574d0e.jpg)
          const auraRadius = currDepth >= 100 ? 92 : 48;
          const pulse = 1 + Math.sin(t * 3.5) * 0.08;
          const aura = ctx.createRadialGradient(
            anglerX,
            anglerY,
            8,
            anglerX,
            anglerY,
            auraRadius * pulse
          );
          aura.addColorStop(0, "rgba(255, 225, 135, 0.58)");
          aura.addColorStop(0.35, "rgba(255, 195, 75, 0.36)");
          aura.addColorStop(0.68, "rgba(220, 155, 45, 0.14)");
          aura.addColorStop(1, "rgba(5, 10, 20, 0)");
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(anglerX, anglerY, auraRadius * pulse, 0, Math.PI * 2);
          ctx.fill();

          ctx.translate(anglerX, anglerY);
          ctx.rotate(tilt);
          ctx.shadowColor = "rgba(255, 209, 102, 0.95)";
          ctx.shadowBlur = 18;
          ctx.drawImage(krillGoldImg, -22, -22, 44, 44);
          ctx.restore();

          // Golden stardust sparkles drifting behind the Golden Krill
          if (!lowPowerRef.current && goldSparkles.length < 20 && Math.random() < 0.45) {
            goldSparkles.push({
              x: anglerX + (Math.random() - 0.5) * 26,
              y: anglerY + (Math.random() - 0.5) * 26,
              vx: (Math.random() - 0.5) * 16,
              vy: (Math.random() - 0.5) * 16 - 8,
              size: Math.random() < 0.6 ? 2 : 3,
              life: 0,
              maxLife: 0.7 + Math.random() * 0.6,
            });
          }
        } else if (!isGoldKrill && currDepth >= 100 && anglerImg.complete) {
          // NORMAL ANGLER FISH (only when player does not have Golden Krill)
          const anglerGlowColor = tierHexColor(desc?.tier ?? lastTierRef.current);
          const targetAnglerX = desc
            ? width * 0.56 + Math.sin(t * 2.2) * 18
            : width * 0.72 + Math.sin(t * 0.7) * 26;
          const targetAnglerY = desc
            ? height * 0.44 + Math.cos(t * 2.8) * 10
            : height * 0.34 + Math.cos(t * 1.1) * 14;

          anglerX += (targetAnglerX - anglerX) * Math.min(1, dt * 3.2);
          anglerY += (targetAnglerY - anglerY) * Math.min(1, dt * 3.2);

          ctx.save();
          const aura = ctx.createRadialGradient(
            anglerX,
            anglerY,
            8,
            anglerX,
            anglerY,
            72
          );
          aura.addColorStop(0, `${anglerGlowColor}55`);
          aura.addColorStop(0.5, `${anglerGlowColor}22`);
          aura.addColorStop(1, "rgba(5, 10, 20, 0)");
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(anglerX, anglerY, 72, 0, Math.PI * 2);
          ctx.fill();

          ctx.shadowColor = anglerGlowColor;
          ctx.shadowBlur = 16;
          ctx.drawImage(anglerImg, anglerX - 22, anglerY - 22, 44, 44);
          ctx.restore();
        }
      }

      // 6. Descending Answer Pill ("GREAT PYRENEES" ▼) + Krillion companion / Swarm
      if (desc && !isLandingRef.current) {
        const isKrillion = desc.tier === "krillion";
        const pillColor = tierHexColor(desc.tier);
        const pillX = width * 0.44;
        const pillY = height * 0.48 + Math.sin(t * 6) * 4;

        // Spawn bubbles from swarm as it sinks
        if (isKrillion && !lowPowerRef.current && swarmBubbles.length < 24 && Math.random() < 0.65) {
          swarmBubbles.push({
            x: pillX + (Math.random() - 0.5) * 260,
            y: pillY - 12 + (Math.random() - 0.5) * 20,
            r: 1.2 + Math.random() * 2.2,
            speed: 45 + Math.random() * 50,
            drift: (Math.random() - 0.5) * 14,
            alpha: 0.85,
            life: 0,
            maxLife: 0.9 + Math.random() * 0.8,
            isHollow: Math.random() > 0.4,
          });
        }

        ctx.save();
        ctx.translate(pillX, pillY);
        ctx.rotate(-0.06);
        ctx.font = '26px "VT323", monospace';
        const label = `"${desc.text.toUpperCase()}"  ▼`;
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

        // Render rising swarm bubbles in world coordinates (Image 2)
        if (isKrillion && !lowPowerRef.current && swarmBubbles.length > 0) {
          ctx.save();
          for (let i = swarmBubbles.length - 1; i >= 0; i--) {
            const b = swarmBubbles[i];
            b.life += dt;
            if (b.life >= b.maxLife) {
              swarmBubbles.splice(i, 1);
              continue;
            }
            b.y -= b.speed * dt;
            b.x += b.drift * dt + Math.sin(t * 6 + b.r) * 0.4;
            const a = Math.max(0, 1 - b.life / b.maxLife);

            if (b.isHollow) {
              ctx.strokeStyle = `rgba(180, 235, 255, ${a * 0.75})`;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
              ctx.stroke();
            } else {
              ctx.fillStyle = `rgba(220, 245, 255, ${a * 0.85})`;
              ctx.fillRect(b.x - b.r / 2, b.y - b.r / 2, b.r, b.r);
            }
          }
          ctx.restore();
        }
      }

      // 7. Roaming / Descending / Ascending Krill buddy (only drawn when not replaced by Golden Krill)
      if (!isLandingRef.current && !isGoldKrill && krillImg.complete) {
        const motion = krillMotionRef.current;
        const targetKrillX = desc
          ? width * 0.56
          : isTypingRef.current
            ? width * 0.14 + Math.sin(t * 0.8) * 32
            : width * 0.22 + Math.cos(t * 0.9) * 24;
        const targetKrillY = desc
          ? height * 0.36 + Math.sin(t * 4) * 6
          : motion === "ascending"
            ? Math.max(40, height * 0.15)
            : isTypingRef.current
              ? height * 0.72 + Math.cos(t * 1.4) * 14
              : height * 0.28 + Math.sin(t * 1.3) * 12;

        krillX += (targetKrillX - krillX) * Math.min(1, dt * 3.5);
        krillY += (targetKrillY - krillY) * Math.min(1, dt * 3.5);

        const tilt =
          motion === "descending" || desc
            ? 0.35
            : motion === "ascending"
              ? -0.45
              : 0;

        ctx.save();
        ctx.translate(krillX, krillY);
        ctx.rotate(tilt);
        ctx.shadowColor = "rgba(255, 93, 143, 0.65)";
        ctx.shadowBlur = 14;
        ctx.drawImage(krillImg, -20, -20, 40, 40);
        ctx.restore();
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

        ctx.strokeStyle = "rgba(125, 147, 184, 0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(rulerX, 0);
        ctx.lineTo(rulerX, height);
        ctx.stroke();

        const minMeter = Math.max(
          0,
          Math.floor((currDepth - youY / pxPerMeter) / 20) * 20
        );
        const maxMeter =
          Math.ceil((currDepth + (height - youY) / pxPerMeter) / 20) * 20;

        ctx.font = '13px "VT323", monospace';
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";

        for (let m = minMeter; m <= maxMeter; m += 20) {
          const y = youY + (m - currDepth) * pxPerMeter;
          if (y < 12 || y > height - 12) continue;

          const isMajor = m % 100 === 0;
          const pingAt = isMajor ? pingFlashMapRef.current.get(m) : undefined;
          const pingAge = pingAt ? (now - pingAt) / 480 : 1;
          const isPinging = isMajor && pingAt !== undefined && pingAge < 1;

          if (isPinging) {
            const alpha = 1 - pingAge;
            ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.85})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(width * 0.12, y);
            ctx.lineTo(rulerX, y);
            ctx.stroke();
          }

          ctx.strokeStyle = isPinging
            ? "#ffffff"
            : isMajor
              ? "rgba(180, 205, 240, 0.55)"
              : "rgba(125, 147, 184, 0.28)";
          ctx.lineWidth = isPinging ? 2 : 1;
          ctx.beginPath();
          ctx.moveTo(rulerX - (isMajor ? 14 : 6), y);
          ctx.lineTo(rulerX, y);
          ctx.stroke();

          if (isMajor) {
            ctx.fillStyle = isPinging ? "#ffffff" : "rgba(180, 205, 240, 0.65)";
            const label = m === 0 ? "0m" : `-${m.toLocaleString()}m`;
            ctx.fillText(label, rulerX - 18, y);
          }
        }

        // Tier milestone dashed lines (Plankton, Too Clever, Schooler, Rare, Deep Cut, Krillion)
        if (descendingAnswerRef.current || showLandingLineRef.current) {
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
            { id: "tooclever", label: "TOO CLEVER", img: planktonImg, color: TIERS.tooclever.color, offsetM: 150 },
            { id: "schooler", label: "SCHOOLER", img: schoolerImg, color: TIERS.schooler.color, offsetM: 300 },
            { id: "rare", label: "RARE", img: rareImg, color: TIERS.rare.color, offsetM: 600 },
            { id: "deepcut", label: "DEEP CUT", img: anglerImg, color: TIERS.deepcut.color, offsetM: 850 },
            { id: "krillion", label: "LKRILLION", img: krillGoldImg.complete ? krillGoldImg : krillImg, color: TIERS.krillion.color, offsetM: 1000 },
          ];

          for (const tm of tierMarkers) {
            const markerDepth = baseD + tm.offsetM;
            const ty = youY + (markerDepth - currDepth) * pxPerMeter;
            if (ty < 20 || ty > height - 20) continue;

            const isTargetLanded = showLandingLineRef.current && activeTier === tm.id;
            const isPassed = currDepth >= markerDepth;

            ctx.save();
            ctx.strokeStyle = isTargetLanded
              ? tm.color
              : isPassed
                ? `${tm.color}66`
                : "rgba(125, 147, 184, 0.36)";
            ctx.lineWidth = isTargetLanded ? 1.8 : 1;
            ctx.setLineDash([4, 5]);
            ctx.beginPath();
            ctx.moveTo(0, ty);
            ctx.lineTo(rulerX - 30, ty);
            ctx.stroke();
            ctx.restore();

            // Tier creature sprite + label on the right of the line (Image 2)
            ctx.save();
            ctx.globalAlpha = isTargetLanded ? 1 : isPassed ? 0.78 : 0.65;
            if (tm.img.complete) {
              ctx.drawImage(tm.img, rulerX - 134, ty - 14, 18, 18);
            }
            ctx.font = '14px "VT323", monospace';
            ctx.textAlign = "left";
            ctx.textBaseline = "bottom";
            ctx.fillStyle = isTargetLanded || isPassed ? tm.color : "rgba(180, 205, 240, 0.7)";
            ctx.fillText(tm.label, rulerX - 110, ty - 2);
            ctx.restore();
          }
        }

        // Dotted line from landed answer out to the YOU depth meter (Image 5)
        const lineColor = tierHexColor(lastTierRef.current);
        if (showLandingLineRef.current) {
          ctx.save();
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([4, 5]);
          ctx.beginPath();
          ctx.moveTo(width * 0.25, youY);
          ctx.lineTo(rulerX - 30, youY);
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

        ctx.fillText("YOU", rulerX - 28, youY);
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="fixed inset-0 w-full h-full pointer-events-none z-0"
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
