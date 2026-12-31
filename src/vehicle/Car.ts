import type RAPIER from '@dimforge/rapier3d-compat';
import { Euler, Quaternion, Vector3 } from 'three';
import type { CarModel } from './CarModel';
import { CarPhysics } from './CarPhysics';

const shakeP = new Vector3(), shakeQ = new Quaternion(), shakeE = new Euler();

/** Fizik + görsel. Fizik 120 Hz sabit, çizim ekranın hızında; aradaki poz yumuşatılır. */
export class Car {
  readonly physics: CarPhysics;
  private prev = { p: new Vector3(), q: new Quaternion(), s: [0, 0, 0, 0] };
  private curr = { p: new Vector3(), q: new Quaternion(), s: [0, 0, 0, 0] };
  /** Son çizilen poz */
  readonly position = new Vector3();
  readonly rotation = new Quaternion();

  constructor(world: RAPIER.World, readonly model: CarModel, offroad: Set<number>, kerbs: Set<number>) {
    this.physics = new CarPhysics(world, model.cfg, model.wheels, offroad, kerbs);
  }

  get y() {
    return this.curr.p.y;
  }

  /** Fizik sayıları bozuldu mu (NaN): böyle araba çizilemez, kamerayı da bozar */
  get broken() {
    const { p, q } = this.curr;
    return !Number.isFinite(p.x + p.y + p.z + q.x + q.y + q.z + q.w + this.physics.speed);
  }

  /** Her fizik adımından sonra */
  capture() {
    const { prev, curr } = this;
    prev.p.copy(curr.p);
    prev.q.copy(curr.q);
    prev.s = curr.s;
    const t = this.physics.body.translation(), r = this.physics.body.rotation();
    curr.p.set(t.x, t.y, t.z);
    curr.q.set(r.x, r.y, r.z, r.w);
    curr.s = [...this.physics.suspension];
  }

  /** Işınlanma: önceki poz da aynı olsun, kayma görünmesin */
  teleport(position: Vector3, heading: Vector3) {
    this.physics.reset(position, heading);
    this.snap();
  }

  snap() {
    this.capture();
    this.capture();
  }

  render(alpha: number) {
    const { prev, curr } = this;
    this.position.lerpVectors(prev.p, curr.p, alpha);
    this.rotation.slerpQuaternions(prev.q, curr.q, alpha);
    this.model.update(...this.shaken(), this.physics, curr.s.map((v, i) => prev.s[i] + (v - prev.s[i]) * alpha));
  }

  /** Yüksek hızda zangırdayan gövdenin pozu. Yalnızca görüntü; fizik ve kamera sakin pozu kullanır. */
  private shaken(): [Vector3, Quaternion] {
    const { shake, clock: t } = this.physics;
    if (shake === 0) return [this.position, this.rotation];
    shakeP.copy(this.position);
    shakeP.y += shake * 0.012 * (Math.sin(t * 71) + 0.5 * Math.sin(t * 113));
    shakeE.set(shake * 0.006 * Math.sin(t * 89), 0, shake * 0.012 * (Math.sin(t * 67) + 0.4 * Math.sin(t * 97)));
    return [shakeP, shakeQ.setFromEuler(shakeE).premultiply(this.rotation)];
  }

  dispose() {
    this.physics.dispose();
    this.model.root.removeFromParent();
  }
}
