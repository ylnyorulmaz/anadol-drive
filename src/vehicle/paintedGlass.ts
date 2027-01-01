import { CanvasTexture, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, SRGBColorSpace, type Texture } from 'three';
import type { CarConfig } from '../carsConfig';

/**
 * Camları dokuya opak boyanmış modeller için: cam piksellerini gövdeden siler,
 * yerlerine aynı geometriyle saydam bir cam katmanı koyar.
 */
export function openPaintedGlass(root: Object3D, cfg: NonNullable<CarConfig['model']['paintedGlass']>): MeshStandardMaterial {
  const meshes: Mesh[] = [];
  root.traverse((o) => { if (o instanceof Mesh) meshes.push(o); });
  const body = meshes[0].material as MeshStandardMaterial;
  const source = body.map!;
  const image = source.image as CanvasImageSource & { width: number; height: number };

  const mask = (draw: (g: CanvasRenderingContext2D) => void): Texture => {
    const c = document.createElement('canvas');
    c.width = image.width;
    c.height = image.height;
    const g = c.getContext('2d')!;
    draw(g);
    const t = new CanvasTexture(c);
    Object.assign(t, { flipY: source.flipY, wrapS: source.wrapS, wrapT: source.wrapT, anisotropy: 8, colorSpace: SRGBColorSpace });
    return t;
  };
  const fill = (g: CanvasRenderingContext2D) => {
    const k = image.width / cfg.textureSize;
    for (const poly of cfg.polygons) {
      g.beginPath();
      poly.forEach(([x, y]) => g.lineTo(x * k, y * k));
      g.fill();
    }
  };

  const glass = new MeshPhysicalMaterial({ name: 'Glass_Cutout', transparent: true, depthWrite: false, roughness: 0.05, specularIntensity: 0.55, side: body.side });
  glass.map = mask((g) => { g.fillStyle = '#101416'; fill(g); });
  glass.alphaTest = 0.02;
  body.map = mask((g) => {
    g.drawImage(image, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    fill(g);
  });
  body.alphaTest = 0.5;

  for (const mesh of meshes) {
    if (/^(Wheel|Steering)_/.test(mesh.name)) continue;
    const pane = new Mesh(mesh.geometry, glass);
    pane.name = `${mesh.name}_Glass`;
    pane.renderOrder = 1;
    pane.position.copy(mesh.position);
    pane.quaternion.copy(mesh.quaternion);
    pane.scale.copy(mesh.scale);
    mesh.parent!.add(pane);
  }
  return glass;
}
