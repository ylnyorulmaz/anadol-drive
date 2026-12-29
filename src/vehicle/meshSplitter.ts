import { Box3, BufferGeometry, Float32BufferAttribute, Mesh, Object3D, Vector3 } from 'three';

interface Island {
  mesh: Mesh;
  /** Araç eksenindeki sınırlar */
  box: Box3;
  triangles: number[];
}

/** Mesh'i birbirine değmeyen üçgen adalarına ayırır (aynı konumdaki köşeler bitişik sayılır). */
function findIslands(mesh: Mesh): Island[] {
  const pos = mesh.geometry.attributes.position, index = mesh.geometry.index;
  const count = index ? index.count : pos.count;
  const at = (i: number) => (index ? index.getX(i) : i);

  const weld = new Map<string, number>(), parent: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    const first = weld.get(key);
    if (first === undefined) weld.set(key, i);
    parent.push(first ?? i);
  }
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < count; i += 3) {
    parent[find(at(i + 1))] = find(at(i));
    parent[find(at(i + 2))] = find(at(i));
  }

  const islands = new Map<number, Island>(), v = new Vector3();
  for (let i = 0; i < count; i += 3) {
    const root = find(at(i));
    let island = islands.get(root);
    if (!island) islands.set(root, (island = { mesh, box: new Box3(), triangles: [] }));
    for (let k = 0; k < 3; k++) {
      island.triangles.push(at(i + k));
      island.box.expandByPoint(v.fromBufferAttribute(pos, at(i + k)).applyMatrix4(mesh.matrixWorld));
    }
  }
  return [...islands.values()];
}

/** Adaları asıl mesh'ten çıkarıp `name` adlı yeni bir mesh yapar. */
function extract(islands: Island[], name: string) {
  const { mesh } = islands[0];
  const compact = (indices: number[]) => {
    // Yalnızca kullanılan köşeleri taşı ki parçanın Box3 ölçüsü doğru çıksın.
    const remap = new Map<number, number>();
    const index = indices.map((i) => {
      let n = remap.get(i);
      if (n === undefined) remap.set(i, (n = remap.size));
      return n;
    });
    const used = [...remap.keys()];
    const g = new BufferGeometry();
    for (const [key, attr] of Object.entries(mesh.geometry.attributes)) {
      const values = used.flatMap((i) => Array.from({ length: attr.itemSize }, (_, c) => attr.getComponent(i, c)));
      g.setAttribute(key, new Float32BufferAttribute(values, attr.itemSize));
    }
    return g.setIndex(index);
  };
  const taken = islands.flatMap((i) => i.triangles);
  const part = new Mesh(compact(taken), mesh.material);
  part.name = name;
  part.position.copy(mesh.position);
  part.quaternion.copy(mesh.quaternion);
  part.scale.copy(mesh.scale);
  mesh.parent!.add(part);

  const takenKeys = new Set<string>();
  for (let i = 0; i < taken.length; i += 3) takenKeys.add(taken.slice(i, i + 3).join());
  const index = mesh.geometry.index;
  const all = index ? Array.from(index.array) : Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) => i);
  const rest: number[] = [];
  for (let i = 0; i < all.length; i += 3) if (!takenKeys.has(all.slice(i, i + 3).join())) rest.push(all[i], all[i + 1], all[i + 2]);
  // Kalan gövde köşe dizisini paylaşır: diğer adaların indeksleri geçerli kalsın.
  const remaining = new BufferGeometry();
  for (const [key, attr] of Object.entries(mesh.geometry.attributes)) remaining.setAttribute(key, attr);
  mesh.geometry = remaining.setIndex(rest);
}

/**
 * Tek parça modellerde tekerlekleri şekillerinden tanıyıp ayrı mesh yapar.
 * Yeni mesh'ler Wheel_FL, Wheel_FR, Wheel_RL ve Wheel_RR adını alır.
 * `root` araç eksenine çevrilmiş ve dünya matrisi güncel olmalı.
 */
export function splitWheels(root: Object3D): boolean {
  const islands = allIslands(root);

  const car = new Box3().setFromObject(root, true);
  const carSize = car.getSize(new Vector3()), mid = car.getCenter(new Vector3());
  const size = new Vector3(), center = new Vector3();
  const round = islands.filter(({ box }) => {
    box.getSize(size);
    return (
      Math.abs(size.y - size.z) < 0.08 * size.y && size.x < 0.6 * size.y && // yandan bakınca yuvarlak
      size.y > 0.1 * carSize.z && size.y < 0.22 * carSize.z && // tekerlek boyunda
      box.min.y - car.min.y < 0.2 * size.y // yere basıyor
    );
  });
  const corners = [['FL', true, true], ['FR', true, false], ['RL', false, true], ['RR', false, false]] as const;
  const wheels = corners.map(([name, front, left]) => ({
    name,
    list: round.filter(({ box }) => (box.getCenter(center), center.z > mid.z === front && center.x > mid.x === left)),
  }));
  if (wheels.some((w) => w.list.length !== 1)) return false;
  wheels.forEach((w) => extract(w.list, `Wheel_${w.name}`));
  root.updateMatrixWorld(true);
  return true;
}

/** Verilen kutunun tamamen içinde kalan adaları direksiyon simidi olarak ayırır. */
export function splitSteering(root: Object3D, region: Box3) {
  const byMesh = new Map<Mesh, Island[]>();
  for (const island of allIslands(root)) {
    if (!region.containsBox(island.box)) continue;
    const list = byMesh.get(island.mesh);
    if (list) list.push(island);
    else byMesh.set(island.mesh, [island]);
  }
  for (const list of byMesh.values()) extract(list, 'Steering_Rim');
  root.updateMatrixWorld(true);
}

function allIslands(root: Object3D): Island[] {
  const meshes: Mesh[] = [];
  root.traverse((o) => { if (o instanceof Mesh) meshes.push(o); });
  return meshes.flatMap(findIslands);
}
