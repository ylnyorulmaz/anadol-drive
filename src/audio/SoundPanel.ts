import { carsConfig } from '../carsConfig';
import { cloneProfile, ENGINE_PROFILES, type EngineProfile } from './engineProfiles';
import { EngineVoice } from './EngineVoice';
import workletUrl from './engine-worklet.js?url';

interface SliderDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  get: (p: EngineProfile) => number;
  set: (p: EngineProfile, v: number) => void;
}

const SLIDERS: SliderDef[] = [
  { key: 'irregularity', label: 'Rölanti düzensizliği', min: 0, max: 1.5, step: 0.02, get: (p) => p.irregularity, set: (p, v) => { p.irregularity = v; } },
  { key: 'pulseAttackMs', label: 'Darbe yükselme (ms)', min: 0.15, max: 2.0, step: 0.02, get: (p) => p.pulseAttackMs, set: (p, v) => { p.pulseAttackMs = v; } },
  { key: 'pulseDecayMs', label: 'Darbe sönme (ms)', min: 1.5, max: 12.0, step: 0.1, get: (p) => p.pulseDecayMs, set: (p, v) => { p.pulseDecayMs = v; } },
  { key: 'combustNoise', label: 'Yanma gürültüsü', min: 0, max: 1.0, step: 0.02, get: (p) => p.combustNoise, set: (p, v) => { p.combustNoise = v; } },
  { key: 'pulseEdge', label: 'Supap vuruşu (gırtlak)', min: 0, max: 4, step: 0.05, get: (p) => p.pulseEdge, set: (p, v) => { p.pulseEdge = v; } },
  { key: 'pulseEdgeMs', label: 'Vuruş süresi (ms)', min: 0.15, max: 1.5, step: 0.05, get: (p) => p.pulseEdgeMs, set: (p, v) => { p.pulseEdgeMs = v; } },
  { key: 'exhaustDelayMs', label: 'Egzoz boru gecikmesi (ms)', min: 3.0, max: 18.0, step: 0.2, get: (p) => p.exhaustDelayMs, set: (p, v) => { p.exhaustDelayMs = v; } },
  { key: 'exhaustFeedback', label: 'Egzoz geri besleme', min: 0, max: 0.65, step: 0.01, get: (p) => p.exhaustFeedback, set: (p, v) => { p.exhaustFeedback = v; } },
  { key: 'exhaustDamping', label: 'Egzoz boru sönümü', min: 0.05, max: 0.9, step: 0.02, get: (p) => p.exhaustDamping, set: (p, v) => { p.exhaustDamping = v; } },
  { key: 'saturation', label: 'Egzoz doyumu (tanh)', min: 0.5, max: 6.0, step: 0.05, get: (p) => p.saturation, set: (p, v) => { p.saturation = v; } },
  { key: 'exhaustCutoffMin', label: 'Egzoz LP alt (Hz)', min: 250, max: 2200, step: 20, get: (p) => p.exhaustCutoffMin, set: (p, v) => { p.exhaustCutoffMin = v; } },
  { key: 'exhaustCutoffMax', label: 'Egzoz LP üst (Hz)', min: 800, max: 7000, step: 50, get: (p) => p.exhaustCutoffMax, set: (p, v) => { p.exhaustCutoffMax = v; } },
  { key: 'r0f', label: 'Rezonans 1 (Hz)', min: 50, max: 260, step: 2, get: (p) => p.resonances[0].freq, set: (p, v) => { p.resonances[0].freq = v; } },
  { key: 'r1f', label: 'Rezonans 2 (Hz)', min: 120, max: 550, step: 5, get: (p) => p.resonances[1].freq, set: (p, v) => { p.resonances[1].freq = v; } },
  { key: 'r2f', label: 'Rezonans 3 (Hz)', min: 250, max: 1400, step: 10, get: (p) => p.resonances[2].freq, set: (p, v) => { p.resonances[2].freq = v; } },
  { key: 'r3f', label: 'Rezonans 4 (Hz)', min: 500, max: 2800, step: 20, get: (p) => p.resonances[3].freq, set: (p, v) => { p.resonances[3].freq = v; } },
  { key: 'intakeLevel', label: 'Emme seviyesi', min: 0, max: 1.5, step: 0.02, get: (p) => p.intakeLevel, set: (p, v) => { p.intakeLevel = v; } },
  { key: 'intakeFreqMax', label: 'Emme üst frekans (Hz)', min: 400, max: 3200, step: 25, get: (p) => p.intakeFreqMax, set: (p, v) => { p.intakeFreqMax = v; } },
  { key: 'valveTick', label: 'Supap tıkırtısı', min: 0, max: 0.9, step: 0.02, get: (p) => p.valveTick, set: (p, v) => { p.valveTick = v; } },
  { key: 'overrunRumble', label: 'Motor freni homurtusu', min: 0, max: 1.2, step: 0.02, get: (p) => p.overrunRumble, set: (p, v) => { p.overrunRumble = v; } },
  { key: 'popRate', label: 'Gaz kesme patlama sıklığı', min: 0, max: 1.5, step: 0.02, get: (p) => p.popRate, set: (p, v) => { p.popRate = v; } },
  { key: 'popIntensity', label: 'Patlama şiddeti', min: 0, max: 1.2, step: 0.02, get: (p) => p.popIntensity, set: (p, v) => { p.popIntensity = v; } },
  { key: 'straightCutWhine', label: 'Düz dişli iniltisi', min: 0, max: 1.0, step: 0.02, get: (p) => p.straightCutWhine, set: (p, v) => { p.straightCutWhine = v; } },
  { key: 'outputGain', label: 'Çıkış kazancı', min: 0.15, max: 0.85, step: 0.01, get: (p) => p.outputGain, set: (p, v) => { p.outputGain = v; } },
];

/**
 * Yalnızca geliştirme modunda `?sounds` ile açılan canlı motor sesi ayar ve test paneli.
 */
export class SoundPanel {
  private root: HTMLDivElement;
  private ctx: AudioContext | null = null;
  private voice: EngineVoice | null = null;
  private profiles = new Map<string, EngineProfile>();
  private currentId = carsConfig[0].id;
  private rpm = ENGINE_PROFILES[carsConfig[0].id].idleRpm;
  private throttle = 0;
  private cameraMode = 0;
  private limiter = false;
  private sweepRaf = 0;
  private sweepActive = false;
  private onActiveChange?: (active: boolean) => void;

  private rpmInput!: HTMLInputElement;
  private rpmVal!: HTMLSpanElement;
  private thrInput!: HTMLInputElement;
  private thrVal!: HTMLSpanElement;
  private sliderInputs = new Map<string, { input: HTMLInputElement; out: HTMLSpanElement }>();
  private statusEl!: HTMLSpanElement;

  constructor(onActiveChange?: (active: boolean) => void) {
    this.onActiveChange = onActiveChange;
    for (const c of carsConfig) {
      this.profiles.set(c.id, cloneProfile(ENGINE_PROFILES[c.id]));
    }
    this.root = this.buildDom();
    document.body.append(this.root);
    this.syncSlidersFromProfile();
  }

  private get profile(): EngineProfile {
    return this.profiles.get(this.currentId)!;
  }

  private async ensureAudio(): Promise<boolean> {
    if (this.voice && this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return true;
    }
    try {
      const ctx = new AudioContext();
      await ctx.audioWorklet.addModule(workletUrl);
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.value = 135;
      lowShelf.gain.value = 2.8;

      const highShelf = ctx.createBiquadFilter();
      highShelf.type = 'highshelf';
      highShelf.frequency.value = 2200;
      highShelf.gain.value = -5.0;

      const masterLp = ctx.createBiquadFilter();
      masterLp.type = 'lowpass';
      masterLp.frequency.value = 4400;
      masterLp.Q.value = 0.65;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -7;
      comp.knee.value = 6;
      comp.ratio.value = 16;
      comp.attack.value = 0.003;
      comp.release.value = 0.08;

      lowShelf.connect(highShelf);
      highShelf.connect(masterLp);
      masterLp.connect(comp);
      comp.connect(ctx.destination);

      this.ctx = ctx;
      this.voice = new EngineVoice(ctx, lowShelf, this.profile, {
        initialRpm: this.rpm,
        initialThrottle: this.throttle,
        initialGain: 0.9,
      });
      this.pushState();
      this.onActiveChange?.(true);
      this.statusEl.textContent = 'Çalışıyor';
      return true;
    } catch (err) {
      console.warn('[SoundPanel] AudioWorklet başlatılamadı:', err);
      this.statusEl.textContent = 'Worklet hatası';
      return false;
    }
  }

  private stopAudio() {
    this.stopSweep();
    this.voice?.dispose();
    this.voice = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.onActiveChange?.(false);
    this.statusEl.textContent = 'Durduruldu';
  }

  private pushState() {
    const p = this.profile;
    const isLim = this.limiter || this.rpm >= p.limitRpm;
    this.voice?.update({
      rpm: this.rpm,
      throttle: this.throttle,
      speed: Math.max(0, (this.rpm - p.idleRpm) / 140),
      gear: 1,
      limiter: isLim,
      shifting: false,
      cameraMode: this.cameraMode,
    });
  }

  private selectCar(id: string) {
    this.stopSweep();
    this.currentId = id;
    const p = this.profile;
    this.rpm = p.idleRpm;
    this.rpmInput.min = String(Math.round(p.idleRpm * 0.75));
    this.rpmInput.max = String(Math.round(p.limitRpm * 1.03));
    this.rpmInput.value = String(Math.round(this.rpm));
    this.rpmVal.textContent = `${Math.round(this.rpm)} rpm`;
    this.syncSlidersFromProfile();
    this.voice?.setProfile(p);
    this.pushState();
  }

  private syncSlidersFromProfile() {
    const p = this.profile;
    for (const def of SLIDERS) {
      const pair = this.sliderInputs.get(def.key);
      if (!pair) continue;
      const v = def.get(p);
      pair.input.value = String(v);
      pair.out.textContent = def.step >= 1 ? String(Math.round(v)) : v.toFixed(2);
    }
  }

  private stopSweep() {
    this.sweepActive = false;
    if (this.sweepRaf) {
      cancelAnimationFrame(this.sweepRaf);
      this.sweepRaf = 0;
    }
  }

  private async startSweep() {
    if (!(await this.ensureAudio())) return;
    this.stopSweep();
    this.sweepActive = true;
    const p = this.profile;
    const startTime = performance.now();
    const rampUpMs = 4500;
    const holdLimitMs = 900;
    const decelMs = 2400;
    const totalMs = rampUpMs + holdLimitMs + decelMs;

    const tick = (now: number) => {
      if (!this.sweepActive) return;
      const elapsed = now - startTime;
      if (elapsed >= totalMs) {
        this.rpm = p.idleRpm;
        this.throttle = 0;
        this.limiter = false;
        this.updateDriveUi();
        this.pushState();
        this.sweepActive = false;
        return;
      }
      if (elapsed < rampUpMs) {
        const u = elapsed / rampUpMs;
        this.rpm = p.idleRpm + (p.limitRpm * 1.01 - p.idleRpm) * u;
        this.throttle = 0.92;
        this.limiter = this.rpm >= p.limitRpm;
      } else if (elapsed < rampUpMs + holdLimitMs) {
        this.rpm = p.limitRpm * 1.01;
        this.throttle = 1.0;
        this.limiter = true;
      } else {
        const u = (elapsed - rampUpMs - holdLimitMs) / decelMs;
        this.rpm = p.limitRpm - (p.limitRpm - p.idleRpm) * Math.pow(u, 0.75);
        this.throttle = 0;
        this.limiter = false;
      }
      this.updateDriveUi();
      this.pushState();
      this.sweepRaf = requestAnimationFrame(tick);
    };
    this.sweepRaf = requestAnimationFrame(tick);
  }

  private updateDriveUi() {
    this.rpmInput.value = String(Math.round(this.rpm));
    this.rpmVal.textContent = `${Math.round(this.rpm)} rpm`;
    this.thrInput.value = this.throttle.toFixed(2);
    this.thrVal.textContent = `${Math.round(this.throttle * 100)}%`;
  }

  private buildDom(): HTMLDivElement {
    const el = document.createElement('div');
    el.id = 'sound-panel';
    el.style.cssText = [
      'position:fixed', 'top:16px', 'left:16px', 'z-index:9999',
      'width:360px', 'max-height:calc(100vh - 32px)', 'overflow-y:auto',
      'padding:14px 16px', 'border-radius:12px',
      'background:rgba(24,18,15,0.94)', 'color:#fff6e6',
      'font:13px/1.45 system-ui,sans-serif',
      'box-shadow:0 12px 32px rgba(0,0,0,0.45)',
      'border:1px solid rgba(255,246,230,0.16)',
    ].join(';');

    // Klavye olayları oyuna sızmasın
    el.addEventListener('keydown', (e) => e.stopPropagation());

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;';
    header.innerHTML = '<strong style="font-size:15px;color:#f2a23a">Motor Sesi Test Paneli (?sounds)</strong>';
    this.statusEl = document.createElement('span');
    this.statusEl.style.cssText = 'font-size:11px;opacity:0.8;';
    this.statusEl.textContent = 'Hazır (tıklayınca başlar)';
    header.append(this.statusEl);
    el.append(header);

    // Araç seçimi + başlat/durdur
    const carRow = document.createElement('div');
    carRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;';
    const carBtns: HTMLButtonElement[] = [];
    for (const c of carsConfig) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = c.name;
      b.style.cssText = 'padding:6px 10px;border-radius:6px;font-size:12px;background:rgba(255,246,230,0.12);color:#fff6e6;';
      b.addEventListener('click', async () => {
        this.selectCar(c.id);
        carBtns.forEach((btn) => { btn.style.background = btn === b ? '#f2a23a' : 'rgba(255,246,230,0.12)'; btn.style.color = btn === b ? '#2a1d17' : '#fff6e6'; });
        await this.ensureAudio();
      });
      if (c.id === this.currentId) {
        b.style.background = '#f2a23a';
        b.style.color = '#2a1d17';
      }
      carBtns.push(b);
      carRow.append(b);
    }
    el.append(carRow);

    // Kamera + aksiyon düğmeleri
    const actionRow = document.createElement('div');
    actionRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;';

    const mkBtn = (label: string, accent: boolean, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = `padding:6px 10px;border-radius:6px;font-size:12px;font-weight:${accent ? '600' : '500'};background:${accent ? '#f2a23a' : 'rgba(255,246,230,0.14)'};color:${accent ? '#2a1d17' : '#fff6e6'};`;
      b.addEventListener('click', fn);
      return b;
    };

    actionRow.append(
      mkBtn("0'dan kesiciye devir taraması", true, () => { void this.startSweep(); }),
      mkBtn('Vites klak', false, async () => { if (await this.ensureAudio()) this.voice?.triggerClunk(1); }),
      mkBtn('Durdur', false, () => this.stopAudio()),
    );

    const copyBtn = mkBtn('JSON kopyala', false, async () => {
      const json = JSON.stringify(this.profile, null, 2);
      try {
        await navigator.clipboard.writeText(json);
        copyBtn.textContent = 'Kopyalandı!';
      } catch {
        console.log(json);
        copyBtn.textContent = 'Konsola yazıldı';
      }
      setTimeout(() => { copyBtn.textContent = 'JSON kopyala'; }, 1400);
    });
    actionRow.append(copyBtn);
    el.append(actionRow);

    // Kamera seçici
    const camRow = document.createElement('div');
    camRow.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:10px;font-size:12px;';
    camRow.append(Object.assign(document.createElement('span'), { textContent: 'Kamera:' }));
    const camNames = ['Takip', 'Kaput', 'Kokpit'];
    const camBtns: HTMLButtonElement[] = [];
    camNames.forEach((name, idx) => {
      const b = mkBtn(name, idx === 0, async () => {
        this.cameraMode = idx;
        camBtns.forEach((btn, i) => { btn.style.background = i === idx ? '#f2a23a' : 'rgba(255,246,230,0.14)'; btn.style.color = i === idx ? '#2a1d17' : '#fff6e6'; });
        if (await this.ensureAudio()) this.pushState();
      });
      camBtns.push(b);
      camRow.append(b);
    });
    el.append(camRow);

    // RPM ve Gaz sürgüleri
    const addControl = (label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, onChange: (v: number) => void) => {
      const wrap = document.createElement('label');
      wrap.style.cssText = 'display:grid;grid-template-columns:1fr auto;gap:2px 8px;margin-bottom:6px;font-size:12px;';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const out = document.createElement('span');
      out.style.cssText = 'font-variant-numeric:tabular-nums;color:#f2a23a;';
      out.textContent = fmt(value);
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(value);
      inp.style.cssText = 'grid-column:1 / -1;width:100%;accent-color:#f2a23a;';
      inp.addEventListener('input', async () => {
        const v = Number(inp.value);
        out.textContent = fmt(v);
        onChange(v);
        await this.ensureAudio();
      });
      wrap.append(lbl, out, inp);
      el.append(wrap);
      return { input: inp, out };
    };

    const p = this.profile;
    const rpmPair = addControl('Devir (RPM)', Math.round(p.idleRpm * 0.75), Math.round(p.limitRpm * 1.03), 10, this.rpm, (v) => `${Math.round(v)} rpm`, (v) => {
      this.stopSweep();
      this.rpm = v;
      this.pushState();
    });
    this.rpmInput = rpmPair.input;
    this.rpmVal = rpmPair.out;

    const thrPair = addControl('Gaz (Yük)', 0, 1, 0.01, this.throttle, (v) => `${Math.round(v * 100)}%`, (v) => {
      this.stopSweep();
      this.throttle = v;
      this.pushState();
    });
    this.thrInput = thrPair.input;
    this.thrVal = thrPair.out;

    const sep = document.createElement('hr');
    sep.style.cssText = 'border:0;border-top:1px solid rgba(255,246,230,0.14);margin:10px 0;';
    el.append(sep);

    // Profil sürgüleri
    for (const def of SLIDERS) {
      const val = def.get(p);
      const pair = addControl(def.label, def.min, def.max, def.step, val, (v) => (def.step >= 1 ? String(Math.round(v)) : v.toFixed(2)), (v) => {
        def.set(this.profile, v);
        this.voice?.setProfile(this.profile);
      });
      this.sliderInputs.set(def.key, pair);
    }

    return el;
  }

  dispose() {
    this.stopAudio();
    this.root.remove();
  }
}
