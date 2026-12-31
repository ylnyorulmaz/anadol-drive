import { copyLog } from './log';
import type { Race } from './race/Race';
import type { Trip } from './road/Trip';
import type { Mode } from './settings';
import type { CarPhysics } from './vehicle/CarPhysics';

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

export const clock = (t: number) => {
  if (!Number.isFinite(t)) return '–';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

/** Ekrandaki sıra, yeni yer bu kadar sürünce değişir (s) */
const PLACE_HOLD = 0.4;

/** Aynı metni tekrar yazıp tarayıcıyı yormaz */
const text = (el: HTMLElement, value: string) => {
  if (el.textContent !== value) el.textContent = value;
};

export interface HudActions {
  car: (index: number) => void;
  toggleGearbox: () => void;
  toggleSound: () => void;
  radio: () => void;
  pause: () => void;
  reset: () => void;
}

export class Hud {
  private gauge = $('#gauge');
  private speedEl = $('#speed');
  private gearEl = $('#gear');
  private gearbox = $('#gearbox');
  private needle = document.querySelector('#gauge .fill') as SVGPathElement;
  private redline = document.querySelector('#gauge .red') as SVGPathElement;
  private countEl = $('#count');
  private carButtons: HTMLButtonElement[] = [];
  private place = 0;
  /** Gösterilen yer en son bu anda doğruydu (yarış saati, s) */
  private placeSince = 0;

  constructor(actions: HudActions, cars: string[]) {
    const on = (el: HTMLElement, fn: () => void) =>
      el.addEventListener('click', () => {
        fn();
        el.blur(); // Space el freni olarak kalsın, düğmeye basmasın
      });
    this.carButtons = cars.map((name, i) => {
      const b = document.createElement('button');
      b.innerHTML = `<kbd>${i + 1}</kbd>`;
      b.append(name);
      on(b, () => actions.car(i));
      $('#garage').append(b);
      return b;
    });
    on(this.gearbox, actions.toggleGearbox);
    on($('#sound'), actions.toggleSound);
    on($('#radio'), actions.radio);
    on($('#pause'), actions.pause);
    on($('#reset'), actions.reset);
  }

  setCar(index: number, limit: number) {
    this.carButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
    // Kırmızı bölge: kesicinin son %8'i
    const from = ((limit * 0.92) / (limit * 1.05)) * 100;
    this.redline.style.strokeDasharray = `0 ${from} ${100 - from} 200`;
  }

  setCredits(credits: { text: string; url: string }[]) {
    document.querySelectorAll('.credits').forEach((el) => el.replaceChildren('Credits:', ...credits.map(({ text, url }) =>
      Object.assign(document.createElement('a'), { textContent: text, href: url, target: '_blank', rel: 'noopener' }))));
  }

  /** Yükleme bitti: ekran sönünce tamamen gizlenir ki animasyonu arkada pil yemesin */
  ready() {
    const el = $('#loading');
    showProgress(1);
    el.classList.add('done');
    setTimeout(() => { if (!el.classList.contains('failed')) el.hidden = true; }, 700);
  }

  /** Göstergeler yalnızca sürüş varken görünür */
  show(on: boolean) {
    $('#hud').hidden = !on;
  }

  setCamera(name: string) {
    text($('#camera'), name);
  }

  /** Yarışta ve yolda kendi tablosu görünür, araba değiştirme düğmeleri gizlenir */
  setMode(mode: Mode) {
    $('#race').hidden = mode !== 'race';
    $('#trip').hidden = mode !== 'road';
    $('#garage').hidden = mode !== 'free';
    $('#wrong').hidden = true;
  }

  /** Göstergedeki sinyal okları */
  setSignal(left: boolean, right: boolean) {
    $('#signal-left').classList.toggle('on', left);
    $('#signal-right').classList.toggle('on', right);
  }

  setSound(on: boolean) {
    $('#sound').setAttribute('aria-pressed', String(on));
  }

  /** Radyo düğmesi: üstte tür, altta kanalın adı */
  setRadio(genre: string | null, detail: string) {
    $('#radio').setAttribute('aria-pressed', String(genre !== null));
    text($('#radio b'), genre ?? 'Radyo');
    text($('#radio small'), detail);
  }

  setShowcase(on: boolean) {
    $('#hud').classList.toggle('showcase', on);
  }

  update(car: CarPhysics) {
    const gears = car.drivetrain, limit = car.cfg.engine.limit;
    text(this.speedEl, String(Math.round(Math.abs(car.speed) * 3.6)));
    text(this.gearEl, gears.gear < 0 ? 'R' : String(gears.gear));
    text($('#brake'), gears.gear < 0 ? 'Geri' : 'Fren'); // aynı tuş dururken geri vitese geçirir
    text(this.gearbox, gears.mode === 'auto' ? 'Otomatik' : 'Manuel');
    this.needle.style.strokeDasharray = `${Math.min(100, (gears.rpm / (limit * 1.05)) * 100)} 200`;
    this.gauge.classList.toggle('shift', gears.mode === 'manual' && gears.rpm > limit * 0.92 && gears.gear < gears.topGear);
    if (Math.abs(car.speed) > 14) $('#help').classList.add('hide');
  }

  /** `record`: bu arabanın en iyi turu (s), bu yarış dahil */
  updateRace(race: Race | null, record = Infinity) {
    const waiting = race?.state === 'countdown', justStarted = race?.state === 'running' && race.time < 1;
    text(this.countEl, waiting ? String(Math.ceil(-race.time)) : justStarted ? 'Bas gaza!' : '');
    if (!race) return;
    $('#wrong').hidden = !race.wrongWay;

    const order = race.standings(), me = race.player;
    // Yan yana giderken sıra saniyede birkaç kez değişir: yeni yer biraz sürerse yaz
    const place = order.indexOf(me) + 1;
    if (place === this.place || waiting) this.placeSince = race.time;
    if (waiting || race.time - this.placeSince > PLACE_HOLD) this.place = place;
    text($('#place'), String(this.place));
    text($('#field'), `/ ${order.length}`);
    text($('#lap'), `${Math.min(race.laps, me.laps + 1)} / ${race.laps}`);
    text($('#time'), clock(Math.max(0, (me.finish ?? race.time) - (me.finish === null ? me.lapStart : 0))));
    text($('#best'), clock(record));
    $('#best').classList.toggle('fresh', Number.isFinite(record) && me.bestLap <= record);
  }

  updateTrip(trip: Trip | null) {
    $('#tip').hidden = !trip || trip.time > TIP_TIME;
    if (!trip) return;
    $('#wrong').hidden = !trip.wrongWay;
    text($('#left'), distance(trip.left));
    text($('#trip-time'), clock(trip.finishedAt || trip.time));
    text($('#passed'), String(trip.passed));
    text($('#hits'), String(trip.hits));
  }
}

/** Yolun başında gösterilen öğüt bu kadar durur (s) */
const TIP_TIME = 7;

/** Varışa kalan: yakında metre, uzakta kilometre */
const distance = (m: number) => (m < 995 ? `${Math.ceil(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

/** Yükleme çubuğu, 0..1 */
export function showProgress(part: number) {
  const bar = $('#loading-bar');
  bar.setAttribute('aria-valuenow', String(Math.round(part * 100)));
  (bar.firstElementChild as HTMLElement).style.transform = `translateX(${(part - 1) * 100}%)`;
}

/** İndirme durdu: yazı değişir, yeniden deneme düğmesi çıkar. İnmeye başlayınca eski hâline döner */
export function showSlow(on: boolean) {
  if ($('#loading').classList.contains('failed')) return;
  text($('#loading-text'), on ? 'İnternet yavaş, araba modelleri hâlâ iniyor' : 'Yükleniyor, lütfen bekleyiniz');
  $('#loading-retry').hidden = !on;
}

/** Oyun sürdürülemiyor: ne olduğunu söyler, yeniden denetir, kaydı kopyalatır */
export function showError(message: string) {
  const el = $('#loading');
  el.hidden = false;
  el.classList.remove('done');
  el.classList.add('failed');
  $('#screens').inert = $('#hud').inert = true; // arkadaki menü klavyeyle gezilmesin
  $('#loading-text').textContent = message;
  $('#loading-retry').hidden = $('#loading-copy').hidden = false;
  $('#loading-copy').onclick = (e) => void copyFrom(e.currentTarget as HTMLElement);
  $('#loading-retry').focus();
}

/** Günlüğü kopyalar, sonucu düğmenin üstüne yazar */
export async function copyFrom(button: HTMLElement) {
  const before = button.textContent;
  button.textContent = (await copyLog()) ? 'Kopyalandı' : 'Kopyalanamadı';
  setTimeout(() => { button.textContent = before; }, 2000);
}

let noticeTimer = 0;
/** Sürüşü kesmeyen kısa haber. `seconds` Infinity ise sonraki habere kadar durur; boş yazı kapatır */
export function showNotice(message: string, seconds = 7) {
  const el = $('#notice');
  clearTimeout(noticeTimer);
  el.textContent = message;
  el.hidden = !message;
  if (message && Number.isFinite(seconds)) noticeTimer = window.setTimeout(() => { el.hidden = true; }, seconds * 1000);
}
