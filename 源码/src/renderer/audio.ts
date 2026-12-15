import type { GameSettings } from '../shared/settings';

type BgmMode = 'calm' | 'tense' | 'off';

/**
 * 纯 WebAudio 合成音效，无外部音频资源。
 * 音量来自设置（设置本身由主进程持久化），呈现层不直接碰平台。
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private bgmMode: BgmMode = 'off';
  private bgmTimer = 0;
  private bgmStep = 0;
  private rainSrc: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;

  constructor(private readonly getSettings: () => GameSettings) {}

  ensure(): boolean {
    if (!this.ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.bgmBus = this.ctx.createGain();
      this.bgmBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.apply();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return true;
  }

  apply(): void {
    if (!this.ctx || !this.master || !this.bgmBus || !this.sfxBus) return;
    const settings = this.getSettings();
    this.master.gain.value = (settings.master / 100) * 0.9;
    this.bgmBus.gain.value = (settings.bgm / 100) * 0.5;
    this.sfxBus.gain.value = (settings.sfx / 100) * 0.9;
    if (this.rainGain) this.rainGain.gain.value = (settings.sfx / 100) * 0.13;
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    when?: number,
    slideTo?: number,
    bus?: GainNode
  ): void {
    if (!this.ensure() || !this.ctx || !this.sfxBus) return;
    const t = when == null ? this.ctx.currentTime : when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(bus ?? this.sfxBus);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  private noiseBurst(dur: number, vol: number, freq: number, q: number): void {
    if (!this.ensure() || !this.ctx || !this.sfxBus) return;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq || 1200;
    filter.Q.value = q || 1;
    const gain = this.ctx.createGain();
    gain.gain.value = vol || 0.2;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    src.start();
  }

  sfx = {
    click: (): void => this.tone(700, 0.05, 'triangle', 0.1, undefined, 520),
    page: (): void => this.noiseBurst(0.13, 0.16, 1900, 1.1),
    select: (): void => {
      this.tone(523, 0.08, 'sine', 0.12);
      this.tone(784, 0.12, 'sine', 0.1, this.ctx ? this.ctx.currentTime + 0.07 : 0.07);
    },
    result: (): void => {
      this.tone(392, 0.18, 'sine', 0.11);
      this.tone(523, 0.24, 'sine', 0.1, this.ctx ? this.ctx.currentTime + 0.11 : 0.11);
    },
    exam: (): void => {
      this.tone(196, 0.45, 'sine', 0.1);
      this.tone(147, 0.5, 'sine', 0.08, this.ctx ? this.ctx.currentTime + 0.22 : 0.22);
      this.noiseBurst(0.2, 0.05, 400, 0.8);
    },
    door: (): void => {
      this.noiseBurst(0.26, 0.22, 240, 0.7);
      this.tone(86, 0.3, 'sine', 0.14);
    },
    phone: (): void => {
      const t = this.ctx ? this.ctx.currentTime : 0;
      this.tone(880, 0.28, 'sine', 0.09, t);
      this.tone(660, 0.28, 'sine', 0.09, t + 0.32);
      this.tone(880, 0.28, 'sine', 0.09, t + 0.66);
      this.tone(660, 0.28, 'sine', 0.09, t + 0.98);
    },
    ending: (): void => {
      const t = this.ctx ? this.ctx.currentTime : 0;
      [261.63, 329.63, 392, 523.25].forEach((f, i) => this.tone(f, 1.1, 'sine', 0.08, t + i * 0.16));
    },
    error: (): void => this.tone(180, 0.18, 'square', 0.07)
  };

  private bgmTone(freq: number, dur: number, vol: number, type: OscillatorType, when?: number): void {
    if (!this.ensure() || !this.ctx || !this.bgmBus) return;
    const t = when == null ? this.ctx.currentTime : when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.bgmBus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private bgmTick = (): void => {
    if (this.bgmMode === 'off' || !this.ctx) return;
    const t = this.ctx.currentTime + 0.04;
    const tense = this.bgmMode === 'tense';
    if (this.bgmStep % 4 === 0) {
      const chord = tense ? [196, 233.08, 293.66] : [174.61, 220, 261.63];
      chord.forEach((f, i) => this.bgmTone(f, 3.2, 0.022, 'sine', t + i * 0.03));
    }
    const scale = tense ? [220, 233.08, 293.66, 311.13, 392, 440] : [261.63, 293.66, 329.63, 392, 440, 523.25];
    const note = scale[(this.bgmStep * 3 + (tense ? 2 : 0)) % scale.length];
    this.bgmTone(note, 1.6, tense ? 0.016 : 0.02, 'triangle', t + 0.04);
    if (this.bgmStep % 8 === 3) this.bgmTone(note * 2, 1.2, 0.01, 'sine', t + 0.3);
    this.bgmStep++;
  };

  startBgm(mode: Exclude<BgmMode, 'off'>): void {
    if (this.bgmMode === mode && this.bgmTimer) return;
    this.stopBgm();
    this.bgmMode = mode;
    this.bgmStep = 0;
    this.bgmTimer = window.setInterval(this.bgmTick, 760);
    this.bgmTick();
  }

  stopBgm(): void {
    this.bgmMode = 'off';
    if (this.bgmTimer) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = 0;
    }
  }

  ambience(kind: 'rain' | 'off'): void {
    if (kind === 'rain') {
      if (this.rainSrc || !this.ensure() || !this.ctx || !this.sfxBus) return;
      const len = this.ctx.sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = (last + (Math.random() * 2 - 1) * 0.08) * 0.985;
        data[i] = last * 6;
      }
      this.rainSrc = this.ctx.createBufferSource();
      this.rainSrc.buffer = buffer;
      this.rainSrc.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1400;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = (this.getSettings().sfx / 100) * 0.13;
      this.rainSrc.connect(filter);
      filter.connect(this.rainGain);
      this.rainGain.connect(this.sfxBus);
      this.rainSrc.start();
    } else if (this.rainSrc) {
      try {
        this.rainSrc.stop();
      } catch {
        // ignore
      }
      this.rainSrc = null;
      this.rainGain = null;
    }
  }

  unlock(): void {
    this.ensure();
  }
}
