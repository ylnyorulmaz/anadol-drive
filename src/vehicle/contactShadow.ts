import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';

/** Arabanın altındaki yumuşak temas gölgesi: ağaç gölgesinde de yere basıyor görünsün. */
export function createContactShadow(): Mesh {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.filter = 'blur(7px)';
  g.fillStyle = '#000';
  g.fillRect(14, 14, 36, 100);
  const material = new MeshBasicMaterial({
    map: new CanvasTexture(c), transparent: true, opacity: 0.75, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  return new Mesh(new PlaneGeometry(2.5, 5).rotateX(-Math.PI / 2), material);
}
