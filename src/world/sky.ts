import {
  BackSide, Color, DirectionalLight, FogExp2, HemisphereLight, Mesh, MeshBasicMaterial, PMREMGenerator,
  Scene, SphereGeometry, Vector3, type WebGLRenderer,
} from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

/** Gün batımına yakın altın saat. Yükseltirsen gündüze döner (ör. 45). */
const SUN_ELEVATION = 13;
const SUN_AZIMUTH = 128; // derece; +Z'den +X'e
const SHADOW_RANGE = 55;
const SHADOW_SIZE = 2048;

export class Atmosphere {
  readonly sun = new DirectionalLight(0xffb870, 6.2);
  /** Zeminden güneşe */
  readonly dir = new Vector3().setFromSphericalCoords(1, ((90 - SUN_ELEVATION) * Math.PI) / 180, (SUN_AZIMUTH * Math.PI) / 180);
  private right = new Vector3();
  private up = new Vector3();
  private center = new Vector3();
  private sky?: Sky;
  /** Yansımanın çekildiği küçük sahne: gökyüzü ve altta sıcak zemin rengi */
  private envScene = new Scene();

  constructor(private scene: Scene, private renderer: WebGLRenderer) {
    this.envScene.add(new Mesh(
      new SphereGeometry(500, 32, 8, 0, Math.PI * 2, Math.PI * 0.502, Math.PI * 0.498),
      new MeshBasicMaterial({ color: new Color(0.3, 0.22, 0.13), side: BackSide }),
    ));
    scene.environmentIntensity = 0.5;
    this.paintSky();

    scene.fog = new FogExp2(0xe0b78c, 0.0011);
    scene.add(new HemisphereLight(0xe6d8cc, 0x9a6f3c, 0.55));

    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    Object.assign(s.shadow.camera, { left: -SHADOW_RANGE, right: SHADOW_RANGE, top: SHADOW_RANGE, bottom: -SHADOW_RANGE, near: 1, far: 400 });
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.04;
    scene.add(s, s.target);
    this.right.crossVectors(new Vector3(0, 1, 0), this.dir).normalize();
    this.up.crossVectors(this.dir, this.right);
  }

  /**
   * Gökyüzünü ve ondan gelen ortam ışığını kurar; kaportadaki yansıma da budur. Bulut dokusu ile yansıma yalnız ekran
   * kartının belleğinde durur: WebGL bağlamı kopup dönünce yeniden çağrılmalı, yoksa bulutlar silinir, arabalar kararır.
   */
  paintSky() {
    this.sky?.removeFromParent();
    this.sky?.dispose();
    this.scene.environment?.dispose();
    const sky = this.sky = new Sky();
    sky.scale.setScalar(4000);
    const u = sky.material.uniforms;
    u.rayleigh.value = 2;
    u.mieCoefficient.value = 0.006;
    u.mieDirectionalG.value = 0.8;
    u.cloudCoverage.value = 0.42;
    u.cloudDensity.value = 0.5;
    u.sunPosition.value.copy(this.dir);

    u.showSunDisc.value = 0; // disk yansımada parlak noktacıklar yapar
    this.envScene.add(sky);
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(this.envScene, 0, 0.1, 10000).texture;
    pmrem.dispose();
    u.showSunDisc.value = 1;
    this.scene.add(sky);
  }

  /** Gölge alanı arabayı izler; titremesin diye gölge haritasının piksellerine oturtulur. */
  follow(focus: Vector3) {
    const texel = (2 * SHADOW_RANGE) / SHADOW_SIZE;
    const r = Math.round(focus.dot(this.right) / texel) * texel;
    const u = Math.round(focus.dot(this.up) / texel) * texel;
    this.center.copy(this.dir).multiplyScalar(focus.dot(this.dir)).addScaledVector(this.right, r).addScaledVector(this.up, u);
    this.sun.target.position.copy(this.center);
    this.sun.position.copy(this.center).addScaledVector(this.dir, 200);
  }
}
