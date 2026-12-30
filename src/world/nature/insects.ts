import { BufferAttribute, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, type Vector3 } from 'three';
import { rng } from '../textures';
import type { Patch } from './flora';

/**
 * Kelebek, arı, yusufçuk ve ineklerin sinekleri. Uçuşun tamamı ekran kartında hesaplanır:
 * işlemciye yükü yok, uzaktakiler hiç çizilmez. Tür başına bir çizim çağrısı.
 */
const BUTTERFLY = 0, BEE = 1, DRAGONFLY = 2, FLY = 3;
const WINGS = [0xfff6e0, 0xf08a1c, 0xf6cf2e, 0x5b83e8, 0xd9552a, 0xfff6e0];

/** Türlerin üçgenleri: [x, y, z, kanat (0 gövde, 1 sağ, -1 sol), ton] */
function shapes() {
  const all: number[][] = [[], [], [], []];
  const tri = (type: number, wing: number, tone: number, ...p: number[]) => { for (let i = 0; i < 9; i += 3) all[type].push(p[i], p[i + 1], p[i + 2], wing, tone); };
  const spindle = (type: number, r: number, from: number, to: number, bands: number[]) => {
    const n = bands.length, rad = (k: number) => r * Math.sin((0.12 + 0.76 * (k / n)) * Math.PI), z = (k: number) => from + ((to - from) * k) / n;
    for (let k = 0; k < n; k++)
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094 + 0.524, b = a + 2.094, p = rad(k), q = rad(k + 1);
        tri(type, 0, bands[k], Math.cos(a) * p, Math.sin(a) * p, z(k), Math.cos(b) * p, Math.sin(b) * p, z(k), Math.cos(a) * q, Math.sin(a) * q, z(k + 1));
        tri(type, 0, bands[k], Math.cos(b) * p, Math.sin(b) * p, z(k), Math.cos(b) * q, Math.sin(b) * q, z(k + 1), Math.cos(a) * q, Math.sin(a) * q, z(k + 1));
      }
  };
  for (const s of [1, -1]) {
    // Kelebek: üst kanat, koyu uç, alt kanat
    tri(BUTTERFLY, s, 1, 0, 0, 0.025, s * 0.075, 0, 0.075, s * 0.07, 0, -0.005);
    tri(BUTTERFLY, s, 0.12, s * 0.075, 0, 0.075, s * 0.095, 0, 0.045, s * 0.07, 0, -0.005);
    tri(BUTTERFLY, s, 0.8, 0, 0, 0.01, s * 0.06, 0, -0.012, s * 0.042, 0, -0.065);
    tri(BUTTERFLY, s, 0.8, 0, 0, 0.01, s * 0.042, 0, -0.065, 0, 0, -0.02);
    // Arı ve sinek kanadı
    tri(BEE, s, 2, 0, 0.012, 0.008, s * 0.045, 0.012, 0.0, s * 0.035, 0.012, -0.026);
    tri(FLY, s, 2, 0, 0.005, 0.004, s * 0.018, 0.005, -0.012, s * 0.006, 0.005, -0.018);
    // Yusufçuk: iki çift uzun kanat
    for (const z of [0.03, 0.005]) {
      tri(DRAGONFLY, s, 2, 0, 0.008, z + 0.008, s * 0.12, 0.008, z + 0.012, s * 0.12, 0.008, z - 0.006);
      tri(DRAGONFLY, s, 2, 0, 0.008, z + 0.008, s * 0.12, 0.008, z - 0.006, 0, 0.008, z - 0.008);
    }
  }
  spindle(BUTTERFLY, 0.007, -0.04, 0.04, [0.05, 0.05]);
  spindle(BEE, 0.02, -0.036, 0.034, [0.02, 1, 0.02, 1, 0.3]);
  spindle(DRAGONFLY, 0.012, -0.14, 0.05, [1, 0.7, 1, 0.6, 0.35]);
  spindle(FLY, 0.008, -0.012, 0.012, [0.05]);
  return all;
}

export class Insects {
  readonly group = new Group();
  private readonly time: { value: number };

  constructor(patches: readonly Patch[], cows: readonly { x: number; y: number; z: number }[], share: number, sun: Vector3) {
    const r = rng(77), c = new Color(), swarms = shapes().map((shape) => ({ shape, home: [] as number[], look: [] as number[], tint: [] as number[] }));
    const add = (type: number, p: { x: number; y: number; z: number }, radius: number, height: number, color: number) => {
      const seed = r(), a = r() * 6.283, d = Math.sqrt(r()) * radius, keep = r() < share;
      if (!keep) return;
      const { home, look, tint } = swarms[type];
      home.push(p.x + Math.cos(a) * d, p.y + height, p.z + Math.sin(a) * d);
      look.push(type, seed, type === FLY ? 0.35 : type === BEE ? 0.6 : type === DRAGONFLY ? 3.2 : 1.4 + r() * 1.6);
      c.setHex(color).toArray(tint, tint.length);
    };
    for (const p of patches) {
      for (let i = 0; i < 5; i++) add(BUTTERFLY, p, p.radius, 0.55 + r() * 0.5, WINGS[Math.floor(r() * WINGS.length)]);
      for (let i = 0; i < 4; i++) add(BEE, p, p.radius * 0.7, 0.42 + r() * 0.15, 0xf2a91a);
      if (r() < 0.45) add(DRAGONFLY, p, p.radius, 0.9 + r() * 0.5, r() < 0.5 ? 0x2fa7c9 : 0xc23a24);
    }
    for (const p of cows) for (let i = 0; i < 4; i++) add(FLY, p, 0.7, 1.35 + r() * 0.35, 0x241c18);

    const material = new ShaderMaterial({
      side: DoubleSide, uniforms: { uTime: { value: 0 }, uSun: { value: sun.clone() } }, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    });
    this.time = material.uniforms.uTime;
    for (const { shape, home, look, tint } of swarms) {
      const n = shape.length / 5, geometry = new InstancedBufferGeometry(), position = new Float32Array(n * 3), part = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        position.set(shape.slice(i * 5, i * 5 + 3), i * 3);
        part.set(shape.slice(i * 5 + 3, i * 5 + 5), i * 2);
      }
      geometry.setAttribute('position', new BufferAttribute(position, 3));
      geometry.setAttribute('aPart', new BufferAttribute(part, 2));
      for (const [name, list] of [['aHome', home], ['aLook', look], ['aTint', tint]] as const) geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(list), 3));
      geometry.instanceCount = home.length / 3;
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  update(dt: number) {
    this.time.value += dt;
  }
}

const VERTEX = /* glsl */ `
  attribute vec2 aPart; // kanat, ton
  attribute vec3 aHome;
  attribute vec3 aLook; // tür, rastgele, gezinme yarıçapı
  attribute vec3 aTint;
  uniform float uTime;
  uniform vec3 uSun;
  varying vec3 vColor;

  // Yer: birkaç dalganın toplamı. Arı çiçekte durur, yusufçuk ok gibi atılıp asılı kalır
  vec3 path(float t, float type, float s, float R) {
    if (type > 1.5 && type < 2.5) { t = floor(t * 0.7) + smoothstep(0.0, 0.22, fract(t * 0.7)); t *= 1.9; }
    else if (type < 0.5) t *= 0.62;
    else if (type < 1.5) { t = floor(t * 0.45) + smoothstep(0.0, 0.5, fract(t * 0.45)); t *= 1.6; }
    else t *= 3.5;
    vec3 p = vec3(sin(t + s * 40.0) + 0.5 * sin(t * 2.3 + s * 17.0), 0.0, cos(t * 0.9 + s * 23.0) + 0.5 * cos(t * 1.9 + s * 51.0)) * R * 0.67;
    p.y = (0.5 * sin(t * 1.7 + s * 30.0) + 0.25 * sin(t * 4.1 + s * 9.0)) * min(R, 0.55) * 0.8;
    return p;
  }

  void main() {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec3(0.0);
    float type = aLook.x, s = aLook.y;
    if (distance(aHome, cameraPosition) > 60.0) return;

    float t = uTime + s * 100.0;
    vec3 here = path(t, type, s, aLook.z), next = path(t + 0.06, type, s, aLook.z), go = next - here;
    float heading = atan(go.x, go.z + 1e-5);
    vec3 p = position;
    float wing = aPart.x;
    if (abs(wing) > 0.5) {
      float beat = type < 0.5 ? 0.35 + 0.95 * sin(t * (17.0 + s * 5.0)) * (0.55 + 0.45 * sin(t * 1.3)) : 0.8 * sin(t * 70.0 + p.z * 40.0);
      float c = cos(beat), n = sin(beat) * wing;
      p.xy = vec2(c * p.x - n * p.y, n * p.x + c * p.y);
    }
    if (type < 0.5) p.y += 0.03 * sin(t * (17.0 + s * 5.0) + 1.6); // kanat vurdukça zıplar
    float c = cos(heading), n = sin(heading);
    p = vec3(c * p.x + n * p.z, p.y, -n * p.x + c * p.z);
    vec4 view = viewMatrix * vec4(aHome + here + p, 1.0);
    if (view.z > -1.2) return; // burnunun dibinden geçen böcek ekranı kaplamasın
    gl_Position = projectionMatrix * view;

    float tone = aPart.y;
    vColor = tone > 1.5 ? vec3(0.75, 0.74, 0.7) : aTint * tone;
    if (type > 0.5 && type < 1.5 && tone < 0.1) vColor = vec3(0.02, 0.015, 0.01);
    vColor *= vec3(0.75, 0.8, 0.95) + vec3(1.9, 1.35, 0.8) * (0.55 + 0.45 * uSun.y);
  }`;

const FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  void main() {
    gl_FragColor = vec4(vColor, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
