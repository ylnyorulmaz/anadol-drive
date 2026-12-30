import { CatmullRomCurve3, Vector3 } from 'three';

/** Pistin geometrisi ve ölçüleri. Çizim ve fizik aynı veriyi kullanır, three sahnesine bağımlı değildir. */

export const ROAD_HALF = 5;
export const KERB_WIDTH = 0.95;
const SHOULDER_START = ROAD_HALF + 1.2;
const SHOULDER_END = ROAD_HALF + 8;
const SPACING = 1.2;
/** Arazi ızgarası (m) */
const CELL = 7, HALF_X = 640, HALF_Z = 560, CENTER_Z = 60;

// Kapalı devre (x, z). Aynı doğrultudaki noktalar düzlükleri oluşturur.
const CONTROL_POINTS: [number, number][] = [
  [-330, -170], [-220, -170], [-110, -170], [0, -170], [110, -170], [220, -170], [310, -166],
  [385, -130], [415, -55], [400, 25], [340, 80], [265, 95], [195, 75], [130, 60], [80, 95],
  [75, 155], [90, 215], [65, 275], [0, 300], [-90, 300], [-180, 300], [-270, 298],
  [-350, 265], [-385, 195], [-365, 125], [-310, 75], [-290, 15], [-335, -35], [-400, -70], [-405, -135],
];

export interface Sample {
  /** Orta çizgi noktası */
  p: Vector3;
  /** Gidiş yönü (birim) */
  t: Vector3;
  /** Yatay sol yön (birim) */
  left: Vector3;
  /** Başlangıçtan mesafe (m) */
  s: number;
  /** İşaretli eğrilik (1/m), + = sola viraj */
  k: number;
  /** Yatay eğim: metre başına, sola doğru yükseklik değişimi */
  bank: number;
  /** 0..1 bordür miktarı */
  kerb: number;
}

export interface MeshData {
  positions: number[];
  indices: number[];
  uvs: number[];
  colors: number[];
}

const newMesh = (): MeshData => ({ positions: [], indices: [], uvs: [], colors: [] });
export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wrapDelta = (d: number) => Math.atan2(Math.sin(d), Math.cos(d));

export class Track {
  readonly samples: Sample[] = [];
  readonly length: number;
  private grid = new Map<string, number[]>();

  constructor() {
    const curve = new CatmullRomCurve3(CONTROL_POINTS.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal');
    curve.arcLengthDivisions = 4000;
    this.length = curve.getLength();
    const n = Math.round(this.length / SPACING);

    for (let i = 0; i < n; i++) {
      const u = i / n;
      const p = curve.getPointAt(u);
      const a = u * Math.PI * 2;
      p.y = 5 * Math.sin(a + 0.6) + 2.4 * Math.sin(3 * a + 1.4) + 0.9 * Math.sin(7 * a);
      this.samples.push({ p, t: new Vector3(), left: new Vector3(), s: u * this.length, k: 0, bank: 0, kerb: 0 });
    }

    const step = this.length / n;
    const raw = this.samples.map((_, i) => {
      const a = this.at(i - 1).p, b = this.at(i).p, c = this.at(i + 1).p;
      this.samples[i].t.subVectors(c, a).normalize();
      this.samples[i].left.set(this.samples[i].t.z, 0, -this.samples[i].t.x).normalize();
      const h1 = Math.atan2(b.x - a.x, b.z - a.z), h2 = Math.atan2(c.x - b.x, c.z - b.z);
      return wrapDelta(h2 - h1) / step;
    });
    const smooth = (src: number[], r: number) =>
      src.map((_, i) => {
        let sum = 0;
        for (let j = -r; j <= r; j++) sum += src[(i + j + n) % n];
        return sum / (2 * r + 1);
      });
    const k = smooth(raw, 6);
    const bank = smooth(k.map((v) => Math.max(-0.06, Math.min(0.06, -v * 3))), 14);
    const kerb = smooth(k.map((v) => (Math.abs(v) > 1 / 210 ? 1 : 0)), 7);
    this.samples.forEach((s, i) => {
      s.k = k[i];
      s.bank = bank[i];
      s.kerb = kerb[i];
      const key = `${Math.floor(s.p.x / 20)},${Math.floor(s.p.z / 20)}`;
      const cell = this.grid.get(key);
      if (cell) cell.push(i);
      else this.grid.set(key, [i]);
    });
  }

  at(i: number): Sample {
    const n = this.samples.length;
    return this.samples[((i % n) + n) % n];
  }

  /** Verilen mesafedeki (m) örnek */
  atDistance(s: number): Sample {
    return this.at(this.indexAt(s));
  }

  indexAt(s: number): number {
    return Math.round((s / this.length) * this.samples.length);
  }

  nearest(x: number, z: number): { index: number; dist: number; offset: number } {
    const cx = Math.floor(x / 20), cz = Math.floor(z / 20);
    let index = -1, best = Infinity;
    const test = (i: number) => {
      const p = this.samples[i].p;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) { best = d; index = i; }
    };
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gz = cz - 1; gz <= cz + 1; gz++) this.grid.get(`${gx},${gz}`)?.forEach(test);
    // Yakında yol yoksa (ya da en yakını komşu hücrelerin dışında olabilirse) hepsine bak.
    if (best > 400) for (let i = 0; i < this.samples.length; i++) test(i);
    const s = this.samples[index];
    return { index, dist: Math.sqrt(best), offset: (x - s.p.x) * s.left.x + (z - s.p.z) * s.left.z };
  }

  /** Orta çizgiden `offset` metre soldaki yüzey noktası (banket eğimi dahil). */
  point(s: Sample, offset: number, lift = 0, out = new Vector3()): Vector3 {
    const over = Math.max(0, Math.abs(offset) - SHOULDER_START);
    const y = s.p.y + offset * s.bank - (over / (SHOULDER_END - SHOULDER_START)) * 0.7 + lift;
    return out.set(s.p.x + s.left.x * offset, y, s.p.z + s.left.z * offset);
  }

  /** Arazi: yola yakın yerde yolu izler, uzakta tepelere karışır. */
  terrainHeight(x: number, z: number): number {
    const { index, dist, offset } = this.nearest(x, z);
    const s = this.samples[index];
    const o = Math.max(-SHOULDER_END, Math.min(SHOULDER_END, offset));
    const near = s.p.y + o * s.bank - 0.4;
    const hills =
      4 + 7 * Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.013) + 4 * Math.sin(x * 0.023 - z * 0.017) +
      Math.max(0, dist - 90) * 0.13 + 1.2 * Math.sin(x * 0.06) * Math.sin(z * 0.05);
    return near + (hills - near) * smoothstep(14, 120, dist);
  }

  /** Çizilen yüzeyin yüksekliği: banket ile arazi üçgenlerinden hangisi üstteyse. `corners` hesaplanan köşeleri saklar. */
  surfaceHeight(x: number, z: number, corners: Map<number, number>): number {
    const gx = (x + HALF_X) / CELL, gz = (z + HALF_Z - CENTER_Z) / CELL, i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j;
    const corner = (di: number, dj: number) => {
      const key = (j + dj) * 1000 + i + di;
      let y = corners.get(key);
      if (y === undefined) corners.set(key, (y = this.terrainHeight(-HALF_X + (i + di) * CELL, -HALF_Z + (j + dj) * CELL + CENTER_Z)));
      return y;
    };
    const b = corner(1, 0), c = corner(0, 1);
    const land = u + v < 1 ? corner(0, 0) * (1 - u - v) + b * u + c * v : corner(1, 1) * (u + v - 1) + c * (1 - u) + b * (1 - v);
    const { index, dist, offset } = this.nearest(x, z);
    return dist < SHOULDER_END ? Math.max(land, this.point(this.samples[index], offset).y) : land;
  }

  // --- Mesh verileri -------------------------------------------------------

  buildAsphalt(): MeshData {
    const m = newMesh();
    const n = this.samples.length;
    for (let i = 0; i <= n; i++) {
      const s = this.at(i);
      const v = (i === n ? this.length : s.s) / 12;
      for (const o of [ROAD_HALF, 0, -ROAD_HALF]) {
        const p = this.point(s, o);
        m.positions.push(p.x, p.y, p.z);
        m.uvs.push(0.5 - o / (2 * ROAD_HALF), v);
      }
      if (i < n) stitch(m, i * 3, 3);
    }
    return m;
  }

  /** Toprak-çim banket: asfalt kenarından araziye iner. */
  buildShoulders(): MeshData {
    const m = newMesh();
    const n = this.samples.length;
    const rings = [ROAD_HALF, SHOULDER_START, SHOULDER_START + 1.5, SHOULDER_END];
    const tint = [0, 0.15, 0.85, 1];
    for (const side of [1, -1]) {
      const base = m.positions.length / 3;
      for (let i = 0; i <= n; i++) {
        const s = this.at(i);
        rings.forEach((r, j) => {
          const p = this.point(s, r * side);
          m.positions.push(p.x, p.y, p.z);
          m.uvs.push(p.x / 7, p.z / 7);
          const g = groundColor(p.x, p.z), t = tint[j];
          m.colors.push(0.62 + (g[0] - 0.62) * t, 0.5 + (g[1] - 0.5) * t, 0.36 + (g[2] - 0.36) * t);
        });
        if (i < n) stitch(m, base + i * rings.length, rings.length, side < 0);
      }
    }
    return m;
  }

  buildKerbs(): MeshData {
    const m = newMesh();
    const n = this.samples.length;
    const RED = [0.72, 0.045, 0.035], WHITE = [0.86, 0.84, 0.79];
    for (const side of [1, -1]) {
      for (let i = 0; i < n; i++) {
        const a = this.at(i), b = this.at(i + 1);
        if (Math.min(a.kerb, b.kerb) < 0.05) continue;
        const base = m.positions.length / 3;
        const color = Math.floor(i / 2) % 2 ? RED : WHITE;
        for (const [s, idx] of [[a, i], [b, i + 1]] as const) {
          const h = (0.05 + (idx % 2) * 0.014) * s.kerb;
          const profile: [number, number][] = [
            [ROAD_HALF - 0.08, 0.006], [ROAD_HALF + 0.25, h * 0.7], [ROAD_HALF + KERB_WIDTH - 0.08, h], [ROAD_HALF + KERB_WIDTH, -0.06],
          ];
          for (const [o, lift] of profile) {
            const p = this.point(s, o * side, lift);
            m.positions.push(p.x, p.y, p.z);
            m.uvs.push(0, 0);
            m.colors.push(...color);
          }
        }
        stitch(m, base, 4, side < 0);
      }
    }
    return m;
  }

  buildTerrain(): MeshData {
    const m = newMesh();
    const nx = Math.ceil((2 * HALF_X) / CELL), nz = Math.ceil((2 * HALF_Z) / CELL);
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        const x = -HALF_X + i * CELL, z = -HALF_Z + j * CELL + CENTER_Z;
        m.positions.push(x, this.terrainHeight(x, z), z);
        m.uvs.push(x / 7, z / 7);
        m.colors.push(...groundColor(x, z));
        if (i < nx && j < nz) {
          const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
          m.indices.push(a, c, b, b, c, d);
        }
      }
    return m;
  }

  /** Viraj dışlarındaki bariyer hatları: [başlangıç, bitiş, taraf] */
  barrierRuns(): { from: number; to: number; side: 1 | -1 }[] {
    const n = this.samples.length;
    const need = (i: number): 0 | 1 | -1 => {
      let sum = 0;
      for (let j = -14; j <= 14; j++) sum += this.at(i + j).k;
      const k = sum / 29;
      return Math.abs(k) > 1 / 170 ? (k > 0 ? -1 : 1) : 0;
    };
    const runs: { from: number; to: number; side: 1 | -1 }[] = [];
    let start = 0, cur = need(0);
    for (let i = 1; i <= n; i++) {
      const v = i === n ? 0 : need(i);
      if (v !== cur) {
        if (cur !== 0 && i - start > 18) runs.push({ from: start, to: i, side: cur });
        start = i;
        cur = v;
      }
    }
    return runs;
  }
}

/** Şerit kesitini bir sonraki kesite bağlar. Noktalar soldan sağa sıralıysa normal yukarı bakar. */
function stitch(m: MeshData, a: number, width: number, flip = false) {
  for (let j = 0; j < width - 1; j++) {
    const p = a + j, q = p + 1, r = p + width, s = r + 1;
    // sol taraf için halkalar içten dışa (sağdan sola) gider, bu yüzden yön `flip` ile değişir
    if (width === 3 || flip) m.indices.push(p, q, r, q, s, r);
    else m.indices.push(p, r, q, q, r, s);
  }
}

/** Kuru bozkır otu: altın sarısı ile solgun yeşil arasında lekeler */
export function groundColor(x: number, z: number): [number, number, number] {
  const n = 0.5 + 0.28 * Math.sin(x * 0.021 + 2 * Math.sin(z * 0.013)) + 0.22 * Math.sin(z * 0.047 + x * 0.031);
  return [0.5 + 0.3 * n, 0.44 + 0.14 * n, 0.15 + 0.06 * n];
}
