/**
 * Oyunun günlüğü. Bütün satırlar bellekte ve tarayıcıda (`localStorage`) durur, hiçbir yere gönderilmez.
 * Oyuncu Ayarlar > Kayıtlar'dan okur ve kopyalar. Konsola yalnız uyarı ve hatalar düşer; `?log` ya da `npm run dev` ile hepsi.
 *
 * Her karede çağırma: satırlar olay başına yazılır. Aynı uyarı ya da hata yinelenirse yeni satır açılmaz, sayısı artar.
 */
export type Level = 'debug' | 'info' | 'warn' | 'error';

interface Entry {
  /** Sayfa açıldığından beri (ms) */
  at: number;
  level: Level;
  area: string;
  text: string;
  times: number;
}

const STORAGE_KEY = 'anadol-drive.log';
/** Bellekte tutulan satır; dolunca eskiler silinir ama açılışı anlatan ilk satırlar kalır */
const MAX_ENTRIES = 400, KEEP_FIRST = 50;
/** Önceki açılışlardan saklanan yazı (karakter): sayfa çöküp yeniden açılınca nedeni burada kalır */
const MAX_EARLIER = 24000;
/** Satırlar biriktirilip bu kadar sonra yazılır; hata daha çabuk (ms) */
const SAVE_DELAY = 1500, SAVE_DELAY_ERROR = 100;
/** Hatanın geldiği yerden yazılan satır sayısı */
const STACK_LINES = 6;

const NAMES: Record<Level, string> = { debug: 'ayrıntı', info: 'bilgi', warn: 'UYARI', error: 'HATA' };

const entries: Entry[] = [];
/** Yinelenen uyarı ve hatalar kendi satırını bulsun */
const known = new Map<string, Entry>();
let earlier = '', opened = '', dropped = 0;
let started = false, saveTimer = 0, saveAt = Infinity;

function describe(data: unknown): string {
  if (data instanceof Error) {
    const where = (data.stack ?? '').split('\n').filter((l) => /^\s+at |@/.test(l)).slice(0, STACK_LINES).map((l) => `\n      ${l.trim()}`).join('');
    return `${data.name}: ${data.message}${where}${data.cause === undefined ? '' : `\n    nedeni: ${describe(data.cause)}`}`;
  }
  if (typeof data !== 'object' || data === null) return String(data);
  try {
    return JSON.stringify(data);
  } catch {
    return String(data); // kendine dönen nesne
  }
}

function write(level: Level, area: string, message: string, data: unknown, toConsole: boolean) {
  const text = data === undefined ? message : `${message}: ${describe(data)}`;
  const serious = level === 'warn' || level === 'error', key = `${level} ${area} ${text}`;
  const same = serious ? known.get(key) : undefined;
  if (same) same.times++;
  else {
    if (toConsole && (log.verbose || serious)) console[level](`[${area}] ${message}`, ...(data === undefined ? [] : [data]));
    const entry = { at: performance.now(), level, area, text, times: 1 };
    entries.push(entry);
    if (serious) known.set(key, entry);
    if (entries.length > MAX_ENTRIES) {
      const [old] = entries.splice(KEEP_FIRST, 1);
      known.delete(`${old.level} ${old.area} ${old.text}`);
      dropped++;
    }
  }
  saveSoon(level === 'error' && !same ? SAVE_DELAY_ERROR : SAVE_DELAY);
}

export const log = {
  /** Her satır konsola da düşsün mü */
  verbose: import.meta.env.DEV || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('log')),
  /** `area`: kısa yer adı (yükleme, yarış, ses...). `data`: hata ya da küçük bir nesne */
  debug: (area: string, message: string, data?: unknown) => write('debug', area, message, data, true),
  info: (area: string, message: string, data?: unknown) => write('info', area, message, data, true),
  warn: (area: string, message: string, data?: unknown) => write('warn', area, message, data, true),
  error: (area: string, message: string, data?: unknown) => write('error', area, message, data, true),
};

function saveSoon(delay: number) {
  if (!started) return;
  const at = performance.now() + delay;
  if (at >= saveAt) return; // daha erken bir yazma zaten bekliyor
  clearTimeout(saveTimer);
  saveAt = at;
  saveTimer = window.setTimeout(save, delay);
}

function save() {
  clearTimeout(saveTimer);
  saveAt = Infinity;
  try {
    localStorage.setItem(STORAGE_KEY, logText());
  } catch {
    // depolama kapalı ya da dolu: günlük bellekte sürer. Buradan günlüğe yazmak döngüye girer.
  }
}

/** Günlüğün tamamı; en yeni satır sonda */
export function logText(): string {
  const line = (e: Entry) =>
    `${(e.at / 1000).toFixed(1).padStart(7)} s  ${NAMES[e.level]}  ${e.area}: ${e.text}${e.times > 1 ? `  (${e.times} kez)` : ''}`;
  const lines = entries.map(line);
  if (dropped) lines.splice(KEEP_FIRST, 0, `    ... ${dropped} satır silindi ...`);
  return [...(earlier ? [earlier] : []), opened, ...lines].join('\n');
}

/** Sayfa açılınca bir kez: eski günlüğü alır, yakalanmayan hataları dinler, kapanırken yazar */
export function startLog() {
  if (started) return;
  started = true;
  const build = /[^/]+$/.exec(import.meta.url)?.[0] ?? '';
  opened = `=== ${new Date().toLocaleString('tr-TR')} · ${build.split('?')[0]}`;
  try {
    const old = localStorage.getItem(STORAGE_KEY) ?? '';
    earlier = old.length > MAX_EARLIER ? `...${old.slice(old.indexOf('\n', old.length - MAX_EARLIER))}` : old;
  } catch {
    // depolama kapalı: yalnız bu açılış görünür
  }
  // Tarayıcı bunları konsola kendisi de yazar
  addEventListener('error', (e) => {
    if (e.message) write('error', 'sayfa', 'Yakalanmayan hata', e.error ?? `${e.message} (${e.filename}:${e.lineno})`, false);
  });
  addEventListener('unhandledrejection', (e) => write('error', 'sayfa', 'Yakalanmayan hata (söz)', e.reason, false));
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => {
    log.debug('sayfa', document.hidden ? 'Arka plana geçti' : 'Öne geldi');
    if (document.hidden) save(); // telefonda sayfa buradan sonra habersiz kapatılabilir
  });
  addEventListener('online', () => log.info('sayfa', 'İnternet geldi'));
  addEventListener('offline', () => log.warn('sayfa', 'İnternet koptu'));
}

/** Günlüğü panoya koyar. Tarayıcı izin vermezse false */
export async function copyLog(): Promise<boolean> {
  const text = logText();
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Eski tarayıcı ya da http: geçici bir kutudan kopyala
    const box = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    box.style.cssText = 'position:fixed;opacity:0';
    document.body.append(box);
    box.select();
    let done = false;
    try {
      done = document.execCommand('copy');
    } catch (err) {
      log.warn('sayfa', 'Kopyalanamadı', err);
    }
    box.remove();
    return done;
  }
}
