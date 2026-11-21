"use client";

import { useEffect, useRef } from "react";
import { ASSETS } from "@/lib/constants";
import { playSfx } from "@/lib/sfx";
import { getDailyWeather } from "@/lib/weather";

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

export default function OceanCanvas({
  targetDepth,
  isLanding,
  lowPower,
  isTypingStage,
  lowTimeUrgent,
}: OceanCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetDepthRef = useRef(targetDepth);
  const displayDepthRef = useRef(targetDepth);
  const last100mRef = useRef(Math.floor(targetDepth / 100));
  const isTypingRef = useRef(isTypingStage);
  const isLandingRef = useRef(isLanding);
  const lowPowerRef = useRef(lowPower);

  useEffect(() => {
    targetDepthRef.current = targetDepth;
  }, [targetDepth]);

  useEffect(() => {
    isTypingRef.current = isTypingStage;
  }, [isTypingStage]);

  useEffect(() => {
    isLandingRef.current = isLanding;
  }, [isLanding]);

  useEffect(() => {
    lowPowerRef.current = lowPower;
  }, [lowPower]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const krillImg = new Image();
    krillImg.src = ASSETS.tiers.krillion;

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
    const isStorm = weather.precipitation === "storm";
    const isRain = weather.precipitation === "rain" || isStorm;
    const isSnow = weather.precipitation === "snow";

    // Pixel clouds drifting right (same direction as wave phase)
    const clouds: PixelCloud[] = [
      { x: width * 0.08, yRatio: 0.14, scale: 1.25, speed: 12, opacity: 0.92, variant: 0 },
      { x: width * 0.52, yRatio: 0.1, scale: 0.95, speed: 9, opacity: 0.88, variant: 1 },
      { x: width * 0.28, yRatio: 0.44, scale: 1.35, speed: 15, opacity: 0.72, variant: 2 },
      { x: width * 0.85, yRatio: 0.36, scale: 1.0, speed: 11, opacity: 0.82, variant: 1 },
      { x: -180, yRatio: 0.24, scale: 0.8, speed: 8, opacity: 0.65, variant: 0 },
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

    const bubbles: Bubble[] = Array.from({ length: 18 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 2 + Math.random() * 2.5,
      speed: 18 + Math.random() * 28,
    }));

    const dust: Dust[] = Array.from({ length: 65 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      size: Math.random() < 0.7 ? 2 : 3,
      alpha: 0.15 + Math.random() * 0.4,
    }));

    let activeMeteor: Meteor | null = null;
    let nextMeteorAt = performance.now() + 2500;

    let krillX = width * 0.14;
    let krillY = height * 0.72;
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

        // Aurora Borealis on clear/non-storm nights
        if (weather.aurora && !lowPowerRef.current) {
          drawPixelAurora(skyH, t);
        }

        // Twinkling stars at night
        if (weather.isNight && !isStorm) {
          for (const st of stars) {
            const tw = 0.45 + 0.55 * Math.sin(t * 1.8 + st.twinkleOffset);
            ctx.fillStyle = `rgba(232, 241, 255, ${tw * 0.8})`;
            ctx.fillRect(st.xRatio * width, st.yRatio * skyH, st.size, st.size);
          }
        }

        // Occasional pixel shooting stars (Meteor Shower)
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

        // Sun (Day/Golden Hour) or Moon (Night)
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

        // Moving pixel clouds (synced to wave direction)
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

        // Boat
        const boatX = width * 0.29;
        const boatY = isStorm ? waveYAt(boatX) + 2 : surfaceY + 2;
        const boatTilt = isStorm
          ? Math.atan2(waveYAt(boatX + 24) - waveYAt(boatX - 24), 48)
          : 0;
        drawBoat(boatX, boatY, boatTilt);

        // Sun / Moon rays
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

        // Sine-wave water surface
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

        // Bioluminescent Bloom sparkles riding the wave crests at night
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

        // Trailing fish school
        if (!lowPowerRef.current) {
          for (let i = 0; i < 9; i++) {
            const progress = ((t * 44 + i * 95) % (width + 240)) - 120;
            const fy =
              surfaceY + 135 + Math.sin(progress * 0.012 + 0.6) * 28;
            drawFish(progress, fy);
          }
        }

        // Fog layer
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

        // Rain / Snow / Storm drops
        if (!lowPowerRef.current && drops.length > 0) {
          ctx.save();
          for (const d of drops) {
            d.y += d.speed * dt;
            d.x += d.drift * dt;
            if (d.y > surfaceY + 6) {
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

      // 4. Rising bubbles
      if (!lowPowerRef.current) {
        ctx.strokeStyle = "rgba(180, 230, 255, 0.55)";
        ctx.lineWidth = 1;
        for (const b of bubbles) {
          b.y -= (b.speed + depthVelocity * 0.45) * dt;
          if (b.y < Math.max(0, surfaceY)) {
            b.y = height - 20;
            b.x = Math.random() * width;
          }
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 5. Roaming Krill buddy
      if (!isLandingRef.current && krillImg.complete) {
        const targetKrillX = isTypingRef.current
          ? width * 0.14 + Math.sin(t * 0.8) * 32
          : width * 0.22 + Math.cos(t * 0.9) * 24;
        const targetKrillY = isTypingRef.current
          ? height * 0.72 + Math.cos(t * 1.4) * 14
          : height * 0.28 + Math.sin(t * 1.3) * 12;

        krillX += (targetKrillX - krillX) * Math.min(1, dt * 2.5);
        krillY += (targetKrillY - krillY) * Math.min(1, dt * 2.5);

        ctx.save();
        ctx.shadowColor = "rgba(255, 93, 143, 0.65)";
        ctx.shadowBlur = 14;
        ctx.drawImage(krillImg, krillX - 20, krillY - 20, 40, 40);
        ctx.restore();
      }

      // 6. Right-edge Depth Ruler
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
          ctx.strokeStyle = isMajor
            ? "rgba(180, 205, 240, 0.55)"
            : "rgba(125, 147, 184, 0.28)";
          ctx.beginPath();
          ctx.moveTo(rulerX - (isMajor ? 14 : 6), y);
          ctx.lineTo(rulerX, y);
          ctx.stroke();

          if (isMajor) {
            ctx.fillStyle = "rgba(180, 205, 240, 0.65)";
            const label = m === 0 ? "0m" : `-${m.toLocaleString()}m`;
            ctx.fillText(label, rulerX - 18, y);
          }
        }

        ctx.strokeStyle = "#ff5d8f";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rulerX - 24, youY);
        ctx.lineTo(rulerX, youY);
        ctx.stroke();

        ctx.fillStyle = "#ff5d8f";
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
