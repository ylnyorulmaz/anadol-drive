import { Color, Matrix4, type Mesh, type MeshStandardMaterial, type Object3D, Vector3 } from 'three';

type Vec3 = [number, number, number];

/**
 * Kaportayı yeni renge boyar. Dokusuz malzemede rengi değiştirir. Boya dokuya gömülüyse shader'da
 * yalnızca kırmızı pikselleri çevirir; gölgeleri korur, stop lambalarına dokunmaz.
 */
export function repaint(m: MeshStandardMaterial, color: number, lampBox: { min: Vec3; max: Vec3 } | undefined, mesh: Mesh, root: Object3D) {
  if (!m.map) {
    m.color.set(color);
    return;
  }
  root.updateMatrixWorld(true);
  const uniforms = {
    uPaint: { value: new Color(color) },
    uToCar: { value: new Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld) },
    uLampMin: { value: new Vector3(...(lampBox?.min ?? [0, 0, 0])) },
    uLampMax: { value: new Vector3(...(lampBox?.max ?? [0, 0, 0])) },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uToCar;\nvarying vec3 vCarPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarPos = (uToCar * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPaint, uLampMin, uLampMax;\nvarying vec3 vCarPos;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float red = smoothstep(0.18, 0.42, (c.r - max(c.g, c.b)) / max(c.r, 0.001));
          vec3 at = vec3(abs(vCarPos.x), vCarPos.yz); // sağ ve sol stop simetrik
          bool lamp = all(greaterThan(at, uLampMin)) && all(lessThan(at, uLampMax));
          if (!lamp) diffuseColor.rgb = mix(c, uPaint * min(c.r / 0.32, 1.25), red);
        }`);
  };
  m.customProgramCacheKey = () => 'repaint';
}
