import { ENGINE_PROFILES, type EngineProfile } from './engineProfiles';
import workletUrl from './engine-worklet.js?url';

export interface ProfileRenderResult {
  id: string;
  label: 'idle' | '3000rpm' | 'limiter';
  rpm: number;
  expectedF0: number;
  measuredF0: number;
  errorPct: number;
  peak: number;
  rms: number;
  nanCount: number;
  centroidHz: number;
  bands: { low: number; lowMid: number; mid: number; high: number };
  pass: boolean;
}

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang), wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1, wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j], uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextRe;
      }
    }
  }
}

async function renderOne(profile: EngineProfile, label: ProfileRenderResult['label'], rpm: number, throttle: number, limiter: boolean): Promise<ProfileRenderResult> {
  const sr = 48000;
  const ctx = new OfflineAudioContext(1, sr * 2, sr);
  await ctx.audioWorklet.addModule(workletUrl);
  const node = new AudioWorkletNode(ctx, 'engine-processor', {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    processorOptions: { profile, rpm, throttle, limiter, seed: 42 },
  });
  node.connect(ctx.destination);
  const rendered = await ctx.startRendering();
  const data = rendered.getChannelData(0);

  let nanCount = 0, peak = 0, sumSq = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!Number.isFinite(v)) nanCount++;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / data.length);

  const N = 65536;
  const start = Math.floor((data.length - N) / 2);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    re[i] = data[start + i] * win;
  }
  fft(re, im);

  const expectedF0 = rpm / 30;
  const binHz = sr / N;
  const bMin = Math.max(1, Math.floor((expectedF0 * 0.88) / binHz));
  const bMax = Math.min(N / 2 - 2, Math.ceil((expectedF0 * 1.12) / binHz));
  const mag = (k: number) => Math.hypot(re[k], im[k]);
  let bestB = bMin, bestMag = -1;
  for (let b = bMin; b <= bMax; b++) {
    const m = mag(b);
    if (m > bestMag) { bestMag = m; bestB = b; }
  }
  const y0 = mag(bestB - 1), y1 = mag(bestB), y2 = mag(bestB + 1);
  const delta = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2 || 1);
  const measuredF0 = (bestB + delta) * binHz;
  const errorPct = (Math.abs(measuredF0 - expectedF0) / expectedF0) * 100;

  let num = 0, den = 0, low = 0, lowMid = 0, mid = 0, high = 0;
  const minB = Math.max(1, Math.floor(20 / binHz));
  const maxB = Math.min(N / 2 - 1, Math.floor(8000 / binHz));
  for (let b = minB; b <= maxB; b++) {
    const f = b * binHz;
    const e = re[b] * re[b] + im[b] * im[b];
    num += f * e;
    den += e;
    if (f < 160) low += e;
    else if (f < 450) lowMid += e;
    else if (f < 1200) mid += e;
    else high += e;
  }
  const tot = low + lowMid + mid + high + 1e-18;

  return {
    id: profile.id,
    label,
    rpm,
    expectedF0: +expectedF0.toFixed(2),
    measuredF0: +measuredF0.toFixed(2),
    errorPct: +errorPct.toFixed(2),
    peak: +peak.toFixed(3),
    rms: +rms.toFixed(3),
    nanCount,
    centroidHz: Math.round(den > 0 ? num / den : 0),
    bands: {
      low: Math.round((low / tot) * 100),
      lowMid: Math.round((lowMid / tot) * 100),
      mid: Math.round((mid / tot) * 100),
      high: Math.round((high / tot) * 100),
    },
    pass: nanCount === 0 && peak < 1.0 && peak > 0.05 && errorPct <= 2.0,
  };
}

/**
 * Gerçek OfflineAudioContext ile bütün profilleri rölanti, 3000 rpm ve kesicide 2'şer saniye render eder.
 */
export async function runOfflineVerification(): Promise<{ allPass: boolean; results: ProfileRenderResult[] }> {
  const results: ProfileRenderResult[] = [];
  for (const profile of Object.values(ENGINE_PROFILES)) {
    results.push(await renderOne(profile, 'idle', profile.idleRpm, 0.0, false));
    results.push(await renderOne(profile, '3000rpm', 3000, 0.75, false));
    results.push(await renderOne(profile, 'limiter', profile.limitRpm, 1.0, true));
  }
  return { allPass: results.every((r) => r.pass), results };
}
