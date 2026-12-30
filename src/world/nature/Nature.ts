import { Group, Vector3, type Camera } from 'three';
import type { Car } from '../../vehicle/Car';
import type { World } from '../World';
import { Flora } from './flora';
import { Herds } from './Herds';
import { Insects } from './insects';

/** Görüş uzaklıkları (m) ve sıklık. Telefonda daha az bitki ve böcek; yerler aynı. */
const DESKTOP = { flora: 230, density: 1, insects: 1, cows: 260 };
const MOBILE = { flora: 110, density: 0.5, insects: 0.5, cows: 150 };

/** Pistin canlı çevresi: çiçekler, otlar, taşlar, böcekler ve inekler. Hiçbirinin çarpışması yoktur. */
export class Nature {
  readonly group = new Group();
  readonly herds: Herds;
  private readonly flora: Flora;
  private readonly insects: Insects;
  private readonly forward = new Vector3();

  constructor({ track, trees }: World, sun: Vector3) {
    const limits = matchMedia('(pointer: coarse)').matches ? MOBILE : DESKTOP;
    const near = (list: readonly { x: number; z: number }[], d: number) => (x: number, z: number) => list.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < d * d);
    this.herds = new Herds(track, limits.cows, near(trees, 5));
    const cows = this.herds.cows.map((c) => ({ x: c.homeX, y: c.y, z: c.homeZ }));
    this.flora = new Flora(track, limits.flora, limits.density, sun, near(cows, 2.5));
    this.insects = new Insects(this.flora.patches, cows, limits.insects, sun);
    this.group.add(this.flora.group, this.herds.mesh, this.insects.group);
  }

  /** Her karede bir kez. Menüde araba yoktur: `player` null. Çağrılmazsa her şey donar. */
  update(dt: number, camera: Camera, player: Car | null, rivals: readonly Car[]) {
    if (dt <= 0) return;
    camera.getWorldDirection(this.forward).setY(0).normalize();
    if (player) this.flora.car.set(player.position.x, player.position.y, player.position.z, Math.abs(player.physics.speed));
    else this.flora.car.w = 0;
    this.flora.update(dt, camera.position);
    this.herds.update(dt, camera.position, this.forward, player, rivals);
    this.insects.update(dt);
  }
}
