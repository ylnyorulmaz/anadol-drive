import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, RGFormat, ShaderMaterial, Vector3,
} from 'three';
import type { Car } from '../vehicle/Car';
import { rng } from './textures';

/** Telefon ve tablette daha az duman ve iz. Bütün sayılar üst sınırdır, arabalar çoğalsa da aşılmaz. */
const DESKTOP = { puffs: 900, marks: 6000, rate: 1, life: 1, reach: 140 };
const MOBILE = { puffs: 240, marks: 2000, rate: 0.5, life: 0.75, reach: 70 };

const MAX_LIFE = 2; // s
const SEGMENT = 0.6; // m; kasisin üstünde bile yüzeye oturacak kadar kısa
const HALF_WIDTH = 0.085; // m; lastik izinin yarısı
const LIFT = 0.014; // m
/** Bundan hızlı (m/s) yer değiştiren tekerlek ışınlanmıştır */
const JUMP = 60;
const SMOKE = 0, DUST = 1;

/** Bir tekerleğin süregelen izi ve yarım kalmış parçacıkları */
class Trail {
  /** Yere değdiği son nokta */
  readonly at = new Vector3();
  fresh = true;
  /** İzin koyuluğu, titremesin diye yumuşatılır */
  dark = 0;
  /** Yazılan parçanın sırası; -1: iz yok */
  quad = -1;
  /** O parça alındığında toplam kaçıncıydı */
  serial = 0;
  /** Yazılan parçanın başlangıç kenarı: sol, sağ ve koyuluk */
  readonly from = { mid: new Vector3(), left: new Vector3(), right: new Vector3(), dark: 0 };
  /** Birikmiş parçacık kesri */
  due = 0;
}

const contacts = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const normal = new Vector3(), a = new Vector3(), b = new Vector3(), left = new Vector3(), right = new Vector3();
const ramp = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * Lastik dumanı, toz ve asfalttaki lastik izleri; bütün arabalar için iki çizim çağrısı.
 * Parçacığa yalnız doğarken dokunulur, hareketini ekran kartı `uTime`'dan hesaplar: `update` çağrılmazsa her şey donar.
 */
export class TyreEffects {
  readonly group = new Group();
  private readonly limits = matchMedia('(pointer: coarse)').matches ? MOBILE : DESKTOP;
  private readonly puffs: Puffs;
  private readonly marks: Marks;
  private readonly slots = Array.from({ length: 7 }, () => ({ car: null as Car | null, trails: [0, 1, 2, 3].map(() => new Trail()) }));

  constructor(sun: Vector3) {
    this.puffs = new Puffs(this.limits.puffs, MAX_LIFE * this.limits.life, sun);
    this.marks = new Marks(this.limits.marks);
    this.group.add(this.marks.mesh, this.puffs.mesh);
  }

  /** Yeni yarış: temiz pist */
  clear() {
    this.puffs.clear();
    this.marks.clear();
    for (const s of this.slots) s.car = null;
  }

  /** Arabalar çizim pozuna yerleştikten sonra, her karede bir kez */
  update(dt: number, player: Car, rivals: readonly Car[]) {
    if (dt <= 0) return;
    this.puffs.advance(dt);
    this.trace(0, player, player, dt);
    for (let i = 0; i < rivals.length && i + 1 < this.slots.length; i++) this.trace(i + 1, rivals[i], player, dt);
    this.marks.flush();
    this.puffs.flush();
  }

  private trace(index: number, car: Car, player: Car, dt: number) {
    const slot = this.slots[index], { physics } = car;
    if (slot.car !== car) {
      slot.car = car;
      for (const t of slot.trails) {
        t.fresh = true;
        t.quad = -1;
        t.dark = t.due = 0;
      }
    }
    for (let i = 0; i < 4; i++) {
      const w = physics.wheels[i];
      contacts[i].set(w.center.x, physics.connectionY[i] - physics.suspension[i] - w.radius, w.center.z)
        .applyQuaternion(car.rotation).add(car.position);
    }
    // Dört tekerleğin bastığı düzlem: iz yolun eğimine yatar
    normal.crossVectors(a.subVectors(contacts[0], contacts[3]), b.subVectors(contacts[1], contacts[2])).normalize();
    if (normal.y < 0) normal.negate();
    const near = car === player || car.position.distanceTo(player.position) < this.limits.reach;

    for (let i = 0; i < 4; i++) {
      const trail = slot.trails[i], at = contacts[i], surface = physics.surface[i], slide = physics.slide[i];
      if (trail.fresh || trail.at.distanceTo(at) > 1 + JUMP * dt) {
        trail.at.copy(at);
        trail.fresh = false;
        trail.quad = -1;
        trail.dark = 0;
      }
      const target = near && surface === 1 ? 0.25 * ramp(0.8, 2, slide) + 0.75 * ramp(1.5, 6, slide) : 0;
      trail.dark = surface === 1 ? trail.dark + (target - trail.dark) * Math.min(1, dt * 14) : 0;
      this.marks.draw(trail, at, normal);

      if (near && surface > 0) {
        const speed = Math.abs(physics.speed);
        // Tozu asıl arka tekerlekler kaldırır; ön tekerlek yalnız kayarken
        const power = surface === 1
          ? ramp(3, 10, slide)
          : Math.min(1, (i < 2 ? 0.25 : 0.6) * ramp(4, 22, speed) + 0.8 * ramp(1, 8, slide));
        if (power > 0.03) this.emit(trail, at, surface === 1 ? SMOKE : DUST, power, dt, car, car === player);
      }
      trail.at.copy(at);
    }
  }

  private emit(trail: Trail, at: Vector3, kind: number, power: number, dt: number, car: Car, mine: boolean) {
    // Araba yavaşken duman aynı yerde birikir, daha azı yeter
    const spread = 0.45 + 0.55 * ramp(0, 10, trail.at.distanceTo(at) / dt);
    trail.due += (10 + 30 * power) * spread * this.limits.rate * dt;
    while (trail.due >= 1) {
      trail.due--;
      if (!this.puffs.allow(mine)) continue;
      a.lerpVectors(trail.at, at, Math.random()); // hızlı giderken öbekleşmesin
      b.subVectors(at, trail.at).multiplyScalar(0.32 / dt); // arabanın peşinden biraz sürüklenir
      b.x += (Math.random() - 0.5) * 1.4;
      b.z += (Math.random() - 0.5) * 1.4;
      b.y += (kind === SMOKE ? 0.5 : 0.9) * (0.4 + Math.random()) * (0.5 + power);
      // Patinaj ve hız geriye savurur
      left.set(0, 0, -1).applyQuaternion(car.rotation);
      b.addScaledVector(left, power * (kind === SMOKE ? 0.8 : 1.6));
      this.puffs.add(
        a, b, kind, (kind === SMOKE ? 1.25 : 1.4) * (0.65 + 0.5 * power) * (0.75 + 0.5 * Math.random()),
        (kind === SMOKE ? 0.34 : 0.52) * (0.35 + 0.65 * power),
        MAX_LIFE * this.limits.life * (0.6 + 0.4 * Math.random()),
      );
    }
  }
}

/** Sabit boylu tamponun değişen parçasını ekran kartına bildirir */
class Dirty {
  private from = Infinity;
  private to = -1;
  private readonly range = { start: 0, count: 0 };

  touch(index: number) {
    this.from = Math.min(this.from, index);
    this.to = Math.max(this.to, index);
  }

  /** `size`: bir kaydın sayı adedi */
  flush(attributes: BufferAttribute[], size: number) {
    if (this.to < 0) return;
    for (const attribute of attributes) {
      this.range.start = this.from * size;
      this.range.count = (this.to - this.from + 1) * size;
      attribute.clearUpdateRanges();
      attribute.updateRanges.push(this.range);
      attribute.needsUpdate = true;
    }
    this.from = Infinity;
    this.to = -1;
  }
}

// --- Duman ve toz ------------------------------------------------------------

class Puffs {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  /** Konum + doğum anı | hız + ömür | boy, saydamlık, tür, rastgele */
  private readonly data: InstancedBufferAttribute[];
  private readonly dirty = new Dirty();
  private readonly time: { value: number };
  private next = 0;
  /** Jeton kovası: ömrü bitmemiş parçacığın üstüne hiç yazılmaz, duman pat diye kaybolmaz */
  private readonly burst: number;
  private readonly refill: number;
  private tokens: number;

  constructor(private readonly count: number, private readonly maxLife: number, sun: Vector3) {
    this.tokens = this.burst = Math.floor(count / 6);
    this.refill = (count - this.burst - 1) / maxLife;
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.instanceCount = count;
    this.data = ['aStart', 'aMove', 'aLook'].map((name) => {
      const attribute = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    });
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        uTime: { value: maxLife + 1 }, // sıfır dolu tampon baştan ölü sayılsın
        uSun: { value: sun.clone() },
        uPuff: { value: puffTexture() },
      },
      vertexShader: PUFF_VERTEX, fragmentShader: PUFF_FRAGMENT,
    });
    this.time = material.uniforms.uTime;
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2; // camlardan sonra
  }

  /** Saat ileri sarılınca havadaki her şeyin ömrü dolmuş olur */
  clear() {
    this.time.value += this.maxLife + 1;
    this.tokens = this.burst;
  }

  advance(dt: number) {
    this.time.value += dt;
    this.tokens = Math.min(this.burst, this.tokens + this.refill * dt);
  }

  /** Bütçe azalınca kalanı oyuncunun arabasına ayrılır */
  allow(mine: boolean) {
    if (this.tokens < (mine ? 1 : this.burst / 3)) return false;
    this.tokens--;
    return true;
  }

  add(p: Vector3, v: Vector3, kind: number, size: number, alpha: number, life: number) {
    const i = this.next, [start, move, look] = this.data;
    this.next = (i + 1) % this.count;
    start.setXYZW(i, p.x, p.y, p.z, this.time.value);
    move.setXYZW(i, v.x, v.y, v.z, life);
    look.setXYZW(i, size, alpha, kind, Math.random());
    this.dirty.touch(i);
  }

  flush() {
    this.dirty.flush(this.data, 4);
  }
}

/** Kenarı tüylü bir duman topağı: R = yoğunluk, G = kıvrımların gölgesi */
function puffTexture() {
  const N = 64, r = rng(11), data = new Uint8Array(N * N * 2);
  const lobes = Array.from({ length: 11 }, (_, i) => {
    const angle = i * 2.4 + r(), d = i ? 0.2 + 0.32 * r() : 0;
    return { x: Math.cos(angle) * d, y: Math.sin(angle) * d, r: i ? 0.24 + 0.2 * r() : 0.5 };
  });
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N) * 2 - 1, y = ((j + 0.5) / N) * 2 - 1;
      let clear = 1, crest = 0;
      for (const l of lobes) {
        const h = Math.max(0, 1 - ((x - l.x) ** 2 + (y - l.y) ** 2) / l.r ** 2);
        clear *= 1 - 0.5 * h;
        crest = Math.max(crest, h);
      }
      const edge = 1 - ramp(0.25, 0.97, Math.hypot(x, y));
      data[(j * N + i) * 2] = 255 * (1 - clear) * edge;
      data[(j * N + i) * 2 + 1] = 255 * (0.72 + 0.28 * crest);
    }
  const texture = new DataTexture(data, N, N, RGFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Sahnenin sisi (sky.ts) ile aynı; böylece uzaktaki toz da ufka karışır
const FOG = /* glsl */ `
  const vec3 FOG_COLOR = vec3(${new Color(0xe0b78c).toArray().map((v) => v.toFixed(4)).join(', ')});
  const float FOG_DENSITY = 0.0011;`;

export const PUFF_VERTEX = /* glsl */ `
  attribute vec4 aStart, aMove, aLook;
  uniform float uTime;
  uniform vec3 uSun;
  varying vec2 vUv, vCorner;
  varying vec3 vSun;
  varying float vAlpha, vKind, vHeight, vDepth;

  void main() {
    float age = uTime - aStart.w, life = aMove.w;
    if (age < 0.0 || age >= life) { // ölü: alansız
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      return;
    }
    float k = age / life, kind = aLook.z, seed = aLook.w;
    float size = aLook.x * mix(0.22, 1.0, 1.0 - pow(1.0 - k, 2.5));
    vec3 p = aStart.xyz + aMove.xyz * (1.0 - exp(-2.4 * age)) / 2.4;
    p += vec3(0.5, mix(0.45, 0.12, kind), 0.25) * age * k; // hafif rüzgâr, duman yükselir
    p.y += size * 0.35;

    float turn = seed * 6.283 + (seed - 0.5) * 1.6 * age, c = cos(turn), s = sin(turn);
    vec2 corner = position.xy;
    vUv = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y) * 0.5 + 0.5;
    vCorner = corner;
    vec3 view = (viewMatrix * vec4(p, 1.0)).xyz + vec3(corner * size, 0.0);
    gl_Position = projectionMatrix * vec4(view, 1.0);
    // Zemini ve kaportayı bıçak gibi kesmesin: derinlikte kameraya biraz yaklaştır
    vec4 closer = projectionMatrix * vec4(view.xy, min(view.z + size * 0.35, -0.15), 1.0);
    gl_Position.z = closer.z / closer.w * gl_Position.w;

    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 side = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vHeight = (p.y - aStart.y + (side.y * corner.x + up.y * corner.y) * size) / (0.5 * size) + 0.25;
    vSun = mat3(viewMatrix) * uSun;
    vDepth = -view.z;
    vKind = kind;
    // Ekranı kaplayacak kadar yaklaşan topak söner: hem görüşü hem ekran kartını boğmasın
    float close = 1.0 - smoothstep(0.32, 0.6, size / max(vDepth, 0.01));
    vAlpha = aLook.y * smoothstep(0.0, 0.07, k) * pow(1.0 - k, 1.4) * close * smoothstep(0.6, 2.0, vDepth);
    if (vAlpha < 0.006) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  }`;

export const PUFF_FRAGMENT = /* glsl */ `
  uniform sampler2D uPuff;
  varying vec2 vUv, vCorner;
  varying vec3 vSun;
  varying float vAlpha, vKind, vHeight, vDepth;
  ${FOG}

  void main() {
    vec2 puff = texture2D(uPuff, vUv).rg; // dönünce taşan köşelerde dokunun boş kenarı uzar
    float alpha = puff.r * vAlpha * smoothstep(0.0, 1.0, vHeight);
    if (alpha < 0.004) discard;

    // Küre gibi aydınlanır: batan güneşe bakan yanı sıcak, öbür yanı gökyüzü rengi
    vec3 n = normalize(vec3(vCorner, sqrt(max(0.05, 1.0 - dot(vCorner, vCorner)))));
    float lit = 0.5 + 0.5 * dot(n, normalize(vSun));
    vec3 albedo = mix(vec3(0.8, 0.78, 0.76), vec3(0.78, 0.57, 0.35), vKind);
    vec3 color = albedo * puff.g * (vec3(0.8, 0.8, 0.86) + vec3(1.6, 1.05, 0.6) * lit * lit);
    float fog = 1.0 - exp(-FOG_DENSITY * FOG_DENSITY * vDepth * vDepth);
    gl_FragColor = vec4(mix(color, FOG_COLOR, fog), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// --- Lastik izleri -----------------------------------------------------------

/** Halka tampon: dolunca en eski parçanın üstüne yazılır; sırası yaklaşan parçalar önce solar. */
class Marks {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly points: BufferAttribute;
  private readonly dirty = new Dirty();
  private readonly head: { value: number };
  private used = 0;
  private taken = 0;

  constructor(private readonly count: number) {
    const geometry = new BufferGeometry();
    this.points = new BufferAttribute(new Float32Array(count * 16), 4).setUsage(DynamicDrawUsage);
    geometry.setAttribute('aPoint', this.points); // konum + koyuluk
    const index = new Uint16Array(count * 6);
    for (let q = 0; q < count; q++) index.set([4 * q, 4 * q + 1, 4 * q + 2, 4 * q + 2, 4 * q + 1, 4 * q + 3], 6 * q);
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.setDrawRange(0, 0);
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uHead: { value: 0 }, uCount: { value: count } },
      vertexShader: MARK_VERTEX, fragmentShader: MARK_FRAGMENT,
    });
    this.head = material.uniforms.uHead;
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1; // arabanın temas gölgesinden önce
  }

  clear() {
    this.used = this.head.value = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  /** İzi tekerleğin yeni yerine kadar uzatır; koyuluk sıfıra inince bitirir */
  draw(trail: Trail, at: Vector3, up: Vector3) {
    const { from } = trail;
    const alive = trail.dark > 0.02;
    // Araba yerinde patinaj yaparken halka dönüp parçasını başkasına vermiş olabilir
    if (this.taken - trail.serial >= this.count) trail.quad = -1;
    if (trail.quad < 0) {
      if (!alive || !this.edges(trail.at, trail.at, at, up)) return; // yerinde patinaj: araba kımıldayınca başlar
      from.mid.copy(trail.at);
      from.left.copy(left);
      from.right.copy(right);
      from.dark = 0;
      trail.quad = this.take(trail);
    }
    if (!this.edges(at, from.mid, at, up)) return;
    const dark = alive ? trail.dark : 0, v = trail.quad * 4;
    this.points.setXYZW(v + 2, left.x, left.y, left.z, dark);
    this.points.setXYZW(v + 3, right.x, right.y, right.z, dark);
    this.dirty.touch(trail.quad);
    if (!alive) trail.quad = -1;
    else if (from.mid.distanceTo(at) >= SEGMENT) {
      from.mid.copy(at);
      from.left.copy(left);
      from.right.copy(right);
      from.dark = dark;
      trail.quad = this.take(trail);
    }
  }

  flush() {
    this.dirty.flush([this.points], 16);
  }

  /** `p` noktasında, `a`dan `b`ye gidişe dik iki kenar. Gidiş yoksa false. */
  private edges(p: Vector3, a: Vector3, b: Vector3, up: Vector3) {
    left.subVectors(b, a);
    if (left.lengthSq() < 4e-4) return false;
    left.crossVectors(up, left).setLength(HALF_WIDTH);
    right.copy(p).sub(left).addScaledVector(up, LIFT);
    left.add(p).addScaledVector(up, LIFT);
    return true;
  }

  /** Sıradaki parçayı alır; şimdilik boyu sıfır */
  private take(trail: Trail) {
    const { from } = trail;
    trail.serial = this.taken++;
    const q = this.head.value;
    this.head.value = (q + 1) % this.count;
    this.used = Math.min(this.count, this.used + 1);
    this.mesh.geometry.setDrawRange(0, this.used * 6);
    for (const v of [0, 2]) {
      this.points.setXYZW(4 * q + v, from.left.x, from.left.y, from.left.z, from.dark);
      this.points.setXYZW(4 * q + v + 1, from.right.x, from.right.y, from.right.z, from.dark);
    }
    this.dirty.touch(q);
    return q;
  }
}

export const MARK_VERTEX = /* glsl */ `
  attribute vec4 aPoint;
  uniform int uHead, uCount;
  varying float vDark, vAcross, vDepth;

  void main() {
    int quad = gl_VertexID / 4;
    float age = float((uHead - 1 - quad + uCount) % uCount) / float(uCount); // 0 = en yeni
    vec4 view = viewMatrix * vec4(aPoint.xyz, 1.0);
    vDark = aPoint.w * (1.0 - smoothstep(0.85, 1.0, age));
    vAcross = float(gl_VertexID % 2) * 2.0 - 1.0;
    vDepth = -view.z;
    gl_Position = projectionMatrix * view;
  }`;

export const MARK_FRAGMENT = /* glsl */ `
  varying float vDark, vAcross, vDepth;

  void main() {
    // Kenarı yumuşak, içinde diş çizgileri. Asfaltı karartır; dokusu ve üstündeki gölge altından görünür.
    float x = abs(vAcross);
    float alpha = vDark * 0.62 * (1.0 - smoothstep(0.6, 1.0, x)) * (0.86 + 0.14 * cos(x * 14.0));
    alpha *= 1.0 - smoothstep(110.0, 190.0, vDepth);
    gl_FragColor = vec4(0.05, 0.045, 0.045, alpha);
  }`;
