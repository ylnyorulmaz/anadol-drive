import type { CarPhysics, DriveInput } from '../vehicle/CarPhysics';
import type { Track } from '../world/track';

export interface TrackState {
  index: number;
  /** Orta çizgiden sola uzaklık (m) */
  offset: number;
  dist: number;
}

const LANE = 3.5;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Rakip sürücü: viraj içine yanaşır, önündekini sollar, rampalara girmez. */
export class AiDriver {
  private line: number;
  private stuck = 0;

  constructor(
    private track: Track,
    private ramps: { s: number; offset: number }[],
    /** 0..1; lastiğin ne kadarını kullanmaya cesaret ettiği */
    private skill: number,
    private bias: number,
    startOffset: number,
  ) {
    this.line = startOffset;
  }

  /** `pace`: 1 = kendi hızı. Yarış kopmasın diye oyuncuya göre hafifçe oynar. */
  drive(car: CarPhysics, me: TrackState, others: { car: CarPhysics; at: TrackState }[], pace: number, dt: number): DriveInput {
    const { track } = this, n = track.samples.length, step = track.length / n;
    const v = Math.max(0, car.speed);

    // --- Viraj hızı: ilerideki her noktaya frenleyerek yetişebileceğimiz en yüksek hız
    const T = car.cfg.tyres;
    // 0.84: sürekli virajda lastiğin gerçekte tuttuğu pay (geri kalanı direksiyon ve gaza gider)
    const mu = Math.min(T.gripFront, T.gripRear) * 0.84 * this.skill * pace;
    let target = 80;
    const sight = v > 42 ? 210 : 130; // 150 km/h üstünde fren mesafesi 156 m'yi aşar, daha uzağa bak
    for (let i = 0; i < sight; i += 5) {
      const k = Math.abs(track.at(me.index + i).k);
      target = Math.min(target, Math.sqrt((mu * 9.81) / Math.max(k, 1e-4) + 2 * 4.6 * i * step));
    }

    // --- Çizgi: viraj içi + kişisel tercih
    let bend = 0;
    for (let i = 12; i < 50; i += 4) bend += track.at(me.index + i).k;
    let want = clamp(bend * 28, -2.6, 2.6) + this.bias;

    // --- Trafik
    for (const o of others) {
      let gap = (o.at.index - me.index) * step;
      if (gap > track.length / 2) gap -= track.length;
      if (gap < -track.length / 2) gap += track.length;
      const side = o.at.offset - me.offset;
      // Aynı hizadaysak arkasına çarpmayacak kadar yavaşla
      if (gap > 0 && gap < 45 && Math.abs(side) < 1.95) {
        const ahead = Math.max(0, o.car.speed);
        target = Math.min(target, Math.max(3, Math.sqrt(ahead * ahead + 2 * 3.5 * Math.max(0, gap - 6)) - Math.max(0, 6 - gap)));
      }
      // Virajın içinde sollamaya kalkışma, sıranı bekle
      if (gap > 3 && gap < 9 + v * 0.55 && o.car.speed < v + 2 && Math.abs(bend) < 0.05) {
        if (Math.abs(o.at.offset - want) < 2.2) {
          const a = o.at.offset + 2.5, b = o.at.offset - 2.5;
          const okA = a <= LANE + 0.4, okB = b >= -LANE - 0.4;
          want = okA && (!okB || Math.abs(a - me.offset) < Math.abs(b - me.offset)) ? a : b;
        }
      } else if (Math.abs(gap) <= 4.5 && Math.abs(side) < 2.4) {
        want = o.at.offset - Math.sign(side || 1) * 2.5; // yan yana: yer bırak
      }
    }

    // Virajda dışa taşıyorsa gazı kes
    const wide = -Math.sign(bend) * me.offset - 3.4;
    if (Math.abs(bend) > 0.03 && wide > 0) target = Math.min(target, v - wide * 1.5);

    // --- Rampalar
    const s = me.index * step;
    for (const r of this.ramps) if (s > r.s - 70 && s < r.s + 10) want = r.offset > 0 ? Math.min(want, 0.6) : Math.max(want, -0.6);

    want = clamp(want, -LANE, LANE);
    this.line += clamp(want - this.line, -2.6 * dt, 2.6 * dt);

    // --- Direksiyon: ilerideki noktayı kovala
    const fast = Math.max(0, v - 41); // 150 km/h üstünde daha uzağa bakıp yumuşak düzelt, yoksa araba yalpalar
    const ahead = 6 + v * 0.42 + fast * 2;
    const goal = track.at(me.index + Math.round(ahead / step));
    const p = car.body.translation(), q = car.body.rotation();
    const dx = goal.p.x + goal.left.x * this.line - p.x, dz = goal.p.z + goal.left.z * this.line - p.z;
    const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const error = Math.atan2(fz * dx - fx * dz, fx * dx + fz * dz);
    const angle = Math.atan((2 * car.wheelbase * Math.sin(error)) / Math.hypot(dx, dz)) * 1.45 + ((this.line - me.offset) * 0.012) / (1 + fast * 0.4);

    return {
      throttle: clamp((target - v) * 0.6 + 0.25, 0, 1),
      brake: clamp((v - target - 0.6) * 0.35, 0, 0.85),
      steer: clamp(angle / car.steerLimit, -1, 1),
      handbrake: false,
    };
  }

  /** Takılan, devrilen ya da yoldan uzaklaşan rakibi yola geri koymak gerekiyor mu? */
  needsRescue(car: CarPhysics, me: TrackState, dt: number): boolean {
    const q = car.body.rotation();
    const upright = 1 - 2 * (q.x * q.x + q.z * q.z);
    const bad = Math.abs(car.speed) < 1.2 || upright < 0.4 || me.dist > 11;
    this.stuck = bad ? this.stuck + dt : 0;
    if (this.stuck < 3) return false;
    this.stuck = 0;
    this.line = 0;
    return true;
  }
}
