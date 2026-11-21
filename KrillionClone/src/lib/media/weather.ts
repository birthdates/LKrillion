export type PrecipitationType = "none" | "rain" | "snow" | "storm";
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
 * - 30% rain, 10% snow, 10% rain storm (50% clear)
 * - 10% fog (combinable with any precipitation & time of day)
 * - Nighttime: 7 PM - 6 AM | Golden Hour: 6-7 AM & 5-7 PM
 * - Night rare events: Bioluminescence (12%), Aurora (12%), Meteors (15%)
 */
export function getDailyWeather(now = new Date()): DailyWeather {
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
  if (precipRoll < 0.3) precipitation = "rain";
  else if (precipRoll < 0.4) precipitation = "snow";
  else if (precipRoll < 0.5) precipitation = "storm";

  const fog = fogRoll < 0.1;
  const hour = now.getHours();
  const isNight = hour >= 19 || hour < 6;
  const isGoldenHour = !isNight && (hour === 6 || hour >= 17);
  const timeOfDay: TimeOfDay = isNight
    ? "night"
    : isGoldenHour
      ? "golden"
      : "day";

  const { phase, name } = getMoonPhase(now);

  return {
    dateKey,
    precipitation,
    fog,
    timeOfDay,
    isNight,
    isGoldenHour,
    bioluminescence: isNight && bioRoll < 0.12,
    aurora: isNight && precipitation !== "storm" && auroraRoll < 0.12,
    meteors: isNight && precipitation !== "storm" && meteorRoll < 0.15,
    moonPhase: phase,
    moonName: name,
  };
}
