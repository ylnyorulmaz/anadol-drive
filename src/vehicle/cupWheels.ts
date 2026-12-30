import {
  BufferGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, RingGeometry, Shape, Vector3,
} from 'three';
import type { CarConfig } from '../carsConfig';
import type { WheelParts } from './wheelFinder';

const TYRE = new MeshStandardMaterial({ name: 'Cup_Tyre', color: 0x131314, roughness: 0.95, side: DoubleSide });
const RIM = new MeshStandardMaterial({ name: 'Cup_Rim', color: 0xf1f0ec, roughness: 0.35, metalness: 0.05, side: DoubleSide });
const DISC = new MeshStandardMaterial({ name: 'Cup_Disc', color: 0xa9adb1, roughness: 0.3, metalness: 0.95 });
const CALIPER = new MeshStandardMaterial({ name: 'Cup_Caliper', color: 0xc4120c, roughness: 0.4 });
const DARK = new MeshStandardMaterial({ name: 'Cup_Cap', color: 0x2a2b2d, roughness: 0.5, metalness: 0.4 });

/** Prosedürel Poyraz Cup tekerlekleri: mat lastik, beyaz 8 kollu 15" jant, metal disk, kırmızı kaliper. */
export function createCupWheels(cfg: NonNullable<CarConfig['model']['cupWheels']>, parent: Group): WheelParts[] {
  const { frontZ, rearZ, halfTrack, radius, width } = cfg;
  const corners: [string, number, number][] = [
    ['FL', halfTrack, frontZ], ['FR', -halfTrack, frontZ], ['RL', halfTrack, rearZ], ['RR', -halfTrack, rearZ],
  ];
  return corners.map(([name, x, z]) => {
    const spin = buildWheel(radius, width, cfg.rimInches * 0.0127, cfg.spokes);
    const caliper = buildCaliper(x > 0 ? 1 : -1);
    spin.name = `CupWheel_${name}`;
    caliper.name = `CupCaliper_${name}`;
    // Dış yüz +X'e bakar; sağdakiler çevrilir
    if (x < 0) spin.rotation.y = Math.PI;
    const center = new Vector3(x, radius, z);
    for (const o of [spin, caliper]) {
      o.position.copy(center);
      parent.add(o);
    }
    return { center, radius, width, parts: [spin], fixed: [caliper] };
  });
}

function buildWheel(r: number, w: number, rimR: number, spokes: number): Group {
  const g = new Group();
  const add = (geo: BufferGeometry, mat: MeshStandardMaterial, x = 0) => {
    const mesh = new Mesh(geo, mat);
    mesh.position.x = x;
    g.add(mesh);
    return mesh;
  };
  /** Ekseni X olan silindir; r1 dış (+X) yüz, r2 iç yüz */
  const tube = (r1: number, r2: number, len: number, open = true, seg = 48) =>
    new CylinderGeometry(r1, r2, len, seg, 1, open).rotateZ(-Math.PI / 2);
  const ring = (inner: number, outer: number) => new RingGeometry(inner, outer, 48).rotateY(Math.PI / 2);

  // Lastik: sırt, yuvarlatılmış omuzlar, yanaklar
  const shoulder = 0.018, half = w / 2;
  add(tube(r, r, w - 2 * shoulder), TYRE);
  add(tube(r - shoulder, r, shoulder), TYRE, half - shoulder / 2);
  add(tube(r, r - shoulder, shoulder), TYRE, -half + shoulder / 2);
  add(ring(rimR - 0.002, r - shoulder), TYRE, half);
  add(ring(rimR - 0.002, r - shoulder), TYRE, -half);

  // Jant: çanak, dudak, kollar, göbek
  add(tube(rimR, rimR, w - 0.006), RIM);
  add(ring(rimR - 0.016, rimR), RIM, half + 0.002);
  add(tube(rimR - 0.016, rimR - 0.022, 0.03), RIM, half - 0.013);
  const face = half - 0.035;
  for (let i = 0; i < spokes; i++) {
    const s = new Shape();
    s.moveTo(-0.017, 0.035);
    s.lineTo(-0.012, rimR - 0.008);
    s.lineTo(0.012, rimR - 0.008);
    s.lineTo(0.017, 0.035);
    const geo = new ExtrudeGeometry(s, { depth: 0.014, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 });
    add(geo.rotateY(Math.PI / 2).rotateX((i / spokes) * Math.PI * 2), RIM, face);
  }
  add(tube(0.046, 0.054, 0.034, false, 24), RIM, face + 0.008);
  add(tube(0.026, 0.028, 0.016, false, 20), DARK, face + 0.03);

  // Fren diski jantla birlikte döner
  add(tube(0.138, 0.138, 0.022, false, 40), DISC, 0.012);
  add(tube(0.07, 0.07, 0.05, false, 24), DARK, 0.012);
  return g;
}

/** Diski kavrayan kırmızı kaliper: direksiyonla döner, tekerlekle yuvarlanmaz. */
function buildCaliper(side: 1 | -1): Group {
  const g = new Group();
  const s = new Shape();
  const a0 = -0.42, a1 = 0.42;
  s.absarc(0, 0, 0.158, a0, a1, false);
  s.absarc(0, 0, 0.094, a1, a0, true);
  const geo = new ExtrudeGeometry(s, { depth: 0.062, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 10 });
  // XY düzleminden tekerlek düzlemine (ZY) çevir; diskin arkaya bakan üst yanına otur
  const mesh = new Mesh(geo.translate(0, 0, -0.031).rotateY(Math.PI / 2).rotateX(-0.35), CALIPER);
  mesh.position.x = 0.012 * side;
  g.add(mesh);
  return g;
}
