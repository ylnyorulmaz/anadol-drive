import { Color, Matrix4, type Mesh, type MeshStandardMaterial, type Object3D, Vector3 } from 'three';
import { STICKER_MAIN, STICKER_PARS, type StickerUniforms } from './stickers';

type Vec3 = [number, number, number];

export interface PaintConfig {
  /** Boyanacak malzeme adları */
  materials: RegExp;
  /** Modelin kendi rengi; menüdeki ilk renk düğmesi */
  factory: number;
  /** Aynı dokuyu paylaşan ama boyanmayacak stoplar (araç ekseni, x = orta çizgiden uzaklık) */
  lampBox?: { min: Vec3; max: Vec3 };
  /**
   * Boya dokuya gömülüyse dokudaki kaportanın rengi. Varsayılan Atmaca'nın kırmızısı.
   * `color`: boyanın düz yerindeki renk; gölgeler ona göre oranlanır. `tolerance`: rengin saflığından ne kadar sapan piksel hâlâ boya sayılsın.
   */
  baked?: { color: number; tolerance: number };
  /** Dokudaki kırmızı yalnızca maskedir: fabrika rengi de `factory` ile boyanır */
  keyed?: boolean;
}

/** Malzemenin rengini değiştirir; null fabrika rengine döndürür */
export type Painter = (color: number | null) => void;

/**
 * Kaportayı boyanabilir ve sticker yapıştırılabilir yapar. Dokusuz malzemede rengi değiştirir. Boya dokuya
 * gömülüyse shader'da yalnızca o renkteki pikselleri çevirir; gölgeleri korur, stop lambalarına dokunmaz.
 */
export function makePaintable(m: MeshStandardMaterial, cfg: PaintConfig, stickers: StickerUniforms, mesh: Mesh, root: Object3D): Painter {
  root.updateMatrixWorld(true);
  const { lampBox, baked } = cfg, textured = m.map !== null;
  const uniforms = {
    uPaint: { value: new Color() },
    /** 0: fabrika rengi, 1: boyalı */
    uPainted: { value: 0 },
    uBaked: { value: new Color(baked?.color ?? 0) },
    uTolerance: { value: baked?.tolerance ?? 0 },
    uToCar: { value: new Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld) },
    uLampMin: { value: new Vector3(...(lampBox?.min ?? [0, 0, 0])) },
    uLampMax: { value: new Vector3(...(lampBox?.max ?? [0, 0, 0])) },
    ...stickers,
  };
  // mask: pikselin ne kadarı boya, shade: boyanın o pikseldeki aydınlığı
  const mask = baked
    ? `vec3 hue = c / max(max(c.r, max(c.g, c.b)), 0.001), want = uBaked / max(uBaked.r, max(uBaked.g, uBaked.b));
          float mask = 1.0 - smoothstep(uTolerance * 0.6, uTolerance, distance(hue, want));
          float shade = max(c.r, max(c.g, c.b)) / max(uBaked.r, max(uBaked.g, uBaked.b));`
    : `float mask = smoothstep(0.18, 0.42, (c.r - max(c.g, c.b)) / max(c.r, 0.001));
          float shade = c.r / 0.32;`;
  const apply = textured
    ? `vec3 c = diffuseColor.rgb;
          ${mask}
          vec3 at = vec3(abs(vCarPos.x), vCarPos.yz); // sağ ve sol stop simetrik
          bool lamp = all(greaterThan(at, uLampMin)) && all(lessThan(at, uLampMax));
          vec3 body = stick(mix(c, uPaint * min(shade, 1.25), uPainted), vCarPos);
          if (!lamp) diffuseColor.rgb = mix(c, body, mask);`
    : 'diffuseColor.rgb = stick(diffuseColor.rgb, vCarPos);';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uToCar;\nvarying vec3 vCarPos, vCarNormal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCarPos = (uToCar * vec4(position, 1.0)).xyz;
        vCarNormal = mat3(uToCar) * objectNormal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uPaint, uBaked, uLampMin, uLampMax;
        uniform float uPainted, uTolerance;
        varying vec3 vCarPos;
        ${STICKER_PARS}
        ${STICKER_MAIN}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          ${apply}
        }`);
  };
  m.customProgramCacheKey = () => (!textured ? 'paint-plain' : baked ? 'paint-baked' : 'paint-red');

  const factory = m.color.clone();
  return (color) => {
    if (!textured) {
      if (color === null) m.color.copy(factory);
      else m.color.set(color);
      return;
    }
    const paint = color ?? (cfg.keyed ? cfg.factory : null);
    uniforms.uPainted.value = paint === null ? 0 : 1;
    if (paint !== null) uniforms.uPaint.value.set(paint);
  };
}
