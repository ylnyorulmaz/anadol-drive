import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, Vector3, Vector4 } from 'three';
import { rng } from '../textures';
import { ROAD_HALF, groundColor, type Track } from '../track';

/** Çiçek, ot, çalı ve taş: hepsi dünya koordinatında bir kez kurulur, yol boyunca parça parça çizilir. */

const SECTOR = 90; // m; parça boyu
const EDGE = ROAD_HALF + 2.3; // m; çakıl banketin bittiği yer

export interface Patch { x: number; y: number; z: number; radius: number }

const rgb = (hex: number) => new Color(hex).toArray() as [number, number, number];
const STEM = rgb(0x6f7a35), LEAF = rgb(0x7f8a45), PALE = rgb(0xa3a273), STRAW = rgb(0xd9bd78), PLUME = rgb(0xf0dfae);
const POPPY = [rgb(0xe0301a), rgb(0xd02414), rgb(0xf0482a)], WHITE = rgb(0xfff8ea), YELLOW = rgb(0xf6c21c), SUNNY = rgb(0xffd23c);
const BLUE = [rgb(0x4a63d8), rgb(0x6a7cf0)], PURPLE = [rgb(0xa04cb4), rgb(0xc46ac8)], BLACK = rgb(0x1a1210);
const STONES = [rgb(0xb7aa97), rgb(0x9b8f80), rgb(0xc9b99c), rgb(0x8c7a68)], CUSHION = [rgb(0x959a58), rgb(0xa39a5e), rgb(0x84904f)];

type Rgb = readonly [number, number, number];

/** Köşe başına yer: konum, normal, renk, yumuşaklık */
const STRIDE = 10;

/** Üçgenleri biriktirir. Yumuşak köşeler rüzgârda ve arabanın önünde eğilir. */
class Bunch {
  private data = new Float32Array(STRIDE * 6000);
  private used = 0;
  /** Yerleştirilen bitkinin yeri, dönüşü ve ölçeği */
  private x = 0; private y = 0; private z = 0; private c = 1; private s = 0; private k = 1;

  constructor(private readonly glow: Vector3) {}

  stand(x: number, y: number, z: number, turn: number, scale: number) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.c = Math.cos(turn);
    this.s = Math.sin(turn);
    this.k = scale;
  }

  /** `lit`: 0 = zeminle aynı ışık, 1 = güneşi geçiren taç yaprağı, 2 = kendi yüzü */
  tri(p: readonly number[], color: Rgb, lit = 0, shade = 1) {
    const at = this.used, { k, c, s } = this;
    if (at + 3 * STRIDE > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    const d = this.data, n = lit === 1 ? this.glow : UP;
    for (let i = 0; i < 3; i++) {
      const x = p[3 * i] * k, y = p[3 * i + 1] * k, z = p[3 * i + 2] * k, o = at + i * STRIDE;
      const depth = lit === 1 ? shade : shade * (0.62 + 0.38 * Math.min(1, y / 0.25)); // dipler gölgede
      d[o] = this.x + x * c + z * s;
      d[o + 1] = this.y + y;
      d[o + 2] = this.z - x * s + z * c;
      d[o + 3] = n.x;
      d[o + 4] = n.y;
      d[o + 5] = n.z;
      d[o + 6] = color[0] * depth;
      d[o + 7] = color[1] * depth;
      d[o + 8] = color[2] * depth;
      d[o + 9] = lit === 2 ? 0 : Math.min(1, Math.max(0, y) ** 1.5 * 1.3);
    }
    if (lit === 2) {
      a.fromArray(d, at);
      e.fromArray(d, at + STRIDE).sub(a);
      g.fromArray(d, at + 2 * STRIDE).sub(a);
      e.cross(g).normalize();
      for (let i = 0; i < 3; i++) e.toArray(d, at + i * STRIDE + 3);
    }
    this.used += 3 * STRIDE;
  }

  blade(x: number, z: number, width: number, tx: number, ty: number, tz: number, color: Rgb, shade = 1) {
    const l = Math.hypot(tx - x, tz - z) || 1, wx = (-(tz - z) / l) * width, wz = ((tx - x) / l) * width;
    this.tri([x - wx, 0, z - wz, x + wx, 0, z + wz, tx, ty, tz], color, 0, shade);
  }

  mesh(material: MeshStandardMaterial) {
    const n = this.used / STRIDE, d = this.data, position = new Float32Array(n * 3), normal = new Int8Array(n * 4), tint = new Uint8Array(n * 4);
    for (let i = 0, o = 0; i < n; i++, o += STRIDE) {
      for (let j = 0; j < 3; j++) {
        position[3 * i + j] = d[o + j];
        normal[4 * i + j] = Math.round(d[o + 3 + j] * 127);
        // Renkler doğrusal uzayda; koyu tonlar 8 bitte basamaklanmasın diye karekökü saklanır
        tint[4 * i + j] = Math.round(Math.sqrt(Math.min(1, d[o + 6 + j])) * 255);
      }
      tint[4 * i + 3] = Math.round(d[o + 9] * 255);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('normal', new BufferAttribute(normal, 4, true));
    geometry.setAttribute('aTint', new BufferAttribute(tint, 4, true));
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    return mesh;
  }

  get empty() {
    return this.used === 0;
  }
}

const a = new Vector3(), e = new Vector3(), g = new Vector3();
const UP = new Vector3(0, 1, 0);
type Random = () => number;
const pick = <T>(list: readonly T[], r: Random) => list[Math.floor(r() * list.length)];

const PLANTS = {
  /** Gelincik */
  poppy(b: Bunch, r: Random) {
    const h = 0.34 + r() * 0.2, lx = (r() - 0.5) * 0.14, lz = (r() - 0.5) * 0.14, red = pick(POPPY, r), R = 0.085 + r() * 0.035;
    b.tri([-0.006, 0, 0, 0.006, 0, 0, lx, h, lz], STEM);
    b.blade(0, 0, 0.02, 0.09, 0.12, 0.04, LEAF);
    b.blade(0, 0, 0.02, -0.07, 0.1, -0.06, LEAF);
    const rim = (i: number) => { const a = (i / 8) * 6.283; return [lx + Math.cos(a) * R, h + (i % 2 ? 0.07 : 0.04), lz + Math.sin(a) * R]; };
    for (let i = 0; i < 8; i++) b.tri([lx, h - 0.02, lz, ...rim(i), ...rim(i + 1)], red, 1, i % 2 ? 1 : 0.8);
    b.tri([lx - 0.02, h + 0.012, lz - 0.014, lx + 0.02, h + 0.012, lz - 0.014, lx, h + 0.014, lz + 0.024], BLACK, 1);
  },
  /** Papatya; rengi değişince sarı papatya ve peygamber çiçeği */
  daisy(b: Bunch, r: Random, petal: Rgb = WHITE, heart: Rgb = YELLOW) {
    for (let k = 1 + Math.floor(r() * 3); k > 0; k--) {
      const x = (r() - 0.5) * 0.16, z = (r() - 0.5) * 0.16, h = 0.2 + r() * 0.2, R = 0.055 + r() * 0.022;
      b.tri([x * 0.4 - 0.005, 0, z * 0.4, x * 0.4 + 0.005, 0, z * 0.4, x, h, z], STEM);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * 6.283, w = 0.36, lean = (q: number) => h + 0.008 + 0.55 * R * Math.cos(q);
        b.tri([x, h, z, x + Math.cos(a - w) * R, lean(a - w), z + Math.sin(a - w) * R, x + Math.cos(a + w) * R, lean(a + w), z + Math.sin(a + w) * R], petal, 1, 0.9 + (i % 2) * 0.1);
      }
      const c = R * 0.36;
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094, e = a + 2.094;
        b.tri([x - 0.01, h + 0.032, z, x + Math.cos(a) * c, h + 0.014 + 0.55 * c * Math.cos(a), z + Math.sin(a) * c, x + Math.cos(e) * c, h + 0.014 + 0.55 * c * Math.cos(e), z + Math.sin(e) * c], heart, 1, 0.95);
      }
    }
    b.blade(0, 0, 0.018, 0.07, 0.09, -0.05, LEAF);
  },
  sunny(b: Bunch, r: Random) { PLANTS.daisy(b, r, SUNNY, rgb(0xe08a10)); },
  cornflower(b: Bunch, r: Random) { PLANTS.daisy(b, r, pick(BLUE, r), PURPLE[0]); },
  /** Devedikeni: dikenli yaprak, mor top */
  thistle(b: Bunch, r: Random) {
    const heads = 1 + Math.floor(r() * 3), main = 0.5 + r() * 0.35;
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + r(); b.blade(0, 0, 0.035, Math.cos(a) * 0.24, 0.1 + r() * 0.12, Math.sin(a) * 0.24, PALE); }
    for (let k = 0; k < heads; k++) {
      const a = r() * 6.283, h = main * (k ? 0.72 : 1), x = k ? Math.cos(a) * 0.15 : 0, z = k ? Math.sin(a) * 0.15 : 0, R = 0.05 + r() * 0.015, tone = pick(PURPLE, r);
      b.tri([x * 0.3 - 0.01, k ? main * 0.35 : 0, z * 0.3, x * 0.3 + 0.01, k ? main * 0.35 : 0, z * 0.3, x, h, z], PALE);
      for (let i = 0; i < 6; i++) {
        const p = i * 1.047, q = p + 1.047, px = Math.cos(p), pz = Math.sin(p), qx = Math.cos(q), qz = Math.sin(q);
        b.tri([x, h - 0.05, z, x + px * R, h, z + pz * R, x + qx * R, h, z + qz * R], LEAF, 1, 0.8);
        b.tri([x + px * R, h, z + pz * R, x + qx * R, h, z + qz * R, x + (px + qx) * R * 0.75, h + 0.075, z + (pz + qz) * R * 0.75], tone, 1, i % 2 ? 1 : 0.78);
        b.tri([x, h + 0.02, z, x + px * R * 0.9, h + 0.06, z + pz * R * 0.9, x + qx * R * 0.9, h + 0.06, z + qz * R * 0.9], tone, 1, 0.9);
      }
    }
  },
  /** Sığırkuyruğu: bozkırın uzun sarı mumu */
  mullein(b: Bunch, r: Random) {
    const h = 0.9 + r() * 0.6;
    for (let i = 0; i < 7; i++) { const a = i * 0.9 + r() * 0.3; b.blade(0, 0, 0.055, Math.cos(a) * 0.3, 0.12 + r() * 0.08, Math.sin(a) * 0.3, PALE, 1.1); }
    const rows: [number, number, Rgb][] = [[0, 0.016, PALE], [0.42, 0.02, PALE], [0.46, 0.045, SUNNY], [0.75, 0.038, SUNNY], [1, 0.006, LEAF]];
    for (let j = 0; j + 1 < rows.length; j++)
      for (let i = 0; i < 4; i++) {
        const p = i * 1.571 + j * 0.4, q = p + 1.571, [y0, r0, c] = rows[j], [y1, r1] = rows[j + 1], lit = j > 1 ? 1 : 0;
        b.tri([Math.cos(p) * r0, y0 * h, Math.sin(p) * r0, Math.cos(q) * r0, y0 * h, Math.sin(q) * r0, Math.cos(p) * r1, y1 * h, Math.sin(p) * r1], c, lit, i % 2 ? 1 : 0.82);
        b.tri([Math.cos(q) * r0, y0 * h, Math.sin(q) * r0, Math.cos(q) * r1, y1 * h, Math.sin(q) * r1, Math.cos(p) * r1, y1 * h, Math.sin(p) * r1], c, lit, i % 2 ? 0.9 : 0.75);
      }
  },
  /** Kılaç otu: tüylü başlı uzun ot */
  feather(b: Bunch, r: Random, base: Rgb = STRAW) {
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047 + r() * 0.6, h = 0.35 + r() * 0.4, d = 0.1 + r() * 0.16, x = Math.cos(a) * d, z = Math.sin(a) * d;
      b.blade(x * 0.15, z * 0.15, 0.012, x, h, z, base, 0.9 + r() * 0.2);
      if (i % 2) continue;
      const w = 0.075;
      b.tri([x * 0.85 - z * w, h * 0.78, z * 0.85 + x * w, x * 0.85 + z * w, h * 0.78, z * 0.85 - x * w, x * 1.5, h * 1.2, z * 1.5], PLUME, 1, 0.62);
    }
  },
  /** Taze yeşil ot */
  green(b: Bunch, r: Random) {
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + r() * 0.5, d = 0.08 + r() * 0.16;
      b.blade(Math.cos(a) * 0.04, Math.sin(a) * 0.04, 0.018, Math.cos(a) * d, 0.14 + r() * 0.2, Math.sin(a) * d, i % 2 ? LEAF : STEM, 1.05);
    }
  },
} as const;
type Kind = keyof typeof PLANTS;

/** Düzensiz bir topak: taş (`flat` 1'e yakın, üstü basık) ya da yastık çalı */
function lump(b: Bunch, r: Random, w: number, h: number, colors: readonly Rgb[], sides: number, flat: number, jitter: number) {
  const color = pick(colors, r), rows = 3, leanX = (r() - 0.5) * w * flat, leanZ = (r() - 0.5) * w * flat;
  const ring = Array.from({ length: rows }, (_, j) => Array.from({ length: sides }, (_, i) => {
    const v = j / (rows - 1), a = ((i + j * 0.5) / sides) * 6.283, k = [0.92, 1, 0.42 + 0.25 * flat][j] * (1 - jitter + r() * 2 * jitter);
    return [Math.cos(a) * w * k + leanX * v, h * ([-0.15, 0.42, 0.88][j] + (j ? (r() - 0.5) * jitter : 0)), Math.sin(a) * w * k + leanZ * v];
  }));
  const top = [leanX, h, leanZ], p = (j: number, i: number) => ring[j][i % sides], shade = () => 0.84 + r() * 0.28;
  for (let i = 0; i < sides; i++) {
    for (let j = 0; j + 1 < rows; j++) {
      b.tri([...p(j, i), ...p(j + 1, i), ...p(j, i + 1)], color, 2, shade());
      b.tri([...p(j, i + 1), ...p(j + 1, i), ...p(j + 1, i + 1)], color, 2, shade());
    }
    b.tri([...p(rows - 1, i), ...top, ...p(rows - 1, i + 1)], color, 2, shade());
  }
}

const SWAY = /* glsl */ `
  attribute vec4 aTint; // renk (karekökü), yumuşaklık
  uniform float uTime;
  uniform vec4 uCar; // yer, hız (m/s)
  vec3 sway(vec3 p) {
    float soft = aTint.a;
    float gust = sin(p.x * 0.11 + p.z * 0.07 - uTime * 0.9) * 0.5 + 0.5;
    p.xz += soft * (0.02 + 0.07 * gust) * vec2(sin(uTime * 2.3 + p.x * 1.7 + p.z), cos(uTime * 1.9 + p.z * 1.9)) + soft * gust * vec2(0.09, 0.04);
    vec2 away = p.xz - uCar.xz; // geçen arabanın rüzgârı
    float near = 1.0 - smoothstep(0.9, 5.0, length(away));
    p.xz += normalize(away + 1e-4) * near * min(1.0, uCar.w / 22.0) * soft * 0.75;
    p.y -= near * min(1.0, uCar.w / 12.0) * soft * 0.22;
    return p;
  }`;

export class Flora {
  readonly group = new Group();
  /** Böceklerin dolanacağı çiçek öbekleri */
  readonly patches: Patch[] = [];
  readonly car = new Vector4(0, -999, 0, 0);
  private readonly time = { value: 0 };
  private readonly sectors: { x: number; z: number; r: number; parts: Mesh[] }[] = [];

  /** `density` 0..1: telefonda her öbekte daha az bitki; yerleri değişmez */
  constructor(track: Track, private readonly reach: number, density: number, sun: Vector3, keepOut: (x: number, z: number) => boolean) {
    const r = rng(1071), corners = new Map<number, number>(), glow = new Vector3().copy(sun).multiplyScalar(0.8).add(new Vector3(0, 0.55, 0)).normalize();
    const n = Math.round(track.length / SECTOR), step = track.length / track.samples.length, at = new Vector3();
    const soft = Array.from({ length: n }, () => new Bunch(glow)), hard = Array.from({ length: n }, () => new Bunch(glow));
    /** Yola göre verilen yer uygunsa dikilecek nokta */
    const spot = (index: number, off: number, min = EDGE) => {
      const s = track.at(Math.round(index)), p = track.point(s, off, 0, at).addScaledVector(s.t, (index - Math.round(index)) * step);
      if (track.nearest(p.x, p.z).dist < min) return null;
      p.y = track.surfaceHeight(p.x, p.z, corners);
      return p;
    };
    const part = (index: number) => Math.floor((((index / track.samples.length) % 1) + 1) % 1 * n);
    const plant = (kind: Kind, index: number, off: number, size: number) => {
      const p = spot(index, off), keep = r() < density, seed = Math.floor(r() * 1e9), turn = r() * 6.283;
      if (!p || !keep) return;
      const b = soft[part(index)];
      b.stand(p.x, p.y - 0.015, p.z, turn, size);
      const own = rng(seed);
      if (kind === 'feather') { const g = groundColor(p.x, p.z); PLANTS.feather(b, own, [g[0] * 1.02, g[1] * 1.05, g[2] * 1.1]); }
      else PLANTS[kind](b, own);
    };
    const across = (min: number, span: number) => (EDGE + min + r() ** 1.6 * span) * (r() < 0.5 ? 1 : -1);

    // Çiçek öbekleri: her birinde bir tür baskın, araya başkaları karışır
    const mixes: [Kind, Kind, number, number][] = [ // baskın, karışan, sayı, yarıçap
      ['poppy', 'daisy', 130, 5.5], ['poppy', 'poppy', 110, 4.5], ['poppy', 'cornflower', 100, 5], ['daisy', 'poppy', 90, 4], ['daisy', 'cornflower', 80, 4],
      ['sunny', 'daisy', 90, 4.5], ['cornflower', 'poppy', 75, 3.6], ['thistle', 'feather', 18, 4], ['thistle', 'sunny', 20, 4], ['mullein', 'daisy', 12, 5],
    ];
    const count = Math.round(track.length / 15);
    for (let i = 0; i < count; i++) {
      const [main, other, many, radius] = mixes[Math.floor(r() * mixes.length)];
      const center = ((i + r()) / count) * track.samples.length, off = across(radius * 0.3, 14), wide = radius * (0.7 + r() * 0.6);
      const p = spot(center, off);
      if (p && many > 20) this.patches.push({ x: p.x, y: p.y, z: p.z, radius: wide });
      for (let k = 0; k < many; k++) {
        const a = r() * 6.283, d = Math.sqrt(r()) * wide * (r() < 0.15 ? 1.6 : 1);
        plant(r() < 0.8 ? main : other, center + (Math.cos(a) * d * 1.5) / step, off + Math.sin(a) * d * 0.75, 1.05 + r() * 0.5);
      }
      for (let k = many * 0.4; k > 0; k--) { // öbeğin altı yeşil
        const a = r() * 6.283, d = Math.sqrt(r()) * wide;
        plant('green', center + (Math.cos(a) * d * 1.5) / step, off + Math.sin(a) * d * 0.75, 1 + r() * 0.6);
      }
    }
    // Tek tük çiçek ve otlar
    for (let i = track.length * 0.75; i > 0; i--) {
      const k = r(), kind: Kind = k < 0.42 ? 'feather' : k < 0.72 ? 'green' : k < 0.8 ? 'poppy' : k < 0.88 ? 'daisy' : k < 0.94 ? 'sunny' : k < 0.98 ? 'thistle' : 'mullein';
      plant(kind, r() * track.samples.length, across(0, 24), 0.8 + r() * 0.5);
    }
    // Taşlar öbek öbek, geven gibi yastık çalılar tek tek. Yola yakın olanlar küçüktür: araba üstünden geçer
    for (let i = track.length / 7; i > 0; i--) {
      const index = r() * track.samples.length, off = across(1, 26), stone = r() < 0.6;
      for (let k = stone ? 1 + Math.floor(r() * 4) : 1; k > 0; k--) {
        const o = off + (r() - 0.5) * 2.4, j = index + (r() - 0.5) * 3, p = spot(j, o, EDGE + 0.6), turn = r() * 6.283, seed = Math.floor(r() * 1e9), size = r();
        if (!p || keepOut(p.x, p.z)) continue;
        const own = rng(seed), b = hard[part(j)], far = Math.min(1, (Math.abs(o) - EDGE) / 12);
        b.stand(p.x, p.y, p.z, turn, 1);
        if (stone) { const w = 0.09 + size * size * (0.12 + 0.3 * far); lump(b, own, w * 1.25, w * 1.05, STONES, 6, 1, 0.16); }
        else { const w = 0.22 + size * (0.12 + 0.3 * far); lump(b, own, w, w * 0.95, CUSHION, 8, 0.25, 0.2); }
      }
    }

    const leaf = new MeshStandardMaterial({ side: 2, roughness: 0.95, envMapIntensity: 0.6 });
    const rock = new MeshStandardMaterial({ side: 2, roughness: 1, envMapIntensity: 0.6 });
    for (const [material, moves] of [[leaf, true], [rock, false]] as const)
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = this.time;
        shader.uniforms.uCar = { value: this.car };
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vTint;\n${SWAY}`)
          .replace('#include <begin_vertex>', `vec3 transformed = ${moves ? 'sway(position)' : 'position'};\nvTint = aTint.rgb * aTint.rgb;`);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint;')
          .replace('#include <color_fragment>', 'diffuseColor.rgb = vTint;');
        // İnce yaprakta arka yüz de aynı ışığı alır
        if (moves) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
      };
    leaf.customProgramCacheKey = () => 'flora-leaf';
    rock.customProgramCacheKey = () => 'flora-rock';

    for (let i = 0; i < n; i++) {
      const parts: Mesh[] = [];
      for (const [b, m] of [[soft[i], leaf], [hard[i], rock]] as const) {
        if (b.empty) continue;
        const mesh = b.mesh(m);
        mesh.castShadow = m === rock;
        mesh.geometry.computeBoundingSphere();
        mesh.geometry.boundingSphere!.radius += 1; // rüzgâr payı
        mesh.matrixAutoUpdate = false;
        parts.push(mesh);
        this.group.add(mesh);
      }
      const s = parts[0]?.geometry.boundingSphere;
      if (s) this.sectors.push({ x: s.center.x, z: s.center.z, r: s.radius, parts });
    }
  }

  update(dt: number, eye: Vector3) {
    this.time.value += dt;
    for (const s of this.sectors) {
      const seen = Math.hypot(s.x - eye.x, s.z - eye.z) - s.r < this.reach;
      for (const p of s.parts) p.visible = seen;
    }
  }
}
