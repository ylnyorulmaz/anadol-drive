import { log } from './log';

/** Üst üste bu kadar kez hata veren parça kapatılır (yaklaşık yarım saniyelik kare) */
export const GIVE_UP = 30;

/** Oyuncuya söylenecek sözü olan hata; `cause` günlüğe yazılır */
export class PlayerError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'PlayerError';
  }
}

/**
 * Oyunun onsuz da sürebileceği bir parçayı (duman, inekler, sinyal...) sarar: hata verirse yalnız o parça atlanır,
 * düzelmezse kapatılır. Sürüşün kendisini sarma; fizik ya da çizim bozulursa ne olacağına `main.ts` karar verir.
 */
export function safe<A extends unknown[]>(area: string, fn: (...args: A) => void, gaveUp?: () => void): (...args: A) => void {
  let failures = 0;
  return (...args) => {
    if (failures >= GIVE_UP) return;
    try {
      fn(...args);
      failures = 0;
    } catch (err) {
      log.error(area, 'Bu karede çalışmadı', err);
      if (++failures < GIVE_UP) return;
      log.error(area, 'Düzelmedi, kapatıldı; oyun onsuz sürüyor');
      try {
        gaveUp?.();
      } catch (e) {
        log.error(area, 'Kapatılırken de hata verdi', e);
      }
    }
  };
}
