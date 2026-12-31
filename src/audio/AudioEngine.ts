import { Vector3, type PerspectiveCamera } from 'three';
import { log } from '../log';
import type { Session } from '../race/Race';
import { GIVE_UP } from '../safe';
import { readText, writeText } from '../storage';
import type { Car } from '../vehicle/Car';
import { getEngineProfile } from './engineProfiles';
import { Effects, playNote } from './Effects';
import { rng } from '../world/textures';
import { EngineVoice, type NodeCounter } from './EngineVoice';
import workletUrl from './engine-worklet.js?url';

const STORAGE_KEY = 'anadol-drive.sound';
const MAX_RIVAL_VOICES = 3;
const RIVAL_MAX_DIST = 165;
const RIVAL_GAIN = 0.38;
const SPEED_OF_SOUND = 343;
/** Ses bu kadar kez açılamazsa ya da motor sesi bu kadar kez çökerse vazgeçilir, oyun sessiz sürer */
const MAX_TRIES = 3, MAX_CRASHES = 5;
/** Radyo cızırtısının en yüksek düzeyi */
const RADIO_HISS = 0.55;
/** Çevreden dönen yankının payı: dışarıda ve kokpitte */
const ROOM = 0.34, ROOM_CABIN = 0.16;
const RIVAL_PITCH_OFFSETS = [0.968, 0.986, 1.013, 1.028, 1.042];

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Açık havadaki pistin yankısı: yoldan ve korkuluktan dönen birkaç erken yansıma, ardından tepelerden gelen kısa kuyruk.
 * Sol ve sağ kulak ayrı üretilir, tek noktadan çıkan motor sesi böylece çevreye yayılır.
 */
function createRoom(ctx: AudioContext, seconds = 0.5): AudioBuffer {
  const sr = ctx.sampleRate, len = Math.floor(sr * seconds), buf = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const data = buf.getChannelData(c), r = rng(23 + c);
    let low = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const open = 0.12 + 0.5 * Math.exp(-t / 0.07); // kuyruk uzadıkça koyulaşır
      low += (r() * 2 - 1 - low) * open;
      data[i] = low * Math.min(1, t / 0.012) * Math.exp(-t / 0.095) * 0.09;
    }
    for (const [ms, level] of c ? [[7.9, 0.5], [17.3, -0.3], [31.1, 0.22], [52, -0.12]] : [[6.1, 0.5], [13.7, -0.32], [26.9, 0.24], [44, -0.13]]) {
      data[Math.floor((ms / 1000) * sr)] += level;
    }
  }
  return buf;
}

/** Yayın bulamayan radyo: hışırtının üstünde seyrek çıtırtılar */
function createStatic(ctx: AudioContext, seconds = 2.7): AudioBuffer {
  const sr = ctx.sampleRate, len = Math.floor(sr * seconds), buf = ctx.createBuffer(1, len, sr), data = buf.getChannelData(0), r = rng(77);
  let swell = 0.5, pop = 0;
  for (let i = 0; i < len; i++) {
    if (i % 400 === 0) swell += (r() - swell) * 0.35; // hışırtı dalgalanır
    if (r() < 38 / sr) pop = 0.4 + 0.6 * r();
    pop *= 1 - 900 / sr;
    data[i] = (r() * 2 - 1) * (0.2 + 0.35 * swell + pop);
  }
  return buf;
}

const CLIP_RANGE = 2;
function softClipCurve() {
  const curve = new Float32Array(4097), knee = 0.75, top = 0.97;
  for (let i = 0; i < curve.length; i++) {
    const x = ((i / (curve.length - 1)) * 2 - 1) * CLIP_RANGE, a = Math.abs(x);
    curve[i] = Math.sign(x) * (a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee)));
  }
  return curve;
}

interface RivalSlot {
  car: Car | null;
  pendingCar: Car | null;
  voice: EngineVoice;
  pitchOffset: number;
  fadeTimer: number;
  fadingOut: boolean;
}

export interface AudioFrame {
  car: Car;
  rivals: Car[];
  race: Session | null;
  camera: PerspectiveCamera;
  cameraMode: number;
}

/**
 * Ana ses yöneticisi: AudioContext, ana kazanç, DynamicsCompressor (limiter),
 * oyuncu motoru, sürüş efektleri, kamera dinleyicisi ve en yakın 3 rakip için uzamsal motor sesi.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  /** Menü tıkları: oyun duraklayınca susan ana kazançtan geçmez */
  private uiGain: GainNode | null = null;
  private warmthNodes: AudioNode[] = [];
  /** Radyo cızırtısı */
  private hiss: GainNode | null = null;
  private room: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private workletReady = false;
  private initStarted = false;
  private failed = false;
  private tries = 0;
  private crashes = 0;
  /** Üst üste güncellenemeyen kare */
  private badFrames = 0;

  private playerVoice: EngineVoice | null = null;
  private effects: Effects | null = null;
  private rivalSlots: RivalSlot[] = [];
  private rivalProfileId = '';

  private lastCar: Car | null = null;
  private lastCarId = '';
  private lastCameraMode = -1;
  private lastRace: Session | null = null;

  // Dinleyici ve Doppler vektörleri (kare başına tahsis yok)
  private readonly camPos = new Vector3();
  private readonly prevCamPos = new Vector3();
  private readonly camVel = new Vector3();
  private readonly camFwd = new Vector3();
  private readonly camUp = new Vector3();
  private readonly tmpDir = new Vector3();
  private hasPrevCam = false;

  private _enabled = true;
  private _panelSolo = false;
  private _paused = false;
  private _activeNodes = 0;

  private readonly counter: NodeCounter = {
    add: (n: number) => { this._activeNodes += n; },
  };

  private onMuteChange?: (enabled: boolean) => void;
  private unlockHandler: () => void;
  private visibilityHandler: () => void;

  constructor(onMuteChange?: (enabled: boolean) => void) {
    this.onMuteChange = onMuteChange;
    this._enabled = this.loadMutePref();

    this.unlockHandler = () => {
      void this.unlock();
    };
    this.visibilityHandler = () => {
      this.handleVisibility();
    };

    addEventListener('keydown', this.unlockHandler, { passive: true });
    addEventListener('pointerdown', this.unlockHandler, { passive: true });
    addEventListener('pointerup', this.unlockHandler, { passive: true }); // dokunuşta sesin izni parmak kalkınca verilir
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  get enabled() {
    return this._enabled;
  }

  /** Aktif Web Audio düğüm sayısı (sızıntı doğrulaması için) */
  get activeNodeCount() {
    return this._activeNodes;
  }

  /** Aktif rakip motor sayısı (en fazla 3) */
  get activeRivalCount() {
    return this.rivalSlots.filter((s) => s.car !== null).length;
  }

  get ready() {
    return this.workletReady && this.ctx !== null && !this.failed;
  }

  /** Ses açık ama açılamadı ya da çalışırken bozuldu */
  get broken() {
    return this._enabled && this.failed;
  }

  /** ?sounds geliştirme paneli çalarken oyun sesini geçici sustur */
  setPanelSolo(active: boolean) {
    this._panelSolo = active;
    this.applyMasterGain();
  }

  /** Oyun menüdeyken sustur */
  setPaused(on: boolean) {
    if (this._paused === on) return;
    this._paused = on;
    this.applyMasterGain();
  }

  /** Menüde gezinme (kısık) ve seçme tıkı */
  tick(chosen: boolean) {
    if (!this.ctx || !this.uiGain || this.ctx.state !== 'running' || !this._enabled) return;
    playNote(this.ctx, this.uiGain, chosen ? 660 : 495, 0, chosen ? 0.12 : 0.07, chosen ? 0.07 : 0.045, this.counter);
  }

  /** Sinyal rölesi: lamba yanarken tık, sönerken tak */
  relay(on: boolean) {
    if (!this.ctx || !this.uiGain || this.ctx.state !== 'running' || !this._enabled || this._paused) return;
    playNote(this.ctx, this.uiGain, on ? 1750 : 1250, 0, 0.022, 0.05, this.counter);
  }

  /** Radyonun cızırtısı, 0..1. Yayının kendisi buradan geçmez (bkz. Radio) */
  setHiss(level: number) {
    if (this.ctx && this.hiss) this.hiss.gain.setTargetAtTime(level * RADIO_HISS, this.ctx.currentTime, 0.015);
  }

  toggle(): boolean {
    this._enabled = !this._enabled;
    this.saveMutePref(this._enabled);
    log.info('ses', this._enabled ? 'Oyuncu açtı' : 'Oyuncu kapattı');
    if (this._enabled) {
      if (this.failed) { // kapatıp açmak yeniden dener
        this.failed = this.initStarted = false;
        this.tries = this.crashes = this.badFrames = 0;
      }
      void this.unlock();
    }
    this.applyMasterGain();
    this.onMuteChange?.(this._enabled);
    return this._enabled;
  }

  /** Test ve manuel başlatma için dışa açık kilit açma */
  async ensureStarted(): Promise<boolean> {
    await this.unlock();
    return this.ready;
  }

  private loadMutePref(): boolean {
    const v = readText(STORAGE_KEY);
    return v !== '0' && v !== 'false';
  }

  private saveMutePref(on: boolean) {
    writeText(STORAGE_KEY, on ? '1' : '0');
  }

  private async unlock() {
    if (this.failed) return;
    if (this.ctx) {
      if (this._enabled && !document.hidden) this.resume();
      return;
    }
    if (this.initStarted) return;
    this.initStarted = true;

    let ctx: AudioContext | undefined;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx || !AudioCtx.prototype) {
        this.giveUp('Tarayıcıda Web Audio yok');
        return;
      }
      ctx = new AudioCtx();
      if (!ctx.audioWorklet) {
        await ctx.close();
        this.giveUp('AudioWorklet yok (https olmayan adres ya da eski tarayıcı)');
        return;
      }

      await ctx.audioWorklet.addModule(workletUrl);

      const master = ctx.createGain();
      master.gain.value = this.targetMasterLevel();

      // Ana EQ zinciri: gövdeyi dolgunlaştırır, 3 kHz üstünü biraz yumuşatır ama boğmaz
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.value = 135;
      lowShelf.gain.value = 2.5;

      const highShelf = ctx.createBiquadFilter();
      highShelf.type = 'highshelf';
      highShelf.frequency.value = 3200;
      highShelf.gain.value = -3;

      const masterLp = ctx.createBiquadFilter();
      masterLp.type = 'lowpass';
      masterLp.frequency.value = 9500;
      masterLp.Q.value = 0.65;

      // Limiter olarak DynamicsCompressor
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -7;
      comp.knee.value = 6;
      comp.ratio.value = 16;
      comp.attack.value = 0.003;
      comp.release.value = 0.08;

      // Yankıya bas girmez: motorun gövdesi ortada ve net kalır
      const echoHp = ctx.createBiquadFilter();
      echoHp.type = 'highpass';
      echoHp.frequency.value = 280;
      const echo = ctx.createConvolver();
      echo.normalize = false;
      echo.buffer = createRoom(ctx);
      const room = ctx.createGain();
      room.gain.value = ROOM;
      master.connect(echoHp);
      echoHp.connect(echo);
      echo.connect(room);
      room.connect(lowShelf);

      master.connect(lowShelf);
      lowShelf.connect(highShelf);
      highShelf.connect(masterLp);
      masterLp.connect(comp);
      // Limitleyicinin kaçırdığı kısa tepeler cızırdamasın: 0.75 üstü yumuşakça 0.97'ye yaslanır
      const trim = ctx.createGain();
      trim.gain.value = 1 / CLIP_RANGE;
      const softClip = ctx.createWaveShaper();
      softClip.curve = softClipCurve();
      comp.connect(trim);
      trim.connect(softClip);
      softClip.connect(ctx.destination);
      const ui = ctx.createGain();
      ui.gain.value = this.uiLevel();
      ui.connect(comp);
      const noise = ctx.createBufferSource();
      noise.buffer = createStatic(ctx);
      noise.loop = true;
      const speaker = ctx.createBiquadFilter(); // küçük kapı hoparlörü
      speaker.type = 'bandpass';
      speaker.frequency.value = 2100;
      speaker.Q.value = 0.6;
      const hiss = ctx.createGain();
      hiss.gain.value = 0;
      noise.connect(speaker);
      speaker.connect(hiss);
      hiss.connect(comp);
      noise.start();
      const effects = new Effects(ctx, master, this.counter);
      this.warmthNodes = [echoHp, echo, room, lowShelf, highShelf, masterLp, trim, softClip, noise, speaker, hiss];
      this.counter.add(14);

      this.ctx = ctx;
      this.masterGain = master;
      this.uiGain = ui;
      this.room = room;
      this.hiss = hiss;
      this.limiter = comp;
      this.effects = effects;
      this.workletReady = true;

      const opened = ctx;
      // iOS arama ya da Siri gelince bağlamı kendisi durdurur ("interrupted"); dokununca unlock() sürdürür
      ctx.onstatechange = () => log.debug('ses', `Durum: ${opened.state}`);
      log.info('ses', 'Hazır', { durum: ctx.state, hz: ctx.sampleRate, gecikme: ctx.baseLatency });

      if (this._enabled && !document.hidden) this.resume();
    } catch (err) {
      void ctx?.close().catch(() => {}); // yarım kalan bağlam
      if (++this.tries < MAX_TRIES) {
        log.warn('ses', `Başlatılamadı, sonraki dokunuşta yeniden denenecek (${this.tries}/${MAX_TRIES})`, err);
        this.initStarted = false;
      } else this.giveUp('Başlatılamadı', err);
    }
  }

  /** Uykudaki sesi sürdürür. Tarayıcı izin vermezse sonraki dokunuş yeniden dener. */
  private resume() {
    if (!this.ctx || this.ctx.state === 'running' || this.ctx.state === 'closed') return;
    this.ctx.resume().catch((err: unknown) => log.warn('ses', 'Sürdürülemedi', err));
  }

  /** Oyun sessiz sürer; ayarlarda "Açılamadı" yazar */
  private giveUp(why: string, err?: unknown) {
    log.error('ses', `${why}. Oyun sessiz sürüyor`, err);
    this.failed = true;
    this.teardown();
    this.onMuteChange?.(this._enabled);
  }

  /** Bir motor sesi çöktü: sıradaki karede hepsi yeniden kurulur, sürekli çöküyorsa ses kapanır */
  private voiceCrashed = () => {
    if (!this.ctx) return;
    if (++this.crashes > MAX_CRASHES) return this.giveUp('Motor sesi sürekli çöküyor');
    this.lastCar = null;
    this.clearRivals();
  };

  private targetMasterLevel(): number {
    return this._enabled && !this._panelSolo && !this._paused && !document.hidden ? 0.58 : 0;
  }

  private uiLevel(): number {
    return this._enabled && !this._panelSolo ? 1 : 0;
  }

  private applyMasterGain() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.targetMasterLevel();
    this.masterGain.gain.setTargetAtTime(target, now, 0.03);
    this.uiGain?.gain.setTargetAtTime(this.uiLevel(), now, 0.03);
    if (target > 0) this.resume();
  }

  private handleVisibility() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (document.hidden) {
      this.masterGain.gain.setTargetAtTime(0, now, 0.015);
      // Ses kısıldıktan sonra durdur, yoksa çıt diye kesilir
      setTimeout(() => { if (document.hidden) this.ctx?.suspend().catch((err: unknown) => log.warn('ses', 'Durdurulamadı', err)); }, 80);
    } else if (this._enabled && !this._panelSolo) {
      this.resume();
      this.masterGain.gain.setTargetAtTime(this.targetMasterLevel(), now, 0.04);
    }
  }

  /** Tek çerçeve güncellemesi — main.ts'te frame() içinden yalnızca bu çağrılır. */
  update(dt: number, frame: AudioFrame) {
    if (!this.workletReady) return;
    try {
      this.advance(dt, frame);
      this.badFrames = 0;
    } catch (err) {
      log.error('ses', 'Bu karede güncellenemedi', err);
      if (++this.badFrames >= GIVE_UP) this.giveUp('Düzelmedi');
    }
  }

  private advance(dt: number, frame: AudioFrame) {
    if (!this.ctx || !this.masterGain) return;

    const { car, rivals, race, camera, cameraMode } = frame;
    const phys = car.physics;
    const cfg = phys.cfg;

    // 1) Dinleyici konumu, yönü ve hızı (Three.js kamerası)
    this.updateListener(dt, camera, cameraMode !== this.lastCameraMode);

    if (cameraMode !== this.lastCameraMode) {
      this.room?.gain.setTargetAtTime(cameraMode === 2 ? ROOM_CABIN : ROOM, this.ctx.currentTime, 0.05);
    }

    // 2) Araç değiştiyse eski oyuncu motorunu söküp yenisini kur
    if (car !== this.lastCar || cfg.id !== this.lastCarId) {
      this.rebuildPlayerVoice(car, cameraMode);
    }

    // Yarış değiştiyse veya rakipler kapandıysa eski rakip düğümlerini temizle
    if (race !== this.lastRace || rivals.length === 0 || (rivals.length > 0 && rivals[0].physics.cfg.id !== this.rivalProfileId)) {
      this.lastRace = race;
      this.clearRivals();
    }

    // 3) Oyuncu motor sesi güncellemesi
    if (this.playerVoice) {
      const dtGear = phys.drivetrain;
      const clutchSlip = computeClutchSlip(phys);
      this.playerVoice.update({
        rpm: dtGear.rpm,
        throttle: dtGear.throttle,
        speed: phys.speed,
        gear: dtGear.gear,
        limiter: dtGear.limiter,
        shifting: dtGear.isShifting,
        clutchSlip,
        cameraMode: cameraMode !== this.lastCameraMode ? cameraMode : undefined,
      });
      this.lastCameraMode = cameraMode;
    }

    // 4) Diğer sürüş efektleri
    this.effects?.update(dt, car, race, cameraMode);

    // 5) Rakipler: en yakın 3 rakibin motoru, PannerNode + Doppler + çapraz geçiş
    if (rivals.length > 0) {
      this.updateRivals(dt, rivals, cameraMode);
    }
  }

  private updateListener(dt: number, camera: PerspectiveCamera, cameraSwitched: boolean) {
    if (!this.ctx) return;
    const listener = this.ctx.listener;
    const now = this.ctx.currentTime;

    this.camPos.copy(camera.position);
    this.camFwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    this.camUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    if (listener.positionX) {
      listener.positionX.setTargetAtTime(this.camPos.x, now, 0.012);
      listener.positionY.setTargetAtTime(this.camPos.y, now, 0.012);
      listener.positionZ.setTargetAtTime(this.camPos.z, now, 0.012);
      listener.forwardX.setTargetAtTime(this.camFwd.x, now, 0.012);
      listener.forwardY.setTargetAtTime(this.camFwd.y, now, 0.012);
      listener.forwardZ.setTargetAtTime(this.camFwd.z, now, 0.012);
      listener.upX.setTargetAtTime(this.camUp.x, now, 0.012);
      listener.upY.setTargetAtTime(this.camUp.y, now, 0.012);
      listener.upZ.setTargetAtTime(this.camUp.z, now, 0.012);
    } else {
      listener.setPosition(this.camPos.x, this.camPos.y, this.camPos.z);
      listener.setOrientation(
        this.camFwd.x, this.camFwd.y, this.camFwd.z,
        this.camUp.x, this.camUp.y, this.camUp.z,
      );
    }

    // Doppler için yumuşatılmış kamera hızı (ışınlanma / kamera geçişinde sıçrama olmasın)
    if (!this.hasPrevCam || cameraSwitched || dt <= 0.0001 || dt > 0.15) {
      this.camVel.set(0, 0, 0);
    } else {
      const dx = this.camPos.x - this.prevCamPos.x;
      const dy = this.camPos.y - this.prevCamPos.y;
      const dz = this.camPos.z - this.prevCamPos.z;
      if (dx * dx + dy * dy + dz * dz > 64) {
        this.camVel.set(0, 0, 0);
      } else {
        const vx = dx / dt, vy = dy / dt, vz = dz / dt;
        this.camVel.x += (vx - this.camVel.x) * 0.35;
        this.camVel.y += (vy - this.camVel.y) * 0.35;
        this.camVel.z += (vz - this.camVel.z) * 0.35;
      }
    }
    this.prevCamPos.copy(this.camPos);
    this.hasPrevCam = true;
  }

  private rebuildPlayerVoice(car: Car, cameraMode: number) {
    this.playerVoice?.dispose();
    this.playerVoice = null;
    this.lastCar = car;
    this.lastCarId = car.physics.cfg.id;
    this.lastCameraMode = -1;

    if (!this.ctx || !this.masterGain) return;
    const profile = getEngineProfile(car.physics.cfg.id);
    this.playerVoice = new EngineVoice(this.ctx, this.masterGain, profile, {
      spatial: false,
      initialRpm: car.physics.drivetrain.rpm,
      initialThrottle: car.physics.drivetrain.throttle,
      initialGain: 0,
      counter: this.counter,
      crashed: this.voiceCrashed,
    });
    this.playerVoice.update({
      rpm: car.physics.drivetrain.rpm,
      throttle: car.physics.drivetrain.throttle,
      speed: car.physics.speed,
      gear: car.physics.drivetrain.gear,
      limiter: car.physics.drivetrain.limiter,
      shifting: car.physics.drivetrain.isShifting,
      cameraMode,
      snap: true,
    });
    this.playerVoice.setGain(0.92, 0.03);
    this.lastCameraMode = cameraMode;
  }

  private ensureRivalPool(rivals: Car[]) {
    if (!this.ctx || !this.masterGain || this.rivalSlots.length > 0) return;
    const profileId = rivals[0].physics.cfg.id;
    const profile = getEngineProfile(profileId);
    this.rivalProfileId = profileId;

    const count = Math.min(MAX_RIVAL_VOICES, rivals.length);
    for (let i = 0; i < count; i++) {
      const voice = new EngineVoice(this.ctx, this.masterGain, profile, {
        spatial: true,
        seed: 1009 + i * 7919,
        initialGain: 0,
        initialRpm: profile.idleRpm,
        initialThrottle: 0,
        counter: this.counter,
        crashed: this.voiceCrashed,
      });
      this.rivalSlots.push({
        car: null,
        pendingCar: null,
        voice,
        pitchOffset: 1,
        fadeTimer: 0,
        fadingOut: false,
      });
    }
  }

  private clearRivals() {
    for (const slot of this.rivalSlots) {
      slot.voice.dispose();
    }
    this.rivalSlots.length = 0;
    this.rivalProfileId = '';
  }

  private updateRivals(dt: number, rivals: Car[], cameraMode: number) {
    this.ensureRivalPool(rivals);
    if (this.rivalSlots.length === 0) return;

    const maxDistSq = RIVAL_MAX_DIST * RIVAL_MAX_DIST;
    const activeSet = new Set<Car>();
    for (const s of this.rivalSlots) {
      if (s.car && !s.fadingOut) activeSet.add(s.car);
    }

    // Rakipleri kameraya uzaklığa göre sırala (mevcut çalanlara 5 m histerezis)
    const ranked: { car: Car; idx: number; score: number }[] = [];
    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      const dx = r.position.x - this.camPos.x;
      const dy = r.position.y - this.camPos.y;
      const dz = r.position.z - this.camPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > maxDistSq) continue;
      const d = Math.sqrt(dSq);
      ranked.push({ car: r, idx: i, score: activeSet.has(r) ? d - 5 : d });
    }
    ranked.sort((a, b) => a.score - b.score);

    const desired = ranked.slice(0, this.rivalSlots.length);
    const desiredSet = new Set(desired.map((d) => d.car));

    // 1) Artık en yakın 3'te olmayan slotları kısa çapraz geçişle kapat
    for (const slot of this.rivalSlots) {
      if (slot.car && !desiredSet.has(slot.car) && !slot.fadingOut) {
        slot.fadingOut = true;
        slot.fadeTimer = 0.085;
        slot.voice.setGain(0, 0.025);
      }
      if (slot.pendingCar && !desiredSet.has(slot.pendingCar)) {
        slot.pendingCar = null;
      }
    }

    // 2) Yeni giren rakipleri boş ya da kapanmakta olan slota ata
    for (const item of desired) {
      const alreadyAssigned = this.rivalSlots.some(
        (s) => s.car === item.car || s.pendingCar === item.car,
      );
      if (alreadyAssigned) {
        // Kapanmak üzereyken tekrar en yakın 3'e girdiyse geri aç
        const rev = this.rivalSlots.find((s) => s.car === item.car && s.fadingOut);
        if (rev) {
          rev.fadingOut = false;
          rev.pendingCar = null;
        }
        continue;
      }

      const empty = this.rivalSlots.find((s) => s.car === null);
      if (empty) {
        this.bindRivalSlot(empty, item.car, item.idx);
      } else {
        const fading = this.rivalSlots.find((s) => s.fadingOut && s.pendingCar === null);
        if (fading) {
          fading.pendingCar = item.car;
        }
      }
    }

    const cabinRivalScale = cameraMode === 2 ? 0.72 : 1.0;

    // 3) Tüm slotların konum, Doppler ve motor durumunu güncelle
    for (const slot of this.rivalSlots) {
      if (slot.fadingOut) {
        slot.fadeTimer -= dt;
        if (slot.fadeTimer <= 0) {
          slot.fadingOut = false;
          if (slot.pendingCar) {
            const idx = rivals.indexOf(slot.pendingCar);
            const nextCar = slot.pendingCar;
            slot.pendingCar = null;
            this.bindRivalSlot(slot, nextCar, idx >= 0 ? idx : 0);
          } else {
            slot.car = null;
            slot.voice.setGain(0, 0.02);
          }
        }
      }

      if (!slot.car) continue;
      const r = slot.car;
      const p = r.position;
      slot.voice.setPosition(p.x, p.y + 0.6, p.z);

      // Bağıl hızdan Doppler hesabı (0.8 .. 1.25 arası)
      this.tmpDir.set(p.x - this.camPos.x, p.y - this.camPos.y, p.z - this.camPos.z);
      const dist = this.tmpDir.length();
      let doppler = 1.0;
      if (dist > 0.25) {
        this.tmpDir.multiplyScalar(1 / dist);
        const rv = r.physics.body.linvel();
        const vCamAlong = this.camVel.dot(this.tmpDir);
        const vRivalAlong = rv.x * this.tmpDir.x + rv.y * this.tmpDir.y + rv.z * this.tmpDir.z;
        const vClosing = vCamAlong - vRivalAlong;
        doppler = clamp(SPEED_OF_SOUND / Math.max(60, SPEED_OF_SOUND - vClosing), 0.8, 1.25);
      }

      if (!slot.fadingOut) {
        slot.voice.setGain(RIVAL_GAIN * cabinRivalScale, 0.045);
      }

      const g = r.physics.drivetrain;
      slot.voice.update({
        rpm: g.rpm,
        throttle: g.throttle,
        speed: r.physics.speed,
        gear: g.gear,
        limiter: g.limiter,
        shifting: g.isShifting,
        pitchScale: doppler * slot.pitchOffset,
        cameraMode: 0,
      });
    }
  }

  private bindRivalSlot(slot: RivalSlot, car: Car, rivalIndex: number) {
    slot.car = car;
    slot.fadingOut = false;
    slot.fadeTimer = 0;
    slot.pitchOffset = RIVAL_PITCH_OFFSETS[rivalIndex % RIVAL_PITCH_OFFSETS.length];
    slot.voice.setPosition(car.position.x, car.position.y + 0.6, car.position.z);
    const g = car.physics.drivetrain;
    slot.voice.update({
      rpm: g.rpm,
      throttle: g.throttle,
      speed: car.physics.speed,
      gear: g.gear,
      limiter: g.limiter,
      shifting: g.isShifting,
      pitchScale: slot.pitchOffset,
      cameraMode: 0,
      snap: true,
    });
    slot.voice.setGain(RIVAL_GAIN, 0.05);
  }

  dispose() {
    removeEventListener('keydown', this.unlockHandler);
    removeEventListener('pointerdown', this.unlockHandler);
    removeEventListener('pointerup', this.unlockHandler);
    document.removeEventListener('visibilitychange', this.visibilityHandler);
    this.teardown();
  }

  /** Düğümleri söker ve bağlamı kapatır; dinleyiciler kalır, ses yeniden açılabilir */
  private teardown() {
    this.lastCar = null;
    this.clearRivals();
    this.playerVoice?.dispose();
    this.playerVoice = null;
    this.effects?.dispose();
    this.effects = null;
    this.masterGain?.disconnect();
    this.uiGain?.disconnect();
    for (const n of this.warmthNodes) n.disconnect();
    this.limiter?.disconnect();
    if (this.masterGain) this.counter.add(-(3 + this.warmthNodes.length));
    this.warmthNodes = [];
    this.masterGain = this.uiGain = this.room = this.hiss = null;
    this.limiter = null;
    if (this.ctx) {
      this.ctx.onstatechange = null;
      this.ctx.close().catch((err: unknown) => log.warn('ses', 'Kapatılamadı', err));
      this.ctx = null;
    }
    this.workletReady = false;
  }
}

/** Kalkışta debriyaj kaydırma miktarı (0..1): motor devri tekerleğin bağlı devrinden yüksekse */
function computeClutchSlip(phys: Car['physics']): number {
  const { drivetrain: g, cfg, speed, wheels } = phys;
  if (g.isShifting || g.throttle < 0.08) return 0;
  const drivenIdx = cfg.drivetrain === 'FWD' ? 0 : 2;
  const radius = wheels[drivenIdx]?.radius ?? 0.3;
  const gearRatio = (g.gear < 0 ? cfg.gearbox.reverse : cfg.gearbox.ratios[g.gear - 1] ?? 1) * cfg.gearbox.final;
  const coupled = ((Math.abs(speed) / radius) * gearRatio * 60) / (2 * Math.PI);
  const diff = g.rpm - coupled;
  if (diff <= 150) return 0;
  return Math.min(1, (diff - 150) / Math.max(400, cfg.engine.launch - cfg.engine.idle));
}
