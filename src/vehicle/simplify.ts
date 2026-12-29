import { BufferAttribute, BufferGeometry } from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

const cache = new WeakMap<BufferGeometry, BufferGeometry>();

/** Rakipler için hafif geometri: köşe dizisi aynı kalır, üçgenlerin çoğu elenir (en fazla ~4 mm sapma). */
export function simplified(src: BufferGeometry): BufferGeometry {
  if (!src.index || src.index.count < 3000 || !MeshoptSimplifier.supported) return src;
  const known = cache.get(src);
  if (known) return known;

  const index = Uint32Array.from(src.index.array);
  const p = src.attributes.position;
  const positions = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) positions.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3);
  const target = Math.floor((index.length * 0.3) / 3) * 3;
  const error = 0.004 / MeshoptSimplifier.getScale(positions, 3);
  const [result] = MeshoptSimplifier.simplify(index, positions, 3, target, error);

  const g = new BufferGeometry();
  for (const [key, attr] of Object.entries(src.attributes)) g.setAttribute(key, attr);
  g.setIndex(new BufferAttribute(result, 1));
  cache.set(src, g);
  return g;
}

export const simplifierReady = MeshoptSimplifier.ready;
