import { log } from '../log';

export type Genre = 'caz' | 'turku' | 'rock' | 'klasik';

interface Station {
  name: string;
  /** `https` şart: sayfa da öyle, tarayıcı düz `http` yayını engeller */
  url: string;
}

/**
 * Elle seçilmiş kanallar: ilki açılmazsa ya da koparsa sıradakine geçilir. Hiçbiri açılmazsa aynı türden kanal
 * Radio Browser'da (herkese açık kanal rehberi) `search` ile aranır. m3u8 yayınını Firefox çalamaz, yanında düz yayın da olsun.
 */
export const GENRES: Record<Genre, { name: string; stations: Station[]; search: string }> = {
  caz: {
    name: 'Caz', search: 'tag=jazz',
    stations: [
      { name: 'Radio Swiss Jazz', url: 'https://stream.srg-ssr.ch/srgssr/rsj/mp3/128' },
      { name: 'Joy Jazz', url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/JOY_JAZZ128AAC.aac' },
    ],
  },
  turku: {
    name: 'Türkü', search: 'name=t%C3%BCrk%C3%BC&countrycode=TR',
    stations: [
      { name: 'TRT Türkü', url: 'https://rd-trtturku.medya.trt.com.tr/master_128.m3u8' },
      { name: 'TürküRadyo', url: 'https://yayin.turkhosted.com/4591/stream' },
    ],
  },
  rock: {
    name: 'Rock', search: 'tag=rock',
    stations: [
      { name: 'JoyTürk Rock', url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/JOYTURK_ROCK128AAC.aac' },
      { name: 'Radio Paradise', url: 'https://stream.radioparadise.com/rock-192' },
    ],
  },
  klasik: {
    name: 'Klasik', search: 'tag=classical',
    stations: [
      { name: 'Borusan Klasik', url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/BORUSAN_KLASIK128AAC.aac' },
      { name: 'Radio Swiss Classic', url: 'https://stream.srg-ssr.ch/srgssr/rsc_de/mp3/128' },
    ],
  },
};
export const GENRE_LIST = Object.keys(GENRES) as Genre[];

const FINDERS = ['https://de1.api.radio-browser.info', 'https://fi1.api.radio-browser.info'];
/** Rehberden alınan kanal sayısı ve rehberin beklendiği süre (ms) */
const FOUND_MAX = 3, FIND_WAIT = 5000;
/** Kanal bu kadar sürede çalmazsa sıradakine geçilir (s) */
const TUNE_WAIT = 9;
/** Bu kadar çalan kanal sağlam sayılır (s): koparsa yedekler baştan denenir */
const STEADY = 15;
/** Yayının sesi; motorun altında kalmasın, onu da örtmesin. iPhone'da kısılamaz, telefonun ses tuşu geçerlidir. */
const LEVEL = 0.55;
/** Cızırtı: kanal aranırken, tam zangırdamada, yayın kesildiği an (0..1) */
const HISS = { tuning: 0.5, shaking: 0.4, cut: 0.9 };
/** Zangırdayınca yayın kesik kesik gelir: başladığı zangırdama, tam zangırdamada saniyedeki kesik, kesiğin süresi (s) */
const CUT = { from: 0.25, rate: 1.2, min: 0.05, more: 0.15 };
/** Takla: `upright` ilkinin altına inince kanal kayar, ikincinin üstüne çıkmadan bir daha kaymaz */
const ROLL = { over: 0.2, back: 0.8 };

export interface RadioHost {
  /** Cızırtı düzeyi, 0..1 */
  hiss: (level: number) => void;
  /** Düğmenin yazısı; tür null ise radyo kapalı */
  show: (genre: string | null, detail: string) => void;
  notice: (message: string) => void;
}

/**
 * Araba radyosu. Kanalın kendi canlı yayınını düz bir <audio> öğesiyle açar, hiçbir şey kaydetmez.
 *
 * Yayın Web Audio'dan geçirilmez: çoğu kanal buna izin vermez (CORS), iOS'ta m3u8 de o yoldan sessiz kalır.
 * Bu yüzden cızırtıyı oyun kendisi üretir (`hiss`), yayının da yalnız sesini kısar ya da susturur.
 */
export class Radio {
  private el = new Audio();
  private genre: Genre | null = null;
  private state: 'tuning' | 'playing' | 'blocked' = 'tuning';
  /** Oyun sürüyor ve ses açık; değilse yayın durur, veri de harcamaz */
  private allowed = false;
  private queue: Station[] = [];
  private at = 0;
  /** Arka arkaya açılmayan kanal */
  private fails = 0;
  private searched = false;
  /** Rehber beklenirken zaman aşımı sayılmaz */
  private searching = false;
  /** Bu durumda geçen süre (s) */
  private time = 0;
  /** Kalan kesik (s) */
  private cut = 0;
  private rolled = false;
  /** iOS sayfanın ses düzeyini değiştirmesine izin vermez; o zaman kesikler `muted` ile yapılır */
  private volumeWorks = true;
  private lastHiss = 0;

  constructor(private host: RadioHost) {
    const { el } = this;
    el.preload = 'none';
    el.volume = LEVEL;
    el.addEventListener('playing', () => {
      if (!this.live) return;
      // iOS yazılan değeri bir an doğru gösterip sonra 1'e döndürür, onun için burada bakılır
      const works = Math.abs(el.volume - 1) > 0.01;
      if (works !== this.volumeWorks) log.info('radyo', works ? 'Ses düzeyi ayarlanabiliyor' : 'Tarayıcı ses düzeyini ayarlatmıyor');
      this.volumeWorks = works;
      if (this.state !== 'playing') log.info('radyo', `Çalıyor: ${this.station.name}`);
      this.enter('playing');
    });
    el.addEventListener('waiting', () => { if (this.live && this.state === 'playing') this.enter('tuning'); });
    el.addEventListener('error', () => { if (this.live) this.next(`Açılmadı (${el.error?.code ?? '?'})`); });
    el.addEventListener('ended', () => { if (this.live) this.next('Yayın bitti'); });
    // Telefon araması, kulaklığın çıkması ya da tarayıcı durdurdu: sıradaki dokunuşta sürer
    el.addEventListener('pause', () => { if (this.live && el.paused && !el.ended) this.enter('blocked'); });
    const retry = () => { if (this.live && this.state === 'blocked') this.tune(); };
    for (const type of ['pointerup', 'keydown'] as const) addEventListener(type, retry, { passive: true });
  }

  get playing(): Genre | null {
    return this.genre;
  }

  /** Bir düğmeye basış: kapalı, caz, türkü, rock, klasik, kapalı... */
  get following(): Genre | null {
    return this.genre === null ? GENRE_LIST[0] : GENRE_LIST[GENRE_LIST.indexOf(this.genre) + 1] ?? null;
  }

  /** Türü açar; null kapatır. Yayın ancak `allow(true)` iken başlar. */
  pick(genre: Genre | null) {
    if (genre === this.genre) return;
    log.info('radyo', genre ? GENRES[genre].name : 'Kapandı');
    this.genre = genre;
    this.queue = genre ? [...GENRES[genre].stations] : [];
    this.at = this.fails = 0;
    this.searched = this.searching = false;
    if (genre && this.allowed) this.tune();
    else {
      this.silence();
      this.enter('tuning');
    }
  }

  /** Menü açılınca, sekme arkaya geçince ya da ses kapanınca false */
  allow(on: boolean) {
    if (on === this.allowed) return;
    this.allowed = on;
    if (!this.genre) return;
    if (!on) this.silence();
    else if (!this.searching) this.tune(); // canlı yayın: durdurulan yerden değil, o andan sürer
  }

  /** Sürerken her karede. shake: 0..1 zangırdama ve toprak sarsıntısı, upright: 1 dik, -1 ters */
  update(dt: number, shake: number, upright: number) {
    if (upright > ROLL.back) this.rolled = false;
    else if (upright < ROLL.over && !this.rolled) {
      this.rolled = true;
      if (this.live) this.jump();
    }
    if (!this.live) return;
    this.time += dt;
    if (this.state === 'tuning') {
      if (this.time > TUNE_WAIT && !this.searching) this.next('Cevap yok');
      else this.setHiss(HISS.tuning);
      return;
    }
    if (this.state === 'blocked') return this.setHiss(0);
    if (this.time > STEADY) this.fails = 0;
    this.cut -= dt;
    const rough = Math.max(0, (shake - CUT.from) / (1 - CUT.from));
    if (this.cut <= 0 && Math.random() < rough * CUT.rate * dt) this.cut = CUT.min + Math.random() * CUT.more;
    const cut = this.cut > 0;
    this.setCut(cut);
    this.setHiss(cut ? HISS.cut : shake * HISS.shaking);
  }

  private get station(): Station {
    return this.queue[this.at];
  }

  /** Yayın şu an çalmalı mı */
  private get live() {
    return this.genre !== null && this.allowed;
  }

  private enter(state: Radio['state']) {
    this.state = state;
    this.time = this.cut = 0;
    this.setCut(false);
    if (!this.genre) return this.host.show(null, '');
    this.host.show(GENRES[this.genre].name, state === 'playing' ? this.station.name : state === 'blocked' ? 'dokun, sürsün' : 'aranıyor');
  }

  private tune() {
    const { el, station } = this;
    this.enter('tuning');
    el.src = station.url;
    // Açılmayan kanalı 'error' olayı yakalar; burada yalnız dokunuş isteyen tarayıcı önemli
    el.play()?.catch((err: unknown) => {
      if (!this.live || this.station !== station || (err as Error)?.name !== 'NotAllowedError') return;
      log.info('radyo', 'Tarayıcı dokunuş bekliyor');
      this.enter('blocked');
    });
  }

  private silence() {
    this.el.pause();
    this.el.removeAttribute('src');
    this.el.load(); // bağlantıyı da kapatır
    this.setHiss(0);
  }

  private next(why: string) {
    log.warn('radyo', `${this.station.name}: ${why}`);
    if (++this.fails < this.queue.length) {
      this.at = (this.at + 1) % this.queue.length;
      this.tune();
    } else if (!this.searched) void this.search();
    else this.giveUp();
  }

  /** Seçtiğimiz kanalların hiçbiri açılmadı: aynı türden, o an çalışan birkaç kanal bul */
  private async search() {
    const { queue } = this, { search } = GENRES[this.genre!];
    this.searched = this.searching = true;
    this.el.removeAttribute('src');
    this.enter('tuning');
    let found: Station[] = [];
    for (const server of FINDERS) {
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), FIND_WAIT);
      try {
        const reply = await fetch(`${server}/json/stations/search?${search}&is_https=true&hidebroken=true&order=clickcount&reverse=true&limit=20`, { signal: stop.signal });
        if (!reply.ok) throw new Error(`HTTP ${reply.status}`);
        found = pickFound(await reply.json(), queue);
        break;
      } catch (err) {
        log.warn('radyo', 'Kanal rehberine ulaşılamadı', err);
      } finally {
        clearTimeout(timer);
      }
      if (this.queue !== queue) return;
    }
    if (this.queue !== queue) return; // bu arada tür değişti
    this.searching = false;
    log.info('radyo', `Rehberden ${found.length} kanal`);
    if (!found.length) return this.giveUp();
    this.at = this.fails = queue.length;
    queue.push(...found);
    if (this.allowed) this.tune();
  }

  private giveUp() {
    const { name } = GENRES[this.genre!];
    this.pick(null);
    this.host.notice(navigator.onLine === false ? 'İnternet yok, radyo kapandı.' : `${name} kanalları şu an açılmıyor, radyo kapandı.`);
  }

  /** Takla: ibre rastgele başka bir türe kayar. Oyuncunun kayıtlı seçimi değişmez. */
  private jump() {
    const others = GENRE_LIST.filter((g) => g !== this.genre);
    this.pick(others[Math.floor(Math.random() * others.length)]);
  }

  private setCut(on: boolean) {
    const { el } = this, volume = on ? 0.05 : LEVEL, muted = on && !this.volumeWorks;
    if (this.volumeWorks && el.volume !== volume) el.volume = volume;
    if (el.muted !== muted) el.muted = muted;
  }

  private setHiss(level: number) {
    if (level === this.lastHiss || (level && Math.abs(level - this.lastHiss) < 0.02)) return;
    this.lastHiss = level;
    this.host.hiss(level);
  }
}

/** Rehberin cevabından bizde olmayan, https ve düz (m3u8 olmayan) yayınları seçer */
function pickFound(reply: unknown, have: Station[]): Station[] {
  const list = Array.isArray(reply) ? (reply as { name?: unknown; url_resolved?: unknown; hls?: unknown }[]) : [];
  const urls = new Set(have.map((s) => s.url)), found: Station[] = [];
  for (const { name, url_resolved: url, hls } of list) {
    if (typeof name !== 'string' || !name.trim() || typeof url !== 'string' || !url.startsWith('https://') || hls || urls.has(url)) continue;
    urls.add(url);
    found.push({ name: name.trim().slice(0, 40), url });
    if (found.length === FOUND_MAX) break;
  }
  return found;
}
