import { DIFFICULTIES, type Difficulty } from './race/Race';
import { NUMBERS, type Sticker, STRIPES } from './vehicle/stickers';

/** Menüde seçilen ve sayfa yenilense de kalan tercihler. Ses tercihi AudioEngine'de saklanır. */
export interface Settings {
  car: number;
  laps: number;
  /** false: serbest sürüş */
  rivals: boolean;
  difficulty: Difficulty;
  gearbox: 'auto' | 'manual';
  /** CAMERA_NAMES sırası */
  camera: number;
  /** Araba kimliği -> seçilen boya; kaydı yoksa fabrika rengi */
  colors: Record<string, number>;
  /** Araba kimliği -> sticker'lar; kaydı yoksa sade */
  stickers: Record<string, Sticker>;
}

export const PLAIN: Sticker = { stripe: 0, number: 0 };

export const LAP_CHOICES = [1, 2, 3, 5];

/** Hazır boyalar. Yanında istenen her rengi seçtiren bir düğme de var. */
export const PAINTS: [string, number][] = [
  ['Beyaz', 0xf2f0e9], ['Krem', 0xe3cf9f], ['Sarı', 0xf0b400], ['Turuncu', 0xdd5a12], ['Kırmızı', 0xc4161c], ['Bordo', 0x5c0f1c],
  ['Yeşil', 0x1f5c36], ['Turkuaz', 0x2f9c95], ['Mavi', 0x2463b8], ['Lacivert', 0x14264f], ['Gri', 0x8b9196], ['Siyah', 0x15161a],
];

const STORAGE_KEY = 'anadol-drive.settings', RECORDS_KEY = 'anadol-drive.records';
const DEFAULTS: Settings = { car: 0, laps: 2, rivals: true, difficulty: 'normal', gearbox: 'auto', camera: 0, colors: {}, stickers: {} };

export function loadSettings(carCount: number, cameraCount: number): Settings {
  const s = { ...DEFAULTS };
  try {
    Object.assign(s, JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'));
  } catch {
    // gizli mod ya da bozuk kayıt: varsayılanlar
  }
  const index = (v: unknown, count: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < count ? (v as number) : 0);
  return {
    car: index(s.car, carCount),
    laps: LAP_CHOICES.includes(s.laps) ? s.laps : DEFAULTS.laps,
    rivals: s.rivals !== false,
    difficulty: Object.hasOwn(DIFFICULTIES, s.difficulty) ? s.difficulty : DEFAULTS.difficulty,
    gearbox: s.gearbox === 'manual' ? 'manual' : 'auto',
    camera: index(s.camera, cameraCount),
    colors: Object.fromEntries(Object.entries(s.colors ?? {}).filter(([, c]) => Number.isInteger(c) && c >= 0 && c <= 0xffffff)),
    stickers: Object.fromEntries(Object.entries(s.stickers ?? {}).filter(([, k]) => STRIPES[k?.stripe] && NUMBERS.includes(k.number))),
  };
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // yoksay
  }
}

/** Araba kimliği -> yarışta yapılmış en iyi tur (s) */
export type Records = Record<string, number>;

export function loadRecords(): Records {
  try {
    const saved = JSON.parse(localStorage.getItem(RECORDS_KEY) ?? '{}') as Records;
    return Object.fromEntries(Object.entries(saved ?? {}).filter(([, t]) => Number.isFinite(t) && t > 0));
  } catch {
    return {};
  }
}

export function saveRecords(records: Records) {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch {
    // yoksay
  }
}
