import type { CarPhysics } from '../vehicle/CarPhysics';
import type { Sample } from '../world/track';

/** Pistten bu kadar uzakta yön belirsizdir (m) */
const NEAR_ROAD = 20;

/**
 * Oyuncu pisti ters mi gidiyor? Spin, kısa geri manevra ve yola geri konma uyarıyı yakıp söndürmesin diye
 * hem yanması hem sönmesi süre ister. Bir kez yanınca, araba durup ters baksa da çevirene kadar kalır.
 */
export class WrongWay {
  active = false;
  private against = 0;
  private fine = 0;

  update(car: CarPhysics, at: Sample, dist: number, dt: number) {
    const v = car.body.linvel(), q = car.body.rotation();
    const along = v.x * at.t.x + v.z * at.t.z;
    const facing = 2 * (q.x * q.z + q.w * q.y) * at.t.x + (1 - 2 * (q.x * q.x + q.y * q.y)) * at.t.z;
    const near = dist < NEAR_ROAD;

    this.against = near && along < -2.5 ? this.against + dt : 0;
    this.fine = !near || (facing > 0.2 && along > -1) ? this.fine + dt : 0;
    // Burnu doğru bakarken geri gidiyorsa büyük ihtimalle bir yerden çıkmaya çalışıyordur: daha sabırlı ol
    if (this.against > (facing > 0 ? 3 : 1)) this.active = true;
    else if (this.fine > 0.4) this.active = false;
  }
}
