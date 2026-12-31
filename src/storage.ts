import { showNotice } from './hud';
import { log } from './log';

let told = false;

/** Tarayıcıda saklanan yazı; yoksa ya da depolama kapalıysa null */
export function readText(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    log.warn('kayıt', `Okunamadı, varsayılanla sürüyor (${key})`, err);
    return null;
  }
}

/** Saklanan JSON; yoksa ya da bozuksa null */
export function readJson(key: string): unknown {
  const text = readText(key);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (err) {
    log.warn('kayıt', `Bozuk, varsayılanla sürüyor (${key} = ${text.slice(0, 200)})`, err);
    return null;
  }
}

/** Yazamazsa oyun sürer, oyuncuya bir kez söylenir */
export function writeText(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    log.warn('kayıt', `Yazılamadı (${key})`, err);
    if (!told) showNotice('Tarayıcı kayda izin vermiyor. Ayarların ve rekorların sayfa kapanınca silinir.');
    told = true;
  }
}
