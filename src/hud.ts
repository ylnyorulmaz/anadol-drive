import type { Race } from './race/Race';
import { RACE } from './race/Race';
import type { CarPhysics } from './vehicle/CarPhysics';

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

const clock = (t: number) => {
  if (!Number.isFinite(t)) return '–';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

/** Aynı metni tekrar yazıp tarayıcıyı yormaz */
const text = (el: HTMLElement, value: string) => {
  if (el.textContent !== value) el.textContent = value;
};

export interface HudActions {
  car: (index: number) => void;
  toggleGearbox: () => void;
  toggleRivals: () => void;
  toggleSound: () => void;
  restart: () => void;
}

export class Hud {
  private gauge = $('#gauge');
  private speedEl = $('#speed');
  private gearEl = $('#gear');
  private gearbox = $('#gearbox');
  private needle = document.querySelector('#gauge .fill') as SVGPathElement;
  private redline = document.querySelector('#gauge .red') as SVGPathElement;
  private countEl = $('#count');
  private results = $('#results');
  private carButtons: HTMLButtonElement[] = [];
  private shownResult: string | null = null;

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
    on($('#rivals'), actions.toggleRivals);
    on($('#sound'), actions.toggleSound);
    on($('#again'), actions.restart);
  }

  setCar(index: number, limit: number) {
    this.carButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
    // Kırmızı bölge: kesicinin son %8'i
    const from = ((limit * 0.92) / (limit * 1.05)) * 100;
    this.redline.style.strokeDasharray = `0 ${from} ${100 - from} 200`;
  }

  setCredits(credits: { text: string; url: string }[]) {
    $('#credits').replaceChildren('Credits:', ...credits.map(({ text, url }) =>
      Object.assign(document.createElement('a'), { textContent: text, href: url, target: '_blank', rel: 'noopener' })));
  }

  show() {
    $('#hud').hidden = false;
    $('#loading').classList.add('done');
  }

  setCamera(name: string) {
    text($('#camera'), name);
  }

  setRivals(on: boolean) {
    $('#rivals').setAttribute('aria-pressed', String(on));
    $('#race').hidden = !on;
  }

  setSound(on: boolean) {
    $('#sound').setAttribute('aria-pressed', String(on));
  }

  setShowcase(on: boolean) {
    $('#hud').classList.toggle('showcase', on);
  }

  update(car: CarPhysics) {
    const gears = car.drivetrain, limit = car.cfg.engine.limit;
    text(this.speedEl, String(Math.round(Math.abs(car.speed) * 3.6)));
    text(this.gearEl, gears.gear < 0 ? 'R' : String(gears.gear));
    text(this.gearbox, gears.mode === 'auto' ? 'Otomatik' : 'Manuel');
    this.needle.style.strokeDasharray = `${Math.min(100, (gears.rpm / (limit * 1.05)) * 100)} 200`;
    this.gauge.classList.toggle('shift', gears.mode === 'manual' && gears.rpm > limit * 0.92 && gears.gear < gears.topGear);
    if (Math.abs(car.speed) > 14) $('#help').classList.add('hide');
  }

  updateRace(race: Race | null) {
    const waiting = race?.state === 'countdown', justStarted = race?.state === 'running' && race.time < 1;
    text(this.countEl, waiting ? String(Math.ceil(-race.time)) : justStarted ? 'Bas gaza!' : '');
    if (!race || race.state !== 'finished') {
      this.results.hidden = true;
      this.shownResult = null;
    }
    if (!race) return;

    const order = race.standings(), me = race.player;
    text($('#place'), String(order.indexOf(me) + 1));
    text($('#field'), `/ ${order.length}`);
    text($('#lap'), `${Math.min(RACE.laps, Math.max(1, race.lapOf(me)))} / ${RACE.laps}`);
    text($('#time'), clock(Math.max(0, (me.finish ?? race.time) - (me.finish === null ? me.lapStart : 0))));
    text($('#best'), clock(me.bestLap));

    if (race.state === 'finished') {
      const rows = order.map((r) => `${r.name}|${r.finish === null ? 'yolda' : clock(r.finish)}`);
      const key = rows.join();
      if (key === this.shownResult) return;
      this.shownResult = key;
      const place = order.indexOf(me) + 1;
      text($('#verdict'), place === 1 ? 'Kazandın' : `${place}. oldun`);
      $('#table').replaceChildren(...order.map((r, i) => {
        const li = document.createElement('li');
        if (r === me) li.className = 'me';
        for (const cell of [`${i + 1}`, r.name, r.finish === null ? 'yolda' : clock(r.finish)]) {
          li.append(Object.assign(document.createElement('span'), { textContent: cell }));
        }
        return li;
      }));
      this.results.hidden = false;
    }
  }
}

export function showError(message: string) {
  const el = $('#loading');
  el.classList.remove('done');
  el.textContent = message;
}
