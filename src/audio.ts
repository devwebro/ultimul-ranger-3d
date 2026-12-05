import type { TimeOfDay } from './game/game';
import type { VehicleKind } from './game/types';
import type { WeaponId } from './game/weapons';

/** Sunet generat integral din cod cu WebAudio. */
export class Sound {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private musicBus!: GainNode;
  private ambBus!: GainNode;
  private noise!: AudioBuffer;
  enabled = true;
  musicOn = true;
  private engine: { osc: OscillatorNode; osc2: OscillatorNode; filt: BiquadFilterNode; gain: GainNode } | null = null;
  private siren: { osc: OscillatorNode; lfo: OscillatorNode; gain: GainNode } | null = null;
  private amb: { insects: GainNode; rain: GainNode; night: GainNode } | null = null;
  private music: { pad: GainNode; filt: BiquadFilterNode; drums: GainNode; nextBeat: number; step: number } | null = null;
  private tod: TimeOfDay = 'day';
  private birdT = 0;
  tension = 0;

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? 0.8 : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicOn ? 0.5 : 0;
    this.musicBus.connect(this.master);
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = 0.6;
    this.ambBus.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startAmbience();
    this.startMusic();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
  }

  setMusic(on: boolean) {
    this.musicOn = on;
    if (this.ctx) this.musicBus.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.1);
  }

  private src(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    return s;
  }

  private out(vol: number, pan: number): AudioNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = vol;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p).connect(this.sfx);
    } else g.connect(this.sfx);
    return g;
  }

  /** Zgomot filtrat cu anvelopă. */
  private burst(dest: AudioNode, type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, q = 1, attack = 0.002) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const s = this.src();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }

  private tone(dest: AudioNode, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private ok(): boolean {
    return !!this.ctx && this.enabled;
  }

  shot(w: WeaponId, vol: number, pan: number) {
    if (!this.ok() || vol < 0.02) return;
    const o = this.out(vol, pan);
    switch (w) {
      case 'pistol_s':
        this.burst(o, 'bandpass', 2400, 900, 0.07, 0.5, 1.5);
        this.burst(o, 'highpass', 5000, 3000, 0.03, 0.25);
        break;
      case 'bow':
        this.tone(o, 'triangle', 180, 120, 0.18, 0.35);
        this.burst(o, 'bandpass', 1400, 600, 0.16, 0.2, 2, 0.02);
        break;
      case 'rpg':
        this.burst(o, 'lowpass', 1800, 200, 0.7, 0.9, 0.7, 0.01);
        this.tone(o, 'sine', 90, 40, 0.4, 0.6);
        break;
      case 'shotgun':
        this.burst(o, 'lowpass', 3200, 300, 0.35, 1, 0.8);
        this.tone(o, 'sine', 110, 45, 0.25, 0.8);
        break;
      case 'sniper':
        this.burst(o, 'lowpass', 5000, 400, 0.55, 1, 0.7);
        this.tone(o, 'sine', 130, 40, 0.35, 0.9);
        break;
      case 'lmg':
      case 'mounted':
        this.burst(o, 'lowpass', 3800, 500, 0.16, 0.8, 0.8);
        this.tone(o, 'sine', 120, 50, 0.12, 0.6);
        break;
      default:
        this.burst(o, 'lowpass', 4200, 600, w === 'rifle' ? 0.18 : 0.13, 0.75, 0.8);
        this.tone(o, 'sine', 150, 55, 0.1, 0.5);
    }
  }

  explosion(vol: number, pan: number) {
    if (!this.ok() || vol < 0.02) return;
    const o = this.out(vol, pan);
    this.burst(o, 'lowpass', 1200, 60, 1.6, 1.2, 0.6, 0.005);
    this.tone(o, 'sine', 70, 25, 1.1, 1.1);
    this.burst(o, 'bandpass', 3000, 200, 0.4, 0.4, 0.5);
  }

  hit(vol: number, player: boolean) {
    if (!this.ok()) return;
    const o = this.out(vol, 0);
    this.burst(o, 'lowpass', player ? 700 : 900, 150, 0.12, player ? 0.9 : 0.5, 1);
    if (player) this.tone(o, 'sine', 90, 50, 0.15, 0.4);
  }

  impact(vol: number, pan: number, metal: boolean) {
    if (!this.ok() || vol < 0.05) return;
    const o = this.out(vol * 0.5, pan);
    if (metal) this.tone(o, 'square', 1800 + Math.random() * 900, 900, 0.08, 0.15);
    else this.burst(o, 'bandpass', 2600, 1200, 0.05, 0.3, 2);
  }

  reload() {
    if (!this.ok()) return;
    const o = this.out(0.5, 0);
    this.burst(o, 'highpass', 3000, 2000, 0.04, 0.5);
    setTimeout(() => this.ok() && this.burst(o, 'highpass', 2200, 1600, 0.05, 0.5), 240);
  }

  click() {
    if (!this.ok()) return;
    this.burst(this.out(0.4, 0), 'highpass', 4000, 3000, 0.03, 0.5);
  }

  step(water: boolean, crouch: boolean) {
    if (!this.ok()) return;
    const o = this.out(crouch ? 0.08 : 0.16, 0);
    if (water) this.burst(o, 'bandpass', 1500, 500, 0.15, 0.6, 1.5, 0.01);
    else this.burst(o, 'lowpass', 900, 300, 0.06, 0.6, 1);
  }

  swish() {
    if (!this.ok()) return;
    this.burst(this.out(0.4, 0), 'bandpass', 900, 3000, 0.18, 0.6, 2, 0.04);
  }

  pickup() {
    if (!this.ok()) return;
    const o = this.out(0.3, 0);
    this.tone(o, 'sine', 660, 990, 0.12, 0.5);
    this.tone(o, 'sine', 990, 1320, 0.12, 0.35, 0.08);
  }

  objective(done: boolean) {
    if (!this.ok()) return;
    const o = this.out(0.35, 0);
    const notes = done ? [523, 659, 784, 1046] : [392, 523];
    notes.forEach((n, i) => this.tone(o, 'triangle', n, n, 0.5, 0.4, i * 0.09));
  }

  spotted() {
    if (!this.ok()) return;
    const o = this.out(0.35, 0);
    this.tone(o, 'sawtooth', 220, 220, 0.12, 0.25);
    this.tone(o, 'sawtooth', 330, 330, 0.18, 0.25, 0.1);
  }

  bark(vol: number, pan: number) {
    if (!this.ok() || vol < 0.03) return;
    const o = this.out(vol, pan);
    this.burst(o, 'bandpass', 900, 500, 0.12, 0.8, 4, 0.01);
    setTimeout(() => this.ok() && this.burst(o, 'bandpass', 850, 450, 0.12, 0.7, 4, 0.01), 170);
  }

  beep() {
    if (!this.ok()) return;
    this.tone(this.out(0.25, 0), 'square', 1200, 1200, 0.07, 0.3);
  }

  crash(vol: number) {
    if (!this.ok()) return;
    const o = this.out(vol, 0);
    this.burst(o, 'lowpass', 2500, 200, 0.35, 0.9, 0.7);
    this.tone(o, 'square', 300, 120, 0.15, 0.2);
  }

  /** Motorul vehiculului condus de jucător. */
  setEngine(kind: VehicleKind | null, speed: number, throttle: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (!kind) {
      if (this.engine) {
        this.engine.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
        const e = this.engine;
        setTimeout(() => {
          e.osc.stop();
          e.osc2.stop();
        }, 400);
        this.engine = null;
      }
      return;
    }
    if (!this.engine) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const osc2 = ctx.createOscillator();
      osc2.type = 'square';
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 400;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filt);
      osc2.connect(filt);
      filt.connect(gain).connect(this.sfx);
      osc.start();
      osc2.start();
      this.engine = { osc, osc2, filt, gain };
    }
    const base = kind === 'atv' ? 55 : kind === 'truck' ? 32 : kind === 'boat' ? 48 : 40;
    const f = base + Math.abs(speed) * (kind === 'truck' ? 0.12 : 0.2) + Math.abs(throttle) * 8;
    const t = ctx.currentTime;
    this.engine.osc.frequency.setTargetAtTime(f, t, 0.08);
    this.engine.osc2.frequency.setTargetAtTime(f * 0.501, t, 0.08);
    this.engine.filt.frequency.setTargetAtTime(300 + Math.abs(throttle) * 500 + Math.abs(speed) * 1.2, t, 0.1);
    this.engine.gain.gain.setTargetAtTime(this.enabled ? 0.07 + Math.abs(throttle) * 0.05 : 0, t, 0.1);
  }

  setAlarm(on: boolean) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (on && !this.siren) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 700;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.45;
      const lg = ctx.createGain();
      lg.gain.value = 260;
      lfo.connect(lg).connect(osc.frequency);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.045, ctx.currentTime, 0.3);
      osc.connect(f).connect(gain).connect(this.sfx);
      osc.start();
      lfo.start();
      this.siren = { osc, lfo, gain };
    } else if (!on && this.siren) {
      const s = this.siren;
      s.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
      setTimeout(() => {
        s.osc.stop();
        s.lfo.stop();
      }, 1500);
      this.siren = null;
    }
  }

  private startAmbience() {
    const ctx = this.ctx!;
    // insecte (cicade): zgomot înalt modulat
    const ins = this.src();
    const bf = ctx.createBiquadFilter();
    bf.type = 'bandpass';
    bf.frequency.value = 5200;
    bf.Q.value = 6;
    const ig = ctx.createGain();
    ig.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7;
    const lg = ctx.createGain();
    lg.gain.value = 0.5;
    const insects = ctx.createGain();
    insects.gain.value = 0.0;
    lfo.connect(lg).connect(ig.gain);
    ins.connect(bf).connect(ig).connect(insects).connect(this.ambBus);
    ins.start();
    lfo.start();
    // ploaie
    const rn = this.src();
    const rf = ctx.createBiquadFilter();
    rf.type = 'lowpass';
    rf.frequency.value = 1400;
    const rain = ctx.createGain();
    rain.gain.value = 0;
    rn.connect(rf).connect(rain).connect(this.ambBus);
    rn.start(0, 0.7);
    // greieri noaptea
    const cr = ctx.createOscillator();
    cr.frequency.value = 4400;
    const cg = ctx.createGain();
    cg.gain.value = 0;
    const clfo = ctx.createOscillator();
    clfo.type = 'square';
    clfo.frequency.value = 18;
    const clg = ctx.createGain();
    clg.gain.value = 0.5;
    clfo.connect(clg).connect(cg.gain);
    const night = ctx.createGain();
    night.gain.value = 0;
    cr.connect(cg).connect(night).connect(this.ambBus);
    cr.start();
    clfo.start();
    this.amb = { insects, rain, night };
  }

  setAmbience(tod: TimeOfDay, rain: boolean) {
    this.tod = tod;
    if (!this.ctx || !this.amb) return;
    const t = this.ctx.currentTime;
    this.amb.insects.gain.setTargetAtTime(tod === 'night' ? 0.004 : 0.012, t, 0.5);
    this.amb.night.gain.setTargetAtTime(tod === 'night' || tod === 'dusk' ? 0.006 : 0, t, 0.5);
    this.amb.rain.gain.setTargetAtTime(rain ? 0.12 : 0, t, 0.5);
  }

  private startMusic() {
    const ctx = this.ctx!;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 500;
    filt.Q.value = 2;
    const pad = ctx.createGain();
    pad.gain.value = 0.05;
    filt.connect(pad).connect(this.musicBus);
    for (const [f, d] of [[55, 0], [82.4, 3], [110, -4], [130.8, 5]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = d;
      const g = ctx.createGain();
      g.gain.value = 0.25;
      o.connect(g).connect(filt);
      o.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = ctx.createGain();
    lg.gain.value = 220;
    lfo.connect(lg).connect(filt.frequency);
    lfo.start();
    const drums = ctx.createGain();
    drums.gain.value = 0;
    drums.connect(this.musicBus);
    this.music = { pad, filt, drums, nextBeat: ctx.currentTime + 0.5, step: 0 };
  }

  /** Apelat în fiecare cadru: păsări, tobe de tensiune. */
  tick(dt: number, heat: number) {
    if (!this.ctx || !this.music) return;
    const ctx = this.ctx;
    this.tension += (heat - this.tension) * Math.min(1, dt * 0.8);
    const t = ctx.currentTime;
    this.music.pad.gain.setTargetAtTime(0.035 + this.tension * 0.03, t, 0.5);
    this.music.drums.gain.setTargetAtTime(this.tension > 0.6 ? Math.min(0.9, this.tension * 0.35) : 0, t, 0.6);
    // tobe
    const bpm = 96 + this.tension * 22;
    const beat = 60 / bpm / 2;
    while (this.music.nextBeat < t + 0.15) {
      const bt = this.music.nextBeat;
      const s = this.music.step % 16;
      const kick = s === 0 || s === 6 || s === 8 || s === 11;
      const tom = s === 4 || s === 12 || s === 14;
      if (kick || tom) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(kick ? 90 : 140, bt);
        o.frequency.exponentialRampToValueAtTime(kick ? 40 : 70, bt + 0.25);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, bt);
        g.gain.exponentialRampToValueAtTime(kick ? 0.6 : 0.35, bt + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, bt + 0.3);
        o.connect(g).connect(this.music.drums);
        o.start(bt);
        o.stop(bt + 0.35);
      }
      if (s % 2 === 1) {
        const n = this.src();
        const f = ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.value = 7000;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, bt);
        g.gain.exponentialRampToValueAtTime(0.06, bt + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, bt + 0.05);
        n.connect(f).connect(g).connect(this.music.drums);
        n.start(bt, Math.random());
        n.stop(bt + 0.06);
      }
      this.music.nextBeat += beat;
      this.music.step++;
    }
    // păsări ziua
    if (this.enabled && this.tod !== 'night') {
      this.birdT -= dt;
      if (this.birdT <= 0) {
        this.birdT = 2 + Math.random() * 5;
        const o = this.out(0.05 + Math.random() * 0.05, Math.random() * 1.6 - 0.8);
        const f = 1800 + Math.random() * 1600;
        const n = 2 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) this.tone(o, 'sine', f, f * (Math.random() < 0.5 ? 1.3 : 0.75), 0.09, 0.5, i * 0.12);
      }
    }
  }
}
