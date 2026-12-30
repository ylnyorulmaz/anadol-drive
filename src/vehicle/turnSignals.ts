import type { Trip } from '../road/Trip';

/** Bu hızın altında direksiyonu kırmak sinyali yakar (km/h) */
const SLOW = 40;
/** Kısacık dokunuş saymaz (s); sinyal bırakınca en az bu kadar daha yanar (s) */
const HELD = 0.18, LINGER = 1.4;
/** Yanıp sönme: tam devir ve yanık kaldığı süre (s) */
const PERIOD = 0.72, LIT = 0.38;
/** Şerit değiştiriyor sayılacak yana hız (m/s) */
const CROSSING = 0.7;

/** Oyuncunun kendiliğinden yanan sinyali: yavaşken direksiyonla, yolda sollarken şerit değiştirince. */
export class TurnSignals {
  /** 1 sol, -1 sağ, 0 kapalı */
  side: -1 | 0 | 1 = 0;
  private want: -1 | 0 | 1 = 0;
  private held = 0;
  private linger = 0;
  private phase = 0;
  private wasLit = false;

  /** `relay`: lamba her yanıp söndüğünde (tık, tak) */
  constructor(private relay: (on: boolean) => void) {}

  /** Lamba şu an yanık mı */
  get lit() {
    return this.side !== 0 && this.phase % PERIOD < LIT;
  }

  off() {
    this.side = this.want = 0;
    this.held = this.linger = 0;
    this.wasLit = false;
  }

  /** `speed` m/s, `steer` + sola */
  update(dt: number, speed: number, steer: number, trip: Trip | null) {
    const want = this.wanted(speed, steer, trip);
    this.held = want !== 0 && want === this.want ? this.held + dt : 0;
    this.want = want;
    if (want !== 0 && this.held > HELD) {
      if (this.side !== want) this.phase = 0;
      this.side = want;
      this.linger = LINGER;
    } else if ((this.linger -= dt) <= 0) this.side = 0;
    this.phase += dt;
    if (this.lit !== this.wasLit) this.relay((this.wasLit = this.lit));
  }

  private wanted(speed: number, steer: number, trip: Trip | null): -1 | 0 | 1 {
    if (trip) {
      const { offset, dist } = trip.at, { drift } = trip;
      if (dist < 6) {
        if (offset < 1 && ((steer > 0 && trip.behindSlow) || (drift > CROSSING && offset > -2))) return 1;
        if (offset > -1.5 && drift < -CROSSING) return -1;
      }
    }
    if (steer !== 0 && Math.abs(speed) * 3.6 < SLOW) return steer > 0 ? 1 : -1;
    return 0;
  }
}
