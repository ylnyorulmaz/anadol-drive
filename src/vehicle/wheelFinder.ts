import { Box3, Object3D, Vector3 } from 'three';

export interface WheelParts {
  /** Araç ekseninde (+Z ileri, +X sol) tekerlek merkezi */
  center: Vector3;
  radius: number;
  width: number;
  /** Bu tekerlekle dönecek node'lar; geçici tekerlekte boş */
  parts: Object3D[];
  /** Direksiyonla dönen ama yuvarlanmayanlar (fren kaliperi) */
  fixed?: Object3D[];
}

const NAME = /(?:^|[^a-z])(wheels?|tires?|tyres?|rims?|hubcaps?|drums?|teker(?:lek)?|lastik|jant)(?:[^a-z]|$)/i;
/** İçinde "wheel/rim" geçen ama tekerlek olmayanlar: Steering_Rim, Indicator_Rim, WheelWell... */
const NOT_WHEEL = /steer|direksiyon|well|arch|indicator|lamp|light|headl/i;

export const isWheelName = (name: string) => NAME.test(name) && !NOT_WHEEL.test(name);

/**
 * Tekerlekleri isimden bulur, konumlarına göre 4 köşeye dağıtır (FL, FR, RL, RR).
 * Gövdeden ayrı 4 yuvarlak parça çıkmazsa null döner.
 * `root`, araç eksenine çevrilmiş ve dünya matrisi güncel olmalı.
 */
export function findWheels(root: Object3D): WheelParts[] | null {
  const parts: { node: Object3D; box: Box3; center: Vector3 }[] = [];
  const visit = (node: Object3D) => {
    if (isWheelName(node.name)) {
      const box = new Box3().setFromObject(node, true);
      if (!box.isEmpty()) parts.push({ node, box, center: box.getCenter(new Vector3()) });
      return; // alt node'lar üstleriyle birlikte taşınır
    }
    node.children.forEach(visit);
  };
  visit(root);

  const mid = new Box3().setFromObject(root, true).getCenter(new Vector3());
  const wheels: WheelParts[] = [];
  for (const front of [true, false]) {
    for (const left of [true, false]) {
      const corner = parts.filter((p) => p.center.z > mid.z === front && p.center.x > mid.x === left);
      if (!corner.length) return null;
      // En büyük parça lastiktir; merkez ve yarıçapı o belirler.
      const tyre = corner.reduce((a, b) => (sizeY(b.box) > sizeY(a.box) ? b : a));
      const size = tyre.box.getSize(new Vector3());
      const round = Math.abs(size.y - size.z) < 0.15 * size.y && size.x < size.y;
      if (!round) return null;
      wheels.push({ center: tyre.center.clone(), radius: size.y / 2, width: size.x, parts: corner.map((p) => p.node) });
    }
  }
  return wheels;
}

const sizeY = (b: Box3) => b.max.y - b.min.y;
