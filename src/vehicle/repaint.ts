import { Color, Matrix4, type Mesh, type MeshStandardMaterial, type Object3D, Vector3 } from 'three';

type Vec3 = [number, number, number];

export interface PaintConfig {
  /** Boyanacak malzeme adları */
  materials: RegExp;
  /** Modelin kendi rengi; menüdeki ilk renk düğmesi */
  factory: number;
  /** Aynı dokuyu paylaşan ama boyanmayacak stoplar (araç ekseni, x = orta çizgiden uzaklık) */
  lampBox?: { min: Vec3; max: Vec3 };
  /**
   * Boya dokuya gömülüyse dokudaki kaportanın rengi. Varsayılan Doğan'ın kırmızısı.
   * `color`: boyanın düz yerindeki renk; gölgeler ona göre oranlanır. `tolerance`: rengin saflığından ne kadar sapan piksel hâlâ boya sayılsın.
   */
  baked?: { color: number; tolerance: number };
}

/** Malzemenin rengini değiştirir; null fabrika rengine döndürür */
export type Painter = (color: number | null) => void;

/**
 * Kaportayı boyanabilir yapar. Dokusuz malzemede rengi değiştirir. Boya dokuya gömülüyse shader'da
 * yalnızca o renkteki pikselleri çevirir; gölgeleri korur, stop lambalarına dokunmaz.
 */
export function makePaintable(m: MeshStandardMaterial, cfg: PaintConfig, mesh: Mesh, root: Object3D): Painter {
  if (!m.map) {
    const factory = m.color.clone();
    return (color) => { color === null ? m.color.copy(factory) : m.color.set(color); };
  }
  root.updateMatrixWorld(true);
  const { lampBox, baked } = cfg;
  const uniforms = {
    uPaint: { value: new Color() },
    /** 0: fabrika rengi, 1: boyalı */
    uPainted: { value: 0 },
    uBaked: { value: new Color(baked?.color ?? 0) },
    uTolerance: { value: baked?.tolerance ?? 0 },
    uToCar: { value: new Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld) },
    uLampMin: { value: new Vector3(...(lampBox?.min ?? [0, 0, 0])) },
    uLampMax: { value: new Vector3(...(lampBox?.max ?? [0, 0, 0])) },
  };
  // mask: pikselin ne kadarı boya, shade: boyanın o pikseldeki aydınlığı
  const mask = baked
    ? `vec3 hue = c / max(max(c.r, max(c.g, c.b)), 0.001), want = uBaked / max(uBaked.r, max(uBaked.g, uBaked.b));
          float mask = 1.0 - smoothstep(uTolerance * 0.6, uTolerance, distance(hue, want));
          float shade = max(c.r, max(c.g, c.b)) / max(uBaked.r, max(uBaked.g, uBaked.b));`
    : `float mask = smoothstep(0.18, 0.42, (c.r - max(c.g, c.b)) / max(c.r, 0.001));
          float shade = c.r / 0.32;`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uToCar;\nvarying vec3 vCarPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarPos = (uToCar * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPaint, uBaked, uLampMin, uLampMax;\nuniform float uPainted, uTolerance;\nvarying vec3 vCarPos;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          ${mask}
          vec3 at = vec3(abs(vCarPos.x), vCarPos.yz); // sağ ve sol stop simetrik
          bool lamp = all(greaterThan(at, uLampMin)) && all(lessThan(at, uLampMax));
          if (!lamp) diffuseColor.rgb = mix(c, uPaint * min(shade, 1.25), mask * uPainted);
        }`);
  };
  m.customProgramCacheKey = () => (baked ? 'paint-baked' : 'paint-red');
  return (color) => {
    uniforms.uPainted.value = color === null ? 0 : 1;
    if (color !== null) uniforms.uPaint.value.set(color);
  };
}
