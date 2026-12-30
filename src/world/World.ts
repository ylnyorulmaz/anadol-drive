import RAPIER from '@dimforge/rapier3d-compat';
import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group,
  IcosahedronGeometry, InstancedMesh, Material, Matrix4, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addTrimesh } from './colliders';
import { buildSigns } from './signs';
import { ROAD_HALF, Track, groundColor, type MeshData, type Sample } from './track';
import { asphaltTexture, bannerTexture, checkerTexture, grassTexture, rng, stripeTexture } from './textures';

const UP = new Vector3(0, 1, 0);

export class World {
  readonly track = new Track();
  readonly group = new Group();
  /** Çim/toprak yüzey collider'ları */
  readonly offroad = new Set<number>();
  /** Bordür collider'ları */
  readonly kerbs = new Set<number>();
  /** Start çizgisi (m), takın altında */
  readonly startLine = 125;
  readonly ramps: { s: number; offset: number }[] = [];
  /** Yola yakın ağaçlar */
  readonly trees: { x: number; z: number }[] = [];
  /** Yol modunun varış yeri (m): arka düzlüğün sonuna doğru */
  readonly finishLine: number;
  /** Yalnız bazı modlarda yolda duranlar */
  private rampParts: Part[] = [];
  private finishParts: Part[] = [];
  private random = rng(1966);

  constructor(private physics: RAPIER.World) {
    this.buildGround();
    this.buildBarriers();
    this.buildBumps();
    this.finishLine = this.track.nearest(-175, 300).index * (this.track.length / this.track.samples.length);
    this.buildGantry(this.track.atDistance(this.startLine), 'ANADOLU TEST PİSTİ');
    this.buildLine(this.track.atDistance(this.startLine));
    const finish = this.track.atDistance(this.finishLine);
    this.finishParts = [this.buildGantry(finish, 'VARIŞ'), this.buildLine(finish)];
    this.showFinish(false);
    this.buildTrees();
    this.buildTufts();
    this.buildMountains();
    this.group.add(buildSigns(this.track));
  }

  /** Rampalar yolun yarısını kaplar: trafik varken kaldırılır */
  showRamps(on: boolean) {
    toggle(this.rampParts, on);
  }

  showFinish(on: boolean) {
    toggle(this.finishParts, on);
  }

  private buildGround() {
    const t = this.track;
    const grass = new MeshStandardMaterial({ map: grassTexture(), vertexColors: true, roughness: 1, envMapIntensity: 0.6 });
    const asphalt = new MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.88 });
    const kerb = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });

    const add = (data: MeshData, mat: Material) => {
      const mesh = new Mesh(toGeometry(data), mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return addTrimesh(this.physics, data);
    };
    add(t.buildAsphalt(), asphalt);
    this.kerbs.add(add(t.buildKerbs(), kerb).handle);
    this.offroad.add(add(t.buildShoulders(), grass).handle);
    this.offroad.add(add(t.buildTerrain(), grass).handle);
  }

  /** Viraj dışlarında galvaniz oto korkuluk */
  private buildBarriers() {
    const t = this.track, OFF = ROAD_HALF + 3.4;
    const posts: Matrix4[] = [];
    const rail: MeshData = { positions: [], indices: [], uvs: [], colors: [] };
    const profile: [number, number][] = [[0, 0.42], [-0.07, 0.49], [0, 0.56], [0, 0.6], [-0.07, 0.67], [0, 0.74]];
    const a = new Vector3(), b = new Vector3();

    for (const run of t.barrierRuns()) {
      const off = OFF * run.side;
      const base = rail.positions.length / 3;
      for (let i = run.from; i <= run.to; i++) {
        const s = t.at(i);
        for (const [dx, y] of profile) {
          t.point(s, off + dx * run.side, y, a);
          rail.positions.push(a.x, a.y, a.z);
          rail.uvs.push(0, 0);
        }
        if (i < run.to) {
          const r = base + (i - run.from) * profile.length;
          for (let j = 0; j < profile.length - 1; j++) rail.indices.push(r + j, r + j + 1, r + j + profile.length, r + j + 1, r + j + 1 + profile.length, r + j + profile.length);
        }
        if ((i - run.from) % 3 === 0) posts.push(place(t.point(s, off + 0.08 * run.side, 0.3, a), s));
      }
      const STEP = 4;
      for (let i = run.from; i < run.to; i += STEP) {
        t.point(t.at(i), off, 0.55, a);
        t.point(t.at(Math.min(i + STEP, run.to)), off, 0.55, b);
        const dir = b.clone().sub(a);
        const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), dir.clone().normalize());
        const mid = a.clone().add(b).multiplyScalar(0.5);
        this.physics.createCollider(
          RAPIER.ColliderDesc.cuboid(0.09, 0.5, dir.length() / 2 + 0.05).setTranslation(mid.x, mid.y, mid.z).setRotation(q).setFriction(0.15).setRestitution(0.2),
        );
      }
    }
    const steel = new MeshStandardMaterial({ color: 0xb9bcbd, metalness: 0.75, roughness: 0.42, side: DoubleSide });
    const mesh = new Mesh(toGeometry(rail), steel);
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh, instanced(new BoxGeometry(0.09, 1, 0.12), steel, posts));
  }

  /** Kasisler ve rampalar: çizilen mesh ile çarpışma mesh'i aynı */
  private buildBumps() {
    const yellow = new MeshStandardMaterial({ map: stripeTexture('#e0a512', '#1d1b1a'), roughness: 0.8 });
    const redWhite = new MeshStandardMaterial({ map: stripeTexture('#e9e2d3', '#b3201a'), roughness: 0.7 });
    const hump = (len: number, h: number): [number, number][] =>
      Array.from({ length: 13 }, (_, i) => [(i / 12 - 0.5) * len, 0.5 * h * (1 - Math.cos((i / 12) * Math.PI * 2))]);
    const ramp: [number, number][] = [[-5, 0], [-4, 0.02], [-2.8, 0.09], [2, 0.41], [2.6, 0.43], [5.2, 0.23], [8, 0]];

    // Ana düzlük: rampa solda, yanından geçmek serbest
    this.addRamp(400, 3.35, ramp, redWhite);
    // Arka düzlük: üç kasis, ardından sağda ikinci rampa
    const back = this.track.nearest(0, 300).index * (this.track.length / this.track.samples.length);
    for (let i = 0; i < 3; i++) this.addProfile(this.track.atDistance(back + 10 + i * 11), hump(2.6, 0.085), 0, 9.4, yellow);
    this.addRamp(back + 120, -3.35, ramp, redWhite);
  }

  private addRamp(s: number, offset: number, profile: [number, number][], material: Material) {
    this.ramps.push({ s, offset });
    this.rampParts.push(this.addProfile(this.track.atDistance(s), profile, offset, 2.7, material));
  }

  /** Start, bitiş ve varış çizgisi: damalı bant */
  private buildLine(s: Sample): Part {
    const mesh = new Mesh(
      new PlaneGeometry(2 * ROAD_HALF - 0.4, 1.6).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ map: checkerTexture(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    );
    // Yolun eğimine yatır
    const up = new Vector3().crossVectors(s.t, new Vector3(s.left.x, s.bank, s.left.z)).normalize();
    mesh.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(up, s.t), up, s.t));
    mesh.position.copy(s.p).addScaledVector(up, 0.012);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return { object: mesh, colliders: [] };
  }

  /** (mesafe, yükseklik) profilini yola dik `width` genişliğinde uzatır */
  private addProfile(at: Sample, profile: [number, number][], offset: number, width: number, material: Material): Part {
    const t = this.track, m: MeshData = { positions: [], indices: [], uvs: [], colors: [] };
    const step = t.length / t.samples.length, i0 = Math.round(at.s / step), n = profile.length;
    const p = new Vector3();
    const heightAt = (d: number, o: number, h: number) => {
      const f = i0 + d / step, i = Math.floor(f);
      return t.point(t.at(i), o, h + 0.006, p).lerp(t.point(t.at(i + 1), o, h + 0.006, new Vector3()), f - i);
    };
    const v = (d: number, o: number, h: number, u: number) => {
      heightAt(d, o, h);
      m.positions.push(p.x, p.y, p.z);
      m.uvs.push(u, d);
    };
    for (const [d, h] of profile) {
      v(d, offset + width / 2, h, 0);
      v(d, offset - width / 2, h, width / 0.9);
    }
    for (let i = 0; i < n - 1; i++) m.indices.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    for (const side of [0, 1]) {
      const base = m.positions.length / 3, o = offset + (side ? -width / 2 : width / 2);
      for (const [d, h] of profile) { v(d, o, h, 0.1); v(d, o, -0.05, 0.1); }
      for (let i = 0; i < n - 1; i++) {
        const q = base + 2 * i;
        if (side) m.indices.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
        else m.indices.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
      }
    }
    const mesh = new Mesh(toGeometry(m).toNonIndexed(), material);
    mesh.geometry.computeVertexNormals();
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    return { object: mesh, colliders: [addTrimesh(this.physics, m)] };
  }

  /** Yolun üstünde yazılı tak */
  private buildGantry(s: Sample, text: string): Part {
    const g = new Group(), colliders: RAPIER.Collider[] = [];
    g.applyMatrix4(place(s.p, s));
    const steel = new MeshStandardMaterial({ color: 0xd9d3c4, roughness: 0.5, metalness: 0.2 });
    const X = ROAD_HALF + 2;
    for (const x of [X, -X]) {
      const post = new Mesh(new CylinderGeometry(0.13, 0.16, 6.6, 12), steel);
      post.position.set(x, 3, 0);
      g.add(post);
      const p = post.position.clone().applyMatrix4(g.matrix);
      colliders.push(this.physics.createCollider(RAPIER.ColliderDesc.cylinder(3.3, 0.16).setTranslation(p.x, p.y, p.z)));
    }
    const face = new MeshStandardMaterial({ map: bannerTexture(text), roughness: 0.7 });
    const beam = new Mesh(new BoxGeometry(2 * X, 1.3, 0.18), [steel, steel, steel, steel, face, face]);
    beam.position.y = 5.7;
    g.add(beam);
    g.traverse((o) => { o.castShadow = true; });
    this.group.add(g);
    return { object: g, colliders };
  }

  private buildTrees() {
    const t = this.track, r = this.random;
    const poplars: Matrix4[] = [], pines: Matrix4[] = [];
    const q = new Quaternion(), scale = new Vector3();

    const plant = (list: Matrix4[], x: number, z: number, size: number) => {
      const y = t.terrainHeight(x, z) - 0.15;
      q.setFromAxisAngle(UP, r() * Math.PI * 2);
      list.push(new Matrix4().compose(new Vector3(x, y, z), q, scale.set(size * (0.9 + r() * 0.2), size, size * (0.9 + r() * 0.2))));
      if (t.nearest(x, z).dist < 60) {
        this.trees.push({ x, z });
        this.physics.createCollider(RAPIER.ColliderDesc.cylinder(2, 0.24 * size).setTranslation(x, y + 2, z));
      }
    };
    // Ana düzlükte kavak sırası: güneş arkadan vurur, gölgeler yola düşer
    for (let d = 150; d < 560; d += 15) {
      const p = t.point(t.atDistance(d), 14.5 + r() * 0.8);
      plant(poplars, p.x, p.z, 0.9 + r() * 0.35);
    }
    // Serpiştirilmiş kümeler
    for (let i = 0, guard = 0; i < 95 && guard < 2000; guard++) {
      const cx = -560 + r() * 1120, cz = -430 + r() * 980;
      if (t.nearest(cx, cz).dist < 28) continue;
      i++;
      const list = r() < 0.3 ? poplars : pines;
      for (let k = 2 + Math.floor(r() * 5); k > 0; k--) {
        const x = cx + (r() - 0.5) * 26, z = cz + (r() - 0.5) * 26;
        if (t.nearest(x, z).dist > 17) plant(list, x, z, 0.75 + r() * 0.6);
      }
    }

    const leaf = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, envMapIntensity: 0.6 });
    this.group.add(instanced(poplarGeometry(), leaf, poplars, r), instanced(pineGeometry(), leaf, pines, r));
  }

  /** Yol kenarında kuru ot öbekleri: hız hissini güçlendirir */
  private buildTufts() {
    const t = this.track, r = this.random, list: Matrix4[] = [], colors: Color[] = [];
    const q = new Quaternion(), s = new Vector3();
    for (let i = 0; i < 9000; i++) {
      const sample = t.at(Math.floor(r() * t.samples.length));
      const off = (ROAD_HALF + 2 + r() * r() * 24) * (r() < 0.5 ? 1 : -1);
      const p = t.point(sample, off);
      const { dist } = t.nearest(p.x, p.z);
      if (dist < ROAD_HALF + 1.9) continue;
      p.y = Math.max(dist < ROAD_HALF + 8 ? p.y : -Infinity, t.terrainHeight(p.x, p.z)) - 0.03;
      q.setFromAxisAngle(UP, r() * 6.28);
      const size = 0.5 + r() * 0.8;
      list.push(new Matrix4().compose(p, q, s.set(size, size * (0.7 + r() * 0.7), size)));
      const g = groundColor(p.x, p.z);
      colors.push(new Color(g[0] * 1.05, g[1], g[2] * 0.9));
    }
    const blades: number[] = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 6.28, x = Math.cos(a) * 0.1, z = Math.sin(a) * 0.1;
      blades.push(x - z * 0.25, 0, z + x * 0.25, x + z * 0.25, 0, z - x * 0.25, x * 2.6, 0.34 + (i % 3) * 0.09, z * 2.6);
    }
    const geo = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(blades, 3));
    // Normaller yukarı: otlar zeminle aynı ışığı alır
    geo.setAttribute('normal', new Float32BufferAttribute(blades.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const mesh = instanced(geo, new MeshStandardMaterial({ side: DoubleSide, roughness: 1, envMapIntensity: 0.6 }), list);
    mesh.castShadow = false;
    colors.forEach((c, i) => mesh.setColorAt(i, c));
    this.group.add(mesh);
  }

  /** Ufuktaki sıradağlar */
  private buildMountains() {
    for (const [radius, height, color, seed] of [[1500, 210, 0xa88978, 2], [1150, 105, 0x94775c, 9]] as const) {
      const pos: number[] = [], idx: number[] = [], N = 220;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        const h = 0.45 + 0.25 * Math.sin(a * 5 + seed) + 0.18 * Math.sin(a * 13 + seed * 2) + 0.09 * Math.sin(a * 31) + 0.05 * Math.sin(a * 67 + seed);
        const x = Math.sin(a) * radius, z = Math.cos(a) * radius;
        pos.push(x, -60, z, x, Math.max(12, h * height), z);
        if (i < N) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
      }
      const geo = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pos, 3)).setIndex(idx);
      geo.computeVertexNormals();
      this.group.add(new Mesh(geo, new MeshStandardMaterial({ color, roughness: 1, side: DoubleSide, envMapIntensity: 0.5 })));
    }
  }
}

/** Çizimi ve çarpışması birlikte açılıp kapanan parça */
interface Part {
  object: Object3D;
  colliders: RAPIER.Collider[];
}

function toggle(parts: Part[], on: boolean) {
  for (const { object, colliders } of parts) {
    if (object.visible === on) continue;
    object.visible = on;
    colliders.forEach((c) => c.setEnabled(on));
  }
}

// --- Yardımcılar -------------------------------------------------------------

function toGeometry(m: MeshData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(m.positions, 3));
  g.setAttribute('uv', new Float32BufferAttribute(m.uvs, 2));
  if (m.colors.length) g.setAttribute('color', new Float32BufferAttribute(m.colors, 3));
  g.setIndex(m.indices);
  g.computeVertexNormals();
  return g;
}

/** Yol yönüne hizalı yerleşim (+Z gidiş yönü) */
function place(p: Vector3, s: Sample): Matrix4 {
  const yaw = Math.atan2(s.t.x, s.t.z);
  return new Matrix4().makeRotationY(yaw).setPosition(p);
}

function instanced(geo: BufferGeometry, mat: Material, list: Matrix4[], tint?: () => number): InstancedMesh {
  const mesh = new InstancedMesh(geo, mat, list.length);
  list.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    if (tint) mesh.setColorAt(i, new Color().setScalar(0.8 + tint() * 0.4));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function tinted(geo: BufferGeometry, color: number): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(color), n = g.attributes.position.count;
  g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  return g;
}

/** Yüzeyi hafifçe bozar; aynı konumdaki köşeler birlikte kayar, çatlak oluşmaz */
function rough(geo: BufferGeometry, amount: number): BufferGeometry {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + amount * Math.sin(x * 7.1 + y * 3.3) * Math.cos(z * 6.3 - y * 2.1);
    p.setXYZ(i, x * k, y, z * k);
  }
  return geo;
}

const poplarGeometry = () =>
  mergeGeometries([
    tinted(new CylinderGeometry(0.14, 0.22, 2.4, 6).translate(0, 1.2, 0), 0x8d7c66),
    tinted(rough(new IcosahedronGeometry(1, 2).scale(1.15, 5.2, 1.15).translate(0, 6.6, 0), 0.16), 0x6f7a2c),
  ]);

const pineGeometry = () =>
  mergeGeometries([
    tinted(new CylinderGeometry(0.16, 0.26, 2.2, 6).translate(0, 1.1, 0), 0x5a3d29),
    tinted(rough(new ConeGeometry(2.1, 3.2, 9, 2).translate(0, 3, 0), 0.12), 0x364a25),
    tinted(rough(new ConeGeometry(1.6, 2.7, 9, 2).translate(0, 4.7, 0), 0.12), 0x3e542a),
    tinted(rough(new ConeGeometry(1.05, 2.3, 9, 2).translate(0, 6.3, 0), 0.12), 0x48602f),
  ]);
