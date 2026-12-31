import type { CarConfig } from './carsConfig';
import { showProgress, showSlow } from './hud';
import { log } from './log';
import { CarModel } from './vehicle/CarModel';

/** İnmeyen model bu kadar kez denenir; her denemeden önce biraz daha beklenir (ms) */
const TRIES = 3, RETRY_WAIT = 800;
/** Bu kadar süre hiçbir şey inmezse oyuncuya söylenir (ms) */
const STALL = 12000;
/** Yükleme çubuğunda modellerin payı; kalanı pistin kurulması */
const SHARE = 0.9;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Bütün modeller, `list` sırasıyla. İnmeyen arabanın yeri null kalır: oyun ötekilerle açılır. */
export async function loadCars(list: CarConfig[]): Promise<(CarModel | null)[]> {
  const parts = list.map(() => 0);
  let moved = performance.now(), slow = false;
  const setSlow = (on: boolean) => {
    if (on === slow) return;
    slow = on;
    showSlow(on);
    if (on) log.warn('yükleme', `${STALL / 1000} saniyedir bir şey inmiyor`, { inen: parts.map((p) => +p.toFixed(2)) });
  };
  const watch = setInterval(() => setSlow(performance.now() - moved > STALL && parts.some((p) => p < 1)), 1000);

  const load = async (cfg: CarConfig, i: number) => {
    for (let attempt = 1; ; attempt++) {
      const from = performance.now();
      try {
        const model = await CarModel.load(cfg, (part) => {
          parts[i] = part;
          moved = performance.now();
          setSlow(false);
          showProgress((parts.reduce((a, b) => a + b, 0) / parts.length) * SHARE);
        });
        moved = performance.now(); // modeli kurmak yavaş telefonda uzun sürebilir
        log.info('yükleme', `${cfg.name} hazır, ${Math.round(performance.now() - from)} ms${attempt > 1 ? ` (${attempt}. denemede)` : ''}`);
        return model;
      } catch (err) {
        if (attempt === TRIES) {
          log.error('yükleme', `${cfg.name} yüklenemedi, oyun onsuz açılıyor`, err);
          return null;
        }
        log.warn('yükleme', `${cfg.name} yüklenemedi, yeniden denenecek (${attempt}/${TRIES})`, err);
        await wait(RETRY_WAIT * attempt);
      }
    }
  };
  try {
    return await Promise.all(list.map(load));
  } finally {
    clearInterval(watch);
    setSlow(false);
  }
}
