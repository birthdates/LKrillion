export type PrecipitationType = "none" | "rain" | "snow" | "storm" | "blizzard";
export type TimeOfDay = "day" | "golden" | "night";

export interface DailyWeather {
  dateKey: string;
  precipitation: PrecipitationType;
  fog: boolean;
  timeOfDay: TimeOfDay;
  isNight: boolean;
  isGoldenHour: boolean;
  bioluminescence: boolean;
  aurora: boolean;
  meteors: boolean;
  /** 0 = new moon, 0.25 = first quarter, 0.5 = full moon, 0.75 = last quarter */
  moonPhase: number;
  moonName: string;
}

function hashDateString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes current astronomical moon phase [0..1) using synodic month
 * from reference New Moon (2000-01-06T18:14:00Z).
 */
export function getMoonPhase(now = new Date()): {
  phase: number;
  name: string;
} {
  const SYNODIC_MONTH_MS = 29.53058867 * 24 * 60 * 60 * 1000;
  const REF_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14, 0);
  const diff = now.getTime() - REF_NEW_MOON_MS;
  const phase =
    (((diff % SYNODIC_MONTH_MS) + SYNODIC_MONTH_MS) % SYNODIC_MONTH_MS) /
    SYNODIC_MONTH_MS;

  let name = "New Moon";
  if (phase < 0.0625 || phase >= 0.9375) name = "New Moon";
  else if (phase < 0.1875) name = "Waxing Crescent";
  else if (phase < 0.3125) name = "First Quarter";
  else if (phase < 0.4375) name = "Waxing Gibbous";
  else if (phase < 0.5625) name = "Full Moon";
  else if (phase < 0.6875) name = "Waning Gibbous";
  else if (phase < 0.8125) name = "Last Quarter";
  else name = "Waning Crescent";

  return { phase, name };
}

/**
 * Deterministic daily weather seeded strictly by local calendar date (YYYY-MM-DD):
 * - 22% rain, 13% gentle snow, 10% thunderstorm, 8% blizzard / snow storm (47% clear)
 * - 12% fog (combinable with any precipitation & time of day)
 * - Nighttime: 7 PM - 6 AM | Golden Hour: 6-7 AM & 5-7 PM
 * - Night rare events:
 *     - Aurora Borealis: 38% on snowy nights (arctic northern lights), 20% in blizzard, 15% on clear nights
 *     - Bioluminescence: 14% at night in non-freezing seas
 *     - Meteors: 16% on clear or gentle snowy nights
 * - Supports dev/testing query overrides: ?weather=snow | blizzard | storm | rain | none, ?aurora=1, ?time=night | golden | day
 */
export function getDailyWeather(now = new Date()): DailyWeather {
  let overridePrecip: PrecipitationType | null = null;
  let overrideAurora: boolean | null = null;
  let overrideTimeOfDay: TimeOfDay | null = null;

  if (typeof window !== "undefined") {
    try {
      const params = new URLSearchParams(window.location.search);
      const w = params.get("weather");
      if (
        w === "snow" ||
        w === "blizzard" ||
        w === "storm" ||
        w === "rain" ||
        w === "none"
      ) {
        overridePrecip = w;
      }
      if (params.get("aurora") === "1" || params.get("aurora") === "true") {
        overrideAurora = true;
      }
      const tod = params.get("time");
      if (tod === "night" || tod === "day" || tod === "golden") {
        overrideTimeOfDay = tod;
      }
    } catch {
      // ignore
    }
  }

  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const dateKey = `${y}-${m}-${d}`;

  const rng = mulberry32(hashDateString(`lkrillion-weather:${dateKey}`));
  const precipRoll = rng();
  const fogRoll = rng();
  const bioRoll = rng();
  const auroraRoll = rng();
  const meteorRoll = rng();

  let precipitation: PrecipitationType = "none";
  if (precipRoll < 0.22) precipitation = "rain";
  else if (precipRoll < 0.35) precipitation = "snow";
  else if (precipRoll < 0.45) precipitation = "storm";
  else if (precipRoll < 0.53) precipitation = "blizzard";

  if (overridePrecip) precipitation = overridePrecip;

  const fog = fogRoll < 0.12;
  const hour = now.getHours();
  const isNight = overrideTimeOfDay
    ? overrideTimeOfDay === "night"
    : hour >= 19 || hour < 6;
  const isGoldenHour = overrideTimeOfDay
    ? overrideTimeOfDay === "golden"
    : !isNight && (hour === 6 || hour >= 17);
  const timeOfDay: TimeOfDay =
    overrideTimeOfDay || (isNight ? "night" : isGoldenHour ? "golden" : "day");

  const { phase, name } = getMoonPhase(now);

  const hasAurora =
    overrideAurora !== null
      ? overrideAurora
      : isNight &&
        (precipitation === "snow"
          ? auroraRoll < 0.38
          : precipitation === "blizzard"
            ? auroraRoll < 0.20
            : precipitation !== "storm" && auroraRoll < 0.15);

  return {
    dateKey,
    precipitation,
    fog,
    timeOfDay,
    isNight,
    isGoldenHour,
    bioluminescence: isNight && precipitation !== "blizzard" && bioRoll < 0.14,
    aurora: hasAurora,
    meteors:
      isNight &&
      precipitation !== "storm" &&
      precipitation !== "blizzard" &&
      meteorRoll < 0.16,
    moonPhase: phase,
    moonName: name,
  };
}
