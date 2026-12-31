import { BufferAttribute, BufferGeometry } from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';
import { log } from '../log';

const cache = new WeakMap<BufferGeometry, BufferGeometry>();

/**
 * Rakipler için hafif geometri: köşe dizisi aynı kalır, üçgenlerin çoğu elenir (en fazla ~4 mm sapma).
 * `keepShading`: yüzey yönü de korunur; kenarı kıvrık düz panellerde (kaput, kapı) koyu lekeler çıkmaz.
 */
export function simplified(src: BufferGeometry, keepShading = false): BufferGeometry {
  if (!src.index || src.index.count < 3000 || !MeshoptSimplifier.supported) return src;
  const known = cache.get(src);
  if (known) return known;
  let light = src;
  try {
    light = lighten(src, keepShading);
  } catch (err) {
    log.warn('model', 'Geometri hafifletilemedi, ağır hâli kullanılıyor', err);
  }
  cache.set(src, light);
  return light;
}

function lighten(src: BufferGeometry, keepShading: boolean): BufferGeometry {
  const index = Uint32Array.from(src.index!.array);
  const { position: p, normal } = src.attributes;
  // GLB'den gelen köşe verisi iç içe olabilir, düz diziye aç
  const flat = (a: typeof p) => Float32Array.from({ length: a.count * 3 }, (_, i) => a.getComponent(Math.floor(i / 3), i % 3));
  const positions = flat(p);
  const target = Math.floor((index.length * 0.3) / 3) * 3;
  const error = 0.004 / MeshoptSimplifier.getScale(positions, 3);
  const [result] = keepShading && normal
    ? MeshoptSimplifier.simplifyWithAttributes(index, positions, 3, flat(normal), 3, [0.5, 0.5, 0.5], null, target, error)
    : MeshoptSimplifier.simplify(index, positions, 3, target, error);

  const g = new BufferGeometry();
  for (const [key, attr] of Object.entries(src.attributes)) g.setAttribute(key, attr);
  g.setIndex(new BufferAttribute(result, 1));
  return g;
}

/** Açılamazsa da biter: rakipler o zaman ağır geometriyle çizilir */
export const simplifierReady = MeshoptSimplifier.ready.catch((err: unknown) => log.warn('model', 'Hafifletici açılamadı', err));
