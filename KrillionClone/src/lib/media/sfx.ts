import { AUDIO_CONFIG, TierId } from "@/lib/game/constants";
import type { DailyWeather } from "./weather";

export type SfxEvent =
  | "submit"
  | "submit_soft"
  | "correction"
  | "reject"
  | "tierline"
  | "sink"
  | "land_small"
  | "land_big"
  | "land_plankton"
  | "land_tooclever"
  | "land_schooler"
  | "land_rare"
  | "land_deepcut"
  | "land_krillion"
  | "spare"
  | "category"
  | "krillion"
  | "miss"
  | "tick"
  | "surface"
  | "ascend"
  | "game_end"
  | "blub"
  | "descend"
  | "begin"
  | "thunder"
  | "fast_burst"
  | "air_break_splash"
  | "countdown_ping"
  | "urgent_tick"
  | "bounty_complete"
  | "tierline_plankton"
  | "tierline_schooler"
  | "tierline_rare"
  | "tierline_deepcut"
  | "tierline_krillion"
  | "water_plunge_splash"
  | "hull_creak"
  | "ghost_sonar_ping"
  | "duel_victory"
  | "duel_defeat"
  | "duel_tie"
  | "bell_ding"
  | "keystroke";

interface ToneOptions {
  type?: OscillatorType;
  f0: number;
  f1?: number;
  dur?: number;
  a?: number;
  peak?: number;
  lp?: number;
  delay?: number;
}

interface NoiseOptions {
  dur?: number;
  lp?: number;
  hp?: number;
  peak?: number;
  a?: number;
  delay?: number;
  sweepTo?: number;
}

interface ArpOptions {
  type?: OscillatorType;
  step?: number;
  dur?: number;
  peak?: number;
  lp?: number;
}

class DescentAudio {
  private ac: AudioContext | null = null;
  private sfxGain: GainNode | null = null;

  // Surface weather ambience
  private weatherGain: GainNode | null = null;
  private weatherSource: AudioBufferSourceNode | null = null;
  private activeWeatherKey: string | null = null;
  private pendingWeather: DailyWeather | null = null;

  // Underwater ambience
  private underwaterGain: GainNode | null = null;
  private underwaterFilter: BiquadFilterNode | null = null;
  private underwaterSource: AudioBufferSourceNode | null = null;
  private underwaterDetailTimer: ReturnType<typeof setInterval> | null = null;
  private currentDepth = 0;
  private isUnderwater = false;

  private gestureBound = false;
  private muted = false;
  private volume = 1;
  private lastNonZeroVolume = 1;
  private volumeListeners = new Set<(volume: number) => void>();
  private weatherSoundsEnabled = true;
  private ambientSoundsEnabled = true;
  private keyboardSoundsEnabled = false;
  private isStartingAmbience = false;
  private noiseBuffer3: AudioBuffer | null = null;
  private noiseBuffer4: AudioBuffer | null = null;

  private notifyVolumeChange() {
    const effective = this.getVolume();
    for (const listener of this.volumeListeners) {
      listener(effective);
    }
  }

  subscribeVolume(listener: (volume: number) => void): () => void {
    this.volumeListeners.add(listener);
    return () => {
      this.volumeListeners.delete(listener);
    };
  }

  setVolume(nextVolume: number) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(nextVolume) ? nextVolume : 1));
    this.volume = clamped;
    this.muted = clamped === 0;
    if (clamped > 0) {
      this.lastNonZeroVolume = clamped;
    }
    if (this.sfxGain) {
      this.sfxGain.gain.value = this.muted ? 0 : AUDIO_CONFIG.MASTER_GAIN * this.volume;
    }
    this.syncAmbienceGains();
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("krillion-volume", String(Math.round(clamped * 100)));
        localStorage.setItem("krillion-muted", this.muted ? "1" : "0");
      } catch {}
    }
    this.notifyVolumeChange();
  }

  getVolume(): number {
    return this.muted ? 0 : this.volume;
  }

  toggleMute(): number {
    if (this.muted || this.volume === 0) {
      this.setVolume(this.lastNonZeroVolume > 0 ? this.lastNonZeroVolume : 0.7);
    } else {
      this.setVolume(0);
    }
    return this.getVolume();
  }

  loadSavedVolume(): number {
    if (typeof window === "undefined") return this.getVolume();
    try {
      const savedVol = localStorage.getItem("krillion-volume");
      if (savedVol !== null) {
        const parsed = parseInt(savedVol, 10);
        if (Number.isFinite(parsed)) {
          const normalized = Math.max(0, Math.min(100, parsed)) / 100;
          this.setVolume(normalized);
          return this.getVolume();
        }
      }
      const savedMute =
        localStorage.getItem("lkrillion-muted") === "1" ||
        localStorage.getItem("krillion-muted") === "1";
      this.setVolume(savedMute ? 0 : 1);
    } catch {}
    return this.getVolume();
  }

  setMuted(muted: boolean) {
    if (muted) {
      this.setVolume(0);
    } else {
      this.setVolume(this.lastNonZeroVolume > 0 ? this.lastNonZeroVolume : 1);
    }
  }

  isMuted(): boolean {
    return this.muted || this.volume === 0;
  }

  setWeatherSoundsEnabled(enabled: boolean) {
    this.weatherSoundsEnabled = enabled;
    this.syncAmbienceGains();
  }

  isWeatherSoundsEnabled(): boolean {
    return this.weatherSoundsEnabled;
  }

  setAmbientSoundsEnabled(enabled: boolean) {
    this.ambientSoundsEnabled = enabled;
    this.syncAmbienceGains();
  }

  isAmbientSoundsEnabled(): boolean {
    return this.ambientSoundsEnabled;
  }

  setKeyboardSoundsEnabled(enabled: boolean) {
    this.keyboardSoundsEnabled = enabled;
  }

  isKeyboardSoundsEnabled(): boolean {
    return this.keyboardSoundsEnabled;
  }

  private bindUnlockGesture() {
    if (this.gestureBound || typeof window === "undefined") return;
    this.gestureBound = true;
    const onGesture = async () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
      const ok = await this.unlock();
      if (ok && this.pendingWeather && !this.weatherSource) {
        await this.startWeatherAmbience(this.pendingWeather);
      }
    };
    window.addEventListener("pointerdown", onGesture, { passive: true, once: true });
    window.addEventListener("keydown", onGesture, { passive: true, once: true });
  }

  async unlock(): Promise<boolean> {
    if (typeof window === "undefined") return false;
    this.bindUnlockGesture();
    if (!this.ac) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return false;
      try {
        this.ac = new Ctx();
        this.sfxGain = this.ac.createGain();
        this.sfxGain.gain.value =
          this.muted || this.volume === 0
            ? 0
            : AUDIO_CONFIG.MASTER_GAIN * this.volume;
        this.sfxGain.connect(this.ac.destination);

        this.weatherGain = this.ac.createGain();
        this.weatherGain.gain.value = 0;
        this.weatherGain.connect(this.ac.destination);

        this.underwaterGain = this.ac.createGain();
        this.underwaterGain.gain.value = 0;
        this.underwaterGain.connect(this.ac.destination);
      } catch {
        this.ac = null;
        this.sfxGain = null;
        this.weatherGain = null;
        this.underwaterGain = null;
        return false;
      }
    }
    if (this.ac.state === "suspended") {
      try {
        await this.ac.resume();
      } catch {
        return false;
      }
    }
    return this.ac.state === "running";
  }

  private createPinkNoiseBuffer(seconds = 3): AudioBuffer | null {
    if (!this.ac) return null;
    if (seconds === 3 && this.noiseBuffer3) return this.noiseBuffer3;
    if (seconds === 4 && this.noiseBuffer4) return this.noiseBuffer4;
    const len = Math.floor(this.ac.sampleRate * seconds);
    const buffer = this.ac.createBuffer(1, len, this.ac.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.35;
    }
    if (seconds === 3) this.noiseBuffer3 = buffer;
    if (seconds === 4) this.noiseBuffer4 = buffer;
    return buffer;
  }

  private syncAmbienceGains() {
    if (!this.ac) return;
    const now = this.ac.currentTime;
    const weatherBase = this.pendingWeather
      ? this.pendingWeather.precipitation === "storm"
        ? 0.13
        : this.pendingWeather.precipitation === "blizzard"
          ? 0.12
          : this.pendingWeather.precipitation === "rain"
            ? 0.085
            : this.pendingWeather.precipitation === "snow"
              ? 0.04
              : 0.045
      : 0;

    if (this.weatherGain) {
      const targetW =
        this.muted || this.volume === 0 || !this.weatherSoundsEnabled || this.isUnderwater
          ? 0
          : weatherBase * this.volume;
      this.weatherGain.gain.setTargetAtTime(targetW, now, 0.35);
    }

    if (this.underwaterGain && this.underwaterFilter) {
      const targetU =
        this.muted || this.volume === 0 || !this.ambientSoundsEnabled || !this.isUnderwater
          ? 0
          : 0.12 * this.volume;
      this.underwaterGain.gain.setTargetAtTime(targetU, now, 0.35);
      // Deeper water -> darker, lower-frequency hydrophone rumble
      const cutoff = Math.max(120, 360 - this.currentDepth * 0.08);
      this.underwaterFilter.frequency.setTargetAtTime(cutoff, now, 0.4);
    }
  }

  updateUnderwaterDepth(depthMeters: number, isUnderwater: boolean) {
    this.currentDepth = Math.max(0, depthMeters);
    this.isUnderwater = isUnderwater;
    this.syncAmbienceGains();
  }

  async startWeatherAmbience(weather: DailyWeather) {
    this.pendingWeather = weather;
    const key = `${weather.precipitation}-${weather.isNight ? "n" : "d"}-${weather.fog ? "f" : "c"}`;
    if (this.isStartingAmbience || (this.activeWeatherKey === key && this.weatherSource)) return;
    this.isStartingAmbience = true;

    try {
      this.bindUnlockGesture();
      const ok = await this.unlock();
      if (!ok || !this.ac || !this.weatherGain || !this.underwaterGain) return;

      this.stopWeatherAmbience();
      this.activeWeatherKey = key;

      const isStorm = weather.precipitation === "storm";
      const isBlizzard = weather.precipitation === "blizzard";
      const isRain = weather.precipitation === "rain" || isStorm;
      const isSnow = weather.precipitation === "snow";

      // 1. Surface Weather Loop (rain / storm / blizzard / snow wind / night ocean hush)
      const weatherBuf = this.createPinkNoiseBuffer(3);
      if (weatherBuf) {
        const src = this.ac.createBufferSource();
        src.buffer = weatherBuf;
        src.loop = true;

        const filter = this.ac.createBiquadFilter();
        if (isBlizzard) {
          filter.type = "bandpass";
          filter.frequency.value = 650;
          filter.Q.value = 3.2; // howling arctic gale resonance
        } else if (isStorm) {
          filter.type = "lowpass";
          filter.frequency.value = 1150;
        } else if (isRain) {
          filter.type = "bandpass";
          filter.frequency.value = 1350;
          filter.Q.value = 0.7;
        } else if (isSnow) {
          filter.type = "highpass";
          filter.frequency.value = 1800;
        } else {
          filter.type = "lowpass";
          filter.frequency.value = 340;
        }

        src.connect(filter);
        filter.connect(this.weatherGain);
        src.start();
        this.weatherSource = src;
      }

      // 2. Underwater Hydrophone Ambience + Occasional Bubbles / Deep Whale-Sonar Sweeps
      const uwBuf = this.createPinkNoiseBuffer(4);
      if (uwBuf) {
        const uwSrc = this.ac.createBufferSource();
        uwSrc.buffer = uwBuf;
        uwSrc.loop = true;

        const uwFilter = this.ac.createBiquadFilter();
        uwFilter.type = "lowpass";
        uwFilter.frequency.value = 320;
        uwFilter.Q.value = 1.2;

        uwSrc.connect(uwFilter);
        uwFilter.connect(this.underwaterGain);
        uwSrc.start();

        this.underwaterSource = uwSrc;
        this.underwaterFilter = uwFilter;
      }

      if (this.underwaterDetailTimer) {
        clearInterval(this.underwaterDetailTimer);
      }
      this.underwaterDetailTimer = setInterval(() => {
        if (this.muted || !this.isUnderwater) return;
        if (this.currentDepth < 500) {
          if (Math.random() < 0.45) {
            const pitch = 0.75 + Math.random() * 0.5;
            this.tone({
              f0: 210 * pitch,
              f1: 520 * pitch,
              dur: 0.11,
              peak: 0.045,
              lp: 1400,
            });
          }
        } else {
          const roll = Math.random();
          if (roll < 0.28) {
            this.tone({
              type: "sine",
              f0: 540,
              dur: 0.45,
              a: 0.03,
              peak: 0.035,
              lp: 900,
            });
          } else if (roll < 0.52) {
            this.tone({
              type: "sine",
              f0: 145,
              f1: 92,
              dur: 1.3,
              a: 0.18,
              peak: 0.045,
              lp: 450,
            });
          }
        }
      }, 4500);

      this.syncAmbienceGains();
    } finally {
      this.isStartingAmbience = false;
    }
  }

  stopWeatherAmbience() {
    this.activeWeatherKey = null;
    if (this.weatherSource) {
      try {
        this.weatherSource.stop();
        this.weatherSource.disconnect();
      } catch {
        // ignore
      }
      this.weatherSource = null;
    }
    if (this.underwaterSource) {
      try {
        this.underwaterSource.stop();
        this.underwaterSource.disconnect();
      } catch {
        // ignore
      }
      this.underwaterSource = null;
    }
    if (this.underwaterDetailTimer) {
      clearInterval(this.underwaterDetailTimer);
      this.underwaterDetailTimer = null;
    }
    this.underwaterFilter = null;
  }

  private env(
    gainNode: GainNode,
    startTime: number,
    attack: number,
    peak: number,
    dur: number
  ) {
    gainNode.gain.setValueAtTime(0, startTime);
    gainNode.gain.linearRampToValueAtTime(peak, startTime + attack);
    gainNode.gain.exponentialRampToValueAtTime(
      AUDIO_CONFIG.ENVELOPE_FLOOR,
      startTime + attack + dur
    );
  }

  private tone(opts: ToneOptions) {
    if (!this.ac || !this.sfxGain) return;
    const {
      type = "sine",
      f0,
      f1,
      dur = 0.2,
      a = AUDIO_CONFIG.DEFAULT_ATTACK_S,
      peak = 0.3,
      lp,
      delay = 0,
    } = opts;

    const t0 = this.ac.currentTime + delay;
    const osc = this.ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t0);
    if (f1 !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t0 + dur);
    }

    const gain = this.ac.createGain();
    this.env(gain, t0, a, peak, dur);

    let lastNode: AudioNode = osc;
    if (lp) {
      const filter = this.ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = lp;
      osc.connect(filter);
      lastNode = filter;
    }

    lastNode.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + a + 0.05);
  }

  private noise(opts: NoiseOptions) {
    if (!this.ac || !this.sfxGain) return;
    const {
      dur = 0.3,
      lp = 1200,
      hp,
      peak = 0.25,
      a = 0.003,
      delay = 0,
      sweepTo,
    } = opts;

    const t0 = this.ac.currentTime + delay;
    const sampleCount = Math.ceil(this.ac.sampleRate * (dur + 0.1));
    const buffer = this.ac.createBuffer(1, sampleCount, this.ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = 2 * Math.random() - 1;
    }

    const src = this.ac.createBufferSource();
    src.buffer = buffer;

    const lpFilter = this.ac.createBiquadFilter();
    lpFilter.type = "lowpass";
    lpFilter.frequency.setValueAtTime(lp, t0);
    if (sweepTo) {
      lpFilter.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
    }

    src.connect(lpFilter);
    let lastNode: AudioNode = lpFilter;

    if (hp) {
      const hpFilter = this.ac.createBiquadFilter();
      hpFilter.type = "highpass";
      hpFilter.frequency.value = hp;
      lpFilter.connect(hpFilter);
      lastNode = hpFilter;
    }

    const gain = this.ac.createGain();
    this.env(gain, t0, a, peak, dur);
    lastNode.connect(gain);
    gain.connect(this.sfxGain);

    src.start(t0);
    src.stop(t0 + dur + 0.1);
  }

  private arp(freqs: number[], opts: ArpOptions = {}) {
    const {
      type = "triangle",
      step = 0.12,
      dur = 0.5,
      peak = 0.16,
      lp,
    } = opts;
    freqs.forEach((f0, idx) => {
      this.tone({ type, f0, dur, peak, lp, delay: idx * step });
    });
  }

  async play(event: SfxEvent) {
    if (this.muted) return;
    const ok = await this.unlock();
    if (!ok) return;
    this.emit(event);
  }

  private emit(event: SfxEvent) {
    switch (event) {
      case "submit":
      case "submit_soft":
        this.tone({
          f0: 1150,
          dur: 0.16,
          a: 0.003,
          peak: event === "submit_soft" ? 0.04 : 0.16,
        });
        break;
      case "correction":
        this.arp([659.25, 880], {
          type: "sine",
          step: 0.075,
          dur: 0.18,
          peak: 0.14,
          lp: 2600,
        });
        break;
      case "reject":
        this.noise({ dur: 0.22, lp: 420, peak: 0.2 });
        this.tone({ f0: 150, f1: 62, dur: 0.36, peak: 0.22, lp: 700 });
        break;
      case "tierline":
        this.tone({
          type: "triangle",
          f0: 780,
          f1: 1560,
          dur: 0.07,
          peak: 0.13,
          lp: 2500,
        });
        break;
      case "tierline_plankton":
        this.tone({ type: "sine", f0: 261.63, dur: 0.08, peak: 0.12, lp: 2200 });
        break;
      case "tierline_schooler":
        this.tone({ type: "triangle", f0: 329.63, dur: 0.09, peak: 0.14, lp: 2600 });
        break;
      case "tierline_rare":
        this.tone({ type: "triangle", f0: 392.0, dur: 0.1, peak: 0.16, lp: 3000 });
        break;
      case "tierline_deepcut":
        this.tone({ type: "sine", f0: 493.88, dur: 0.12, peak: 0.18, lp: 3400 });
        break;
      case "tierline_krillion":
        this.arp([523.25, 659.25, 783.99, 1046.5], {
          type: "triangle",
          step: 0.05,
          dur: 0.25,
          peak: 0.2,
          lp: 4500,
        });
        break;
      case "sink":
        this.tone({ f0: 1150, dur: 0.7, a: 0.01, peak: 0.1 });
        this.noise({ dur: 1.3, lp: 1400, sweepTo: 180, peak: 0.16 });
        this.tone({ f0: 300, f1: 60, dur: 1.3, peak: 0.1 });
        break;
      case "land_plankton":
      case "land_small":
        this.tone({ f0: 190, f1: 310, dur: 0.14, peak: 0.2, lp: 900 });
        this.noise({ dur: 0.1, lp: 550, peak: 0.09, delay: 0.03 });
        break;
      case "land_tooclever":
        this.tone({ type: "triangle", f0: 440, f1: 290, dur: 0.22, peak: 0.18 });
        this.tone({ type: "triangle", f0: 360, f1: 220, dur: 0.24, peak: 0.14, delay: 0.1 });
        break;
      case "land_schooler":
        this.arp([392, 523.25], {
          type: "triangle",
          step: 0.08,
          dur: 0.28,
          peak: 0.16,
          lp: 2200,
        });
        this.noise({ dur: 0.18, lp: 750, peak: 0.1 });
        break;
      case "land_rare":
      case "land_big":
        this.tone({ f0: 95, f1: 52, dur: 0.52, peak: 0.34 });
        this.noise({ dur: 0.55, lp: 950, sweepTo: 220, peak: 0.16, delay: 0.02 });
        this.arp([440, 554.37, 659.25], {
          type: "triangle",
          step: 0.07,
          dur: 0.36,
          peak: 0.12,
        });
        break;
      case "land_deepcut":
        this.tone({ f0: 70, f1: 38, dur: 0.8, peak: 0.4 });
        this.noise({ dur: 0.85, lp: 850, sweepTo: 160, peak: 0.18, delay: 0.02 });
        this.arp([311.13, 466.16, 622.25], {
          type: "sine",
          step: 0.1,
          dur: 0.55,
          peak: 0.14,
          lp: 2400,
        });
        break;
      case "land_krillion":
      case "krillion":
        this.tone({ f0: 60, f1: 36, dur: 1.2, peak: 0.36 });
        this.arp([784, 988, 1175, 1568], {
          step: 0.12,
          dur: 0.72,
          peak: 0.17,
          lp: 3200,
        });
        this.noise({ dur: 1.4, lp: 2600, hp: 1200, peak: 0.06, delay: 0.25 });
        break;
      case "spare":
        this.arp([523.25, 783.99], { type: "sine", step: 0.09, dur: 0.22, peak: 0.1 });
        break;
      case "bounty_complete":
        this.arp([659.25, 880, 1174.66, 1760], {
          type: "triangle",
          step: 0.07,
          dur: 0.35,
          peak: 0.18,
          lp: 3600,
        });
        break;
      case "category":
        this.noise({ dur: 0.35, lp: 900, sweepTo: 4200, hp: 400, peak: 0.07 });
        this.tone({
          type: "triangle",
          f0: 988,
          dur: 0.32,
          a: 0.004,
          peak: 0.13,
          lp: 4000,
          delay: 0.12,
        });
        this.tone({
          type: "triangle",
          f0: 1319,
          dur: 0.55,
          a: 0.004,
          peak: 0.13,
          lp: 4000,
          delay: 0.24,
        });
        break;
      case "miss":
        this.tone({ f0: 220, f1: 52, dur: 0.7, peak: 0.24 });
        this.noise({ dur: 0.5, lp: 400, peak: 0.14, delay: 0.05 });
        break;
      case "tick":
        this.tone({ f0: 880, dur: 0.07, peak: 0.16 });
        this.tone({ f0: 880, dur: 0.05, peak: 0.06, delay: 0.12 });
        break;
      case "urgent_tick":
        // Tense double-heartbeat when clock is under 5 seconds
        this.tone({ f0: 120, f1: 55, dur: 0.09, peak: 0.22, lp: 300 });
        this.tone({ f0: 100, f1: 48, dur: 0.08, peak: 0.16, lp: 250, delay: 0.12 });
        break;
      case "countdown_ping":
        // Sonar ping during 3-2-1 descent countdown
        this.tone({ type: "sine", f0: 1046.5, dur: 0.12, peak: 0.14, a: 0.003, lp: 3200 });
        this.tone({ type: "sine", f0: 2093, dur: 0.08, peak: 0.06, delay: 0.02 });
        break;
      case "fast_burst":
        // Punchy 65Hz transient bass kick + resonant high-pass sparkle burst (00:42 parity)
        this.tone({ f0: 160, f1: 42, dur: 0.35, peak: 0.38, lp: 400 });
        this.noise({ dur: 0.45, lp: 4200, hp: 1200, sweepTo: 600, peak: 0.22, a: 0.002 });
        this.arp([880, 1318.5, 1760], {
          type: "sine",
          step: 0.04,
          dur: 0.24,
          peak: 0.16,
          lp: 4800,
        });
        break;
      case "air_break_splash":
        // Powerful ocean surge & wave splash breaking the water surface into the sky
        this.noise({ dur: 1.4, lp: 1600, sweepTo: 3400, peak: 0.26, a: 0.01 });
        this.tone({ f0: 90, f1: 220, dur: 0.8, peak: 0.2, lp: 1200 });
        this.noise({ dur: 0.9, hp: 900, lp: 5000, peak: 0.18, delay: 0.15 });
        break;
      case "ascend":
      case "surface":
        this.noise({ dur: 1.6, lp: 300, sweepTo: 3000, peak: 0.16 });
        this.tone({ f0: 80, f1: 600, dur: 1.5, peak: 0.08 });
        break;
      case "game_end":
        this.arp([392, 493.88, 587.33, 783.99], {
          type: "triangle",
          step: 0.1,
          dur: 0.65,
          peak: 0.15,
          lp: 2800,
        });
        break;
      case "blub": {
        const pitch = 0.85 + 0.45 * Math.random();
        this.tone({
          f0: 260 * pitch,
          f1: 720 * pitch,
          dur: 0.13,
          peak: 0.22,
          lp: 2200,
        });
        this.noise({ dur: 0.05, lp: 1800, hp: 700, peak: 0.05 });
        break;
      }
      case "descend":
      case "begin":
        this.noise({ dur: 1.1, lp: 2000, sweepTo: 240, peak: 0.15 });
        this.tone({ f0: 110, f1: 48, dur: 1.2, peak: 0.32 });
        this.tone({ type: "triangle", f0: 784, dur: 0.5, peak: 0.12, lp: 3000 });
        this.tone({
          type: "triangle",
          f0: 523,
          dur: 0.75,
          peak: 0.12,
          lp: 3000,
          delay: 0.22,
        });
        break;
      case "thunder":
        this.noise({ dur: 0.22, lp: 1400, sweepTo: 260, peak: 0.22, a: 0.005 });
        this.noise({ dur: 2.1, lp: 210, sweepTo: 85, peak: 0.24, a: 0.14, delay: 0.08 });
        this.tone({ f0: 62, f1: 30, dur: 1.7, peak: 0.2, a: 0.06, delay: 0.05 });
        break;
      case "water_plunge_splash":
        this.tone({ f0: 160, f1: 45, dur: 0.6, peak: 0.32 });
        this.noise({ dur: 0.8, lp: 1800, sweepTo: 300, peak: 0.22, a: 0.01 });
        break;
      case "hull_creak":
        this.tone({ type: "sine", f0: 95, f1: 82, dur: 1.4, peak: 0.16, lp: 600 });
        this.noise({ dur: 1.2, lp: 450, hp: 120, peak: 0.08, delay: 0.1 });
        break;
      case "ghost_sonar_ping":
        this.tone({ type: "sine", f0: 830, dur: 0.09, peak: 0.1, lp: 2800 });
        this.tone({ type: "sine", f0: 835, dur: 0.08, peak: 0.06, delay: 0.01 });
        break;
      case "duel_victory":
        this.tone({ f0: 130, f1: 65, dur: 0.5, peak: 0.28 });
        this.arp([523.25, 659.25, 783.99, 987.77, 1046.5], {
          type: "triangle",
          step: 0.08,
          dur: 0.55,
          peak: 0.22,
          lp: 4000,
        });
        break;
      case "duel_defeat":
        this.arp([311.13, 261.63, 207.65, 174.61], {
          type: "sine",
          step: 0.14,
          dur: 0.65,
          peak: 0.2,
          lp: 1800,
        });
        this.tone({ f0: 85, f1: 42, dur: 0.9, peak: 0.3, delay: 0.4 });
        break;
      case "duel_tie":
        this.arp([261.63, 349.23, 392.0, 293.66, 440.0], {
          type: "sine",
          step: 0.11,
          dur: 0.55,
          peak: 0.15,
          lp: 2500,
        });
        break;
      case "bell_ding":
        this.tone({ type: "sine", f0: 2093, dur: 0.35, peak: 0.15, lp: 5000 });
        this.tone({ type: "sine", f0: 3136, dur: 0.25, peak: 0.08, delay: 0.02 });
        break;
      case "keystroke":
        if (!this.keyboardSoundsEnabled) return;
        this.noise({ dur: 0.007, lp: 3400, hp: 1600, peak: 0.05, a: 0.001 });
        this.tone({ type: "sine", f0: 1200, dur: 0.005, peak: 0.03, lp: 4000 });
        break;
    }
  }
}

let instance: DescentAudio | null = null;

export function getDescentAudio(): DescentAudio {
  if (!instance) instance = new DescentAudio();
  return instance;
}

export function playSfx(event: SfxEvent) {
  void getDescentAudio().play(event);
}

export function playTierSfx(tier: TierId) {
  switch (tier) {
    case "krillion":
      playSfx("land_krillion");
      break;
    case "deepcut":
      playSfx("land_deepcut");
      break;
    case "rare":
      playSfx("land_rare");
      break;
    case "schooler":
      playSfx("land_schooler");
      break;
    case "tooclever":
      playSfx("land_tooclever");
      break;
    case "miss":
      playSfx("miss");
      break;
    default:
      playSfx("land_plankton");
      break;
  }
}
