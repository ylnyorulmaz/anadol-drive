import { DynamicDrawUsage, Euler, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import type { Car } from '../../vehicle/Car';
import { rng } from '../textures';
import type { Track } from '../track';
import { cowGeometry, cowMaterials, cowTime } from './cowModel';

/** Sürüler: pist başından mesafe (m), yol ortasından uzaklık (m, + sol), inek sayısı, cins (0..4, -1 karışık) */
const HERDS: { at: number; off: number; cows: number; breed: number }[] = [
  { at: 250, off: -13.5, cows: 6, breed: 0 }, // starttan görünen sürü
  { at: 715, off: 13.5, cows: 7, breed: -1 }, // ana düzlüğün sonu, korkuluğun arkası
  { at: 1215, off: -13.5, cows: 5, breed: 4 },
  { at: 1645, off: 13.5, cows: 6, breed: 1 },
  { at: 1865, off: 13.5, cows: 5, breed: 2 }, // arka düzlüğün sonu, korkuluğun arkası
  { at: 2130, off: -13.5, cows: 4, breed: 3 },
  { at: 2385, off: 13.5, cows: 5, breed: 0 },
];

const ALERT = 75; // m; bu mesafede geçen arabaya başını kaldırır
const LOOK_BACK = 40; // m; uzaklaşınca otlamaya döner
const CLEAR = 9.5; // m; sıçrayan inek yol ortasına bundan fazla yaklaşmaz
const HOP = 3.2; // m

/** Boyun ve baş eğimi (radyan, + yukarı): otlarken, bakarken, ürkünce, yürürken */
const GRAZE = { neck: -1.5, head: 0.75 }, LOOK = { neck: 0.62, head: -0.5 }, STARTLED = { neck: 0.85, head: -0.55 }, WALK = { neck: 0.12, head: -0.12 };

const ease = (now: number, to: number, rate: number, dt: number) => now + (to - now) * (1 - Math.exp(-rate * dt));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Arabanın çizilen yerinden bulunan hızı */
class Mover {
  car: Car | null = null;
  x = 0; z = 0; vx = 0; vz = 0;
  follow(car: Car, dt: number) {
    const { x, z } = car.position, vx = (x - this.x) / dt, vz = (z - this.z) / dt;
    const jumped = this.car !== car || vx * vx + vz * vz > 90 * 90; // ışınlandı
    this.vx = jumped ? 0 : vx;
    this.vz = jumped ? 0 : vz;
    this.x = x;
    this.z = z;
    this.car = car;
  }
}

class Cow {
  x: number; z: number; lift = 0;
  /** Gitmek istediği yer */
  goalX: number; goalZ: number;
  neck = GRAZE.neck; neckTurn = 0; head = GRAZE.head; headTurn = 0;
  stride = 0; walking = 0; tuck = 0; chew = 1;
  grazing = true;
  /** Otlama/bakma süresinin kalanı; ürkünce eve dönmeden bekler */
  timer: number; wary = 0;
  noticed = false; delay = 0;
  hop = 1; hopTime = 0.5; fromX = 0; fromZ = 0; toX = 0; toZ = 0;
  gazeX: number; gazeZ: number;

  constructor(
    readonly homeX: number, readonly homeZ: number, readonly y: number, readonly slopeX: number, readonly slopeZ: number,
    /** Yolun en yakın noktası ve yola dik yön (inekten yola bakan) */
    readonly roadX: number, readonly roadZ: number, readonly toRoadX: number, readonly toRoadZ: number,
    public yaw: number, readonly size: number, readonly seed: number, readonly breed: number, readonly horns: number, readonly bell: number,
  ) {
    this.x = this.goalX = homeX;
    this.z = this.goalZ = homeZ;
    this.gazeX = roadX;
    this.gazeZ = roadZ;
    this.timer = seed * 9;
  }

  height(x: number, z: number) {
    return this.y + (x - this.homeX) * this.slopeX + (z - this.homeZ) * this.slopeZ;
  }

  /** Yol ortasına dik uzaklık */
  clearance(x: number, z: number) {
    return (this.roadX - x) * this.toRoadX + (this.roadZ - z) * this.toRoadZ;
  }
}

const matrix = new Matrix4(), place = new Vector3(), scale = new Vector3(), turn = new Quaternion(), tilt = new Euler(0, 0, 0, 'YXZ');

/**
 * Yol kenarında otlayan inekler. Çarpışmaları yoktur: üstüne gelen arabadan yana sıçrar, araba gidince yerine döner.
 * Bu yüzden yarışın fiziğini etkilemezler, rakipler takılmaz.
 */
export class Herds {
  readonly mesh: InstancedMesh;
  readonly cows: Cow[] = [];
  private readonly movers = Array.from({ length: 7 }, () => new Mover());
  private readonly random = rng(1453);
  private readonly neck: InstancedBufferAttribute;
  private readonly move: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;

  constructor(track: Track, private readonly reach: number, blocked: (x: number, z: number) => boolean) {
    const r = rng(2024), p = new Vector3(), corners = new Map<number, number>();
    const y = (x: number, z: number) => track.surfaceHeight(x, z, corners);
    for (const herd of HERDS) {
      const side = Math.sign(herd.off), members: Cow[] = [];
      for (let guard = 0; members.length < herd.cows && guard < 400; guard++) {
        const calf = members.length === herd.cows - 1 && herd.cows > 3;
        track.point(track.atDistance(herd.at + (r() - 0.5) * herd.cows * 5.5), herd.off + side * (r() - 0.3) * 8, 0, p);
        const near = track.nearest(p.x, p.z), s = track.samples[near.index];
        if (near.dist < CLEAR + 1.8 || blocked(p.x, p.z) || members.some((c) => Math.hypot(c.homeX - p.x, c.homeZ - p.z) < (calf ? 2.3 : 3.4))) continue;
        const dx = (s.p.x - p.x) / near.dist, dz = (s.p.z - p.z) / near.dist;
        // Yola yandan ya da çapraz durur; sırtını tam dönmez
        const yaw = Math.atan2(dx, dz) + (r() < 0.5 ? 1 : -1) * (0.35 + r() * 1.35);
        const h = y(p.x, p.z), e = 2.5;
        members.push(new Cow(
          p.x, p.z, h, (y(p.x + e, p.z) - y(p.x - e, p.z)) / (2 * e), (y(p.x, p.z + e) - y(p.x, p.z - e)) / (2 * e), s.p.x, s.p.z, dx, dz,
          yaw, calf ? 0.62 : 0.96 + r() * 0.14, r(), herd.breed >= 0 && r() < 0.8 ? herd.breed : Math.floor(r() * 5), calf ? 0 : 1, members.length === 0 ? 1 : 0,
        ));
      }
      this.cows.push(...members);
    }
    const geometry = cowGeometry(), n = this.cows.length, { skin, depth } = cowMaterials();
    const attribute = (name: string) => {
      const a = new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      geometry.setAttribute(name, a);
      return a;
    };
    this.neck = attribute('aNeck');
    this.move = attribute('aMove');
    this.look = attribute('aCow');
    this.mesh = new InstancedMesh(geometry, skin, n);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // görünenler aşağıda seçilir
  }

  update(dt: number, eye: Vector3, forward: Vector3, player: Car | null, rivals: readonly Car[]) {
    cowTime.value += dt;
    let cars = 0;
    if (player) this.movers[cars++].follow(player, dt);
    for (let i = 0; i < rivals.length && cars < this.movers.length; i++) this.movers[cars++].follow(rivals[i], dt);

    let shown = 0;
    for (const cow of this.cows) {
      const ex = cow.x - eye.x, ez = cow.z - eye.z, away = Math.hypot(ex, ez);
      if (away > this.reach) continue;
      this.think(cow, cars, dt);
      // Kameranın arkasındakiler çizilmez; yakındakilerin uzun gölgesi görünebilir
      if (away > 25 && ex * forward.x + ez * forward.z < away * 0.25) continue;
      this.write(shown++, cow);
    }
    this.mesh.count = shown;
    this.mesh.visible = shown > 0;
    this.mesh.instanceMatrix.needsUpdate = this.neck.needsUpdate = this.move.needsUpdate = this.look.needsUpdate = true;
  }

  private think(cow: Cow, cars: number, dt: number) {
    // --- En yakın araba ve çarpma tehlikesi
    let closest = Infinity, car: Mover | null = null;
    for (let i = 0; i < cars; i++) {
      const m = this.movers[i], dx = cow.x - m.x, dz = cow.z - m.z, d = Math.hypot(dx, dz);
      if (d < closest) { closest = d; car = m; }
      if (d > 45 || cow.hop < 1) continue;
      const speed = Math.hypot(m.vx, m.vz);
      if (speed < 0.7) continue;
      const fx = m.vx / speed, fz = m.vz / speed, ahead = dx * fx + dz * fz, aside = dx * fz - dz * fx;
      if (ahead > -1 && ahead < 3.4 + speed * 0.75 && Math.abs(aside) < 2.5) this.leap(cow, fz, -fx, aside >= 0 ? 1 : -1, ahead / speed);
    }

    // --- Yer değiştirme: sıçrama ya da ağır ağır yürüme
    let pace = 0;
    if (cow.hop < 1) {
      cow.hop = Math.min(1, cow.hop + dt / cow.hopTime);
      const k = cow.hop * (2 - cow.hop);
      cow.x = cow.fromX + (cow.toX - cow.fromX) * k;
      cow.z = cow.fromZ + (cow.toZ - cow.fromZ) * k;
      cow.lift = 4 * cow.hop * (1 - cow.hop) * 0.6;
    } else {
      cow.lift = 0;
      cow.wary = Math.max(0, cow.wary - dt);
      const dx = cow.goalX - cow.x, dz = cow.goalZ - cow.z, d = Math.hypot(dx, dz);
      if (d > 0.12 && cow.wary === 0) {
        const off = wrap(Math.atan2(dx, dz) - cow.yaw), far = Math.hypot(cow.homeX - cow.x, cow.homeZ - cow.z) > 2.4;
        cow.yaw += clamp(off, -0.9 * dt, 0.9 * dt);
        pace = (far ? 1.0 : 0.38) * Math.max(0, Math.cos(off)) + (Math.abs(off) > 0.3 ? 0.15 : 0);
        cow.x += Math.sin(cow.yaw) * pace * dt;
        cow.z += Math.cos(cow.yaw) * pace * dt;
        if (d < 0.5 && Math.abs(off) > 1.2) { cow.goalX = cow.x; cow.goalZ = cow.z; } // hedefin çevresinde dönüp durmasın
      }
      if (car && closest < 4) this.nudge(cow, car, dt);
    }
    cow.walking = ease(cow.walking, pace > 0 ? Math.min(1, 0.45 + pace * 0.6) : 0, 6, dt);
    cow.stride = (cow.stride + (pace / (1.15 * cow.size)) * Math.PI * 2 * dt) % (Math.PI * 2);
    cow.tuck = ease(cow.tuck, cow.hop < 0.75 ? 1 : 0, 16, dt);

    // --- Merak: yaklaşan arabaya başını kaldırıp geçene kadar gözüyle izler
    if (car && closest < ALERT) {
      if (!cow.noticed) {
        cow.noticed = true;
        cow.delay = this.random() < 0.85 ? this.random() * 1.1 : Infinity; // bazısının umurunda olmaz
      }
      cow.delay -= dt;
      if (cow.delay <= 0 && (cow.grazing || cow.timer < 1)) {
        const leaving = (cow.x - car.x) * car.vx + (cow.z - car.z) * car.vz < 0;
        if (!leaving || closest < LOOK_BACK) { cow.grazing = false; cow.timer = 1.2 + this.random() * 2.5; }
      }
      if (!cow.grazing) { cow.gazeX = car.x; cow.gazeZ = car.z; }
    } else {
      cow.noticed = false;
    }
    cow.timer -= dt;
    if (cow.timer <= 0) {
      cow.grazing = !cow.grazing;
      cow.timer = cow.grazing ? 6 + this.random() * 10 : 3 + this.random() * 5;
      if (cow.grazing) { // bir iki adım ötedeki ota geç
        const a = cow.yaw + (this.random() - 0.5) * 1.6, x = cow.x + Math.sin(a) * 1.1, z = cow.z + Math.cos(a) * 1.1;
        const stay = Math.hypot(x - cow.homeX, z - cow.homeZ) < 1.8;
        cow.goalX = stay ? x : cow.homeX;
        cow.goalZ = stay ? z : cow.homeZ;
      } else { // boş yola bakar
        const along = (this.random() - 0.5) * 30;
        cow.gazeX = cow.roadX - cow.toRoadZ * along;
        cow.gazeZ = cow.roadZ + cow.toRoadX * along;
      }
    }

    // --- Boyun ve baş
    const startled = cow.hop < 1 || cow.wary > 2.5, t = cowTime.value + cow.seed * 40;
    if (cow.grazing && !startled && pace < 0.7) {
      const rip = Math.max(0, Math.sin(t * 0.9)) * Math.sin(t * 6.5) * 0.05;
      cow.neck = ease(cow.neck, GRAZE.neck + 0.04 * Math.sin(t * 0.37), 2.6, dt);
      cow.head = ease(cow.head, GRAZE.head + rip, 6, dt);
      cow.neckTurn = ease(cow.neckTurn, 0.28 * Math.sin(t * 0.31), 2, dt);
      cow.headTurn = ease(cow.headTurn, 0.15 * Math.sin(t * 0.53), 2, dt);
      cow.chew = ease(cow.chew, 0.5, 2, dt);
    } else {
      const side = clamp(wrap(Math.atan2(cow.gazeX - cow.x, cow.gazeZ - cow.z) - cow.yaw), -2, 2), rate = startled ? 9 : 4.5;
      const pose = startled ? STARTLED : pace > 0.7 ? WALK : LOOK;
      cow.neck = ease(cow.neck, pose.neck + 0.03 * Math.sin(t * 0.7), startled ? 8 : 3.4, dt);
      cow.head = ease(cow.head, pose.head + 0.04 * Math.sin(t * 0.9), 4, dt);
      if (Math.abs(side) > 1.25 && cow.hop === 1 && pace === 0) { // çok geride kalıyorsa gövdesiyle de döner
        cow.yaw += Math.sign(side) * 0.45 * dt;
        cow.walking = ease(cow.walking, 0.45, 8, dt);
        cow.stride = (cow.stride + 3.5 * dt) % (Math.PI * 2);
      }
      cow.neckTurn = ease(cow.neckTurn, side * 0.56, rate, dt);
      cow.headTurn = ease(cow.headTurn, side * 0.44, rate * 1.3, dt);
      cow.chew = ease(cow.chew, startled ? 0 : 1, 2, dt);
    }
  }

  /** Arabanın yolundan yana sıçrar. `side` arabaya göre hangi yanda durduğu; o yan yola çıkıyorsa öbürü */
  private leap(cow: Cow, sideX: number, sideZ: number, side: number, time: number) {
    let x = cow.x + sideX * side * HOP, z = cow.z + sideZ * side * HOP;
    if (cow.clearance(x, z) < CLEAR) {
      x = cow.x - sideX * side * HOP * 1.4;
      z = cow.z - sideZ * side * HOP * 1.4;
    }
    cow.hop = 0;
    cow.hopTime = clamp(time * 0.9, 0.3, 0.55);
    cow.fromX = cow.x;
    cow.fromZ = cow.z;
    cow.toX = x;
    cow.toZ = z;
    cow.goalX = cow.homeX;
    cow.goalZ = cow.homeZ;
    cow.wary = 4 + this.random() * 2;
    cow.grazing = false;
    cow.timer = cow.wary + 1;
    cow.noticed = true;
    cow.delay = 0;
  }

  /** Yavaşça sokulan ya da duran araba ineğin içinden geçmesin: araba kadar yer açılır */
  private nudge(cow: Cow, m: Mover, dt: number) {
    const dx = cow.x - m.x, dz = cow.z - m.z, d = Math.hypot(dx, dz) || 1, gap = 2.9 - d;
    if (gap <= 0) return;
    const push = Math.min(gap, 5 * dt);
    cow.x += (dx / d) * push;
    cow.z += (dz / d) * push;
    cow.wary = Math.max(cow.wary, 1.5);
  }

  private write(i: number, cow: Cow) {
    const fx = Math.sin(cow.yaw), fz = Math.cos(cow.yaw);
    // Yokuşa göre boyuna yatar, yanlamasına az
    tilt.set(-Math.atan(cow.slopeX * fx + cow.slopeZ * fz), cow.yaw, Math.atan(cow.slopeX * fz - cow.slopeZ * fx) * 0.5);
    turn.setFromEuler(tilt);
    place.set(cow.x, cow.height(cow.x, cow.z) + cow.lift - 0.02, cow.z);
    this.mesh.setMatrixAt(i, matrix.compose(place, turn, scale.setScalar(cow.size)));
    this.neck.setXYZW(i, cow.neck, cow.neckTurn, cow.head, cow.headTurn);
    this.move.setXYZW(i, cow.stride, cow.walking, cow.tuck, cow.chew);
    this.look.setXYZW(i, cow.seed, cow.breed, cow.horns, cow.bell);
  }
}
