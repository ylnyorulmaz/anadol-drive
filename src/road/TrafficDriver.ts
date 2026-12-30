import type { TrackState } from '../race/AiDriver';
import type { CarPhysics, DriveInput } from '../vehicle/CarPhysics';
import type { Track } from '../world/track';

/** Şeridin ortası, yolun orta çizgisinden (m) */
export const LANE = 2.5;
/** Üstüne gelen birine yer açan araba şeridin dışına bu kadar yanaşır (m, orta çizgiden) */
const EDGE = 3.9;
/** Karşıdan gelenle arada bu kadar süre kalınca fren yapıp kenara çekilir (s). Kısaldıkça oyun sertleşir */
const SCARE = 2.6;
/** Aynı şeritte sayılacak yan uzaklık (m) */
const SAME_LANE = 1.95;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Yoldaki öteki sürücü: kendi şeridinde sakin gider, önündekine göre yavaşlar, sollamaz. */
export class TrafficDriver {
  private line: number;

  constructor(private track: Track, /** 1: oyuncunun yönünde, -1: karşıdan */ readonly dir: 1 | -1, /** m/s */ public cruise: number) {
    this.line = this.lane;
  }

  get lane() {
    return -this.dir * LANE;
  }

  /** Yola yeniden konunca */
  settle() {
    this.line = this.lane;
  }

  drive(car: CarPhysics, me: TrackState, others: readonly { car: CarPhysics; at: TrackState }[], dt: number): DriveInput {
    const { track, dir } = this, n = track.samples.length, step = track.length / n;
    const v = Math.max(0, car.speed);

    // --- Hız: keyfi, ilerideki viraj ve önündeki araba
    let target = this.cruise;
    for (let i = 0; i < 60; i += 5) {
      const k = Math.abs(track.at(me.index + i * dir).k);
      target = Math.min(target, Math.sqrt((0.38 * 9.81) / Math.max(k, 1e-4) + 2 * 2.5 * i * step));
    }
    let want = this.lane, panic = false;
    for (const o of others) {
      let gap = (o.at.index - me.index) * step * dir;
      if (gap > track.length / 2) gap -= track.length;
      if (gap < -track.length / 2) gap += track.length;
      if (gap <= 0 || gap > 140 || Math.abs(o.at.offset - me.offset) > SAME_LANE) continue;
      const s = track.at(o.at.index), w = o.car.body.linvel();
      const away = (w.x * s.t.x + w.z * s.t.z) * dir; // + uzaklaşıyor, - üstüne geliyor
      if (away < -2 && gap / (v - away) < SCARE) {
        panic = true;
        want = Math.sign(this.lane) * EDGE;
      }
      const room = gap - 6.5 - v * 0.5; // tamponlar arası yarım saniye
      if (gap < 60) target = Math.min(target, room > 0 ? Math.sqrt(Math.max(0, away) ** 2 + 2 * 3 * room) : Math.max(0, away + room * 0.5));
    }
    this.line += clamp(want - this.line, -2.4 * dt, 2.4 * dt);

    // --- Direksiyon: ilerideki noktayı kovala
    const ahead = 6 + v * 0.42;
    const goal = track.at(me.index + Math.round(ahead / step) * dir);
    const p = car.body.translation(), q = car.body.rotation();
    const dx = goal.p.x + goal.left.x * this.line - p.x, dz = goal.p.z + goal.left.z * this.line - p.z;
    const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const error = Math.atan2(fz * dx - fx * dz, fx * dx + fz * dz);
    const angle = Math.atan((2 * car.wheelbase * Math.sin(error)) / Math.hypot(dx, dz)) * 1.45;

    const still = target < 0.5 && v < 1;
    return {
      throttle: panic || still ? 0 : clamp((target - v) * 0.5 + 0.2, 0, 1),
      brake: panic ? 0.8 : v > 0.6 ? clamp((v - target - 0.8) * 0.3, 0, 0.8) : 0, // dururken fren geri vites demek
      steer: clamp(angle / car.steerLimit, -1, 1),
      handbrake: still,
    };
  }
}
