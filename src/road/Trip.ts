import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { log } from '../log';
import type { TrackState } from '../race/AiDriver';
import type { Session } from '../race/Race';
import { WrongWay } from '../race/wrongWay';
import type { Car } from '../vehicle/Car';
import { PHYSICS_DT, type DriveInput } from '../vehicle/CarPhysics';
import type { Track } from '../world/track';
import { LANE, TrafficDriver } from './TrafficDriver';

export type Route = 'short' | 'normal' | 'long';

/** Yol uzunluğu: varıştan önce kaç tam tur. Üstüne start ile varış arasındaki yol eklenir. */
export const ROUTES: Record<Route, { name: string; rounds: number }> = {
  short: { name: 'Kısa', rounds: 0 },
  normal: { name: 'Orta', rounds: 1 },
  long: { name: 'Uzun', rounds: 2 },
};

/**
 * Yoldaki öteki arabalar: `car` modelin kimliği, `speed` keyfince gittiği hız aralığı (km/h).
 * Sayıyı 7'nin üstüne çıkarma: iz, inekler ve farlar oyuncuyla birlikte 8 arabalık (bkz. AGENTS.md).
 */
export const TRAFFIC: { car: string; dir: 1 | -1; speed: [number, number]; color: number }[] = [
  { car: 'haciaga-131', dir: 1, speed: [40, 52], color: 0xe6dcc0 },
  { car: 'bozkir-66', dir: 1, speed: [34, 46], color: 0x1c6468 },
  { car: 'atmaca-slx', dir: -1, speed: [48, 62], color: 0x2a6aa5 },
  { car: 'poyraz-cup', dir: -1, speed: [52, 66], color: 0xd8951a },
  { car: 'napoli-sprint', dir: -1, speed: [48, 62], color: 0x8f989d },
  { car: 'yukcu-67', dir: 1, speed: [32, 44], color: 0x35523a },
  { car: 'bozkir-71', dir: -1, speed: [44, 58], color: 0xe6dcc0 },
];
const COLORS = [0xe6dcc0, 0x2a6aa5, 0xd8951a, 0x8f989d, 0x1c6468, 0xf2f0e9, 0x7d1620, 0x35523a, 0x4a4f55];

/** Yeni arabanın yola çıktığı en yakın yer (m): yol boyunca ve kuş uçuşu. Daha yakında belirdiği görülür. */
const SPAWN = { same: 400, oncoming: 480 }, SPAWN_AIR = 260;
/** Geride kalan araba bu kadar uzaklaşınca ileride yeniden kullanılır (m) */
const BEHIND = { same: 100, oncoming: 90 };
/** Önde bundan uzağa kaçan da geri alınır (m) */
const TOO_FAR = 1000, LAST = 940;
/**
 * Arka arkaya giden iki araba arasındaki yol (m). Karşıdan gelenlerin `BUNCHED` kadarı öncekinin peşindedir,
 * ötekiler ara verir: solladığın boşluk bu aradır. Sollarken arası saniyede ~40 m kapanır.
 */
const SPACING = { same: [60, 260], bunched: [35, 90], open: [380, 620] } as const;
const BUNCHED = 0.45;
/** Karşı şeritteki oyuncuya bu uzaklıkta selektör yapar (m) */
const FLASH = 280;
/** Oyuncu karşı şeritte sayılır: orta çizgiden bu kadar solda (m) */
const OVER = 0.4;

export interface TrafficCar {
  car: Car;
  driver: TrafficDriver;
  at: TrackState;
  /** Oyuncunun gidiş yönünde aradaki yol (m); + önde */
  gap: number;
  /** Selektör yapıyor */
  flash: boolean;
  /** Kaza yapmış ya da takılmış: dörtlüleri yanar */
  wrecked: boolean;
  /** Yola konduğundan beri: oyuncu çarptı mı, solladı mı */
  hit: boolean;
  passed: boolean;
  /** Yeniden yola çıkarken öndekiyle arasında kalacak yol (m) */
  spacing: number;
  /** Hareketsiz ya da yoldan çıkmış geçen süre (s) */
  stuck: number;
}

export class Trip implements Session {
  state: 'running' | 'finished' = 'running';
  time = 0;
  readonly place = 1;
  /** Varışa kalan yol (m) */
  left: number;
  /** Varış anı (s) */
  finishedAt = 0;
  passed = 0;
  hits = 0;
  readonly at: TrackState;
  readonly traffic: TrafficCar[];
  /** Oyuncunun yana hızı (m/s), + sola */
  drift = 0;
  private cooldown: TrafficDriver;
  private wrong = new WrongWay();

  constructor(
    private world: RAPIER.World, private track: Track, start: number, finish: number,
    readonly player: Car, cars: Car[], route: Route, private random: () => number = Math.random,
  ) {
    const s = track.atDistance(start);
    player.teleport(track.point(s, -LANE, 0, new Vector3()), s.t);
    this.at = { index: track.indexAt(start), offset: -LANE, dist: LANE };
    this.left = finish - start + ROUTES[route].rounds * track.length;
    this.cooldown = new TrafficDriver(track, 1, 11);
    this.traffic = cars.map((car, i) => ({
      car, driver: new TrafficDriver(track, TRAFFIC[i].dir, 0), at: { index: 0, offset: 0, dist: 0 },
      gap: 0, flash: false, wrecked: false, hit: false, passed: false, spacing: 0, stuck: 0,
    }));
    // İlk arabalar daha yakın: yol boş başlamasın
    let same = 130, oncoming = 330;
    this.traffic.forEach((t, i) => {
      this.put(t, i, t.driver.dir > 0 ? same : oncoming, 0);
      if (t.driver.dir > 0) same += t.spacing;
      else oncoming += t.spacing;
    });
  }

  /** Fizik adımından önce: bütün arabaları sürer */
  step(input: DriveInput) {
    this.time += PHYSICS_DT;
    const { player, traffic } = this;
    const me = { car: player.physics, at: this.at };
    player.physics.step(this.state === 'finished'
      ? this.cooldown.drive(player.physics, this.at, traffic.map((t) => ({ car: t.car.physics, at: t.at })), PHYSICS_DT)
      : input);
    for (const t of traffic) {
      const others = [me, ...traffic.filter((o) => o !== t).map((o) => ({ car: o.car.physics, at: o.at }))];
      t.car.physics.step(t.wrecked ? { throttle: 0, brake: 0, steer: 0, handbrake: true } : t.driver.drive(t.car.physics, t.at, others, PHYSICS_DT));
    }
  }

  /** Fizik adımından sonra: yol, sollama, çarpma ve trafiğin yenilenmesi */
  measure() {
    const n = this.track.samples.length, metres = this.track.length / n;
    const p = this.player.physics, at = locate(this.track, p.body.translation());
    let d = at.index - this.at.index;
    if (d > n / 2) d -= n;
    if (d < -n / 2) d += n;
    Object.assign(this.at, at);
    const here = this.track.at(at.index), v = p.body.linvel();
    this.drift = v.x * here.left.x + v.z * here.left.z;
    if (this.state === 'running') {
      this.left -= d * metres;
      this.wrong.update(p, here, at.dist, PHYSICS_DT);
      if (this.left <= 0) {
        this.left = 0;
        this.state = 'finished';
        this.finishedAt = this.time;
        p.drivetrain.mode = 'auto';
        log.info('yol', 'Vardı', { saniye: +this.time.toFixed(1), sollama: this.passed, çarpma: this.hits });
      }
    }

    this.traffic.forEach((t, i) => {
      const c = t.car.physics, dir = t.driver.dir;
      Object.assign(t.at, locate(this.track, c.body.translation()));
      t.gap = this.gapTo(t.at.index);
      if (!t.hit && Math.abs(t.gap) < 8 && this.touching(t.car)) {
        t.hit = true;
        if (this.state === 'running') this.hits++;
        log.info('yol', `Çarpma: ${dir > 0 ? 'önündeki araba' : 'karşıdan gelen'}`, { kmh: Math.round(p.speed * 3.6), kalan: Math.round(this.left) });
      }
      if (dir > 0 && !t.passed && t.gap < -5 && this.state === 'running') {
        t.passed = true;
        if (!t.wrecked) this.passed++;
      }
      t.flash = dir < 0 && !t.wrecked && t.gap > 8 && t.gap < FLASH && this.at.offset > OVER && this.at.dist < 6;

      const lost = c.upright < 0.4 || t.at.dist > 7;
      const waits = Math.abs(c.speed) < 0.5; // yolu kapalı da olabilir, kaza da
      t.stuck = lost || waits ? t.stuck + PHYSICS_DT : 0;
      if (lost && t.stuck > 1 && !t.wrecked) {
        t.wrecked = true;
        log.debug('yol', 'Trafikteki araba yoldan çıktı', { uzaklık: Math.round(t.gap) });
      }
      const behind = t.gap < -(dir > 0 ? BEHIND.same : BEHIND.oncoming);
      if (behind || t.gap > TOO_FAR || t.car.y < -40 || t.stuck > (Math.abs(t.gap) > 60 ? 3 : 12)) this.recycle(t, i);
    });
  }

  get wrongWay() {
    return this.state === 'running' && this.wrong.active;
  }

  /** Oyuncunun şeridinde, önünde sollanacak biri var mı */
  get behindSlow() {
    return this.traffic.some((t) => t.driver.dir > 0 && t.gap > 0 && t.gap < 60 && t.car.physics.speed < this.player.physics.speed + 2);
  }

  /** Yola dönüş: kendi şeridine, en yakın boş yere */
  rescue() {
    const metres = this.track.length / this.track.samples.length;
    for (const d of [0, -10, 10, -20, 20, -30]) {
      const s = this.track.at(this.at.index + Math.round(d / metres)), p = this.track.point(s, -LANE, 0, new Vector3());
      if (d > -30 && this.traffic.some((t) => near(t.car, p) < 8)) continue;
      this.player.teleport(p, s.t);
      return;
    }
  }

  private recycle(t: TrafficCar, i: number) {
    const { dir } = t.driver;
    const farthest = Math.max(0, ...this.traffic.filter((o) => o !== t && o.driver.dir === dir).map((o) => o.gap));
    let ahead = Math.max(dir > 0 ? SPAWN.same : SPAWN.oncoming, farthest + t.spacing);
    // Yol kıvrılıp yaklaşıyor olabilir: gözünün önünde belirmesin
    const spot = new Vector3();
    while (ahead < LAST && near(this.player, this.spot(ahead, t.driver.lane, spot)) < SPAWN_AIR) ahead += 40;
    if (ahead < LAST) this.put(t, i, ahead, 1); // ileride yer yoksa sırasını bekler
  }

  /** `t`yi oyuncunun `ahead` metre önünde yola koyar; hep hareket hâlinde başlar */
  private put(t: TrafficCar, i: number, ahead: number, repaint: 0 | 1) {
    const { driver, car } = t, [slow, fast] = TRAFFIC[i].speed;
    const index = this.at.index + this.track.indexAt(ahead), s = this.track.at(index);
    driver.cruise = (slow + this.random() * (fast - slow)) / 3.6;
    driver.settle();
    const heading = s.t.clone().multiplyScalar(driver.dir);
    car.teleport(this.track.point(s, driver.lane, 0, new Vector3()), heading);
    car.physics.body.setLinvel(heading.multiplyScalar(driver.cruise), true);
    car.physics.drivetrain.mode = 'auto';
    car.physics.drivetrain.gear = 3;
    if (repaint) car.model.paint(COLORS[Math.floor(this.random() * COLORS.length)]);
    const n = this.track.samples.length;
    t.at = { index: ((index % n) + n) % n, offset: driver.lane, dist: LANE };
    t.gap = ahead;
    t.spacing = this.between(driver.dir > 0 ? SPACING.same : this.random() < BUNCHED ? SPACING.bunched : SPACING.open);
    t.flash = t.wrecked = t.hit = t.passed = false;
    t.stuck = 0;
  }

  private spot(ahead: number, offset: number, out: Vector3) {
    return this.track.point(this.track.at(this.at.index + this.track.indexAt(ahead)), offset, 0, out);
  }

  private gapTo(index: number) {
    const { length, samples } = this.track;
    let gap = ((index - this.at.index) / samples.length) * length;
    if (gap > length / 2) gap -= length;
    if (gap < -length / 2) gap += length;
    return gap;
  }

  private touching(other: Car) {
    const a = this.player.physics.body, b = other.physics.body;
    let touch = false;
    for (let i = 0; i < a.numColliders(); i++)
      for (let j = 0; j < b.numColliders(); j++)
        this.world.contactPair(a.collider(i), b.collider(j), (m) => { touch ||= m.numSolverContacts() > 0; });
    return touch;
  }

  private between([a, b]: readonly [number, number]) {
    return a + this.random() * (b - a);
  }
}

const locate = (track: Track, p: { x: number; z: number }): TrackState => track.nearest(p.x, p.z);

const near = (car: Car, p: Vector3) => {
  const t = car.physics.body.translation();
  return Math.hypot(t.x - p.x, t.z - p.z);
};
