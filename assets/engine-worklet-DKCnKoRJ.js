/**
 * Gerçek zamanlı 4 zamanlı, sıralı 4 silindirli içten yanmalı motor sentezleyicisi.
 * Ateşleme sırası: 1-3-4-2 (her 180 krank derecesinde bir ateşleme; temel frekans = rpm / 30 Hz).
 *
 * Sıcak, organik, kulak yormayan egzoz/emme/mekanik modeli:
 * - Ham beyaz gürültü ve sert türevlendirici yok; filtrelenmiş sıcak yanma havası
 * - Her ateşlemede supap açılırken çıkan kısa basınç vuruşu (pulseEdge): gırtlağı ve orta frekansları o besler
 * - Geniş, doğal Q'lu rezonans formantları + 24 dB/oktav yumuşak düşük geçiren
 * - Sıfır dinamik bellek ayırma (process içinde), NaN/denormal korumalı.
 */

const FIRING_ORDER = [0, 2, 3, 1];
const MAX_PULSES = 12;
/** Darbe zarfları: yükselme, sönme, emilme yükselmesi, emilme sönmesi, gürültü, vuruş yükselmesi, vuruş sönmesi, supap */
const ENVELOPES = 8;
const DELAY_SIZE = 2048;
const DELAY_MASK = DELAY_SIZE - 1;
const TWO_PI = Math.PI * 2;
/** Gaz kesildikten sonra egzoz patlamalarının sönme süresi (s). Uzarsa araba motor freniyle duruyormuş gibi gelir. */
const POP_WINDOW = 0.45;
/** Egzozdan çıkan havanın hırıltısı (2-5 kHz) */
const RASP = 1.6;
/** Devir gezinmesinin payı */
const WANDER = 0.004;

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function flushDenormal(v) {
  return v > -1e-20 && v < 1e-20 ? 0 : v;
}

/** Tek biquad filtre katsayıları + durumu (tahsis yok) */
class Biquad {
  constructor() {
    this.b0 = 1; this.b1 = 0; this.b2 = 0;
    this.a1 = 0; this.a2 = 0;
    this.z1 = 0; this.z2 = 0;
  }

  setBandpass(freq, q, sr) {
    const f = clamp(freq, 20, sr * 0.42);
    const Q = Math.max(0.3, q);
    const w0 = (TWO_PI * f) / sr;
    const sinW = Math.sin(w0);
    const cosW = Math.cos(w0);
    const alpha = sinW / (2 * Q);
    const invA0 = 1 / (1 + alpha);
    this.b0 = alpha * invA0;
    this.b1 = 0;
    this.b2 = -alpha * invA0;
    this.a1 = -2 * cosW * invA0;
    this.a2 = (1 - alpha) * invA0;
  }

  setLowpass(freq, q, sr) {
    const f = clamp(freq, 25, sr * 0.42);
    const Q = Math.max(0.35, q);
    const w0 = (TWO_PI * f) / sr;
    const sinW = Math.sin(w0);
    const cosW = Math.cos(w0);
    const alpha = sinW / (2 * Q);
    const invA0 = 1 / (1 + alpha);
    const oneMinusCos = 1 - cosW;
    this.b0 = (oneMinusCos * 0.5) * invA0;
    this.b1 = oneMinusCos * invA0;
    this.b2 = this.b0;
    this.a1 = -2 * cosW * invA0;
    this.a2 = (1 - alpha) * invA0;
  }

  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = flushDenormal(this.b1 * x - this.a1 * y + this.z2);
    this.z2 = flushDenormal(this.b2 * x - this.a2 * y);
    return y;
  }
}

class EngineProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();

    const opts = (options && options.processorOptions) || {};
    this.sr = sampleRate;
    this.invSr = 1 / this.sr;
    this.alive = true;

    // Deterministik hızlı PRNG (xorshift32) + pembe/sıcak gürültü durumu
    this.rngState = ((opts.seed | 0) ^ 0x9e3779b9) || 0x12345678;
    this.pink0 = 0;
    this.pink1 = 0;
    this.pink2 = 0;
    this.warmNoiseLp = 0;
    this.lastWhite = 0;

    // Sabit silindir bazlı karakter farkları (1-3-4-2)
    this.cylAmpBase = new Float32Array([1.03, 0.96, 1.02, 0.98]);
    this.cylTimeBase = new Float32Array([0.0, 0.008, -0.006, 0.005]);

    // Aktif ateşleme darbe havuzu (sıfır bellek ayırma)
    this.pActive = new Uint8Array(MAX_PULSES);
    this.pAge = new Float32Array(MAX_PULSES);
    this.pAmp = new Float32Array(MAX_PULSES);
    this.pLife = new Float32Array(MAX_PULSES);
    this.pNoiseAmp = new Float32Array(MAX_PULSES);
    this.pValveAmp = new Float32Array(MAX_PULSES);
    this.pEdgeAmp = new Float32Array(MAX_PULSES);
    // Üstel zarflar: her örnekte Math.exp yerine sabit çarpanla söner (telefonda işlemciyi rahatlatır)
    this.env = Array.from({ length: ENVELOPES }, () => new Float64Array(MAX_PULSES));
    this.envMul = Array.from({ length: ENVELOPES }, () => new Float64Array(MAX_PULSES));
    this.pCursor = 0;

    // Egzoz gecikme hattı (manifold + boru yansıması)
    this.delayBuf = new Float32Array(DELAY_SIZE);
    this.delayWrite = 0;
    this.delayLpState = 0;

    // Egzoz rezonans filtreleri (4 formant) + 2 kademeli sıcak ton filtresi (24 dB/okt)
    this.resFilters = [new Biquad(), new Biquad(), new Biquad(), new Biquad()];
    this.resGains = new Float32Array([1.0, 0.8, 0.5, 0.2]);
    this.exhaustToneLp1 = new Biquad();
    this.exhaustToneLp2 = new Biquad();
    this.cabinLp = new Biquad();

    // Emme (intake) filtresi + darbe sönümü
    this.intakeBp = new Biquad();
    this.intakeEnv = 0;
    this.intakeMul = Math.exp(-this.invSr / 0.013);

    // Mekanik katman filtreleri (yumuşak, tiz sıyırmayan)
    this.valveBp = new Biquad();
    this.mechHissBp = new Biquad();
    this.whineLp = new Biquad();

    // Vites geçişi mekanik "klak"
    this.clunkEnv = 0;
    this.clunkRise = 0;
    this.clunkPhase1 = 0;
    this.clunkPhase2 = 0;
    this.clunkFreq1 = 195;
    this.clunkFreq2 = 620;

    // Egzoz çıtırtı/patlama (sıcak, tok overrun pop)
    this.popEnv = 0;
    this.popToneEnv = 0;
    this.popPhase = 0;
    this.popCooldown = 0;
    this.popBp = new Biquad();
    this.raspBp = new Biquad();

    // DC engelleyici
    this.dcPrevX = 0;
    this.dcPrevY = 0;
    this.dcR = 1 - (TWO_PI * 16) * this.invSr;

    // Krank fazı & ateşleme izleyici
    this.cyclePhase = 0;
    this.nextFireIdx = 0;
    this.nextFirePhase = 0.001;
    /** Ateşlemenin iki örnek arasında tam nerede olduğu (0..1 örnek): yuvarlanırsa yüksek devirde dijital hışırtı çıkar */
    this.fireLate = 0;
    this.limiterCount = 0;
    this.beltPhase = 0;
    this.gearWhinePhase = 0;
    this.diffWhinePhase = 0;

    // Yumuşatma katsayıları (~22 ms rpm/yük, ~15 ms kamera)
    this.smoothAlpha = 1 - Math.exp(-1 / (0.022 * this.sr));
    this.fastAlpha = 1 - Math.exp(-1 / (0.015 * this.sr));
    this.coeffCounter = 0;

    // Hedef ve yumuşatılmış çalışma parametreleri
    this.targetRpm = typeof opts.rpm === 'number' ? opts.rpm : 850;
    this.targetThrottle = typeof opts.throttle === 'number' ? opts.throttle : 0;
    this.targetSpeed = typeof opts.speed === 'number' ? opts.speed : 0;
    this.targetGear = typeof opts.gear === 'number' ? opts.gear : 1;
    this.targetLimiter = Boolean(opts.limiter);
    this.targetShifting = Boolean(opts.shifting);
    this.targetClutchSlip = typeof opts.clutchSlip === 'number' ? opts.clutchSlip : 0;
    this.targetPitchScale = typeof opts.pitchScale === 'number' ? opts.pitchScale : 1;

    this.targetExhaustMix = 1.0;
    this.targetIntakeMix = 0.6;
    this.targetMechMix = 0.45;
    this.targetCabinMuffle = 0.0;

    this.rpm = this.targetRpm;
    this.throttle = this.targetThrottle;
    this.prevThrottle = this.targetThrottle;
    this.liftOffEnergy = 0;
    /** Devrin kendiliğinden hafif gezinmesi (oran): sabit hızda bile iki saniye birbirinin aynısı olmaz */
    this.wander = 0;
    /** Egzoz hırıltısının açıklığı: her ateşlemede açılıp söner */
    this.raspEnv = 0;
    /** Gazın açık kaldığı son ana göre patlama hakkı (1 = az önce kesildi) */
    this.popWindow = 0;
    /** Vites geçişinde gazın kesilme oranı; yumuşatılır ki geçişte çıt sesi olmasın */
    this.shiftCut = this.targetShifting ? 0.9 : 0;
    this.speed = this.targetSpeed;
    this.clutchSlip = this.targetClutchSlip;
    this.pitchScale = this.targetPitchScale;
    this.lastResPitchScale = this.pitchScale;
    this.exhaustMix = this.targetExhaustMix;
    this.intakeMix = this.targetIntakeMix;
    this.mechMix = this.targetMechMix;
    this.cabinMuffle = this.targetCabinMuffle;

    this.profile = {
      idleRpm: 850,
      limitRpm: 6200,
      camOpenRpm: 3200,
      irregularity: 0.65,
      pulseAttackMs: 0.7,
      pulseDecayMs: 5.5,
      combustNoise: 0.22,
      pulseEdge: 1.2,
      pulseEdgeMs: 0.6,
      exhaustDelayMs: 8.2,
      exhaustFeedback: 0.34,
      exhaustDamping: 0.55,
      resonances: [
        { freq: 105, q: 1.7, gain: 0.85 },
        { freq: 240, q: 1.8, gain: 1.15 },
        { freq: 600, q: 1.8, gain: 0.95 },
        { freq: 1100, q: 1.6, gain: 0.28 },
      ],
      exhaustCutoffMin: 520,
      exhaustCutoffMax: 1850,
      saturation: 1.55,
      intakeLevel: 0.45,
      intakeFreqMin: 320,
      intakeFreqMax: 920,
      intakeQ: 1.35,
      valveTick: 0.08,
      valveFreq: 1650,
      beltWhir: 0.025,
      mechHiss: 0.03,
      overrunRumble: 0.65,
      popRate: 0.32,
      popIntensity: 0.42,
      firstGearWhine: 0.06,
      diffWhine: 0.07,
      straightCutWhine: 0.0,
      shiftClunkGain: 0.36,
      shiftClunkPitch: 1.0,
      outputGain: 0.52,
    };

    if (opts.profile) {
      this.applyProfile(opts.profile);
    }

    this.valveBp.setBandpass(this.profile.valveFreq, 1.45, this.sr);
    this.mechHissBp.setBandpass(1850, 0.9, this.sr);
    this.whineLp.setLowpass(1600, 0.7, this.sr);
    this.popBp.setBandpass(230, 1.2, this.sr);
    this.raspMul = Math.exp(-this.invSr / 0.0022);
    this.popWindowMul = Math.exp(-this.invSr / POP_WINDOW);
    this.updateDynamicFilters();
    this.scheduleNextFire(0);

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'stop') {
        this.alive = false;
        return;
      }
      if (msg.type === 'profile' && msg.profile) {
        this.applyProfile(msg.profile);
        return;
      }
      if (msg.type === 'clunk') {
        this.triggerClunk(typeof msg.intensity === 'number' ? msg.intensity : 1);
        return;
      }
      if (msg.type === 'state') {
        if (Number.isFinite(msg.rpm)) this.targetRpm = clamp(msg.rpm, 250, 12000);
        if (Number.isFinite(msg.throttle)) this.targetThrottle = clamp(msg.throttle, 0, 1);
        if (Number.isFinite(msg.speed)) this.targetSpeed = clamp(msg.speed, -60, 120);
        if (Number.isFinite(msg.gear)) this.targetGear = msg.gear;
        if (typeof msg.limiter === 'boolean') this.targetLimiter = msg.limiter;
        if (typeof msg.shifting === 'boolean') {
          if (msg.shifting && !this.targetShifting) {
            this.triggerClunk(1.0);
          }
          this.targetShifting = msg.shifting;
        }
        if (Number.isFinite(msg.clutchSlip)) this.targetClutchSlip = clamp(msg.clutchSlip, 0, 1);
        if (Number.isFinite(msg.pitchScale)) this.targetPitchScale = clamp(msg.pitchScale, 0.75, 1.3);
        if (typeof msg.cameraMode === 'number') {
          this.setCameraMix(msg.cameraMode);
        }
        if (msg.snap) {
          this.rpm = this.targetRpm;
          this.throttle = this.targetThrottle;
          this.speed = this.targetSpeed;
          this.clutchSlip = this.targetClutchSlip;
          this.pitchScale = this.targetPitchScale;
          this.exhaustMix = this.targetExhaustMix;
          this.intakeMix = this.targetIntakeMix;
          this.mechMix = this.targetMechMix;
          this.cabinMuffle = this.targetCabinMuffle;
          this.updateDynamicFilters();
        }
      }
    };
  }

  rand() {
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return ((x >>> 0) * 2.3283064365386963e-10) * 2 - 1;
  }

  rand01() {
    return (this.rand() + 1) * 0.5;
  }

  /** Yumuşak pembe/sıcak gürültü: kulak tırmalayan cızırtı üretmez */
  nextWarmNoise() {
    const w = this.rand();
    this.lastWhite = w;
    this.pink0 = flushDenormal(0.992 * this.pink0 + w * 0.095);
    this.pink1 = flushDenormal(0.96 * this.pink1 + w * 0.19);
    this.pink2 = flushDenormal(0.82 * this.pink2 + w * 0.34);
    const pink = (this.pink0 + this.pink1 + this.pink2) * 0.48;
    this.warmNoiseLp = flushDenormal(this.warmNoiseLp + (pink - this.warmNoiseLp) * 0.22);
    return this.warmNoiseLp;
  }

  setCameraMix(mode) {
    if (mode === 2) {
      // Kokpit: egzozu sıcak biçimde boğ, emme ve mekaniği öne çıkar
      this.targetExhaustMix = 0.64;
      this.targetIntakeMix = 1.12;
      this.targetMechMix = 1.2;
      this.targetCabinMuffle = 1.0;
    } else if (mode === 1) {
      // Kaput: emme baskın
      this.targetExhaustMix = 0.86;
      this.targetIntakeMix = 1.38;
      this.targetMechMix = 0.92;
      this.targetCabinMuffle = 0.18;
    } else {
      // Takip: egzoz baskın, sıcak ve dolgun
      this.targetExhaustMix = 1.18;
      this.targetIntakeMix = 0.52;
      this.targetMechMix = 0.38;
      this.targetCabinMuffle = 0.0;
    }
  }

  applyProfile(p) {
    const dst = this.profile;
    for (const k in dst) {
      if (k === 'resonances') continue;
      if (typeof p[k] === 'number' && Number.isFinite(p[k])) {
        dst[k] = p[k];
      }
    }
    if (Array.isArray(p.resonances)) {
      for (let i = 0; i < 4; i++) {
        const r = p.resonances[i];
        if (r) {
          dst.resonances[i] = {
            freq: Number.isFinite(r.freq) ? r.freq : dst.resonances[i].freq,
            q: Number.isFinite(r.q) ? r.q : dst.resonances[i].q,
            gain: Number.isFinite(r.gain) ? r.gain : dst.resonances[i].gain,
          };
        } else {
          dst.resonances[i] = { freq: 500, q: 1.5, gain: 0 };
        }
      }
    }

    const irr = clamp(dst.irregularity, 0, 1.5);
    this.cylAmpBase[0] = 1 + 0.032 * irr;
    this.cylAmpBase[1] = 1 - 0.045 * irr;
    this.cylAmpBase[2] = 1 + 0.025 * irr;
    this.cylAmpBase[3] = 1 - 0.028 * irr;
    this.cylTimeBase[0] = 0.0;
    this.cylTimeBase[1] = 0.0055 * irr;
    this.cylTimeBase[2] = -0.0042 * irr;
    this.cylTimeBase[3] = 0.0038 * irr;

    this.valveBp.setBandpass(clamp(dst.valveFreq, 900, 2200), 1.45, this.sr);
    this.updateResonanceFilters();
    this.updateDynamicFilters();
  }

  updateResonanceFilters() {
    const res = this.profile.resonances;
    const pScale = this.pitchScale;
    for (let i = 0; i < 4; i++) {
      this.resFilters[i].setBandpass(res[i].freq * pScale, Math.min(2.3, res[i].q), this.sr);
      this.resGains[i] = res[i].gain;
    }
  }

  updateDynamicFilters() {
    const P = this.profile;
    const rpmNorm = clamp((this.rpm - P.idleRpm) / Math.max(500, P.limitRpm - P.idleRpm), 0, 1.1);
    const load = this.throttle * (1 - this.shiftCut);
    const camOpen = clamp((this.rpm - P.camOpenRpm) / Math.max(600, P.limitRpm - P.camOpenRpm), 0, 1);

    // Gaz kesilince tını koyulaşır; tam gaz yüksek devirde pürüzsüzce açılır (asla tiz cızırtıya kaçmaz)
    const overrunDark = (1 - load) * rpmNorm * 0.48;
    const openFactor = clamp(0.16 + load * 0.52 + rpmNorm * 0.30 + camOpen * 0.28 - overrunDark, 0.05, 1.15);
    const exCutoff = clamp(P.exhaustCutoffMin + (P.exhaustCutoffMax - P.exhaustCutoffMin) * openFactor, 220, 3400) * 1.22;
    this.raspBp.setBandpass(clamp(P.exhaustCutoffMax * 1.35, 1900, 3600), 0.6, this.sr);
    this.exhaustToneLp1.setLowpass(exCutoff, 0.72, this.sr);
    this.exhaustToneLp2.setLowpass(exCutoff * 1.32, 0.68, this.sr);

    // Kokpit boğması: sıcak kabin yalıtımı (~680 Hz)
    const cabinFreq = 5200 - this.cabinMuffle * 4500;
    this.cabinLp.setLowpass(cabinFreq, 0.68, this.sr);

    // Emme: gazla açılan sıcak bant geçiren
    const inFreq = clamp(
      P.intakeFreqMin + (P.intakeFreqMax - P.intakeFreqMin) * clamp(load * 0.65 + rpmNorm * 0.42 + camOpen * 0.2, 0, 1.05),
      180,
      1950,
    );
    this.intakeBp.setBandpass(inFreq * this.pitchScale, clamp(P.intakeQ, 0.9, 1.75), this.sr);

    if (Math.abs(this.pitchScale - this.lastResPitchScale) > 0.002) {
      this.lastResPitchScale = this.pitchScale;
      this.updateResonanceFilters();
    }
  }

  triggerClunk(intensity) {
    const P = this.profile;
    this.clunkEnv = clamp(intensity * P.shiftClunkGain, 0, 0.95);
    this.clunkRise = 0;
    this.clunkPhase1 = this.clunkPhase2 = 0;
    this.clunkFreq1 = 185 * P.shiftClunkPitch * (0.95 + this.rand01() * 0.1);
    this.clunkFreq2 = 580 * P.shiftClunkPitch * (0.95 + this.rand01() * 0.1);
  }

  triggerPop(strength) {
    this.popEnv = clamp(strength, 0.15, 0.95);
    this.popToneEnv = this.popEnv;
    this.popPhase = 0;
    const f = 140 + this.rand01() * 210;
    this.popBp.setBandpass(f, 1.15, this.sr);
  }

  scheduleNextFire(idx) {
    const cyl = FIRING_ORDER[idx];
    const P = this.profile;
    const rpmNorm = clamp((this.rpm - P.idleRpm) / Math.max(500, P.limitRpm - P.idleRpm), 0, 1);
    const load = this.throttle * (1 - this.shiftCut);
    const idleFactor = 1 - rpmNorm * 0.72;
    const decelFactor = (1 - load) * rpmNorm * 0.35;
    const jitterScale = (0.0022 * idleFactor + 0.0012 * decelFactor) * P.irregularity;
    let ph = idx * 0.25 + this.cylTimeBase[cyl] * (0.45 + 0.55 * idleFactor) + this.rand() * jitterScale;
    if (ph < 0) ph += 1;
    if (ph >= 1) ph -= 1;
    this.nextFirePhase = ph;
  }

  spawnCombustionPulse(idx) {
    const P = this.profile;
    const cyl = FIRING_ORDER[idx];

    // Devir kesici: belirgin ve tok "ta-ta-ta" (~16-21 Hz)
    if (this.targetLimiter) {
      this.limiterCount = (this.limiterCount + 1) % 11;
      if (this.limiterCount >= 7) {
        this.startPulse(0.05, 0.0009, 0.003, 0.03, 0.002, 0, P.valveTick * 0.55);
        return;
      }
    } else {
      this.limiterCount = 0;
    }

    const rpmNorm = clamp((this.rpm - P.idleRpm) / Math.max(500, P.limitRpm - P.idleRpm), 0, 1.1);
    const effThrottle = this.throttle * (1 - this.shiftCut);
    const load = clamp(effThrottle + this.clutchSlip * 0.22, 0, 1);
    const overrun = (1 - effThrottle) * rpmNorm;

    const idleFactor = 1 - rpmNorm * 0.65;
    const ampJitter = 1 + this.rand() * (0.045 * idleFactor + 0.055 * overrun) * P.irregularity;
    const cylGain = this.cylAmpBase[cyl] * ampJitter;

    const firePeriod = 30 / Math.max(300, this.rpm * this.pitchScale);
    const baseAttack = P.pulseAttackMs * 0.001;
    const baseDecay = P.pulseDecayMs * 0.001;
    const attack = clamp(Math.min(baseAttack, firePeriod * 0.20), 0.00035, 0.0028);
    const decayScale = (1.14 - load * 0.22) * (1 + overrun * 0.28);
    const decay = clamp(Math.min(baseDecay * decayScale, firePeriod * 0.72), 0.0016, 0.019);

    const baseAmp = 0.2 + load * 0.5 + overrun * P.overrunRumble * 0.12;
    const camBoost = 1 + clamp((this.rpm - P.camOpenRpm) / Math.max(600, P.limitRpm - P.camOpenRpm), 0, 1) * 0.2;

    // Vuruş ateşlemeden ateşlemeye biraz değişir: eski karbüratörlü motorun canlılığı burada
    const edge = P.pulseEdge * (0.34 + load * 0.66) * cylGain * camBoost * (1 + this.rand() * 0.16 * P.irregularity);
    this.startPulse(
      baseAmp * cylGain * camBoost, attack, decay,
      P.combustNoise * (0.28 + load * 0.85) * cylGain, Math.min(decay * 0.55, 0.0045),
      edge, P.valveTick * (0.65 + rpmNorm * 0.55) * (0.9 + this.rand01() * 0.2),
    );
    this.intakeEnv = Math.min(1.2, this.intakeEnv + (0.14 + load * 0.9) * cylGain * 0.5);
    this.raspEnv = Math.min(1.6, this.raspEnv + (0.12 + load * 0.88) * cylGain * camBoost);
  }

  startPulse(amp, attack, decay, noiseAmp, noiseDecay, edgeAmp, valveAmp) {
    const slot = this.pCursor;
    this.pCursor = (this.pCursor + 1) % MAX_PULSES;
    this.pActive[slot] = 1;
    this.pAge[slot] = this.fireLate * this.invSr;
    this.pLife[slot] = decay * 7.5;
    this.pAmp[slot] = amp;
    this.pNoiseAmp[slot] = noiseAmp;
    this.pEdgeAmp[slot] = edgeAmp;
    this.pValveAmp[slot] = valveAmp;
    const edgeDecay = clamp(this.profile.pulseEdgeMs, 0.1, 2) * 0.001;
    this.setEnvelope(0, slot, attack);
    this.setEnvelope(1, slot, decay);
    this.setEnvelope(2, slot, attack * 3.4);
    this.setEnvelope(3, slot, decay * 1.9);
    this.setEnvelope(4, slot, noiseDecay);
    this.setEnvelope(5, slot, edgeDecay * 0.3);
    this.setEnvelope(6, slot, edgeDecay);
    this.setEnvelope(7, slot, 0.00045);
  }

  setEnvelope(i, slot, tau) {
    this.env[i][slot] = Math.exp((-this.fireLate * this.invSr) / tau);
    this.envMul[i][slot] = Math.exp(-this.invSr / tau);
  }

  process(_inputs, outputs) {
    if (!this.alive) return false;
    const outCh = outputs[0] && outputs[0][0];
    if (!outCh) return true;

    const len = outCh.length;
    const sr = this.sr;
    const invSr = this.invSr;
    const P = this.profile;
    const sA = this.smoothAlpha;
    const fA = this.fastAlpha;

    const delaySamples = clamp((P.exhaustDelayMs * 0.001 * sr) / this.pitchScale, 8, DELAY_SIZE - 4);
    const dInt = delaySamples | 0;
    const dFrac = delaySamples - dInt;
    const fb = clamp(P.exhaustFeedback, 0, 0.58);
    const fbLp = clamp(P.exhaustDamping, 0.15, 0.92);
    const satDrive = clamp(P.saturation, 0.4, 2.8);
    const invTanhDrive = 1 / Math.tanh(satDrive);

    const gear = this.targetGear;
    const [eRise, eFall, eRar1, eRar2, eNoise, eEdge1, eEdge2, eValve] = this.env;
    const [mRise, mFall, mRar1, mRar2, mNoise, mEdge1, mEdge2, mValve] = this.envMul;
    const shiftTarget = this.targetShifting ? 0.9 : 0;

    const lowGearFactor = gear === 1 ? 1.0 : gear === -1 ? 1.25 : 0.0;

    for (let i = 0; i < len; i++) {
      this.rpm += (this.targetRpm - this.rpm) * sA;
      this.throttle += (this.targetThrottle - this.throttle) * sA;
      this.speed += (this.targetSpeed - this.speed) * sA;
      this.clutchSlip += (this.targetClutchSlip - this.clutchSlip) * sA;
      this.pitchScale += (this.targetPitchScale - this.pitchScale) * sA;
      this.exhaustMix += (this.targetExhaustMix - this.exhaustMix) * fA;
      this.intakeMix += (this.targetIntakeMix - this.intakeMix) * fA;
      this.mechMix += (this.targetMechMix - this.mechMix) * fA;
      this.cabinMuffle += (this.targetCabinMuffle - this.cabinMuffle) * fA;

      this.shiftCut += (shiftTarget - this.shiftCut) * fA;

      const dThr = this.prevThrottle - this.throttle;
      this.prevThrottle = this.throttle;
      if (this.throttle > 0.3) this.popWindow = 1;
      else this.popWindow *= this.popWindowMul;
      if (dThr > 0.0004) {
        this.liftOffEnergy = Math.min(1.5, this.liftOffEnergy + dThr * 14);
      } else {
        this.liftOffEnergy *= 0.9997;
      }

      if ((this.coeffCounter++ & 31) === 0) {
        this.updateDynamicFilters();
        // Yaklaşık 2 Hz'lik yumuşak rastgele yürüyüş; irregularity büyüdükçe artar
        this.wander += (this.rand() * WANDER * 9 * P.irregularity - this.wander) * 0.008;
      }

      const effRpm = this.rpm * this.pitchScale * (1 + this.wander);
      const rpmNorm = clamp((this.rpm - P.idleRpm) / Math.max(500, P.limitRpm - P.idleRpm), 0, 1.15);
      const effThrottle = this.throttle * (1 - this.shiftCut);
      const load = clamp(effThrottle + this.clutchSlip * 0.22, 0, 1);

      // --- 1) Krank fazı ilerletme (temel frekans = effRpm / 30 Hz) ---
      const prevPhase = this.cyclePhase;
      const phaseInc = (effRpm / 120) * invSr;
      let nextPhase = prevPhase + phaseInc;
      const wrapped = nextPhase >= 1;
      if (wrapped) nextPhase -= 1;
      this.cyclePhase = nextPhase;

      const targetPh = this.nextFirePhase;
      let fired = false;
      if (!wrapped) {
        fired = prevPhase <= targetPh && nextPhase > targetPh;
      } else {
        fired = targetPh >= prevPhase || targetPh < nextPhase;
      }
      if (fired) {
        let past = nextPhase - targetPh;
        if (past < 0) past += 1;
        this.fireLate = clamp(past / phaseInc, 0, 1);
        this.spawnCombustionPulse(this.nextFireIdx);
        this.nextFireIdx = (this.nextFireIdx + 1) & 3;
        this.scheduleNextFire(this.nextFireIdx);
      }

      // --- 2) Aktif ateşleme darbeleri (sıcak pembe gürültü + yumuşak basınç dalgası) ---
      let pulseSum = 0;
      let valveSum = 0;
      const warmNoise = this.nextWarmNoise();
      const white = this.lastWhite;

      for (let s = 0; s < MAX_PULSES; s++) {
        if (!this.pActive[s]) continue;
        const t = this.pAge[s];
        if (t > this.pLife[s]) {
          this.pActive[s] = 0;
          continue;
        }
        const pressure = ((1 - eRise[s]) * eFall[s] - 0.38 * (1 - eRar1[s]) * eRar2[s]) * 2.45;
        pulseSum += this.pAmp[s] * pressure + this.pNoiseAmp[s] * eNoise[s] * warmNoise * 1.8 +
          this.pEdgeAmp[s] * (eEdge2[s] - eEdge1[s]) * (1 + warmNoise * 1.5);
        if (t < 0.0016) valveSum += this.pValveAmp[s] * eValve[s] * warmNoise;

        eRise[s] *= mRise[s];
        eFall[s] *= mFall[s];
        eRar1[s] *= mRar1[s];
        eRar2[s] *= mRar2[s];
        eNoise[s] *= mNoise[s];
        eEdge1[s] *= mEdge1[s];
        eEdge2[s] *= mEdge2[s];
        eValve[s] *= mValve[s];
        this.pAge[s] = t + invSr;
      }

      // Doğal gövde harmonikleri (yalnızca sıcak 0.5x, 1x, 2x, 3x — tiz vızıltı yapan 5x/6x yok!)
      const fireRad = nextPhase * 4 * TWO_PI;
      const overrun = (1 - effThrottle) * rpmNorm;
      const camOpen = clamp((this.rpm - P.camOpenRpm) / Math.max(600, P.limitRpm - P.camOpenRpm), 0, 1);
      const bodyGrowl = (0.22 + load * 0.78) * (0.4 + P.combustNoise * 0.7 + camOpen * 0.45);
      const crankBody =
        Math.sin(fireRad) * (0.10 + load * 0.07 + overrun * P.overrunRumble * 0.10) +
        Math.sin(fireRad * 2 + 0.35) * (0.11 + bodyGrowl * 0.14) +
        Math.sin(fireRad * 3 + 0.8) * (bodyGrowl * 0.10) +
        Math.sin(fireRad * 0.5) * (0.06 + overrun * P.overrunRumble * 0.15) * P.irregularity;

      const rawExhaust = pulseSum + crankBody;

      // --- 3) Egzoz geri beslemeli gecikme hattı (manifold + boru yansıması) ---
      const readPos = (this.delayWrite - dInt + DELAY_SIZE) & DELAY_MASK;
      const readPrev = (readPos - 1 + DELAY_SIZE) & DELAY_MASK;
      const delayed = this.delayBuf[readPos] * (1 - dFrac) + this.delayBuf[readPrev] * dFrac;
      this.delayLpState = flushDenormal(this.delayLpState + (delayed - this.delayLpState) * (1 - fbLp));
      const pipeIn = rawExhaust + this.delayLpState * fb;
      this.delayBuf[this.delayWrite] = flushDenormal(clamp(pipeIn, -3.5, 3.5));
      this.delayWrite = (this.delayWrite + 1) & DELAY_MASK;

      // --- 4) 3-4 rezonans formant filtresi (geniş ve sıcak Q) ---
      let resSum = pipeIn * 0.28;
      resSum += this.resFilters[0].process(pipeIn) * this.resGains[0];
      resSum += this.resFilters[1].process(pipeIn) * this.resGains[1];
      resSum += this.resFilters[2].process(pipeIn) * this.resGains[2];
      if (this.resGains[3] > 0.001) {
        resSum += this.resFilters[3].process(pipeIn) * this.resGains[3];
      }

      // Gaz kesmede tok egzoz çıtırtı/patlaması
      if (this.popCooldown > 0) {
        this.popCooldown -= invSr;
      } else if (P.popRate > 0.01 && effThrottle < 0.08 && this.popWindow > 0.05 && this.rpm > P.idleRpm * 1.55) {
        const popProb = P.popRate * (0.45 + this.liftOffEnergy * 2.0) * this.popWindow * rpmNorm * 5.2 * invSr;
        if (this.rand01() < popProb) {
          this.triggerPop(P.popIntensity * (0.55 + this.rand01() * 0.55));
          this.popCooldown = 0.055 + this.rand01() * (0.2 / Math.max(0.25, P.popRate));
        }
      }

      let popSig = 0;
      if (this.popEnv > 0.0005) {
        this.popPhase += 110 * invSr;
        const popBurst = this.popBp.process(warmNoise * this.popEnv * 2.4) + Math.sin(this.popPhase * TWO_PI) * this.popToneEnv * 0.65;
        popSig = popBurst * 0.72;
        this.popEnv *= Math.exp(-invSr / 0.016);
        this.popToneEnv *= Math.exp(-invSr / 0.026);
      }

      // Yumuşak doyum (tanh) + 24 dB/oktav 2 kademeli sıcak alçak geçiren + kokpit boğması
      const exSaturated = Math.tanh((resSum + popSig) * satDrive) * invTanhDrive;
      // Üstüne borudan çıkan havanın hırıltısı: ateşlemeyle açılıp kapanır, sesi kapalı kutudan çıkarır
      this.raspEnv *= this.raspMul;
      const rasp = this.raspBp.process(white * this.raspEnv) * P.combustNoise * (0.25 + 0.75 * rpmNorm) * RASP;
      const exShaped = this.exhaustToneLp2.process(this.exhaustToneLp1.process(exSaturated)) + rasp;
      const exFinal = this.cabinMuffle > 0.02
        ? exShaped * (1 - this.cabinMuffle * 0.74) + this.cabinLp.process(exShaped) * (this.cabinMuffle * 0.74)
        : exShaped;

      // --- 5) Emme katmanı (sıcak hava akışı + dolgun emiş darbesi) ---
      this.intakeEnv = flushDenormal(this.intakeEnv * this.intakeMul);
      const intakeSrc =
        (this.intakeEnv * 0.5 + 0.25 * load) * warmNoise * 1.6 +
        Math.sin(fireRad * 0.5 + 1.1) * (0.16 + load * 0.30);
      const intakeSig = this.intakeBp.process(intakeSrc) * P.intakeLevel * (0.18 + load * 0.92);

      // --- 6) Mekanik katman (yumuşak, abartısız doku) ---
      const valveSig = this.valveBp.process(valveSum) * 1.3;

      this.beltPhase = (this.beltPhase + (effRpm * 0.048) * invSr) % 1;
      const beltSig = Math.sin(this.beltPhase * TWO_PI) * P.beltWhir * (0.2 + rpmNorm * 0.8);

      const hissSig = this.mechHissBp.process(warmNoise) * P.mechHiss * (0.1 + rpmNorm * rpmNorm * 0.9);

      const absSpeed = Math.abs(this.speed);
      let whineRaw = 0;
      if (absSpeed > 0.5) {
        const speedNorm = clamp(absSpeed / 48, 0, 1.2);
        const whineLoad = 0.3 + load * 0.7;
        const gLevel = P.firstGearWhine * lowGearFactor + P.straightCutWhine;
        if (gLevel > 0.001) {
          const gFreq = clamp((180 + absSpeed * (gear === 1 || gear === -1 ? 30 : 21)) * this.pitchScale, 140, 1800);
          this.gearWhinePhase = (this.gearWhinePhase + gFreq * invSr) % 1;
          whineRaw += Math.sin(this.gearWhinePhase * TWO_PI) * gLevel * speedNorm * whineLoad * 0.22;
        }
        if (P.diffWhine > 0.001) {
          const dFreq = clamp((145 + absSpeed * 12.5) * this.pitchScale, 120, 1250);
          this.diffWhinePhase = (this.diffWhinePhase + dFreq * invSr) % 1;
          whineRaw += Math.sin(this.diffWhinePhase * TWO_PI) * P.diffWhine * speedNorm * (0.3 + load * 0.7) * 0.18;
        }
      }
      const whineSig = this.whineLp.process(whineRaw);

      let clunkSig = 0;
      if (this.clunkEnv > 0.0005) {
        this.clunkPhase1 += this.clunkFreq1 * invSr;
        this.clunkPhase2 += this.clunkFreq2 * invSr;
        this.clunkRise = Math.min(1, this.clunkRise + invSr / 0.0015);
        clunkSig = (
          Math.sin(this.clunkPhase1 * TWO_PI) * 0.65 +
          Math.sin(this.clunkPhase2 * TWO_PI) * 0.25 +
          warmNoise * 0.35
        ) * this.clunkEnv * this.clunkRise * 0.45;
        this.clunkEnv *= Math.exp(-invSr / 0.02);
      }

      const mechSig = valveSig + beltSig + hissSig + whineSig + clunkSig;

      // --- 7) Kamera karışımı + DC engelleyici + yumuşak koruma ---
      const mixed = (exFinal * this.exhaustMix * (1 - overrun * 0.25) + intakeSig * this.intakeMix + mechSig * this.mechMix) * P.outputGain;

      const dcOut = flushDenormal(mixed - this.dcPrevX + this.dcR * this.dcPrevY);
      this.dcPrevX = mixed;
      this.dcPrevY = dcOut;

      let sample = Math.tanh(dcOut * 0.98) * 0.9;
      if (!Number.isFinite(sample)) sample = 0;
      outCh[i] = sample;
    }

    return true;
  }
}

registerProcessor('engine-processor', EngineProcessor);
