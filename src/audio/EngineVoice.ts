import type { EngineProfile } from './engineProfiles';
import { log } from '../log';

export interface EngineVoiceState {
  rpm: number;
  throttle: number;
  speed: number;
  gear: number;
  limiter: boolean;
  shifting: boolean;
  clutchSlip?: number;
  pitchScale?: number;
  cameraMode?: number;
  snap?: boolean;
}

export interface NodeCounter {
  add(count: number): void;
}

/**
 * Tek bir aracın motor sesi (AudioWorkletNode + GainNode + isteğe bağlı PannerNode).
 * Oyuncu veya rakip için kullanılabilir; dispose() sesi kısıp tüm düğümleri söker, worklet'i durdurur.
 */
export class EngineVoice {
  readonly worklet: AudioWorkletNode;
  readonly gain: GainNode;
  readonly panner: PannerNode | null;
  private disposed = false;
  private nodeCount: number;

  constructor(
    private ctx: BaseAudioContext,
    destination: AudioNode,
    profile: EngineProfile,
    options: {
      spatial?: boolean;
      seed?: number;
      initialGain?: number;
      initialRpm?: number;
      initialThrottle?: number;
      limiter?: boolean;
      counter?: NodeCounter;
      /** Sentezleyici çöktü: bu ses bir daha çıkmaz, yenisi kurulmalı */
      crashed?: () => void;
    } = {},
  ) {
    this.worklet = new AudioWorkletNode(ctx, 'engine-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: {
        profile,
        seed: options.seed ?? ((Math.random() * 1e9) | 0),
        rpm: options.initialRpm ?? profile.idleRpm,
        throttle: options.initialThrottle ?? 0,
        limiter: options.limiter ?? false,
      },
    });

    this.worklet.onprocessorerror = () => {
      log.error('ses', `Motor sesi çöktü (${profile.id})`);
      options.crashed?.();
    };

    this.gain = ctx.createGain();
    this.gain.gain.value = options.initialGain ?? 1;

    if (options.spatial) {
      this.panner = ctx.createPanner();
      this.panner.panningModel = 'equalpower';
      this.panner.distanceModel = 'inverse';
      this.panner.refDistance = 6;
      this.panner.maxDistance = 180;
      this.panner.rolloffFactor = 1.15;
      this.worklet.connect(this.gain);
      this.gain.connect(this.panner);
      this.panner.connect(destination);
      this.nodeCount = 3;
    } else {
      this.panner = null;
      this.worklet.connect(this.gain);
      this.gain.connect(destination);
      this.nodeCount = 2;
    }

    this.counter = options.counter;
    this.counter?.add(this.nodeCount);
  }

  private counter?: NodeCounter;

  setProfile(profile: EngineProfile) {
    if (this.disposed) return;
    this.worklet.port.postMessage({ type: 'profile', profile });
  }

  update(state: EngineVoiceState) {
    if (this.disposed) return;
    this.worklet.port.postMessage({
      type: 'state',
      rpm: state.rpm,
      throttle: state.throttle,
      speed: state.speed,
      gear: state.gear,
      limiter: state.limiter,
      shifting: state.shifting,
      clutchSlip: state.clutchSlip ?? 0,
      pitchScale: state.pitchScale ?? 1,
      cameraMode: state.cameraMode,
      snap: state.snap,
    });
  }

  triggerClunk(intensity = 1) {
    if (this.disposed) return;
    this.worklet.port.postMessage({ type: 'clunk', intensity });
  }

  setGain(value: number, timeConstant = 0.04) {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(Math.max(0, value), now, timeConstant);
  }

  setPosition(x: number, y: number, z: number) {
    if (this.disposed || !this.panner) return;
    const now = this.ctx.currentTime;
    if (this.panner.positionX) {
      this.panner.positionX.setTargetAtTime(x, now, 0.015);
      this.panner.positionY.setTargetAtTime(y, now, 0.015);
      this.panner.positionZ.setTargetAtTime(z, now, 0.015);
    } else {
      this.panner.setPosition(x, y, z);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.setGain(0, 0.012); // birden kesilirse çıt diye ses çıkar
    this.disposed = true;
    setTimeout(() => {
      try {
        this.worklet.port.postMessage({ type: 'stop' });
      } catch {
        // port zaten kapalı olabilir
      }
      this.worklet.disconnect();
      this.gain.disconnect();
      this.panner?.disconnect();
      this.counter?.add(-this.nodeCount);
    }, 90);
  }
}
