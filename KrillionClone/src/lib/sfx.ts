import { AUDIO_CONFIG } from "./constants";

export type SfxEvent =
  | "submit"
  | "submit_soft"
  | "reject"
  | "tierline"
  | "sink"
  | "land_small"
  | "land_big"
  | "spare"
  | "category"
  | "krillion"
  | "miss"
  | "tick"
  | "surface"
  | "blub"
  | "descend"
  | "begin";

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
  private muted = false;

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.sfxGain) {
      this.sfxGain.gain.value = muted ? 0 : AUDIO_CONFIG.MASTER_GAIN;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  async unlock(): Promise<boolean> {
    if (typeof window === "undefined") return false;
    if (!this.ac) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return false;
      try {
        this.ac = new Ctx();
        this.sfxGain = this.ac.createGain();
        this.sfxGain.gain.value = this.muted ? 0 : AUDIO_CONFIG.MASTER_GAIN;
        this.sfxGain.connect(this.ac.destination);
      } catch {
        this.ac = null;
        this.sfxGain = null;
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
      case "sink":
        this.tone({ f0: 1150, dur: 0.7, a: 0.01, peak: 0.1 });
        this.noise({ dur: 1.3, lp: 1400, sweepTo: 180, peak: 0.16 });
        this.tone({ f0: 300, f1: 60, dur: 1.3, peak: 0.1 });
        break;
      case "land_small":
        this.tone({ f0: 140, f1: 70, dur: 0.25, peak: 0.28, lp: 600 });
        this.noise({ dur: 0.14, lp: 500, peak: 0.1 });
        break;
      case "land_big":
        this.tone({ f0: 80, f1: 45, dur: 0.6, peak: 0.38 });
        this.noise({ dur: 0.7, lp: 900, sweepTo: 200, peak: 0.18, delay: 0.02 });
        this.tone({ type: "triangle", f0: 523, dur: 0.4, peak: 0.09, delay: 0.15 });
        break;
      case "spare":
        this.arp([523.25, 783.99], { type: "sine", step: 0.09, dur: 0.22, peak: 0.1 });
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
      case "krillion":
        this.tone({ f0: 60, f1: 40, dur: 1.2, peak: 0.34 });
        this.arp([784, 988, 1175, 1568], {
          step: 0.13,
          dur: 0.7,
          peak: 0.15,
          lp: 3000,
        });
        this.noise({ dur: 1.4, lp: 2500, hp: 1200, peak: 0.05, delay: 0.3 });
        break;
      case "miss":
        this.tone({ f0: 220, f1: 52, dur: 0.7, peak: 0.24 });
        this.noise({ dur: 0.5, lp: 400, peak: 0.14, delay: 0.05 });
        break;
      case "tick":
        this.tone({ f0: 880, dur: 0.07, peak: 0.16 });
        this.tone({ f0: 880, dur: 0.05, peak: 0.06, delay: 0.12 });
        break;
      case "surface":
        this.noise({ dur: 1.6, lp: 300, sweepTo: 3000, peak: 0.16 });
        this.tone({ f0: 80, f1: 600, dur: 1.5, peak: 0.08 });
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
