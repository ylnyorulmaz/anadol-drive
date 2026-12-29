import { Box3, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import type { WheelParts } from './wheelFinder';

/**
 * GEÇİCİ TEKERLEKLER: yalnızca modelde ayrı tekerlek bulunamazsa kullanılır.
 * Modeli parçaladığında bu dosyayı ve CarModel içindeki tek çağrısını silebilirsin.
 * Denemek için adrese ?tempWheels ekle.
 */
export function createTempWheels(root: Object3D): WheelParts[] {
  const box = new Box3().setFromObject(root, true);
  const size = box.getSize(new Vector3()), mid = box.getCenter(new Vector3());
  const radius = 0.29, width = 0.155; // 5.60-13 lastik
  // A1 oranları: dingil mesafesi boyun ~%59'u, iz genişliği enin ~%76'sı
  const z = size.z * 0.295, x = size.x * 0.38;

  return [[x, z], [-x, z], [x, -z], [-x, -z]].map(([wx, wz], i) => {
    const wheel = new Group();
    wheel.name = `TempWheel_${['FL', 'FR', 'RL', 'RR'][i]}`;
    const add = (r: number, w: number, color: number, metalness: number, roughness: number, seg = 28) => {
      const mesh = new Mesh(new CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2), new MeshStandardMaterial({ color, metalness, roughness }));
      mesh.castShadow = true;
      wheel.add(mesh);
    };
    add(radius, width, 0x17171a, 0, 0.9);
    add(0.18, width + 0.006, 0xe6dcc0, 0.1, 0.45);
    add(0.1, width + 0.03, 0xd8d8d8, 1, 0.15, 8);
    wheel.position.set(mid.x + wx, box.min.y + radius, mid.z + wz);
    root.parent!.add(wheel);
    wheel.updateMatrixWorld(true);
    return { center: wheel.position.clone(), radius, width, parts: [wheel] };
  });
}
