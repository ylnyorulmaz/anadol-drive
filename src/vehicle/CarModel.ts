import {
  Box3, BufferAttribute, BufferGeometry, DoubleSide, Group, Material, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  Object3D, Quaternion, Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarConfig } from '../carsConfig';
import { log } from '../log';
import type { CarPhysics } from './CarPhysics';
import { createContactShadow } from './contactShadow';
import { createCupWheels } from './cupWheels';
import { splitSteering, splitWheels } from './meshSplitter';
import { openPaintedGlass } from './paintedGlass';
import { makePaintable, type Painter } from './repaint';
import { type Sticker, StickerUniforms } from './stickers';
import { simplified } from './simplify';
import { createTempWheels } from './tempWheels';
import { findWheels, type WheelParts } from './wheelFinder';

/** Aynı malzemeli sabit parçaları birleştirir (Bozkır: 165 -> ~25 çizim). Parçaları tek tek oynatacaksan kapat. */
const MERGE_STATIC_PARTS = true;

const YAW_TO_FORWARD = { '-x': Math.PI / 2, '+x': -Math.PI / 2, '-z': Math.PI, '+z': 0 };

interface WheelRig {
  steer: Group; // yukarı-aşağı + direksiyon
  spin: Group; // yuvarlanma
}

/** GLB görseli. `root` her karede fizik gövdesinin konumuna taşınır. */
export class CarModel {
  root = new Group();
  readonly wheels: WheelParts[];
  private rigs: WheelRig[] = [];
  private steering: { pivot: Group; axis: Vector3 } | null = null;
  private brakeLamp: MeshStandardMaterial | null = null;

  private shadow = createContactShadow();
  private tintedGlass: MeshStandardMaterial | null = null;
  private painters: Painter[] = [];
  private stickers: StickerUniforms;

  /** `progress`: dosyanın inen payı, 0..1 */
  static async load(cfg: CarConfig, progress?: (part: number) => void): Promise<CarModel> {
    const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + cfg.modelPath, (e) => {
      if (e.total > 0) progress?.(Math.min(1, e.loaded / e.total)); // sunucu boyu bildirmezse yalnız bitişi sayılır
    });
    progress?.(1);
    logNodes(cfg.name, gltf.scene);
    return new CarModel(cfg, gltf.scene);
  }

  private constructor(readonly cfg: CarConfig, model: Object3D) {
    const body = new Group();
    body.name = 'Chassis';
    body.rotation.y = YAW_TO_FORWARD[cfg.model.forward];
    body.add(model);
    this.root.add(body);
    this.root.updateMatrixWorld(true);

    if (cfg.model.length) fitToLength(cfg.name, body, cfg.model.length, cfg.model.groundClearance ?? 0);

    const box = cfg.model.steeringBox;
    if (box) splitSteering(body, new Box3(new Vector3(...box.min), new Vector3(...box.max)));

    const forceTemp = new URLSearchParams(location.search).has('tempWheels');
    // Önce isimle ara; bulunamazsa mesh içindeki kopuk tekerlek adalarını ayırıp tekrar dene.
    const found = forceTemp || cfg.model.cupWheels ? null : findWheels(body) ?? (splitWheels(body) ? findWheels(body) : null);
    if (cfg.model.cupWheels) {
      this.wheels = createCupWheels(cfg.model.cupWheels, this.root);
      log.debug('model', `${cfg.name}: Prosedürel tekerlekler fiziğe bağlandı: ${this.wheels.map((w) => w.parts[0].name).join(', ')}`);
    } else if (found) {
      log.debug('model', `${cfg.name}: Tekerlekler fiziğe bağlandı: ${found.map((w) => w.parts.map((p) => p.name).join('+')).join(', ')}`);
      this.wheels = found;
    } else {
      log.warn('model', `${cfg.name}: ayrı tekerlek bulunamadı, geçici tekerlekler ekleniyor`);
      this.wheels = createTempWheels(body);
    }

    // Orijini dingillerin ortasına al: fizik ekseni burada başlar.
    const midZ = (this.wheels[0].center.z + this.wheels[2].center.z) / 2;
    body.position.z -= midZ;
    for (const w of this.wheels) {
      w.center.z -= midZ;
      // Prosedürel tekerlekler gövdenin değil kökün çocuğudur
      for (const o of [...w.parts, ...(w.fixed ?? [])]) if (o.parent === this.root) o.position.z -= midZ;
    }
    this.root.updateMatrixWorld(true);

    if (cfg.model.glassMaterials) this.tintedGlass = smokeGlass(body, cfg.model.glassMaterials, cfg.model.lampGlassBelow);
    if (cfg.model.paintedGlass) this.tintedGlass = openPaintedGlass(body, cfg.model.paintedGlass);
    this.prepareMaterials(model);
    this.wheels.forEach((w) => this.rigs.push(this.rigWheel(w)));
    this.rigSteering(body);
    if (MERGE_STATIC_PARTS) mergeByMaterial(body);
    this.root.add(this.shadow);
    this.stickers = new StickerUniforms(cfg.model.stickers);
    this.painters = this.collectPaint();
  }

  /** Kaportayı boyar ve sticker'ları yapıştırır; renk null ise fabrika rengi */
  paint(color: number | null, sticker?: Sticker) {
    this.painters.forEach((p) => p(color));
    if (sticker) this.stickers.set(sticker, color ?? this.cfg.model.paint.factory);
  }

  private collectPaint(): Painter[] {
    const { paint } = this.cfg.model, seen = new Map<Material, Painter>();
    this.root.traverse((o) => {
      if (!(o instanceof Mesh) || o === this.shadow) return;
      const m = o.material as MeshStandardMaterial;
      if (!seen.has(m) && paint.materials.test(m.name)) seen.set(m, makePaintable(m, paint, this.stickers, o, this.root));
    });
    return [...seen.values()];
  }

  /** Rakip için kopya: geometriyi paylaşır, kendi rengi ve stop lambası olur. */
  paintedCopy(color: number): CarModel {
    const copy: CarModel = Object.create(CarModel.prototype);
    Object.assign(copy, this);
    copy.root = this.root.clone(true);
    copy.root.visible = true;

    // İki ağaç aynı sırada gezilir: eski parça -> kopyası
    const twins = new Map<Object3D, Object3D>();
    const originals: Object3D[] = [], copies: Object3D[] = [];
    this.root.traverse((o) => originals.push(o));
    copy.root.traverse((o) => copies.push(o));
    originals.forEach((o, i) => twins.set(o, copies[i]));
    const twin = <T extends Object3D>(o: T) => twins.get(o) as T;

    copy.rigs = this.rigs.map(({ steer, spin }) => ({ steer: twin(steer), spin: twin(spin) }));
    copy.steering = this.steering && { ...this.steering, pivot: twin(this.steering.pivot) };
    copy.shadow = twin(this.shadow);

    const own = new Map<Material, Material>();
    const { paint } = this.cfg.model;
    copy.root.traverse((o) => {
      if (!(o instanceof Mesh) || o === copy.shadow) return;
      const m = o.material as MeshStandardMaterial;
      if (!this.cfg.model.paint.lampBox) o.geometry = simplified(o.geometry, this.cfg.model.keepShading); // Atmaca zaten hafif
      // Gölgeyi gövde düşürsün yeter; küçük parçalar gölge haritasını boşuna doldurmasın
      if (o.geometry.attributes.position.count < 1500) o.castShadow = false;
      if (m !== this.tintedGlass && m !== this.brakeLamp && !paint.materials.test(m.name)) return;
      let mine = own.get(m);
      if (!mine) {
        mine = m.clone();
        own.set(m, mine);
      }
      o.material = mine;
    });
    if (this.tintedGlass) copy.tintedGlass = (own.get(this.tintedGlass) as MeshStandardMaterial) ?? null;
    if (this.brakeLamp) copy.brakeLamp = (own.get(this.brakeLamp) as MeshStandardMaterial) ?? null;
    copy.setInsideView(false);
    copy.stickers = new StickerUniforms(this.cfg.model.stickers); // rakipler sticker'sız
    copy.painters = copy.collectPaint();
    copy.paint(color);
    return copy;
  }

  /** Tekerlek parçalarını direksiyon ve dönüş pivotlarına taşır. */
  private rigWheel(w: WheelParts): WheelRig {
    const steer = new Group(), spin = new Group();
    steer.position.copy(w.center);
    steer.add(spin);
    this.root.add(steer);
    this.root.updateMatrixWorld(true);
    w.parts.forEach((p) => spin.attach(p));
    if (MERGE_STATIC_PARTS) mergeByMaterial(spin);
    w.fixed?.forEach((p) => steer.attach(p));
    return { steer, spin };
  }

  private rigSteering(body: Object3D) {
    const parts: Object3D[] = [];
    body.traverse((o) => { if (/^Steering_(Rim|Hub|Spoke)/i.test(o.name)) parts.push(o); });
    if (!parts.length) return;
    const pivot = new Group();
    this.root.add(pivot);
    const axis = new Vector3(0, 1, 0);
    const hub = parts.find((p) => /Hub/i.test(p.name));
    if (hub) {
      hub.getWorldPosition(pivot.position);
      axis.applyQuaternion(hub.getWorldQuaternion(new Quaternion()));
    } else {
      new Box3().setFromObject(parts[0], true).getCenter(pivot.position);
      const tilt = this.cfg.model.steeringBox?.tilt ?? 0.4;
      axis.set(0, Math.sin(tilt), -Math.cos(tilt));
    }
    if (axis.z > 0) axis.negate(); // eksen sürücüye baksın
    pivot.updateMatrixWorld(true);
    parts.forEach((p) => pivot.attach(p));
    this.steering = { pivot, axis };
  }

  private prepareMaterials(model: Object3D) {
    this.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      const m = o.material as MeshStandardMaterial;
      if (m === this.tintedGlass) {
        o.castShadow = o.receiveShadow = false;
        return;
      }
      if (/glass/i.test(m.name) && !/mirror/i.test(m.name)) {
        // Transmission tüm sahneyi ikinci kez çizdirir; düz saydamlık yeterli ve çok daha hızlı.
        if (m instanceof MeshPhysicalMaterial) m.transmission = 0;
        m.transparent = true;
        m.depthWrite = false;
        m.roughness = 0.04;
        m.opacity = /auto/i.test(m.name) ? 0.16 : 0.3;
        o.castShadow = false;
      }
      if (this.cfg.model.glossyMaterials?.test(m.name)) m.roughness = 0.22;
      if (/^paint_body/i.test(m.name) && m instanceof MeshPhysicalMaterial) {
        // Parlaklık yalnızca vernikten gelsin; mavi gök yansıması kırmızıyı pembeye çevirmesin.
        m.specularIntensity = 0.25;
        m.clearcoat = 0.75;
        m.clearcoatRoughness = 0.05;
      }
    });
    model.traverse((o) => {
      // Boyalı camda stop lambasının cam katmanı da `tail_lens` adını taşır; onu stop sayma, yoksa cam kırmızı yanar.
      if (o instanceof Mesh && /tail_lens/i.test(o.name) && o.material !== this.tintedGlass) this.brakeLamp = o.material as MeshStandardMaterial;
    });
    if (this.brakeLamp) this.brakeLamp.emissive.set(0xff1408);
  }

  /** Camlar dışarıdan siyah filmlidir, içi ve boş koltuk görünmez; kokpitten neredeyse saydamdır. */
  setInsideView(inside: boolean) {
    if (!this.tintedGlass) return;
    this.tintedGlass.opacity = inside ? 0.12 : 1;
    this.tintedGlass.depthWrite = !inside; // öndeki cam arkadakini örtsün
  }

  /** Fiziksiz duruş (menü tanıtımı): tekerlekler modeldeki yerinde, direksiyon hafif kırık */
  park(position: Vector3, rotation: Quaternion) {
    this.update(position, rotation, {
      connectionY: this.wheels.map((w) => w.center.y), steerAngle: 0.35, spin: [0, 0, 0, 0], grounded: 4, braking: false, shake: 0, clock: 0,
    }, [0, 0, 0, 0]);
  }

  update(
    position: Vector3, rotation: Quaternion,
    physics: Pick<CarPhysics, 'connectionY' | 'steerAngle' | 'spin' | 'grounded' | 'braking' | 'shake' | 'clock'>, suspension: number[],
  ) {
    this.root.position.copy(position);
    this.root.quaternion.copy(rotation);
    this.rigs.forEach(({ steer, spin }, i) => {
      steer.position.y = physics.connectionY[i] - suspension[i];
      if (i < 2) steer.rotation.y = physics.steerAngle;
      spin.rotation.x = physics.spin[i];
    });

    // Temas gölgesi tekerleklerin bastığı düzleme yatar; araba havadayken kaybolur.
    const ground = this.wheels.map((w, i) => physics.connectionY[i] - suspension[i] - w.radius);
    const base = this.wheels[0].center.z - this.wheels[2].center.z, track = this.wheels[0].center.x * 2;
    this.shadow.position.y = (ground[0] + ground[1] + ground[2] + ground[3]) / 4 + 0.02;
    this.shadow.rotation.x = -Math.atan((ground[0] + ground[1] - ground[2] - ground[3]) / 2 / base);
    this.shadow.rotation.z = Math.atan((ground[0] + ground[2] - ground[1] - ground[3]) / 2 / track);
    this.shadow.visible = physics.grounded >= 3;

    const shiver = physics.shake * 0.07 * Math.sin(physics.clock * 61);
    this.steering?.pivot.quaternion.setFromAxisAngle(this.steering.axis, physics.steerAngle * this.cfg.steering.wheelRatio + shiver);
    if (this.brakeLamp) this.brakeLamp.emissiveIntensity = physics.braking ? 2.5 : 0.25;
  }
}

/** Cam malzemelerini siyah, parlak tek bir malzemeyle değiştirir. Saydamlığını `setInsideView` ayarlar. */
function smokeGlass(root: Object3D, names: RegExp, lampBelow?: number): MeshPhysicalMaterial {
  const glass = new MeshPhysicalMaterial({
    name: 'Glass_Smoked', color: 0x0a0c0e, roughness: 0.06, metalness: 0,
    specularIntensity: 0.55, clearcoat: 0.2, clearcoatRoughness: 0.03, // yandan bakınca gök yansıması siyahı beyaza çevirmesin
    transparent: true, depthWrite: false, side: DoubleSide,
  });
  const panes: Mesh[] = [];
  root.traverse((o) => { if (o instanceof Mesh && names.test((o.material as Material).name)) panes.push(o); });
  for (const pane of panes) {
    if (lampBelow !== undefined) pane.parent!.add(takeLampGlass(pane, lampBelow));
    pane.material = glass;
    pane.renderOrder = 1;
  }
  return glass;
}

/** Cam mesh'inin `top` yüksekliğinin (m) altındaki üçgenlerini, kendi malzemesiyle ayrı bir mesh'e taşır: far camı siyah olmasın */
function takeLampGlass(pane: Mesh, top: number): Mesh {
  const { attributes, index } = pane.geometry as BufferGeometry, v = new Vector3();
  const windows: number[] = [], lamps: number[] = [];
  const height = (i: number) => v.fromBufferAttribute(attributes.position, i).applyMatrix4(pane.matrixWorld).y;
  for (let t = 0; t < index!.count; t += 3) {
    const tri = [index!.getX(t), index!.getX(t + 1), index!.getX(t + 2)];
    (tri.reduce((sum, i) => sum + height(i), 0) / 3 < top ? lamps : windows).push(...tri);
  }
  const part = (indices: number[]) => {
    const g = new BufferGeometry();
    for (const [name, attr] of Object.entries(attributes)) g.setAttribute(name, attr);
    return g.setIndex(indices);
  };
  const lamp = pane.clone();
  lamp.name = `${pane.name}_Lamps`;
  lamp.geometry = part(lamps);
  pane.geometry = part(windows);
  return lamp;
}

/** Box3 ile ölçer, istenen uzunluğa ölçekler, tabanı yerden `clearance` kadar yukarıya ve gövdeyi orta eksene oturtur. */
function fitToLength(name: string, body: Object3D, length: number, clearance: number) {
  const box = new Box3().setFromObject(body, true);
  const size = box.getSize(new Vector3());
  if (size.x > size.z) log.warn('model', `${name}: enine duruyor olabilir, carsConfig'teki forward eksenini kontrol et`);
  const k = length / size.z;
  body.scale.setScalar(k);
  body.position.set((-(box.min.x + box.max.x) / 2) * k, clearance - box.min.y * k, (-(box.min.z + box.max.z) / 2) * k);
  body.updateMatrixWorld(true);
  const fmt = (v: Vector3) => `${v.x.toFixed(2)} x ${v.y.toFixed(2)} x ${v.z.toFixed(2)}`;
  log.debug('model', `${name}: en x boy x uzunluk: ${fmt(size)} -> ${fmt(size.clone().multiplyScalar(k))} m (ölçek ${k.toFixed(4)})`);
}

/** Uzun döküm: yalnız konsol tamamen açıkken (`?log`), günlüğü doldurmasın */
function logNodes(name: string, scene: Object3D) {
  if (!log.verbose) return;
  const rows: string[] = [];
  scene.traverse((o) => {
    let depth = 0;
    for (let p = o.parent; p; p = p.parent) depth++;
    rows.push(`${'  '.repeat(depth)}${o.name || '(isimsiz)'} [${o.type}]`);
  });
  console.log(`[${name}] ${rows.length} node:\n${rows.join('\n')}`);
}

/** Dokusuz ve birebir aynı görünen malzemeler ortak anahtar alır; geri kalanlar kendi kimliğini. */
function materialKey(m: Material): string {
  if (!(m instanceof MeshStandardMaterial) || m instanceof MeshPhysicalMaterial || m.map || m.normalMap || m.transparent) return m.uuid;
  return [m.color.getHex(), m.roughness.toFixed(2), m.metalness.toFixed(2), m.emissive.getHex(), m.side].join();
}

/** `root` altındaki mesh'leri malzemeye göre birleştirir; çizim çağrısı sayısını düşürür. */
function mergeByMaterial(root: Object3D) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const groups = new Map<string, Mesh[]>();
  root.traverse((o) => {
    if (o instanceof Mesh && !Array.isArray(o.material)) {
      const key = materialKey(o.material);
      const list = groups.get(key);
      if (list) list.push(o);
      else groups.set(key, [o]);
    }
  });
  for (const meshes of groups.values()) {
    const material = meshes[0].material as Material;
    if (meshes.length < 2) continue;
    const geometries = meshes.map((mesh) => {
      const src = mesh.geometry as BufferGeometry;
      const g = new BufferGeometry();
      const count = src.attributes.position.count;
      g.setAttribute('position', src.attributes.position.clone());
      g.setAttribute('normal', src.attributes.normal.clone());
      g.setAttribute('uv', src.attributes.uv?.clone() ?? new BufferAttribute(new Float32Array(count * 2), 2));
      const index = src.index ? Array.from(src.index.array) : Array.from({ length: count }, (_, i) => i);
      const matrix = toRoot.clone().multiply(mesh.matrixWorld);
      if (matrix.determinant() < 0) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
      g.setIndex(index);
      return g.applyMatrix4(matrix);
    });
    const merged = new Mesh(mergeGeometries(geometries), material);
    merged.name = `Merged_${material.name}`;
    merged.castShadow = meshes[0].castShadow;
    merged.receiveShadow = true;
    merged.renderOrder = meshes[0].renderOrder;
    meshes.forEach((m) => m.removeFromParent());
    root.add(merged);
  }
}
