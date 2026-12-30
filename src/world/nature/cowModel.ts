import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, MeshDepthMaterial, MeshStandardMaterial, type WebGLProgramParametersWithUniforms,
} from 'three';

/**
 * Kodla kurulan inek: +Z baş yönü, metre. Pozu (boyun, baş, bacak, kuyruk) köşe shader'ı verir,
 * böylece bütün inekler tek çizim çağrısıdır.
 */

const BODY = 0, NECK = 1, HEAD = 2, EAR = 3, JAW = 4, TAIL = 5, LEG = 6, HORN = 10, BELL = 11;
const COAT = 0, MUZZLE = 1, HOOF = 2, IVORY = 3, EYE = 4, UDDER = 5, TAG = 6, BRASS = 7, STRAP = 8, INNER = 9, GLINT = 10, TUFT = 11;

/** Boynun gövdeye, başın boyna bağlandığı yer: (y, z) */
const NECK_AT = [1.06, 0.68], HEAD_AT = [1.16, 1.3];
/** Başın dinlenirken aşağı eğimi */
const HEAD_TILT = 0.62;
const FRONT = { x: 0.17, y: 0.82, z: 0.52, knee: 0.43 }, HIND = { x: 0.18, y: 0.92, z: -0.56, knee: 0.47 };

type P3 = [number, number, number];
/** Halka: eksendeki yer, yarı genişlik, üst ve alt kenar */
type Ring = { at: P3; w: number; up: P3; top: number; bottom: number; bone?: [number, number] };

class Builder {
  readonly position: number[] = [];
  /** kemik, ağırlık, boya */
  readonly bone: number[] = [];

  tri(a: P3, b: P3, c: P3, paint: number, ba: [number, number], bb = ba, bc = ba) {
    this.position.push(...a, ...b, ...c);
    for (const [id, w] of [ba, bb, bc]) this.bone.push(id, w, paint);
  }

  /** Halkaları birbirine bağlar; `square` büyüdükçe kesit köşelenir */
  loft(rings: Ring[], sides: number, square: number, paint: (ring: number, side: number) => number, bone: (p: P3, ring: number) => [number, number], ends = true) {
    const points = rings.map((r) => Array.from({ length: sides }, (_, i): P3 => {
      const a = ((i + 0.5) / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const x = Math.sign(s) * Math.abs(s) ** square * r.w, v = Math.sign(c) * Math.abs(c) ** square;
      const h = (r.top + r.bottom) / 2 + (v * (r.top - r.bottom)) / 2;
      return [r.at[0] + x, r.at[1] + r.up[1] * h, r.at[2] + r.up[2] * h];
    }));
    for (let j = 0; j + 1 < rings.length; j++)
      for (let i = 0; i < sides; i++) {
        const k = (i + 1) % sides, a = points[j][i], b = points[j][k], c = points[j + 1][i], d = points[j + 1][k], z = paint(j, i);
        this.tri(a, b, c, z, bone(a, j), bone(b, j), bone(c, j + 1));
        this.tri(b, d, c, z, bone(b, j), bone(d, j), bone(c, j + 1));
      }
    if (!ends) return;
    for (const j of [0, rings.length - 1])
      for (let i = 1; i + 1 < sides; i++) this.tri(points[j][0], points[j][i], points[j][i + 1], paint(Math.min(j, rings.length - 2), i), bone(points[j][0], j));
  }
}

export function cowGeometry(): BufferGeometry {
  const g = new Builder(), Y: P3 = [0, 1, 0];

  // Gövde: düz sırt, çıkık kalça kemiği, derin karın, omuz
  const trunk: [number, number, number, number][] = [ // z, yarı genişlik, üst, alt
    [-0.9, 0.1, 1.25, 1.0], [-0.84, 0.2, 1.33, 0.84], [-0.62, 0.3, 1.4, 0.74], [-0.42, 0.33, 1.4, 0.7], [-0.15, 0.345, 1.36, 0.63],
    [0.14, 0.385, 1.35, 0.56], [0.4, 0.35, 1.37, 0.57], [0.6, 0.3, 1.41, 0.61], [0.78, 0.25, 1.34, 0.66], [0.9, 0.19, 1.22, 0.74], [0.95, 0.12, 1.12, 0.82],
  ];
  g.loft(trunk.map(([z, w, top, bottom]) => ({ at: [0, 0, z], w, up: Y, top, bottom })), 12, 0.72, () => COAT, () => [BODY, 0]);

  // Boyun
  const [ny, nz] = NECK_AT, [hy, hz] = HEAD_AT, nl = Math.hypot(hy - ny, hz - nz), ay = (hy - ny) / nl, az = (hz - nz) / nl;
  const nUp: P3 = [0, az, -ay];
  const neck: [number, number, number, number][] = [ // boy oranı, yarı genişlik, üst, alt
    [-0.2, 0.2, 0.25, -0.3], [0.05, 0.19, 0.25, -0.31], [0.2, 0.176, 0.232, -0.305], [0.35, 0.161, 0.21, -0.285], [0.5, 0.147, 0.187, -0.25], [0.65, 0.135, 0.166, -0.215], [0.8, 0.126, 0.147, -0.186], [1.03, 0.118, 0.12, -0.16],
  ];
  g.loft(neck.map(([f, w, top, bottom]) => ({ at: [0, ny + ay * nl * f, nz + az * nl * f], w, up: nUp, top, bottom })), 9, 0.85, () => COAT, () => [NECK, 0]);

  // Baş: geniş alın, ince burun kemiği, küt ve ıslak burun
  const cs = Math.cos(HEAD_TILT), sn = Math.sin(HEAD_TILT), hUp: P3 = [0, cs, sn];
  const onHead = (x: number, u: number, v: number): P3 => [x, hy - sn * u + cs * v, hz + cs * u + sn * v];
  const skull: [number, number, number, number][] = [ // buruna uzaklık, yarı genişlik, üst, alt
    [-0.1, 0.09, 0.06, -0.09], [-0.03, 0.14, 0.11, -0.155], [0.09, 0.158, 0.118, -0.198], [0.19, 0.14, 0.102, -0.198], [0.3, 0.112, 0.078, -0.168],
    [0.385, 0.107, 0.065, -0.145], [0.44, 0.128, 0.07, -0.15], [0.515, 0.12, 0.046, -0.128], [0.55, 0.072, 0.0, -0.09],
  ];
  const jaw = (p: P3, j: number): [number, number] => {
    const v = (p[1] - hy + sn * skull[j][0]) / cs; // onHead'in tersi
    return j >= 2 && v < -0.05 ? [JAW, Math.min(1, (j - 1) / 4)] : [HEAD, 0];
  };
  g.loft(skull.map(([u, w, top, bottom]) => ({ at: [0, hy - sn * u, hz + cs * u], w, up: hUp, top, bottom })), 10, 0.8, (j) => (j >= 5 ? MUZZLE : COAT), jaw);

  for (const s of [1, -1]) {
    // Göz: iri, koyu ve parlak; üstünde kirpik gölgesi gibi bir kapak
    const eye = onHead(s * 0.144, 0.11, 0.022), R = 0.037;
    const around = Array.from({ length: 6 }, (_, i): P3 => {
      const a = (i / 6) * Math.PI * 2;
      return [eye[0] - s * 0.006, eye[1] + Math.sin(a) * R, eye[2] + Math.cos(a) * R * 1.15];
    });
    for (let i = 0; i < 6; i++) g.tri(around[i], around[(i + 1) % 6], [eye[0] + s * 0.022, eye[1], eye[2]], EYE, [HEAD, 0]);
    const lit: P3 = [eye[0] + s * 0.021, eye[1] + 0.012, eye[2] + 0.008];
    g.tri(lit, [lit[0], lit[1] + 0.012, lit[2]], [lit[0], lit[1] + 0.004, lit[2] + 0.012], GLINT, [HEAD, 0]);
    // Burun deliği
    g.tri(onHead(s * 0.04, 0.549, -0.012), onHead(s * 0.094, 0.53, -0.002), onHead(s * 0.08, 0.543, -0.044), EYE, [HEAD, 0]);

    // Kulak: yana açılan, ortası içe kıvrık yaprak; altında sarı küpe
    const root = onHead(s * 0.125, -0.015, 0.02), ear = (out: number, up: number, front: number): P3 => [root[0] + s * out, root[1] + up, root[2] + front];
    const tip = ear(0.25, -0.07, -0.015), high = ear(0.12, 0.05, -0.02), low = ear(0.12, -0.095, 0.005), mid = ear(0.12, -0.02, -0.045);
    const b: [number, number] = [EAR, s];
    for (const [p, q] of [[root, high], [high, tip]] as [P3, P3][]) g.tri(p, q, mid, INNER, b);
    for (const [p, q] of [[root, low], [low, tip]] as [P3, P3][]) g.tri(p, mid, q, INNER, b);
    const back = ear(0.12, -0.02, -0.06);
    for (const [p, q] of [[root, high], [high, tip], [tip, low], [low, root]] as [P3, P3][]) g.tri(p, q, back, COAT, b);
    const t = (o: number, u: number): P3 => ear(o, u, 0.004);
    g.tri(t(0.105, -0.05), t(0.155, -0.05), t(0.15, -0.115), TAG, b);
    g.tri(t(0.105, -0.05), t(0.15, -0.115), t(0.105, -0.12), TAG, b);

    // Boynuz: dışa ve yukarı kıvrık. Boynuzsuzda köke büzülür
    const horn: P3[] = [onHead(s * 0.075, -0.03, 0.08), onHead(s * 0.165, -0.045, 0.125), onHead(s * 0.195, -0.02, 0.215)], hr = [0.034, 0.025, 0.003];
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 5; i++) {
        const at = (k: number, n: number): P3 => { const a = (n / 5) * Math.PI * 2; return [horn[k][0] + Math.cos(a) * hr[k] * 0.5, horn[k][1] + Math.sin(a) * hr[k], horn[k][2] + Math.cos(a) * hr[k]]; };
        g.tri(at(j, i), at(j, i + 1), at(j + 1, i), IVORY, [HORN, s]);
        g.tri(at(j, i + 1), at(j + 1, i + 1), at(j + 1, i), IVORY, [HORN, s]);
      }

    // Bacaklar: [y, z kayması, yarı genişlik, yarı derinlik]
    const front: [number, number, number, number][] = [[0.95, 0, 0.085, 0.15], [0.7, 0, 0.075, 0.105], [0.52, 0.01, 0.055, 0.07], [0.43, 0.015, 0.056, 0.064], [0.36, 0.005, 0.042, 0.048], [0.17, 0, 0.037, 0.042], [0.11, 0.005, 0.047, 0.053], [0.07, 0.015, 0.045, 0.056], [0, 0.03, 0.06, 0.078]];
    const hind: [number, number, number, number][] = [[1.12, 0.02, 0.1, 0.2], [0.84, 0.02, 0.098, 0.19], [0.66, -0.03, 0.068, 0.12], [0.54, -0.1, 0.047, 0.07], [0.47, -0.125, 0.046, 0.066], [0.38, -0.105, 0.04, 0.05], [0.17, -0.07, 0.036, 0.042], [0.11, -0.06, 0.047, 0.053], [0.07, -0.05, 0.045, 0.056], [0, -0.035, 0.06, 0.078]];
    for (const [rows, hip, id] of [[front, FRONT, 0], [hind, HIND, 2]] as const) {
      const hooves = rows.length - 2;
      g.loft(
        rows.map(([y, dz, w, d]) => ({ at: [s * hip.x, y, hip.z + dz], w, up: [0, 0, 1], top: d, bottom: -d })), 7, 0.85,
        (j) => (j >= hooves ? HOOF : COAT), (p) => [LEG + id + (s > 0 ? 0 : 1), p[1] > hip.knee + 0.02 ? 0 : p[1] > hip.knee - 0.02 ? 0.5 : 1],
      );
    }
  }

  // Meme
  const bag: [number, number, number][] = [[-0.52, 0.08, 0.63], [-0.46, 0.15, 0.55], [-0.32, 0.165, 0.525], [-0.18, 0.12, 0.57], [-0.1, 0.05, 0.64]];
  g.loft(bag.map(([z, w, bottom]) => ({ at: [0, 0, z], w, up: Y, top: 0.76, bottom })), 8, 0.9, () => UDDER, () => [BODY, 0]);
  for (const x of [0.07, -0.07]) for (const z of [-0.42, -0.26]) g.tri([x - 0.02, 0.55, z], [x + 0.02, 0.55, z + 0.015], [x, 0.47, z], UDDER, [BODY, 0]);

  // Kuyruk ve püskülü; ağırlık kökten uzaklık
  const tail: [number, number, number][] = [[1.34, -0.86, 0.034], [1.26, -0.945, 0.028], [1.05, -0.965, 0.022], [0.8, -0.96, 0.017], [0.62, -0.955, 0.02], [0.5, -0.955, 0.045], [0.36, -0.955, 0.034], [0.26, -0.955, 0.004]];
  g.loft(tail.map(([y, z, r]) => ({ at: [0, y, z], w: r, up: [0, 0, 1], top: r, bottom: -r })), 5, 1, (j) => (j >= 4 ? TUFT : COAT), (p) => [TAIL, Math.max(0, 1.34 - p[1])]);

  // Tasma ve çan (her inekte yok)
  const ring = (f: number, grow: number): Ring => ({ at: [0, ny + ay * nl * f, nz + az * nl * f], w: 0.136 * grow, up: nUp, top: 0.168 * grow, bottom: -0.217 * grow });
  g.loft([ring(0.62, 1.05), ring(0.7, 1.02)], 9, 0.85, () => STRAP, () => [BELL, 0], false);
  const by = ny + ay * nl * 0.66 - az * 0.22, bz = nz + az * nl * 0.66 + ay * 0.22;
  g.loft([0.028, 0.05, 0.062].map((r, i) => ({ at: [0, by - i * 0.055, bz], w: r, up: [0, 0, 1], top: r * 0.8, bottom: -r * 0.8 })), 6, 0.8, () => BRASS, () => [BELL, 1]);

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(g.position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(new Float32Array(g.position.length), 3)); // düz yüzey: normali piksel shader'ı bulur
  geometry.setAttribute('aBone', new Float32BufferAttribute(g.bone, 3));
  return geometry;
}

const f = (n: number) => n.toFixed(4);
const POSE = /* glsl */ `
  attribute vec3 aBone;
  attribute vec4 aNeck; // boyun eğimi, boyun dönüşü, baş eğimi, baş dönüşü
  attribute vec4 aMove; // adım evresi, adım miktarı, sıçrama toplanması, çiğneme
  attribute vec4 aCow;  // rastgele, cins, boynuz (buzağıda 0), çan
  uniform float uTime;

  vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

  vec3 neckTurn(vec3 p, float u) {
    float k = 1.0 - (1.0 - u) * (1.0 - u);
    p.zy = turn(p.zy, aNeck.x * k);
    p.xz = turn(p.xz, -aNeck.y * k);
    return p;
  }

  vec3 cowPose(vec3 p) {
    float id = aBone.x, w = aBone.y, t = uTime + aCow.x * 40.0;
    if (id > 5.5 && id < 9.5) { // bacaklar: kalçadan salınır, dizden katlanır
      bool hind = id > 7.5;
      vec3 hip = hind ? vec3(0.0, ${f(HIND.y)}, ${f(HIND.z)}) : vec3(0.0, ${f(FRONT.y)}, ${f(FRONT.z)});
      vec3 knee = hind ? vec3(0.0, ${f(HIND.knee)}, ${f(HIND.z - 0.12)}) : vec3(0.0, ${f(FRONT.knee)}, ${f(FRONT.z + 0.01)});
      // Dört vuruşlu yürüyüş: sol arka, sol ön, sağ arka, sağ ön
      float beat = aMove.x + (id < 6.5 ? 1.5708 : id < 7.5 ? 4.7124 : id < 8.5 ? 0.0 : 3.1416);
      float swing = sin(beat) * 0.32 * aMove.y + (hind ? -0.55 : 0.5) * aMove.z;
      float fold = max(0.0, cos(beat)) * 0.75 * aMove.y + (hind ? 0.5 : 1.3) * aMove.z;
      p.zy = turn(p.zy - knee.zy, -fold * w) + knee.zy;
      p.zy = turn(p.zy - hip.zy, swing) + hip.zy;
      return p;
    }
    if (id > 4.5 && id < 5.5) { // kuyruk: arada bir sinek kovalar
      float whip = pow(max(0.0, sin(t * 0.47)), 6.0) * sin(t * 6.0 - w * 2.2) * 1.0 + 0.1 * sin(t * 1.3 - w);
      vec2 root = vec2(0.0, 1.34);
      p.xy = turn(p.xy - root, whip * smoothstep(0.0, 0.5, w)) + root;
      p.zy = turn(p.zy - vec2(-0.9, 1.34), -(abs(whip) * 0.35 + aMove.z * 0.9) * smoothstep(0.0, 0.5, w)) + vec2(-0.9, 1.34);
      return p;
    }
    if (id < 0.5) { // nefes; buzağının memesi yoktur
      if (abs(aBone.z - ${UDDER}.0) < 0.5 && aCow.z < 0.5) p.y = 0.9;
      p.x *= 1.0 + 0.012 * sin(t * 1.7) * smoothstep(0.7, 0.0, abs(p.z - 0.1));
      return p;
    }
    const vec3 HEAD = vec3(0.0, ${f(HEAD_AT[0])}, ${f(HEAD_AT[1])}), NECK = vec3(0.0, ${f(NECK_AT[0])}, ${f(NECK_AT[1])});
    const float LENGTH = ${f(Math.hypot(HEAD_AT[0] - NECK_AT[0], HEAD_AT[1] - NECK_AT[1]))};
    const vec3 AXIS = (HEAD - NECK) / LENGTH;
    float along = LENGTH; // boyun üstündeki yeri; baş ucuna bağlıdır
    if (id < 1.5) along = dot(p - NECK, AXIS);
    else if (id > 10.5) { // tasma, sallanan çan
      along = LENGTH * 0.66;
      p = mix(NECK + AXIS * along, p, aCow.w);
      p.x += w * 0.02 * sin(t * 2.3) * aCow.w;
    } else {
      if (id > 9.5) p = mix(HEAD + vec3(w * 0.06, 0.0, 0.0), p, aCow.z); // boynuz
      else if (id > 3.5) { // çene: geviş yana doğru dolanır
        p.x += w * 0.022 * sin(t * 5.2) * aMove.w;
        p.y -= w * 0.02 * (0.5 + 0.5 * cos(t * 5.2)) * aMove.w;
      } else if (id > 2.5) { // kulaklar ayrı ayrı oynar
        vec2 root = vec2(w * 0.12, HEAD.y);
        float flick = pow(max(0.0, sin(t * 0.83 + w * 1.4)), 14.0) * sin(t * 21.0) * 0.45 + 0.1 * sin(t * 0.6 + w);
        p.xy = turn(p.xy - root, flick * w) + root;
      }
      p -= HEAD;
      p.zy = turn(p.zy, aNeck.z);
      p.xz = turn(p.xz, -aNeck.w);
      p += HEAD;
    }
    // Boyun yay gibi kıvrılır: omuzda en çok, enseye doğru azalarak. Orta çizgi küçük adımlarla izlenir
    float u = clamp(along / LENGTH, 0.0, 1.0);
    vec3 rest = NECK + AXIS * u * LENGTH, line = NECK;
    for (int i = 0; i < 6; i++) line += neckTurn(AXIS, (float(i) + 0.5) / 6.0 * u) * LENGTH * u / 6.0;
    return line + neckTurn(p - rest, u);
  }`;

const PAINT = /* glsl */ `
  const float HEAD_Y = ${f(HEAD_AT[0])}, HEAD_Z = ${f(HEAD_AT[1])}, HEAD_C = ${f(Math.cos(HEAD_TILT))}, HEAD_S = ${f(Math.sin(HEAD_TILT))};
  varying vec3 vRest;
  varying float vPaint, vPart;
  varying vec4 vCow;

  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float blob(vec3 x) {
    vec3 i = floor(x), u = fract(x);
    u = u * u * (3.0 - 2.0 * u);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), u.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), u.x), u.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), u.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), u.x), u.y), u.z);
  }

  vec3 cowPaint() {
    vec3 p = vRest;
    float breed = floor(vCow.y + 0.5), seed = vCow.x * 61.0, zone = floor(vPaint + 0.5);
    bool pied = breed < 1.5;
    vec3 dark = breed < 0.5 ? vec3(0.028, 0.024, 0.023) : breed < 1.5 ? vec3(0.36, 0.13, 0.045) : breed < 2.5 ? vec3(0.25, 0.135, 0.07) : breed < 3.5 ? vec3(0.04, 0.03, 0.026) : vec3(0.42, 0.37, 0.31);
    vec3 light = vec3(0.8, 0.75, 0.66), coat = dark;
    // Baş ekseni: enseden buruna uzaklık
    float along = dot(vec2(p.z, p.y) - vec2(HEAD_Z, HEAD_Y), vec2(HEAD_C, -HEAD_S));
    if (pied) {
      // Alaca: iri lekeler; karın, bacak ve alın akıtması beyaz
      float n = blob(p * vec3(2.1, 2.3, 2.5) + seed) + 0.28 * blob(p * 6.0 + seed);
      n += 0.12 * smoothstep(1.0, 1.35, p.y) - 0.5 * smoothstep(0.62, 0.42, p.y);
      float edge = fwidth(n) * 0.8, patchy = smoothstep(0.61 - edge, 0.61 + edge, n);
      if (vPart > 1.5 && vPart < 4.5) patchy = breed < 0.5 ? smoothstep(0.045, 0.055, abs(p.x) - along * 0.03) : smoothstep(0.03, 0.05, abs(p.x) - 0.085) * smoothstep(0.22, 0.18, along) * step(0.45, vCow.x);
      coat = mix(light, dark, patchy);
    } else {
      // Tek renk: sırtı açık, boynu ve bacakları koyu
      coat *= 0.72 + 0.5 * smoothstep(0.35, 1.35, p.y) - 0.22 * smoothstep(0.5, 0.95, p.z) + 0.16 * blob(p * 3.0 + seed);
    }
    if (zone < 0.5) return coat;
    if (zone < 1.5) { // burun; esmerlerde çevresi beyaz halka
      vec3 nose = breed == 1.0 ? vec3(0.62, 0.33, 0.27) : vec3(0.085, 0.065, 0.06);
      float tip = smoothstep(0.415, 0.43, along);
      return mix(pied ? light : vec3(0.68, 0.6, 0.5), nose, tip);
    }
    if (zone < 2.5) return vec3(0.055, 0.042, 0.034);
    if (zone < 3.5) return mix(vec3(0.62, 0.53, 0.38), vec3(0.1, 0.08, 0.07), smoothstep(0.06, 0.15, dot(vec2(p.z, p.y) - vec2(HEAD_Z, HEAD_Y), vec2(HEAD_S, HEAD_C)) - 0.04));
    if (zone < 4.5) return vec3(0.008);
    if (zone < 5.5) return vec3(0.66, 0.36, 0.29);
    if (zone < 6.5) return vec3(0.95, 0.55, 0.02);
    if (zone < 7.5) return vec3(0.6, 0.38, 0.1);
    if (zone < 8.5) return vec3(0.42, 0.03, 0.025);
    if (zone < 9.5) return mix(coat, vec3(0.5, 0.27, 0.2), 0.6);
    if (zone < 10.5) return vec3(1.0);
    return pied ? light : coat * 0.5;
  }`;

export const cowTime = { value: 0 };

export function cowMaterials() {
  const pose = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uTime = cowTime;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${POSE}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = cowPose(position);');
  };
  const skin = new MeshStandardMaterial({ roughness: 0.82, flatShading: true, side: DoubleSide, envMapIntensity: 0.75 });
  skin.onBeforeCompile = (shader) => {
    pose(shader);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nvarying float vPaint, vPart;\nvarying vec4 vCow;')
      .replace('#include <project_vertex>', 'vRest = position;\nvPaint = aBone.z;\nvPart = aBone.x;\nvCow = aCow;\n#include <project_vertex>');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PAINT}`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = cowPaint();')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPaint > 3.5 && vPaint < 4.5 ? 0.18 : vPaint > 0.5 && vPaint < 1.5 ? 0.5 : roughness;');
  };
  const depth = new MeshDepthMaterial({ side: DoubleSide });
  depth.onBeforeCompile = pose;
  return { skin, depth };
}
