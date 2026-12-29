import type { CarConfig } from '../carsConfig';

export type ShiftMode = 'auto' | 'manual';

/**
 * Motor + şanzıman. Tork eğrisini vites oranlarıyla tekerleğe taşır.
 * Vites: -1 = geri, 1..n = ileri. Oyuncu isterse kendisi değiştirir, isterse otomatiğe bırakır.
 */
export class Drivetrain {
  mode: ShiftMode = 'auto';
  gear = 1;
  rpm: number;
  /** Debriyaj basılıyken kalan süre (s) */
  private shifting = 0;
  private sinceShift = 10;
  private _throttle = 0;
  private _limiter = false;

  constructor(private cfg: CarConfig, private wheelRadius: number) {
    this.rpm = cfg.engine.idle;
  }

  get topGear() {
    return this.cfg.gearbox.ratios.length;
  }

  get isShifting() {
    return this.shifting > 0;
  }

  /** step()'e gelen gaz (0..1) — ses sentezi için salt-okunur */
  get throttle() {
    return this._throttle;
  }

  /** Devir kesici devrede mi — ses sentezi için salt-okunur */
  get limiter() {
    return this._limiter;
  }

  /** +1 büyüt, -1 küçült. Motoru aşırı devire sokacak ya da hareket hâlinde geriye alacak geçişi reddeder. */
  shift(dir: 1 | -1, speed: number): boolean {
    let next = this.gear + dir;
    if (next === 0) next = dir; // boşu atla: 1 <-> R
    if (next < -1 || next > this.topGear || this.shifting > 0) return false;
    if (next === -1 && speed > 1.5) return false;
    if (next === 1 && this.gear === -1 && speed < -1.5) return false;
    if (dir < 0 && next > 0 && this.coupledRpm(next, speed) > this.cfg.engine.limit) return false;
    this.gear = next;
    this.shifting = this.cfg.gearbox.shiftTime;
    this.sinceShift = 0;
    return true;
  }

  reset() {
    this.gear = 1;
    this.shifting = 0;
    this.sinceShift = 10;
    this._throttle = 0;
    this._limiter = false;
    this.rpm = this.cfg.engine.idle;
  }

  /** Tekerleğe giden çekiş ve motor freni (N). Çekiş geri viteste negatiftir. */
  step(throttle: number, speed: number, dt: number): { drive: number; engineBrake: number } {
    const { engine: E, gearbox: B } = this.cfg;
    this._throttle = throttle;
    this.sinceShift += dt;
    if (this.mode === 'auto') this.autoShift(throttle, speed);

    const coupled = this.coupledRpm(this.gear, speed);
    // Kalkışta debriyaj kaydırır: motor, tekerlekten bağımsız olarak en az bu devirde döner.
    const target = Math.max(coupled, E.idle + throttle * (E.launch - E.idle));
    this.rpm += (Math.min(target, E.limit * 1.03) - this.rpm) * Math.min(1, dt * 18);

    if (this.shifting > 0) {
      this._limiter = false;
      this.shifting -= dt;
      return { drive: 0, engineBrake: 0 };
    }
    this._limiter = coupled > E.limit;
    const ratio = this.ratio(this.gear);
    const toWheel = (ratio * B.efficiency) / this.wheelRadius;
    // Devir kesici
    const torque = coupled > E.limit ? 0 : this.torqueAt(target) * throttle;
    // Dönen parçaların ataleti düşük viteste ivmeyi yer
    const inertia = 1.04 + 0.0013 * ratio * ratio;
    return {
      drive: (torque * toWheel * Math.sign(this.gear)) / inertia,
      engineBrake: coupled > E.idle ? (1 - throttle) * E.friction * (0.4 + 0.6 * (coupled / E.limit)) * toWheel : 0,
    };
  }

  private autoShift(throttle: number, speed: number) {
    const { engine: E } = this.cfg;
    if (this.gear < 1 || this.shifting > 0 || this.sinceShift < 0.6) return;
    const g = this.gear, rpm = this.coupledRpm(g, speed);

    if (g < this.topGear) {
      const eager = E.idle * 2.6 + throttle * throttle * (E.limit - E.idle * 2.6); // hafif gazda erken büyüt
      const stronger = this.pull(g + 1, speed) > this.pull(g, speed) * 1.02;
      if (rpm > E.limit * 0.985 || (throttle > 0.05 && rpm > eager) || (throttle > 0.05 && stronger && rpm > E.idle * 3)) {
        this.shift(1, speed);
        return;
      }
    }
    if (g > 1) {
      const lower = this.coupledRpm(g - 1, speed);
      const kickdown = throttle > 0.7 && this.pull(g - 1, speed) > this.pull(g, speed) * 1.15;
      if (lower < E.limit * 0.86 && (rpm < E.idle * 2.1 || kickdown || (throttle < 0.05 && lower < E.limit * 0.62))) {
        this.shift(-1, speed);
      }
    }
  }

  /** Bu viteste tam gazda tekerlek kuvveti (yalnızca karşılaştırma için) */
  private pull(gear: number, speed: number) {
    const rpm = this.coupledRpm(gear, speed);
    return rpm > this.cfg.engine.limit ? 0 : this.torqueAt(Math.max(rpm, this.cfg.engine.launch)) * this.ratio(gear);
  }

  private ratio(gear: number) {
    const { ratios, reverse, final } = this.cfg.gearbox;
    return (gear < 0 ? reverse : ratios[gear - 1]) * final;
  }

  private coupledRpm(gear: number, speed: number) {
    return ((Math.abs(speed) / this.wheelRadius) * this.ratio(gear) * 60) / (2 * Math.PI);
  }

  private torqueAt(rpm: number) {
    const c = this.cfg.engine.torque;
    if (rpm <= c[0][0]) return c[0][1];
    for (let i = 1; i < c.length; i++) {
      if (rpm <= c[i][0]) {
        const [r0, t0] = c[i - 1], [r1, t1] = c[i];
        return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
      }
    }
    return c[c.length - 1][1];
  }
}
