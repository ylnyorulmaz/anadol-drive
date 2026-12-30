import { Vector3 } from 'three';
import type { Race } from '../race/Race';
import type { Car } from '../vehicle/Car';
import { rng } from '../world/textures';
import type { NodeCounter } from './EngineVoice';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// En yüksek ses düzeyleri. Motorun orta frekanslarıyla kıyaslanarak ayarlandı: tam gazda da duyulurlar, onu örtmezler.
const TYRE_SQUEAL = 1.75;
const TYRE_SCRUB = 0.58;
const ROAD = 0.4;
const WIND = 0.4;
const GRASS = 0.6;
const RATTLE = 1.2;
const GRAVEL = 0.5;

/** Bellek içinde prosedürel pembe gürültü tamponu üretir (ses dosyası yok) */
function createPinkNoiseBuffer(ctx: AudioContext, seconds = 2.5): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let seed = 0x2f6e2b1;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  for (let i = 0; i < len; i++) {
    const w = rand();
    // Paul Kellet pembe gürültü filtresi
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return buf;
}

/** Kaportanın altına seken taşlar: seyrek, her biri başka tonda kısa çınlamalar */
function createGravelBuffer(ctx: AudioContext, seconds = 2.3): AudioBuffer {
  const sr = ctx.sampleRate, len = Math.floor(sr * seconds), buf = ctx.createBuffer(1, len, sr), data = buf.getChannelData(0);
  const r = rng(41);
  for (let n = 0; n < seconds * 46; n++) {
    const at = Math.floor(r() * len), freq = 700 + r() * r() * 3600, tau = 0.0015 + 0.004 * r(), level = 0.15 + 0.85 * r() ** 3;
    for (let i = 0; i < tau * 7 * sr; i++) {
      const t = i / sr;
      data[(at + i) % len] += level * Math.exp(-t / tau) * Math.sin(2 * Math.PI * freq * t);
    }
  }
  return buf;
}

/** Yumuşak vuruşlu, sönen tek nota (bitiş melodisi ve menü tıkı) */
export function playNote(ctx: BaseAudioContext, to: AudioNode, freq: number, delay: number, duration: number, level: number, counter?: NodeCounter) {
  const at = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + 0.006);
  gain.gain.setTargetAtTime(0, at + 0.006, duration / 5);
  osc.connect(gain);
  gain.connect(to);
  counter?.add(2);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
    counter?.add(-2);
  };
  osc.start(at);
  osc.stop(at + duration + 0.05);
}

/**
 * Motor dışındaki tüm sürüş ve yarış sesleri (tamamı gerçek zamanlı Web Audio sentezi):
 * - Lastik: ötme (sağda ve solda perdesi ayrı oynayan tonlar + dar gürültü) ve sürtme (slipAngle, wheelSpin, locked; grounded === 0 iken susar)
 * - Yol uğultusu
 * - Rüzgâr (hızın karesiyle artar)
 * - Çimde hışırtı ve kaportaya seken taşlar (grassRatio)
 * - Zangırdama (shake: titreyen sac ve torpido)
 * - Çarpışma (ani hız değişiminden metalik darbe)
 * - Geri sayım bipleri (3 kısa + 1 uzun start) ve bitiş çizgisi melodisi (ilk üçe girene daha uzunu)
 */
export class Effects {
  private readonly pinkBuf: AudioBuffer;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioBufferSourceNode[] = [];
  private readonly lfos: OscillatorNode[] = [];
  private disposed = false;

  // Lastik ciyaklaması + patinaj
  private readonly tyreBp1: BiquadFilterNode;
  private readonly tyreBp2: BiquadFilterNode;
  private readonly tyreScrubBp: BiquadFilterNode;
  private readonly tyreTones: OscillatorNode[] = [];
  private readonly tyreSquealGain: GainNode;
  private readonly tyreScrubGain: GainNode;

  // Yol uğultusu
  private readonly roadLp: BiquadFilterNode;
  private readonly roadGain: GainNode;

  // Rüzgâr
  private readonly windBp: BiquadFilterNode;
  private readonly windGain: GainNode;

  // Çim hışırtısı
  private readonly grassBp: BiquadFilterNode;
  private readonly grassGain: GainNode;
  private readonly gravelGain: GainNode;

  // Zangırdama
  private readonly rattleGain: GainNode;

  // Çarpışma takibi
  private prevCar: Car | null = null;
  private prevVel = new Vector3();
  private prevPos = new Vector3();
  private hasPrevMotion = false;
  private impactCooldown = 0;

  // Geri sayım takibi
  private prevRace: Race | null = null;
  private prevRaceState: Race['state'] | null = null;
  private lastCountdownNum = -1;

  constructor(
    private ctx: AudioContext,
    private destination: AudioNode,
    private counter?: NodeCounter,
  ) {
    this.pinkBuf = createPinkNoiseBuffer(ctx, 3.1);

    const track = <T extends AudioNode>(n: T): T => {
      this.nodes.push(n);
      this.counter?.add(1);
      return n;
    };
    const loopNoise = (buf: AudioBuffer, offset = 0) => {
      const s = track(ctx.createBufferSource());
      s.buffer = buf;
      s.loop = true;
      s.start(0, offset);
      this.sources.push(s);
      return s;
    };

    /** Aynı gürültünün iki ayrı yeri sol ve sağ kulağa: rüzgâr ve yol tek noktadan değil çevreden gelir */
    const wideNoise = (offset: number) => {
      const merge = track(ctx.createChannelMerger(2));
      loopNoise(this.pinkBuf, offset).connect(merge, 0, 0);
      loopNoise(this.pinkBuf, (offset + 1.55) % 3.1).connect(merge, 0, 1);
      return merge;
    };

    // --- 1) Lastik ötmesi: kauçuk uluması (3600 Hz üstü kesik, tiz çığlık yok) ---
    const tyreNoise = loopNoise(this.pinkBuf, 0.13);
    const tyreLp = track(ctx.createBiquadFilter());
    tyreLp.type = 'lowpass';
    tyreLp.frequency.value = 3600;
    tyreLp.Q.value = 0.7;

    this.tyreBp1 = track(ctx.createBiquadFilter());
    this.tyreBp1.type = 'bandpass';
    this.tyreBp1.frequency.value = 720;
    this.tyreBp1.Q.value = 7;

    this.tyreBp2 = track(ctx.createBiquadFilter());
    this.tyreBp2.type = 'bandpass';
    this.tyreBp2.frequency.value = 1320;
    this.tyreBp2.Q.value = 7;

    this.tyreSquealGain = track(ctx.createGain());
    this.tyreSquealGain.gain.value = 0;

    this.tyreScrubBp = track(ctx.createBiquadFilter());
    this.tyreScrubBp.type = 'bandpass';
    this.tyreScrubBp.frequency.value = 360;
    this.tyreScrubBp.Q.value = 2.0;

    this.tyreScrubGain = track(ctx.createGain());
    this.tyreScrubGain.gain.value = 0;

    tyreNoise.connect(this.tyreBp1);
    tyreNoise.connect(this.tyreBp2);
    this.tyreBp1.connect(tyreLp);
    this.tyreBp2.connect(tyreLp);
    // Ötmenin tonu: sağda ve solda birer çift. Kauçuk yere yapışıp koptukça perde titrer; iki yanın titreyişi ayrı.
    const tones = track(ctx.createChannelMerger(2));
    for (const [side, offset, tune] of [[0, 0.13, 1], [1, 1.9, 1.045]] as const) {
      const source = side ? loopNoise(this.pinkBuf, offset) : tyreNoise;
      const wobble = track(ctx.createBiquadFilter());
      wobble.type = 'lowpass';
      wobble.frequency.value = 55;
      const wobbleDepth = track(ctx.createGain());
      wobbleDepth.gain.value = 330;
      source.connect(wobble);
      wobble.connect(wobbleDepth);
      for (const level of [0.075, 0.042]) {
        const tone = track(ctx.createOscillator());
        tone.type = 'sawtooth';
        tone.detune.value = 1200 * Math.log2(tune);
        wobbleDepth.connect(tone.frequency);
        const toneGain = track(ctx.createGain());
        toneGain.gain.value = level;
        tone.connect(toneGain);
        toneGain.connect(tones, 0, side);
        tone.start();
        this.tyreTones.push(tone);
        this.lfos.push(tone);
      }
    }
    tones.connect(tyreLp);
    tyreLp.connect(this.tyreSquealGain);
    this.tyreSquealGain.connect(destination);

    tyreNoise.connect(this.tyreScrubBp);
    this.tyreScrubBp.connect(this.tyreScrubGain);
    this.tyreScrubGain.connect(destination);

    // --- 2) Yol uğultusu ---
    const roadNoise = wideNoise(0.4);
    this.roadLp = track(ctx.createBiquadFilter());
    this.roadLp.type = 'bandpass';
    this.roadLp.frequency.value = 105;
    this.roadLp.Q.value = 0.85;
    this.roadGain = track(ctx.createGain());
    this.roadGain.gain.value = 0;

    roadNoise.connect(this.roadLp);
    this.roadLp.connect(this.roadGain);
    this.roadGain.connect(destination);

    // --- 3) Rüzgâr (hızın karesiyle artar) ---
    const windNoise = wideNoise(1.3);
    this.windBp = track(ctx.createBiquadFilter());
    this.windBp.type = 'bandpass';
    this.windBp.frequency.value = 290;
    this.windBp.Q.value = 0.95;
    this.windGain = track(ctx.createGain());
    this.windGain.gain.value = 0;

    windNoise.connect(this.windBp);
    this.windBp.connect(this.windGain);
    this.windGain.connect(destination);

    // --- 4) Çim hışırtısı (pembe gürültüyle doğal toprak/ot dokusu) ---
    const grassNoise = wideNoise(0.9);
    this.grassBp = track(ctx.createBiquadFilter());
    this.grassBp.type = 'bandpass';
    this.grassBp.frequency.value = 920;
    this.grassBp.Q.value = 1.1;

    // Çim dokusu için hafif genlik çırpınması
    const grassFlutter = track(ctx.createGain());
    grassFlutter.gain.value = 0.85;
    const flutterLfo = track(ctx.createOscillator());
    flutterLfo.type = 'sine';
    flutterLfo.frequency.value = 13.5;
    const flutterDepth = track(ctx.createGain());
    flutterDepth.gain.value = 0.18;
    flutterLfo.connect(flutterDepth);
    flutterDepth.connect(grassFlutter.gain);
    flutterLfo.start();
    this.lfos.push(flutterLfo);

    this.grassGain = track(ctx.createGain());
    this.grassGain.gain.value = 0;

    grassNoise.connect(this.grassBp);
    this.grassBp.connect(grassFlutter);
    grassFlutter.connect(this.grassGain);
    this.grassGain.connect(destination);

    this.gravelGain = track(ctx.createGain());
    this.gravelGain.gain.value = 0;
    loopNoise(createGravelBuffer(ctx)).connect(this.gravelGain);
    this.gravelGain.connect(destination);

    // --- 5) Zangırdama: gövde sacı saniyede ~19 kez vurur, torpido ve kapı fitilleri ona düzensiz karşılık verir ---
    const rattleNoise = loopNoise(this.pinkBuf, 0.65);
    this.rattleGain = track(ctx.createGain());
    this.rattleGain.gain.value = 0;
    this.rattleGain.connect(destination);
    /** Girişini 0 ile 1 arasında açıp kapatan kapı */
    const gate = (hz: number) => {
      const g = track(ctx.createGain());
      g.gain.value = 0.5;
      const pulse = track(ctx.createOscillator());
      pulse.type = 'triangle';
      pulse.frequency.value = hz;
      const depth = track(ctx.createGain());
      depth.gain.value = 0.5;
      pulse.connect(depth);
      depth.connect(g.gain);
      pulse.start();
      this.lfos.push(pulse);
      return g;
    };
    const panel = gate(19), trim = gate(13.3);
    panel.connect(this.rattleGain);
    panel.connect(trim);
    trim.connect(this.rattleGain);
    for (const [freq, q, level, to] of [[230, 3, 0.9, panel], [520, 4, 1.1, panel], [1450, 5, 2.2, trim]] as const) {
      const bp = track(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = q;
      const mix = track(ctx.createGain());
      mix.gain.value = level;
      rattleNoise.connect(bp);
      bp.connect(mix);
      mix.connect(to);
    }
  }

  update(dt: number, car: Car, race: Race | null, cameraMode: number) {
    if (this.disposed) return;

    const now = this.ctx.currentTime;
    const phys = car.physics;
    const v = phys.body.linvel();
    const speedMag = Math.hypot(v.x, v.y, v.z);
    const groundFactor = phys.grounded / 4;
    const tarmacFactor = Math.max(0, 1 - phys.grassRatio * 0.85);
    const cabinScale = cameraMode === 2 ? 0.65 : 1.0;

    // --- Lastik ciyaklaması: slipAngle, wheelSpin, locked; grounded 0 iken tamamen susar ---
    if (phys.grounded === 0) {
      this.tyreSquealGain.gain.setTargetAtTime(0, now, 0.025);
      this.tyreScrubGain.gain.setTargetAtTime(0, now, 0.025);
    } else {
      const absSlip = Math.abs(phys.slipAngle);
      // Lastik tutunma sınırına (~0,15 rad) yaklaşırken ötmeye başlar, kaydıkça bağırır
      // İki pedal da boşken eşik yükselir: gazı kesmek fren gibi ötmesin, ötme gerçek kaymaya kalsın
      const slipTerm = clamp((absSlip - 0.07 - 0.08 * phys.coasting) / 0.3, 0, 1) * clamp((speedMag - 2.5) / 10, 0, 1);
      const lockTerm = phys.locked ? clamp((speedMag - 1.5) / 11, 0, 1) * 0.92 : 0;
      const spinTerm = phys.wheelSpin * clamp(0.45 + speedMag / 22, 0.45, 1);

      const squealIntensity = clamp(Math.max(slipTerm, lockTerm, spinTerm * 0.85), 0, 1) * groundFactor * tarmacFactor;
      const scrubIntensity = clamp(Math.max(slipTerm * 0.7, lockTerm * 0.8, spinTerm), 0, 1) * groundFactor;

      // Kayma arttıkça lastik perdesi yumuşakça yükselir (kulak tırmalamadan)
      const pitchShift = clamp(speedMag / 38, 0, 1) * 140 + squealIntensity * 170 + spinTerm * 95;
      this.tyreBp1.frequency.setTargetAtTime(640 + pitchShift, now, 0.035);
      this.tyreTones.forEach((tone, i) =>
        tone.frequency.setTargetAtTime(i % 2 ? 905 + pitchShift * 1.4 : 610 + pitchShift, now, 0.05));
      this.tyreBp2.frequency.setTargetAtTime(1220 + pitchShift * 1.25, now, 0.035);
      this.tyreScrubBp.frequency.setTargetAtTime(290 + speedMag * 5.5 + spinTerm * 140, now, 0.035);

      this.tyreSquealGain.gain.setTargetAtTime(squealIntensity * TYRE_SQUEAL * cabinScale, now, 0.035);
      this.tyreScrubGain.gain.setTargetAtTime(scrubIntensity * TYRE_SCRUB * cabinScale, now, 0.035);
    }

    // --- Yol uğultusu ---
    const roadNorm = clamp(speedMag / 42, 0, 1.2);
    this.roadLp.frequency.setTargetAtTime(68 + roadNorm * 95, now, 0.05);
    this.roadGain.gain.setTargetAtTime(groundFactor * roadNorm * ROAD * (cameraMode === 2 ? 0.88 : 0.72), now, 0.05);

    // --- Rüzgâr: hızın karesiyle artar ---
    const windSpeedNorm = clamp(speedMag / 52, 0, 1.3);
    const windLevel = windSpeedNorm * windSpeedNorm * WIND * (cameraMode === 2 ? 0.58 : 1.0);
    this.windBp.frequency.setTargetAtTime(210 + windSpeedNorm * 440, now, 0.06);
    this.windGain.gain.setTargetAtTime(windLevel, now, 0.06);

    // --- Çim hışırtısı ---
    const grassLevel = phys.grounded > 0 && speedMag > 0.35
      ? phys.grassRatio * clamp(speedMag / 22, 0, 1.15) * GRASS * cabinScale
      : 0;
    this.grassBp.frequency.setTargetAtTime(680 + clamp(speedMag / 25, 0, 1) * 650, now, 0.045);
    this.grassGain.gain.setTargetAtTime(grassLevel, now, 0.045);
    const gravelLevel = phys.grounded > 0 ? phys.grassRatio * clamp((speedMag - 3) / 20, 0, 1) * GRAVEL * (cameraMode === 2 ? 1.25 : 1) : 0;
    this.gravelGain.gain.setTargetAtTime(gravelLevel, now, 0.06);

    // --- Zangırdama: içeride daha gürültülü ---
    this.rattleGain.gain.setTargetAtTime(phys.shake * RATTLE * (cameraMode === 2 ? 1.4 : 1), now, 0.08);

    // --- Çarpışma algılama (ani hız değişimi) ---
    this.updateCollision(dt, car, race);

    // --- Geri sayım bipleri ---
    this.updateCountdown(race);
  }

  private updateCollision(dt: number, car: Car, race: Race | null) {
    const p = car.physics.body.translation();
    const v = car.physics.body.linvel();
    if (this.impactCooldown > 0) this.impactCooldown -= dt;

    const resetContext = car !== this.prevCar || race !== this.prevRace || !this.hasPrevMotion || dt <= 0 || dt > 0.15;
    if (!resetContext) {
      const jumpDist = Math.hypot(p.x - this.prevPos.x, p.y - this.prevPos.y, p.z - this.prevPos.z);
      // Işınlanma/reset değilse gerçek hız değişimine bak
      if (jumpDist < 4.0 && this.impactCooldown <= 0) {
        const dv = Math.hypot(v.x - this.prevVel.x, v.y - this.prevVel.y, v.z - this.prevVel.z);
        if (dv > 2.4) {
          const severity = clamp((dv - 2.4) / 14, 0.12, 1.0);
          this.playImpact(severity);
          this.impactCooldown = 0.14;
        }
      }
    }

    this.prevCar = car;
    this.prevVel.set(v.x, v.y, v.z);
    this.prevPos.set(p.x, p.y, p.z);
    this.hasPrevMotion = true;
  }

  private playImpact(severity: number) {
    if (this.disposed) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dur = 0.14 + severity * 0.18;

    // 1) Gövde tok darbesi (alçalan düşük frekanslı osilatör)
    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thudOsc.type = 'triangle';
    thudOsc.frequency.setValueAtTime(115 + severity * 55, now);
    thudOsc.frequency.exponentialRampToValueAtTime(34, now + 0.11);

    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.linearRampToValueAtTime(0.4 * severity, now + 0.004);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    thudOsc.connect(thudGain);
    thudGain.connect(this.destination);
    this.counter?.add(2);
    thudOsc.onended = () => {
      thudOsc.disconnect();
      thudGain.disconnect();
      this.counter?.add(-2);
    };
    thudOsc.start(now);
    thudOsc.stop(now + dur + 0.01);

    // Sac çınlaması: birbirine uymayan üç ton, sertleştikçe uzar
    for (const [freq, level] of [[412, 0.1], [967, 0.07], [1730, 0.045]] as const) {
      playNote(ctx, this.destination, freq * (0.94 + Math.random() * 0.12), 0.002, 0.25 + severity * 0.55, level * severity, this.counter);
    }

    // 2) Tok metalik darbe (sıcak pembe gürültü + orta frekans rezonansları)
    const noise = ctx.createBufferSource();
    noise.buffer = this.pinkBuf;
    const metalGain = ctx.createGain();
    metalGain.gain.setValueAtTime(0.0001, now);
    metalGain.gain.linearRampToValueAtTime(5 * severity, now + 0.004);
    metalGain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.95);

    const freqs = [280, 640, 1180];
    const filters: BiquadFilterNode[] = [];
    for (const base of freqs) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = base * (0.9 + Math.random() * 0.2);
      bp.Q.value = 3.2 + severity * 1.8;
      noise.connect(bp);
      bp.connect(metalGain);
      filters.push(bp);
    }
    metalGain.connect(this.destination);
    const added = 2 + filters.length;
    this.counter?.add(added);

    noise.onended = () => {
      noise.disconnect();
      for (const f of filters) f.disconnect();
      metalGain.disconnect();
      this.counter?.add(-added);
    };
    noise.start(now, Math.random() * 1.2, dur + 0.01);
  }

  private updateCountdown(race: Race | null) {
    if (race !== this.prevRace) {
      this.prevRace = race;
      this.prevRaceState = race?.state ?? null;
      this.lastCountdownNum = -1;
    }
    if (!race) return;

    if (race.state === 'countdown') {
      const n = Math.ceil(-race.time);
      if (n >= 1 && n <= 3 && n !== this.lastCountdownNum) {
        this.lastCountdownNum = n;
        this.playBeep(440, 0.11, 0.11);
      }
    } else if (race.state === 'running' && this.prevRaceState === 'countdown') {
      // Start anında sıcak, uzun bip
      this.playBeep(660, 0.38, 0.14);
    } else if (race.state === 'finished' && this.prevRaceState === 'running') {
      this.playFinish(race.standings().indexOf(race.player) + 1);
    }
    this.prevRaceState = race.state;
  }

  /** Bitiş çizgisi: ilk üçe yükselen dört nota ve akor, ötekilere kısa iki nota */
  private playFinish(place: number) {
    const podium = place <= 3;
    const tune = podium ? [[523, 0], [659, 0.13], [784, 0.26], [1047, 0.42], [784, 0.42], [659, 0.42]] : [[523, 0], [659, 0.18]];
    for (const [freq, delay] of tune) {
      const last = delay === tune[tune.length - 1][1];
      playNote(this.ctx, this.destination, freq, delay, last ? 1.1 : 0.32, podium && last ? 0.19 : 0.26, this.counter);
    }
  }

  private playBeep(freq: number, duration: number, level: number) {
    if (this.disposed) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.008);
    gain.gain.setValueAtTime(level, now + Math.max(0.015, duration - 0.025));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.destination);
    this.counter?.add(2);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      this.counter?.add(-2);
    };
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.sources) {
      try { s.stop(); } catch { /* yoksay */ }
    }
    for (const l of this.lfos) {
      try { l.stop(); } catch { /* yoksay */ }
    }
    for (const n of this.nodes) {
      n.disconnect();
    }
    this.counter?.add(-this.nodes.length);
    this.nodes.length = 0;
    this.sources.length = 0;
    this.lfos.length = 0;
  }
}
