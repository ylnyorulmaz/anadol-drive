/** Menüde seçilen ve sayfa yenilense de kalan tercihler. Ses tercihi AudioEngine'de saklanır. */
export interface Settings {
  car: number;
  laps: number;
  /** false: serbest sürüş */
  rivals: boolean;
  gearbox: 'auto' | 'manual';
  /** CAMERA_NAMES sırası */
  camera: number;
}

export const LAP_CHOICES = [1, 2, 3, 5];

const STORAGE_KEY = 'anadol-drive.settings';
const DEFAULTS: Settings = { car: 0, laps: 2, rivals: true, gearbox: 'auto', camera: 0 };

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
    gearbox: s.gearbox === 'manual' ? 'manual' : 'auto',
    camera: index(s.camera, cameraCount),
  };
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // yoksay
  }
}
