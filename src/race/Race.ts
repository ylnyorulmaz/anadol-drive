import { Vector3 } from 'three';
import type { Car } from '../vehicle/Car';
import { PHYSICS_DT, type DriveInput } from '../vehicle/CarPhysics';
import type { Track } from '../world/track';
import { AiDriver, type TrackState } from './AiDriver';
import { WrongWay } from './wrongWay';

export const RACE = {
  laps: 2,
  countdown: 3,
  /** Rakiplerin ustalığı (lastik kullanımı). Zorlaştırmak için yükselt; 0.95 üstü hata yaptırır. */
  rivals: [
    { name: 'Fikret', skill: 0.9, color: 0xe6dcc0 },
    { name: 'Sevim', skill: 0.87, color: 0x2a6aa5 },
    { name: 'Orhan', skill: 0.84, color: 0xd8951a },
    { name: 'Nuri', skill: 0.8, color: 0x8f989d },
    { name: 'Cemal', skill: 0.76, color: 0x1c6468 },
  ],
  /** Fark açılınca rakipler en fazla bu oranda yavaşlar / hızlanır. 0 = kapalı */
  catchUp: 0.06,
};

export interface Racer {
  name: string;
  car: Car;
  ai: AiDriver | null;
  at: TrackState;
  /** Start çizgisinden beri yol (m); gridde negatif */
  progress: number;
  lapStart: number;
  bestLap: number;
  finish: number | null;
}

const HOLD: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: true };

export class Race {
  state: 'countdown' | 'running' | 'finished' = 'countdown';
  time = -RACE.countdown;
  readonly racers: Racer[];
  readonly player: Racer;
  /** Bitişten sonra oyuncunun arabasını sakince sürer, sonuç ekranı arkasında araba başıboş kalmaz */
  private cooldown: AiDriver | null = null;
  private wrong = new WrongWay();

  constructor(
    private track: Track, lineDistance: number, private ramps: { s: number; offset: number }[],
    player: Car, rivals: Car[], readonly laps = RACE.laps,
  ) {
    const cars = [...rivals, player]; // oyuncu gridin sonunda başlar
    this.racers = cars.map((car, i) => {
      const s = lineDistance - 6 - i * 6.5, offset = i % 2 ? -2.1 : 2.1;
      const sample = track.atDistance(s);
      car.teleport(track.point(sample, offset, 0, new Vector3()), sample.t);
      const rival = RACE.rivals[i];
      const isPlayer = car === player;
      return {
        name: isPlayer ? 'Sen' : rival.name,
        car,
        ai: isPlayer ? null : new AiDriver(track, ramps, rival.skill, (i % 3) * 0.7 - 0.7, offset),
        at: { index: track.indexAt(s), offset, dist: Math.abs(offset) },
        progress: s - lineDistance,
        lapStart: 0,
        bestLap: Infinity,
        finish: null,
      };
    });
    this.player = this.racers[this.racers.length - 1];
  }

  /** Fizik adımından önce: bütün arabaları sürer. */
  step(playerInput: DriveInput) {
    this.time += PHYSICS_DT;
    if (this.state === 'countdown' && this.time >= 0) this.state = 'running';
    const waiting = this.state === 'countdown';

    for (const r of this.racers) {
      if (waiting) {
        r.car.physics.step(HOLD);
        continue;
      }
      const driver = r.ai ?? this.cooldown;
      if (!driver) {
        r.car.physics.step(playerInput);
        continue;
      }
      const lead = clamp((r.progress - this.player.progress) / 150, -1, 1);
      const pace = 1 - lead * RACE.catchUp;
      const others = this.racers.filter((o) => o !== r).map((o) => ({ car: o.car.physics, at: o.at }));
      r.car.physics.step(driver.drive(r.car.physics, r.at, others, pace, PHYSICS_DT));
      if (driver.needsRescue(r.car.physics, r.at, PHYSICS_DT) || r.car.y < -40) {
        const s = this.rescueSpot(r);
        if (s) r.car.teleport(s.p, s.t);
      }
    }
  }

  /** Fizik adımından sonra: yol, tur ve bitiş hesabı. */
  measure() {
    const n = this.track.samples.length, metres = this.track.length / n;
    for (const r of this.racers) {
      const p = r.car.physics.body.translation();
      const at = this.track.nearest(p.x, p.z);
      let d = at.index - r.at.index;
      if (d > n / 2) d -= n;
      if (d < -n / 2) d += n;
      const before = this.lapOf(r);
      r.progress += d * metres;
      r.at = at;
      if (this.lapOf(r) > before && before > 0 && r.finish === null) {
        r.bestLap = Math.min(r.bestLap, this.time - r.lapStart);
        r.lapStart = this.time;
        if (before === this.laps) {
          r.finish = this.time;
          if (r === this.player) {
            this.state = 'finished';
            this.cooldown = new AiDriver(this.track, this.ramps, 0.55, 0, at.offset);
            r.car.physics.drivetrain.mode = 'auto';
          }
        }
      }
    }
    const { car, at } = this.player;
    if (this.state === 'running') this.wrong.update(car.physics, this.track.at(at.index), at.dist, PHYSICS_DT);
  }

  /** Oyuncu yarışta ters yöne mi gidiyor */
  get wrongWay() {
    return this.state === 'running' && this.wrong.active;
  }

  /** 1'den başlar; start çizgisinden önce 0 */
  lapOf(r: Racer) {
    return Math.floor(r.progress / this.track.length) + 1;
  }

  standings(): Racer[] {
    return [...this.racers].sort((a, b) =>
      a.finish !== null || b.finish !== null ? (a.finish ?? Infinity) - (b.finish ?? Infinity) : b.progress - a.progress);
  }

  /** Yolun ortasında en yakın boş yer. Doluysa önce geriye, sonra ileriye bakar: yan yana kalan iki araba birbirini bekletmesin. */
  private rescueSpot(r: Racer) {
    const metres = this.track.length / this.track.samples.length;
    for (const d of [0, -8, 8, -16, 16, -24, 24]) {
      const s = this.track.at(r.at.index + Math.round(d / metres));
      if (this.isClear(s.p, r)) return s;
    }
    return null;
  }

  private isClear(p: Vector3, self: Racer) {
    return this.racers.every((o) => {
      if (o === self) return true;
      const t = o.car.physics.body.translation();
      return Math.hypot(t.x - p.x, t.z - p.z) > 7;
    });
  }
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
