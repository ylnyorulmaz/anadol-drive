import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, Vector3 } from 'three';
import type { Car } from './Car';

export interface LampState {
  /** Far: 0 kapalı, 1 açık, 1'in üstü selektör */
  head: number;
  left: boolean;
  right: boolean;
}

/** Oyuncu ve 5 araba; araba başına 2 far, 4 sinyal */
const CARS = 6, LAMPS = 6;
/** Işık halesinin çapı (m) ve uzakta küçülebileceği en küçük çap (CSS pikseli). Karşıdan gelen telefonda bununla seçilir. */
const HEAD = { size: 0.85, least: 14 }, SIGNAL = { size: 0.6, least: 6 };
/** Farlar bu uzaklıktan itibaren yavaşça belirir (m): ileride yola çıkan araba birden parlamasın */
const FADE = { from: 470, full: 340 };
const at = new Vector3(), facing = new Vector3();

/** Farlar ve sinyaller: hepsi tek çizim çağrısı. Yalnız baktığı yönden görünür. */
export class CarLights {
  readonly points: Points;
  private readonly position = new BufferAttribute(new Float32Array(CARS * LAMPS * 3), 3);
  private readonly facing = new BufferAttribute(new Float32Array(CARS * LAMPS * 3), 3);
  /** x: parlaklık, y: çap (m), z: en küçük çap (px), w: 0 far, 1 sinyal */
  private readonly lamp = new BufferAttribute(new Float32Array(CARS * LAMPS * 4), 4);
  private readonly view = { value: 1 };
  private readonly ratio = { value: 1 };
  private count = 0;

  constructor() {
    const geometry = new BufferGeometry().setAttribute('position', this.position).setAttribute('aFacing', this.facing).setAttribute('aLamp', this.lamp);
    this.points = new Points(geometry, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uView: this.view, uRatio: this.ratio },
      vertexShader: `
        uniform float uView, uRatio;
        attribute vec3 aFacing;
        attribute vec4 aLamp;
        varying vec2 vLamp;
        void main() {
          vec3 toEye = cameraPosition - position;
          float far = length(toEye);
          vLamp = vec2(aLamp.x * smoothstep(0.05, 0.45, dot(toEye / far, aFacing)), aLamp.w);
          vec4 eye = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * eye;
          // Lamba kaportanın yüzeyinde durur: derinlikte biraz öne al, yarısı gömülmesin
          vec4 front = projectionMatrix * vec4(eye.xyz * (1.0 - 0.4 / max(far, 1.0)), 1.0);
          gl_Position.z = front.z / front.w * gl_Position.w;
          gl_PointSize = max(aLamp.z * uRatio, aLamp.y * uView / max(0.1, -eye.z));
        }`,
      fragmentShader: `
        varying vec2 vLamp;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float halo = pow(max(0.0, 1.0 - r), 2.0) * 0.6, core = smoothstep(0.42, 0.16, r);
          vec3 tint = vLamp.y > 0.5 ? vec3(1.0, 0.45, 0.02) : vec3(1.0, 0.93, 0.74);
          gl_FragColor = vec4((tint * (halo + core)) * vLamp.x, 1.0);
        }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 3; // camlardan sonra
  }

  /** `height`: çizim yüksekliği (px), `ratio`: CSS pikseli başına çizim pikseli, `fov` derece */
  begin(height: number, ratio: number, fov: number) {
    this.count = 0;
    this.view.value = height / (2 * Math.tan((fov * Math.PI) / 360));
    this.ratio.value = ratio;
  }

  add(car: Car, eye: Vector3, { head, left, right }: LampState) {
    const { lamps } = car.model.cfg.model;
    if (head > 0) {
      const seen = Math.min(1, Math.max(0, (FADE.from - car.position.distanceTo(eye)) / (FADE.from - FADE.full)));
      for (const side of [1, -1]) this.put(car, lamps.head, side, 1, head * seen, HEAD, 0);
    }
    for (const side of [1, -1]) {
      if (!(side > 0 ? left : right)) continue;
      this.put(car, lamps.front, side, 1, 1, SIGNAL, 1);
      this.put(car, lamps.rear, side, -1, 1, SIGNAL, 1);
    }
  }

  end() {
    this.points.visible = this.count > 0;
    this.points.geometry.setDrawRange(0, this.count);
    this.position.needsUpdate = this.facing.needsUpdate = this.lamp.needsUpdate = true;
  }

  private put(car: Car, [x, y, z]: readonly number[], side: number, dir: number, power: number, { size, least }: typeof HEAD, kind: number) {
    if (this.count >= CARS * LAMPS) return;
    at.set(x * side, y, z).applyQuaternion(car.rotation).add(car.position);
    // Sinyal köşeden bakınca da görünür
    facing.set(kind * side * 0.5, 0, dir).normalize().applyQuaternion(car.rotation);
    this.position.setXYZ(this.count, at.x, at.y, at.z);
    this.facing.setXYZ(this.count, facing.x, facing.y, facing.z);
    this.lamp.setXYZW(this.count++, power, size, least, kind);
  }
}
