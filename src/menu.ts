import { CAMERA_NAMES, cameraCount, cameraFor } from './cameras';
import type { CarConfig } from './carsConfig';
import { clock, copyFrom } from './hud';
import { log, logText } from './log';
import { DIFFICULTIES, type Difficulty, type Race } from './race/Race';
import { ROUTES, type Route, type Trip } from './road/Trip';
import { LAP_CHOICES, type Mode, PAINTS, PLAIN, type Records, type Settings } from './settings';
import { NUMBERS, STRIPES } from './vehicle/stickers';

export type Screen = 'main' | 'race' | 'settings' | 'controls' | 'log' | 'results';

export interface MenuHost {
  settings: Settings;
  records: Records;
  /** Sürmekte olan yarış ya da serbest sürüş var mı (Devam et / Baştan başla görünsün mü) */
  active: () => boolean;
  sound: () => 'on' | 'off' | 'broken';
  /** Modeli inmiş mi; inmeyen araba seçilemez */
  available: (car: number) => boolean;
  /** Menü tıkı: gezinirken false, bir şey seçince true */
  tick: (chosen: boolean) => void;
  start: () => void;
  toggleSound: () => void;
  setGearbox: (mode: Settings['gearbox']) => void;
  setCamera: (index: number) => void;
  /** Renk ya da sticker değişti: arabaları yeniden boya */
  repaint: () => void;
  /** Ekran değişince ya da araç seçilince; null = menü kapandı */
  changed: (screen: Screen | null) => void;
}

/** Yarış bitince basılı kalan sürüş tuşları menüyü tetiklemesin (ms) */
const RESULTS_GUARD = 900;

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const cycle = <T>(list: readonly T[], current: T, dir: number) => list[(list.indexOf(current) + dir + list.length) % list.length];
const LEVELS = Object.keys(DIFFICULTIES) as Difficulty[];
const ROUTE_LIST = Object.keys(ROUTES) as Route[];
const MODES: Record<Mode, string> = { race: '5 rakiple yarış', road: 'Trafikli yol', free: 'Serbest sürüş' };
const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
const horsepower = (c: CarConfig) => Math.round(Math.max(...c.engine.torque.map(([rpm, nm]) => (rpm * nm) / 7127)));

/** Ana menü, duraklatma, yeni yarış, ayarlar ve sonuç ekranı. Hepsi klavyeyle gezilir. */
export class Menu {
  private stack: Screen[] = [];
  private root = $('#screens');
  private cards: HTMLButtonElement[] = [];
  /** İlki fabrika rengi, sonra PAINTS sırası */
  private swatches: HTMLButtonElement[] = [];
  private custom = $<HTMLInputElement>('#custom-color');
  private guardUntil = 0;
  private shownResult = '';
  /** Yeni yarış ekranına girerkenki seçimler; "Geri" bunlara döner */
  private before: Pick<Settings, 'car' | 'mode' | 'laps' | 'route' | 'difficulty' | 'colors' | 'stickers'> | null = null;

  constructor(private host: MenuHost, private carList: CarConfig[]) {
    this.cards = carList.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      const line = (tag: string, text: string) => b.append(Object.assign(document.createElement(tag), { textContent: text }));
      line('b', c.name);
      b.disabled = !host.available(i);
      line('span', b.disabled ? 'İnmedi, sayfayı yenile' : `${horsepower(c)} bg · ${c.mass} kg`);
      line('span', c.drivetrain === 'RWD' ? 'Arkadan itiş' : 'Önden çekiş');
      b.addEventListener('click', () => this.pickCar(i));
      $('#cards').append(b);
      return b;
    });

    this.swatches = [['Orijinal', 0] as [string, number], ...PAINTS].map(([name, color], i) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', title: name });
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', name);
      if (i) b.style.background = css(color);
      b.addEventListener('click', () => this.pickColor(i ? color : null));
      return b;
    });
    $('#colors').prepend(...this.swatches);
    this.custom.addEventListener('input', () => this.pickColor(parseInt(this.custom.value.slice(1), 16)));

    const on = (id: string, fn: () => void) => $(`#${id}`).addEventListener('click', fn);
    on('m-resume', () => this.close());
    on('m-new', () => this.open('race'));
    on('m-restart', () => this.host.start());
    on('m-settings', () => this.open('settings'));
    on('m-controls', () => this.open('controls'));
    on('m-log', () => this.open('log'));
    on('log-copy', () => void copyFrom($('#log-copy')));
    on('m-start', () => this.host.start());
    on('again', () => this.host.start());
    on('r-new', () => this.open('race'));
    on('r-menu', () => this.open('main'));
    for (const id of ['o-stripe', 'o-number', 'o-mode', 'o-route', 'o-level', 'o-laps', 'o-sound', 'o-gearbox', 'o-camera']) on(id, () => this.change(id, 1));
    this.root.addEventListener('click', (e) => { if ((e.target as Element).closest('button')) this.host.tick(true); });
    this.root.querySelectorAll('.back').forEach((b) => b.addEventListener('click', () => this.back()));
  }

  get screen(): Screen | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  open(screen: Screen) {
    if (this.screen === screen) return;
    if (screen === 'results') {
      this.stack = [];
      this.guardUntil = performance.now() + RESULTS_GUARD;
    }
    if (screen === 'race') {
      const { car, mode, laps, route, difficulty, colors, stickers } = this.host.settings;
      this.before = { car, mode, laps, route, difficulty, colors: { ...colors }, stickers: { ...stickers } };
    }
    this.stack.push(screen);
    this.show();
    if (screen !== 'log') return;
    const box = $('#log-text');
    box.textContent = logText();
    box.scrollTop = box.scrollHeight; // en yeni satır altta
  }

  /** Sürüş yarıda kesildi: hangi ekran açık olursa olsun ana menüye döner */
  home() {
    this.stack = ['main'];
    this.show();
  }

  close() {
    this.stack = [];
    this.show();
  }

  private back() {
    if (this.screen === 'race') {
      Object.assign(this.host.settings, this.before);
      this.host.repaint();
    }
    if (this.stack.length > 1) {
      this.stack.pop();
      this.show();
    } else if (this.screen === 'results') this.open('main');
    else if (this.host.active()) this.close();
  }

  private show() {
    const { screen } = this;
    log.debug('menü', screen ?? 'kapandı');
    this.root.hidden = screen === null;
    $('#hud').inert = screen !== null;
    this.root.querySelectorAll<HTMLElement>('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== screen; });
    this.refresh();
    this.host.changed(screen);
    // Yeni sürüşte seçili araba odakta: Enter hemen başlatır, mod bir üstte
    if (screen) (screen === 'race' ? this.cards[this.host.settings.car] : this.stops()[0])?.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
  }

  /** Metinleri ve seçili durumları ayarlardan tazeler */
  refresh() {
    const { settings: s } = this.host;
    const active = this.host.active();
    $('#m-resume').hidden = $('#m-restart').hidden = !active;
    $('#m-title').textContent = active ? 'Duraklatıldı' : 'Anadolu Test Pisti';
    this.root.classList.toggle('paused', active && this.stack[0] === 'main' && this.screen !== 'race');
    this.cards.forEach((c, i) => {
      c.setAttribute('aria-checked', String(i === s.car));
      c.tabIndex = i === s.car ? 0 : -1;
    });
    const { id, blurb, model, cameras } = this.carList[s.car];
    const record = this.host.records[id];
    $('#blurb').textContent = record ? `${blurb} Rekorun ${clock(record)}.` : blurb;
    const color = s.colors[id] ?? null, chosen = color === null ? 0 : PAINTS.findIndex(([, c]) => c === color) + 1 || -1;
    this.swatches[0].style.background = css(model.paint.factory);
    this.swatches.forEach((b, i) => {
      b.setAttribute('aria-checked', String(i === chosen));
      b.tabIndex = i === Math.max(0, chosen) ? 0 : -1;
    });
    const mixed = this.custom.parentElement!;
    mixed.classList.toggle('on', chosen < 0);
    mixed.style.background = chosen < 0 ? css(color!) : '';
    this.custom.value = css(color ?? model.paint.factory);
    const value = (id: string, text: string) => { $(`#${id} .value`).textContent = text; };
    const sticker = s.stickers[id] ?? PLAIN;
    value('o-stripe', STRIPES[sticker.stripe]);
    value('o-number', sticker.number ? String(sticker.number) : 'Yok');
    value('o-mode', MODES[s.mode]);
    value('o-route', ROUTES[s.route].name);
    value('o-laps', String(s.laps));
    value('o-level', DIFFICULTIES[s.difficulty].name);
    $('#o-laps').hidden = $('#o-level').hidden = s.mode !== 'race';
    $('#o-route').hidden = s.mode !== 'road';
    value('o-sound', { on: 'Açık', off: 'Kapalı', broken: 'Açılamadı' }[this.host.sound()]);
    value('o-gearbox', s.gearbox === 'auto' ? 'Otomatik' : 'Manuel');
    value('o-camera', CAMERA_NAMES[cameraFor(s.camera, cameras)]);
  }

  private pickCar(index: number) {
    if (index === this.host.settings.car) return;
    this.host.settings.car = index;
    this.refresh();
    this.host.changed(this.screen);
  }

  private pickColor(color: number | null) {
    const { colors, car } = this.host.settings, { id } = this.carList[car];
    if (color === null) delete colors[id];
    else colors[id] = color;
    this.host.repaint();
    this.refresh();
  }

  private change(id: string, dir: 1 | -1) {
    const { host } = this, s = host.settings;
    if (id === 'o-stripe' || id === 'o-number') this.changeSticker(id, dir);
    else if (id === 'o-laps') s.laps = cycle(LAP_CHOICES, s.laps, dir);
    else if (id === 'o-level') s.difficulty = cycle(LEVELS, s.difficulty, dir);
    else if (id === 'o-mode') s.mode = cycle(Object.keys(MODES) as Mode[], s.mode, dir);
    else if (id === 'o-route') s.route = cycle(ROUTE_LIST, s.route, dir);
    else if (id === 'o-sound') host.toggleSound();
    else if (id === 'o-gearbox') host.setGearbox(s.gearbox === 'auto' ? 'manual' : 'auto');
    else if (id === 'o-camera') {
      const { cameras } = this.carList[s.car], count = cameraCount(cameras);
      host.setCamera((cameraFor(s.camera, cameras) + dir + count) % count);
    }
    this.refresh();
  }

  private changeSticker(id: string, dir: 1 | -1) {
    const { stickers, car } = this.host.settings, carId = this.carList[car].id;
    const { stripe, number } = stickers[carId] ?? PLAIN;
    stickers[carId] = id === 'o-stripe'
      ? { stripe: (stripe + dir + STRIPES.length) % STRIPES.length, number }
      : { stripe, number: cycle(NUMBERS, number, dir) };
    this.host.repaint();
  }

  /** Yukarı / aşağı tuşlarının gezdiği duraklar; araç kartları ve renkler birer duraktır */
  private stops(): HTMLElement[] {
    const section = this.root.querySelector<HTMLElement>(`[data-screen="${this.screen}"]`);
    return [...(section?.querySelectorAll('button') ?? [])].filter((b) => !b.hidden && !b.disabled && b.tabIndex >= 0);
  }

  /** Menü açıkken bütün tuşlar buraya gelir. true: tuş oyuna geçmesin. */
  key(e: KeyboardEvent): boolean {
    if (!this.screen) return false;
    const guarded = this.screen === 'results' && performance.now() < this.guardUntil;
    const activate = e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space';
    if (guarded || (e.repeat && activate)) {
      e.preventDefault();
      return true;
    }
    const focused = document.activeElement as HTMLButtonElement;
    const onCustom = document.activeElement === this.custom;
    if (onCustom && activate) return true; // tarayıcı kendi renk seçicisini açsın
    const vertical = { ArrowDown: 1, KeyS: 1, ArrowUp: -1, KeyW: -1 }[e.code] ?? 0;
    const horizontal = { ArrowRight: 1, KeyD: 1, ArrowLeft: -1, KeyA: -1 }[e.code] ?? 0;

    if (vertical || horizontal) {
      e.preventDefault();
      if (e.repeat) return true; // yarıştan basılı kalan tuş menüde kaymasın
    }
    if (vertical) {
      const stops = this.stops(), at = stops.indexOf(onCustom ? stops.find((b) => this.swatches.includes(b as HTMLButtonElement))! : focused);
      stops[at < 0 ? 0 : (at + vertical + stops.length) % stops.length]?.focus();
      this.host.tick(false);
    } else if (horizontal) {
      if (this.cards.includes(focused)) {
        const next = this.cards.indexOf(cycle(this.cards.filter((c) => !c.disabled), focused, horizontal));
        this.pickCar(next);
        this.cards[next].focus();
        this.host.tick(false);
      } else if (onCustom || this.swatches.includes(focused)) {
        // Son durak renk seçicidir; üstüne gelmek rengi değiştirmez, Enter açar
        const next = cycle<HTMLElement>([...this.swatches, this.custom], onCustom ? this.custom : focused, horizontal);
        if (next !== this.custom) next.click();
        next.focus();
      } else if (focused?.classList.contains('option')) {
        this.change(focused.id, horizontal as 1 | -1);
        this.host.tick(false);
      }
    } else if (activate) {
      if (!this.stops().includes(focused)) { // fareyle boşluğa tıklanıp odak kaybolduysa
        e.preventDefault();
        this.stops()[0]?.focus();
      } else if (e.code !== 'Space' && (this.cards.includes(focused) || this.swatches.includes(focused))) {
        e.preventDefault();
        this.host.start();
      }
    } else if (!e.repeat) {
      if (e.code === 'Escape' || (e.code === 'KeyP' && this.screen === 'main')) this.back();
      else if (e.code === 'KeyN') {
        this.host.toggleSound();
        this.refresh();
      }
    }
    return true;
  }

  /** Yol modunda varınca */
  updateArrival(trip: Trip) {
    const key = `yol ${trip.finishedAt}`;
    if (key === this.shownResult) return;
    this.shownResult = key;
    $('#verdict').textContent = trip.hits ? 'Vardın' : 'Kazasız vardın';
    $('#my-best').textContent = trip.hits ? `Yolda ${trip.hits} arabaya çarptın.` : 'Kimseye çarpmadan geldin.';
    $('#again').textContent = 'Yeniden sür';
    $('#table').replaceChildren(...[['Süre', clock(trip.finishedAt)], ['Solladığın araba', String(trip.passed)]].map((row) => {
      const li = document.createElement('li');
      li.className = 'fact';
      li.append(...row.map((textContent) => Object.assign(document.createElement('span'), { textContent })));
      return li;
    }));
  }

  /** Oyuncu bitirdikten sonra her karede; geridekiler geldikçe liste dolar. `previous`: bu yarıştan önceki rekor */
  updateResults(race: Race, previous = Infinity) {
    const order = race.standings(), me = race.player;
    const cells = order.map((r, i) => [`${i + 1}`, r.name, r.finish === null ? 'yolda' : clock(r.finish)]);
    const key = cells.join('|') + race.player.finish;
    if (key === this.shownResult) return;
    this.shownResult = key;
    $('#again').textContent = 'Yeniden yarış';
    const place = order.indexOf(me) + 1;
    $('#verdict').textContent = place === 1 ? 'Kazandın' : `${place}. oldun`;
    const best = Number.isFinite(me.bestLap) ? `En iyi turun ${clock(me.bestLap)}. ` : '';
    $('#my-best').textContent = best + (me.bestLap < previous ? 'Yeni rekor!' : Number.isFinite(previous) ? `Rekorun ${clock(previous)}.` : '');
    $('#table').replaceChildren(...cells.map((row, i) => {
      const li = document.createElement('li');
      if (order[i] === me) li.className = 'me';
      li.append(...row.map((textContent) => Object.assign(document.createElement('span'), { textContent })));
      return li;
    }));
  }
}
