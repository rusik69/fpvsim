export interface AudioVolumes {
  master: number;
  motors: number;
  cues: number;
  muted: boolean;
}

export interface AudioTelemetry {
  motorAverage: number;
  throttle: number;
  speed: number;
  active: boolean;
}

/**
 * Fully synthesized Web Audio soundscape. No files, no network.
 * Buses: master → destination; motors + wind → motor bus; cues → cue bus.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private motorBus: GainNode | null = null;
  private cueBus: GainNode | null = null;
  private motorOscA: OscillatorNode | null = null;
  private motorOscB: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private motorFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volumes: AudioVolumes = { master: 70, motors: 60, cues: 60, muted: false };
  private disposed = false;

  get hasContext(): boolean {
    return this.ctx !== null;
  }

  /** Must be called from (or after) a user gesture in most browsers. */
  ensure(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ctx) return this.ctx;
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      this.motorBus = ctx.createGain();
      this.motorBus.connect(this.master);
      this.cueBus = ctx.createGain();
      this.cueBus.connect(this.master);

      // Two detuned saw/triangle oscillators for a small brushless motor stack.
      this.motorFilter = ctx.createBiquadFilter();
      this.motorFilter.type = 'lowpass';
      this.motorFilter.frequency.value = 500;
      this.motorFilter.Q.value = 0.9;
      this.motorGain = ctx.createGain();
      this.motorGain.gain.value = 0;
      this.motorFilter.connect(this.motorGain);
      this.motorGain.connect(this.motorBus);

      this.motorOscA = ctx.createOscillator();
      this.motorOscA.type = 'sawtooth';
      this.motorOscA.frequency.value = 68;
      const gainA = ctx.createGain();
      gainA.gain.value = 0.55;
      this.motorOscA.connect(gainA);
      gainA.connect(this.motorFilter);
      this.motorOscA.start();

      this.motorOscB = ctx.createOscillator();
      this.motorOscB.type = 'triangle';
      this.motorOscB.frequency.value = 102;
      const gainB = ctx.createGain();
      gainB.gain.value = 0.45;
      this.motorOscB.connect(gainB);
      gainB.connect(this.motorFilter);
      this.motorOscB.start();

      // Procedural wind noise buffer.
      const seconds = 2;
      const sampleRate = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, sampleRate * seconds, sampleRate);
      const data = buffer.getChannelData(0);
      let seed = 0x51a7c0de;
      let smooth = 0;
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const white = (seed / 0xffffffff) * 2 - 1;
        smooth = smooth * 0.86 + white * 0.14;
        data[i] = smooth;
      }
      this.noiseBuffer = buffer;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 350;
      this.windFilter.Q.value = 0.6;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      src.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.motorBus);
      src.start();
      this.applyVolumes();
      return ctx;
    } catch {
      this.ctx = null;
      return null;
    }
  }

  unlock(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }
  }

  setVolumes(volumes: AudioVolumes): void {
    this.volumes = { ...volumes };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const master = this.volumes.muted ? 0 : Math.max(0, Math.min(1, this.volumes.master / 100));
    const motors = Math.max(0, Math.min(1, this.volumes.motors / 100));
    const cues = Math.max(0, Math.min(1, this.volumes.cues / 100));
    try {
      this.master?.gain.setTargetAtTime(master, t, 0.03);
      this.motorBus?.gain.setTargetAtTime(motors, t, 0.03);
      this.cueBus?.gain.setTargetAtTime(cues, t, 0.03);
    } catch {
      /* closed context */
    }
  }

  update(telemetry: AudioTelemetry, paused: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.motorGain || !this.motorFilter || !this.windGain || !this.windFilter) return;
    try {
      const t = ctx.currentTime;
      const active = telemetry.active && !paused;
      const m = Math.max(0, Math.min(1, telemetry.motorAverage));
      const throttle = Math.max(0, Math.min(1, telemetry.throttle));
      const speed = Math.max(0, telemetry.speed);
      const baseFreq = 62 + m * 330 + throttle * 55;
      this.motorOscA?.frequency.setTargetAtTime(baseFreq, t, 0.04);
      this.motorOscB?.frequency.setTargetAtTime(baseFreq * 1.502, t, 0.04);
      this.motorFilter.frequency.setTargetAtTime(320 + m * 1650 + throttle * 420, t, 0.05);
      const motorLevel = active ? 0.015 + m * 0.105 + throttle * 0.035 : 0;
      this.motorGain.gain.setTargetAtTime(motorLevel, t, active ? 0.05 : 0.08);
      const windLevel = active ? Math.min(0.075, (speed / 22) * (speed / 22) * 0.075) : 0;
      this.windGain.gain.setTargetAtTime(windLevel, t, 0.09);
      this.windFilter.frequency.setTargetAtTime(280 + Math.min(1000, speed * 40), t, 0.08);
    } catch {
      /* context closed */
    }
  }

  private now(): number | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    return ctx.currentTime;
  }

  private tone(
    freq: number,
    duration: number,
    options: { type?: OscillatorType; gain?: number; slideTo?: number; when?: number } = {}
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.cueBus) return;
    try {
      const t0 = (options.when ?? 0) + ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = options.type ?? 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (options.slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.slideTo), t0 + duration);
      const peak = options.gain ?? 0.25;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(g);
      g.connect(this.cueBus);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    } catch {
      /* ignore audio errors */
    }
  }

  private noiseBurst(duration: number, gain: number, cutoff: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.cueBus || !this.noiseBuffer) return;
    try {
      const t0 = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff, t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, cutoff * 0.25), t0 + duration);
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.max(0.0002, gain), t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.cueBus);
      src.start(t0);
      src.stop(t0 + duration + 0.02);
    } catch {
      /* ignore */
    }
  }

  gateChime(): void {
    this.tone(880, 0.09, { type: 'triangle', gain: 0.22 });
    this.tone(1320, 0.14, { type: 'sine', gain: 0.18, when: 0.07 });
  }

  lapChime(): void {
    this.tone(660, 0.11, { type: 'triangle', gain: 0.22 });
    this.tone(880, 0.11, { type: 'triangle', gain: 0.22, when: 0.1 });
    this.tone(1100, 0.2, { type: 'sine', gain: 0.2, when: 0.2 });
  }

  finishChime(): void {
    [523, 659, 784, 1046].forEach((f, i) => {
      this.tone(f, i === 3 ? 0.42 : 0.13, { type: 'triangle', gain: 0.22, when: i * 0.11 });
    });
  }

  crashThud(): void {
    this.noiseBurst(0.28, 0.4, 520);
    this.tone(92, 0.24, { type: 'sine', gain: 0.32, slideTo: 42 });
  }

  countdownBeep(final: boolean): void {
    if (final) {
      this.tone(880, 0.26, { type: 'square', gain: 0.16 });
    } else {
      this.tone(560, 0.11, { type: 'square', gain: 0.14 });
    }
  }

  lessonChime(): void {
    this.tone(784, 0.12, { type: 'triangle', gain: 0.2 });
    this.tone(988, 0.14, { type: 'triangle', gain: 0.2, when: 0.11 });
    this.tone(1318, 0.28, { type: 'sine', gain: 0.22, when: 0.23 });
  }

  dispose(): void {
    this.disposed = true;
    try {
      this.motorOscA?.stop();
      this.motorOscB?.stop();
      this.ctx?.close().catch(() => undefined);
    } catch {
      /* ignore */
    }
    this.ctx = null;
  }
}
