import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { signTexture } from './textures';
import { ROAD_HALF, type Track } from './track';

/**
 * Viraj işaretleri: dış korkuluğun arkasında kırmızı-beyaz oklar, uzun düzlüğün sonunda 150 / 100 / 50 m fren tabelaları.
 * Yerleri pistin kendisinden çıkar. Çarpışmaları yoktur, yarışın fiziği değişmez.
 */

/** Bundan kısa bariyer hattı viraj sayılmaz (m) */
const MIN_CORNER = 60;
/** Fren tabelası, önünde en az bu kadar düzlük olan viraja konur (m) */
const MIN_STRAIGHT = 200;
const BOARDS = [150, 100, 50];
/** Tabelanın orta çizgiye uzaklığı, eni ve alt kenarının yerden yüksekliği (m) */
const BOARD = { offset: ROAD_HALF + 3, size: 2.2, lift: 1 };
const ARROW = { offset: ROAD_HALF + 4.1, size: 2, lift: 0.9 };
/** Oklar bu aralıkla (m), yarıçapı bundan dar yerlere (m) dizilir */
const ARROW_GAP = 12, ARROW_RADIUS = 150;
/** Tabela, yoldan bu kadar geriden gelen sürücüye döner (m) */
const FACE_BACK = 45;

export function buildSigns(track: Track): Mesh {
  const step = track.length / track.samples.length, at = (m: number) => Math.round(m / step);
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], colors: number[] = [];
  const foot = new Vector3(), side = new Vector3(), face = new Vector3();

  /** Yere dik dörtgen; `cell` null: düz boya */
  const quad = (x: number, y: number, w: number, h: number, cell: number | null, mirror: boolean, shade: number, push: number) => {
    const corner = (u: number, v: number) => {
      const o = x + (u - 0.5) * w;
      positions.push(foot.x + side.x * o + face.x * push, foot.y + y + v * h, foot.z + side.z * o + face.z * push);
      normals.push(face.x, 0, face.z);
      // Düz boyada ok beyazından bir nokta (karenin ortası)
      if (cell === null) uvs.push(0.09, 0.5);
      else uvs.push((cell + 0.004 + (mirror ? 1 - u : u) * 0.992) / 4, v);
      colors.push(shade, shade, shade);
    };
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) corner(u, v);
  };
  const sign = (index: number, offset: number, { size, lift }: { size: number; lift: number }, cell: number, mirror = false) => {
    const s = track.at(index);
    track.point(s, offset, 0, foot);
    face.subVectors(track.at(index - at(FACE_BACK)).p, foot).setY(0).normalize();
    side.set(face.z, 0, -face.x); // sürücünün gördüğü sağ
    for (const x of [-0.32, 0.32]) quad(x * size, -0.4, 0.09, lift + 0.5, null, false, 0.35, -0.03);
    quad(0, lift, size, size, null, false, 0.4, -0.02); // arkası boyasız
    quad(0, lift, size, size, cell, mirror, 1, 0);
  };

  const corners = track.barrierRuns().filter((r) => (r.to - r.from) * step > MIN_CORNER);
  corners.forEach((c, i) => {
    const before = corners[(i - 1 + corners.length) % corners.length];
    const straight = c.from - before.to + (i ? 0 : track.samples.length);
    if (straight * step > MIN_STRAIGHT) {
      BOARDS.forEach((d, j) => [1, -1].forEach((k) => sign(c.from - at(d), k * BOARD.offset, BOARD, j + 1)));
    }
    for (let j = c.from; j < c.to; j += at(ARROW_GAP)) {
      if (Math.abs(track.at(j).k) * ARROW_RADIUS > 1) sign(j, c.side * ARROW.offset, ARROW, 0, c.side > 0); // dışı soldaysa sağa döner
    }
  });

  const geo = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('normal', new Float32BufferAttribute(normals, 3))
    .setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    .setAttribute('color', new Float32BufferAttribute(colors, 3));
  // Güneş çoğu virajda karşıdadır; hafif ışıma gölgede kalan yüzü okunur tutar
  const map = signTexture();
  const mesh = new Mesh(geo, new MeshStandardMaterial({
    map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.35, vertexColors: true, roughness: 0.6, side: DoubleSide,
  }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
