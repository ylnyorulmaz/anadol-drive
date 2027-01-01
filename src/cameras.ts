import RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { CarConfig } from './carsConfig';
import type { LookInput } from './input';

export const CAMERA_NAMES = ['Takip', 'Kaput', 'Kokpit'] as const;
const HOOD = 1, COCKPIT = 2;

type Mounts = CarConfig['cameras'];
/** Bu arabada gezilebilen kamera sayısı: kokpiti olmayanda Kokpit atlanır */
export const cameraCount = (mounts: Mounts) => (mounts.cockpit ? CAMERA_NAMES.length : COCKPIT);
/** Seçili kameranın bu arabadaki karşılığı: kokpiti olmayanda Kaput. Seçim değişmez, öbür arabada yine Kokpit olur */
export const cameraFor = (index: number, mounts: Mounts) => (index === COCKPIT && !mounts.cockpit ? HOOD : index);

/**
 * Kamera bakış, fare yörünge, vitrin modu ve engel koruma sabitleri.
 * Araç ekseni: +Z ileri, +X sol, +Y yukarı.
 * Takip kamerasında orbit açısı: arka = 0, sol = -PI/2, sağ = +PI/2, ön = PI.
 */
export const LOOK = {
  /** Takip kamerasında tuş açıları (rad) */
  chaseLeft: -Math.PI / 2,
  chaseRight: Math.PI / 2,
  chaseFront: Math.PI,
  chaseFrontLeft: -(Math.PI * 3) / 4,
  chaseFrontRight: (Math.PI * 3) / 4,

  /** Yan ve ön bakışta kahraman kadrajı */
  heroDistance: 4.5,
  heroHeight: 1.1,
  heroFov: 45,
  heroTargetY: 0.82,

  /** Yumuşatma hızları (MathUtils.damp lambda: ~0.3s dönüş, ~0.4s geri dönüş) */
  turnLambda: 10.0,
  returnLambda: 7.5,
  frameLambda: 9.0,

  /** Kaput ve kokpit baş dönüş açıları (rad) */
  insideSideAngle: MathUtils.degToRad(75),
  insideBackAngle: MathUtils.degToRad(150),
  insidePitchMin: MathUtils.degToRad(-22),
  insidePitchMax: MathUtils.degToRad(40),

  /** Fareyle serbest dönüş ve tekerlek yakınlaştırma */
  mouseSensitivity: 0.0055,
  mousePitchMin: MathUtils.degToRad(-5),
  mousePitchMax: MathUtils.degToRad(60),
  mouseDefaultPitch: MathUtils.degToRad(11),
  wheelMinDist: 3.0,
  wheelMaxDist: 12.0,
  wheelStep: 0.75,
  mouseReturnDelay: 1.5,

  /** Vitrin modu (F): 20 saniyede bir tam tur */
  showcasePeriod: 20,
  showcaseDistance: 4.8,
  showcaseHeight: 1.35,
  showcaseFov: 46,

  /** En kuvvetli zangırdamada görüntünün oynadığı açı (rad) */
  shakeAngle: MathUtils.degToRad(0.4),

  /** Zemin ve engel (bariyer/ağaç) koruması */
  groundClearance: 0.35,
  rayOriginY: 0.92,
  obstacleMargin: 0.42,
  obstacleSideSpread: 0.24,
  obstacleMinDist: 0.45,
  obstacleRecoverLambda: 8.5,
} as const;

const IDLE_LOOK: LookInput = { left: false, right: false, front: false, dragX: 0, dragY: 0, dragging: false, wheel: 0 };

function wrapAngle(a: number): number {
  return MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
}

function shortestDelta(from: number, to: number): number {
  const d = MathUtils.euclideanModulo(to - from + Math.PI, Math.PI * 2) - Math.PI;
  // Tam +-PI sınırında geldiği yönden kararlı geri dönsün
  if (Math.abs(d) > Math.PI - 1e-4 && from !== 0) return from > 0 ? -Math.PI : Math.PI;
  return d;
}

export class CameraRig {
  /** Oyuncunun seçtiği; arabada yoksa `mode` ondan ayrılır */
  private wanted = 0;
  showcase = false;
  /** Zangırdama şiddeti (asfaltta 0..1, toprakta 1.7'ye kadar): görüntü titrer */
  shake = 0;
  private shakeTime = 0;

  private yaw = 0;
  private speedZoom = 0;
  private snap = true;

  // Takip kamerası bakış / yörünge durumu
  private orbit = 0;
  private heroBlend = 0;
  private mouseBlend = 0;
  private mouseActive = false;
  private mouseTimer = 0;
  private mouseYaw = 0;
  private mousePitch: number = LOOK.mouseDefaultPitch;
  private mouseDist = 5.2;
  private showcaseAngle = 0;

  // Engel çekmesi (bariyer/ağaç ışını)
  private obstacleDist = 0;
  private obstacleActive = false;

  // Kaput & kokpit baş açısı
  private headYaw = 0;
  private headPitch = 0;
  private insideMouseYaw = 0;
  private insideMousePitch = 0;

  // Tekrar kullanılan vektörler (kare başına tahsis yok)
  private readonly fwd = new Vector3();
  private readonly target = new Vector3();
  private readonly anchor = new Vector3();
  private readonly rayDir = new Vector3();
  private readonly sideVec = new Vector3();
  private readonly localDir = new Vector3();
  private readonly eyePos = new Vector3();
  private readonly upAxis = new Vector3(0, 1, 0);
  private readonly leftAxis = new Vector3(1, 0, 0);
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

  readonly camera: PerspectiveCamera;
  mounts: CarConfig['cameras'];
  private physics?: RAPIER.World;

  constructor(
    camera: PerspectiveCamera,
    mounts: CarConfig['cameras'],
    physics?: RAPIER.World,
  ) {
    this.camera = camera;
    this.mounts = mounts;
    this.physics = physics;
    this.mouseDist = mounts.chase.distance;
  }

  get mode() {
    return cameraFor(this.wanted, this.mounts);
  }

  get name() {
    return CAMERA_NAMES[this.mode];
  }

  setMode(index: number) {
    this.wanted = index;
    if (this.showcase) return; // vitrin ya da menü tanıtımı bölünmesin
    this.resetLook();
    this.snap = true;
  }

  /** Vitrin modunu aç/kapat (F / Esc) */
  setShowcase(on: boolean) {
    if (this.showcase === on) return;
    this.showcase = on;
    if (on) {
      this.showcaseAngle = this.mode === 0 ? this.orbit : 0;
      this.mouseActive = false;
      this.mouseTimer = 0;
    } else {
      this.resetLook();
    }
  }

  /** Menüdeki araba tanıtımı: kamera arabanın çevresinde döner. Açı verilmezse kaldığı yerden sürer. */
  preview(mounts: CarConfig['cameras'], angle = this.showcaseAngle) {
    this.mounts = mounts;
    this.resetLook();
    this.showcase = true;
    this.orbit = this.showcaseAngle = angle;
    this.snap = true;
  }

  /** C, 1/2/3 ve R sonrası bakış açısını sıfırla */
  resetLook() {
    this.orbit = 0;
    this.heroBlend = 0;
    this.mouseBlend = 0;
    this.mouseActive = false;
    this.mouseTimer = 0;
    this.mouseYaw = 0;
    this.mousePitch = LOOK.mouseDefaultPitch;
    this.mouseDist = this.mounts.chase.distance;
    this.headYaw = 0;
    this.headPitch = 0;
    this.insideMouseYaw = 0;
    this.insideMousePitch = 0;
    this.obstacleActive = false;
  }

  /** Reset sonrası kamerayı arabanın arkasına ışınla */
  jump() {
    this.resetLook();
    this.snap = true;
  }

  update(
    dt: number,
    pos: Vector3,
    rot: Quaternion,
    speed: number,
    groundAt: (x: number, z: number) => number,
    look: LookInput = IDLE_LOOK,
  ) {
    const cam = this.camera;
    this.fwd.set(0, 0, 1).applyQuaternion(rot);
    const useChase = this.mode === 0 || this.showcase;
    let fov: number;

    if (useChase) {
      fov = this.updateChase(dt, pos, speed, groundAt, look);
    } else {
      fov = this.updateInside(dt, pos, rot, look);
    }

    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    if (this.shake > 0 && !this.showcase) {
      // Yalnızca açı oynar: kamera yeri sabit kalsın ki rakip seslerinin Doppler'i bozulmasın
      const t = (this.shakeTime += dt), k = this.shake * LOOK.shakeAngle;
      cam.rotateX(k * (Math.sin(t * 59) + 0.5 * Math.sin(t * 97)));
      cam.rotateY(k * 0.6 * Math.sin(t * 43));
      cam.rotateZ(k * 0.9 * Math.sin(t * 73));
    }
    this.snap = false;
  }

  private updateChase(
    dt: number,
    pos: Vector3,
    speed: number,
    groundAt: (x: number, z: number) => number,
    look: LookInput,
  ): number {
    const cam = this.camera;
    const heading = Math.atan2(this.fwd.x, this.fwd.z);
    const yawDelta = wrapAngle(heading - this.yaw);
    this.yaw = wrapAngle(this.yaw + (this.snap ? yawDelta : yawDelta * (1 - Math.exp(-4.5 * dt))));
    this.speedZoom = this.snap ? 0 : MathUtils.damp(this.speedZoom, Math.min(1, Math.abs(speed) / 38), 3, dt);

    const keyTarget = this.resolveChaseKeyOrbit(look);
    const hasKeyLook = keyTarget !== null;

    // --- Vitrin modu (F): 20 saniyede bir tam tur ---
    if (this.showcase) {
      this.showcaseAngle = wrapAngle(this.showcaseAngle + ((Math.PI * 2) / LOOK.showcasePeriod) * dt);
      if (look.dragging && (look.dragX !== 0 || look.dragY !== 0)) {
        this.showcaseAngle = wrapAngle(this.showcaseAngle + look.dragX * LOOK.mouseSensitivity);
        this.mousePitch = MathUtils.clamp(
          this.mousePitch + look.dragY * LOOK.mouseSensitivity,
          LOOK.mousePitchMin,
          LOOK.mousePitchMax,
        );
      }
      if (look.wheel !== 0) {
        this.mouseDist = MathUtils.clamp(this.mouseDist + look.wheel * LOOK.wheelStep, LOOK.wheelMinDist, LOOK.wheelMaxDist);
      }
      const dOrbit = shortestDelta(this.orbit, this.showcaseAngle);
      this.orbit = wrapAngle(this.orbit + (this.snap ? dOrbit : MathUtils.damp(0, dOrbit, LOOK.turnLambda, dt)));

      // Dikey ekranda araba enine sığsın diye geri çekil
      const fit = Math.max(1, Math.min(1.8, 1 / cam.aspect));
      const dist = (this.mouseDist !== this.mounts.chase.distance ? this.mouseDist : LOOK.showcaseDistance) * fit;
      const pitch = this.mousePitch !== LOOK.mouseDefaultPitch
        ? this.mousePitch
        : Math.asin(MathUtils.clamp((LOOK.showcaseHeight - LOOK.heroTargetY) / dist, -0.9, 0.9));

      this.target.set(pos.x, pos.y + LOOK.heroTargetY, pos.z);
      const angle = this.yaw + this.orbit;
      const horiz = Math.cos(pitch) * dist;
      const vert = Math.sin(pitch) * dist;
      cam.position.set(
        this.target.x - Math.sin(angle) * horiz,
        this.target.y + vert,
        this.target.z - Math.cos(angle) * horiz,
      );
      this.applyGroundAndObstacles(dt, pos, groundAt);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.target);
      return MathUtils.damp(cam.fov, LOOK.showcaseFov, LOOK.frameLambda, dt);
    }

    // --- Fare sürükleme & tekerlek ---
    const movedMouse = look.dragging && (look.dragX !== 0 || look.dragY !== 0);
    if (movedMouse || look.wheel !== 0) {
      if (!this.mouseActive) {
        this.mouseYaw = this.orbit;
        const baseD = this.mounts.chase.distance + this.speedZoom * 0.9;
        this.mouseDist = MathUtils.clamp(baseD, LOOK.wheelMinDist, LOOK.wheelMaxDist);
        this.mousePitch = MathUtils.clamp(
          Math.asin(MathUtils.clamp((this.mounts.chase.height - LOOK.heroTargetY) / this.mouseDist, -0.5, 0.9)),
          LOOK.mousePitchMin,
          LOOK.mousePitchMax,
        );
      }
      this.mouseActive = true;
      this.mouseTimer = LOOK.mouseReturnDelay;
      if (movedMouse) {
        this.mouseYaw = wrapAngle(this.mouseYaw + look.dragX * LOOK.mouseSensitivity);
        this.mousePitch = MathUtils.clamp(
          this.mousePitch + look.dragY * LOOK.mouseSensitivity,
          LOOK.mousePitchMin,
          LOOK.mousePitchMax,
        );
      }
      if (look.wheel !== 0) {
        this.mouseDist = MathUtils.clamp(
          this.mouseDist + look.wheel * LOOK.wheelStep,
          LOOK.wheelMinDist,
          LOOK.wheelMaxDist,
        );
      }
    } else if (look.dragging && this.mouseActive) {
      this.mouseTimer = LOOK.mouseReturnDelay;
    } else if (this.mouseActive) {
      this.mouseTimer -= dt;
      if (this.mouseTimer <= 0) {
        this.mouseActive = false;
        this.mouseTimer = 0;
      }
    }

    // Tuşla bakış, fare dönüşünü önceler
    if (hasKeyLook) {
      this.mouseActive = false;
      this.mouseTimer = 0;
    }

    const desiredOrbit = hasKeyLook ? keyTarget : this.mouseActive ? this.mouseYaw : 0;
    const orbitLambda = hasKeyLook || this.mouseActive ? LOOK.turnLambda : LOOK.returnLambda;
    const orbitDelta = shortestDelta(this.orbit, desiredOrbit);
    if (this.snap) {
      this.orbit = desiredOrbit;
    } else if (look.dragging && this.mouseActive) {
      // Sürüklerken doğrudan ama pürüzsüz tepki
      this.orbit = wrapAngle(this.orbit + MathUtils.damp(0, orbitDelta, 24, dt));
    } else {
      this.orbit = wrapAngle(this.orbit + MathUtils.damp(0, orbitDelta, orbitLambda, dt));
    }

    const blendLambda = hasKeyLook || this.mouseActive ? LOOK.turnLambda : LOOK.returnLambda;
    this.heroBlend = this.snap ? (hasKeyLook ? 1 : 0) : MathUtils.damp(this.heroBlend, hasKeyLook ? 1 : 0, blendLambda, dt);
    this.mouseBlend = this.snap ? (this.mouseActive ? 1 : 0) : MathUtils.damp(this.mouseBlend, this.mouseActive ? 1 : 0, blendLambda, dt);

    const { distance, height } = this.mounts.chase;
    const baseDist = distance + this.speedZoom * 0.9;
    const baseFov = 52 + this.speedZoom * 14;

    // Normal takip <-> kahraman yan/ön kadrajı
    const keyDist = MathUtils.lerp(baseDist, LOOK.heroDistance, this.heroBlend);
    const keyHeight = MathUtils.lerp(height, LOOK.heroHeight, this.heroBlend);
    const keyFov = MathUtils.lerp(baseFov, LOOK.heroFov, this.heroBlend);

    // Hedef: normal takipte hafif önde, yan/ön/fare bakışında arabanın tam ortası
    const centerMix = Math.max(this.heroBlend, this.mouseBlend);
    const lookAhead = 1.2 * (1 - centerMix);
    const targetY = MathUtils.lerp(0.95, LOOK.heroTargetY, centerMix);
    this.target.set(
      pos.x + this.fwd.x * lookAhead,
      pos.y + targetY,
      pos.z + this.fwd.z * lookAhead,
    );

    const angle = this.yaw + this.orbit;
    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);

    // Fare serbest yörüngesi aktifse küresel açı + tekerlek mesafesini yumuşakça harmanla
    const horizKey = keyDist;
    const heightKey = keyHeight;
    const horizMouse = Math.cos(this.mousePitch) * this.mouseDist;
    const heightMouse = LOOK.heroTargetY + Math.sin(this.mousePitch) * this.mouseDist;

    const horiz = MathUtils.lerp(horizKey, horizMouse, this.mouseBlend);
    const camY = pos.y + MathUtils.lerp(heightKey, heightMouse, this.mouseBlend);

    cam.position.set(
      pos.x - sinA * horiz,
      camY,
      pos.z - cosA * horiz,
    );

    this.applyGroundAndObstacles(dt, pos, groundAt);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.target);
    return MathUtils.lerp(keyFov, 52, this.mouseBlend);
  }

  private updateInside(dt: number, pos: Vector3, rot: Quaternion, look: LookInput): number {
    const cam = this.camera;
    const m = (this.mode === COCKPIT && this.mounts.cockpit) || this.mounts.hood;

    // Z: 75° sol (+Y), X: 75° sağ (-Y), V: 150° arka (sağ omuzdan arka cama; Z+V sol omuzdan)
    let keyYaw: number | null = null;
    if (look.front) {
      keyYaw = look.left && !look.right ? LOOK.insideBackAngle : -LOOK.insideBackAngle;
    } else if (look.left && !look.right) {
      keyYaw = LOOK.insideSideAngle;
    } else if (look.right && !look.left) {
      keyYaw = -LOOK.insideSideAngle;
    }

    const movedMouse = look.dragging && (look.dragX !== 0 || look.dragY !== 0);
    if (movedMouse) {
      this.mouseActive = true;
      this.mouseTimer = LOOK.mouseReturnDelay;
      this.insideMouseYaw = wrapAngle(this.insideMouseYaw - look.dragX * LOOK.mouseSensitivity);
      this.insideMousePitch = MathUtils.clamp(
        this.insideMousePitch - look.dragY * LOOK.mouseSensitivity,
        LOOK.insidePitchMin,
        LOOK.insidePitchMax,
      );
    } else if (look.dragging && this.mouseActive) {
      this.mouseTimer = LOOK.mouseReturnDelay;
    } else if (this.mouseActive) {
      this.mouseTimer -= dt;
      if (this.mouseTimer <= 0) {
        this.mouseActive = false;
        this.mouseTimer = 0;
        this.insideMouseYaw = 0;
        this.insideMousePitch = 0;
      }
    }

    if (keyYaw !== null) {
      this.mouseActive = false;
      this.mouseTimer = 0;
      this.insideMouseYaw = 0;
      this.insideMousePitch = 0;
    }

    const targetYaw = keyYaw !== null ? keyYaw : this.mouseActive ? this.insideMouseYaw : 0;
    const targetPitch = keyYaw !== null ? 0 : this.mouseActive ? this.insideMousePitch : 0;
    const lambda = keyYaw !== null || this.mouseActive ? LOOK.turnLambda : LOOK.returnLambda;

    const dYaw = shortestDelta(this.headYaw, targetYaw);
    if (this.snap) {
      this.headYaw = targetYaw;
      this.headPitch = targetPitch;
    } else if (look.dragging && this.mouseActive) {
      this.headYaw = wrapAngle(this.headYaw + MathUtils.damp(0, dYaw, 24, dt));
      this.headPitch = MathUtils.damp(this.headPitch, targetPitch, 24, dt);
    } else {
      this.headYaw = wrapAngle(this.headYaw + MathUtils.damp(0, dYaw, lambda, dt));
      this.headPitch = MathUtils.damp(this.headPitch, targetPitch, lambda, dt);
    }

    // Kamera yerinden oynamaz, yalnızca kendi göz noktasından döner
    cam.up.set(0, 1, 0).applyQuaternion(rot);
    this.eyePos.set(...m.eye);
    cam.position.copy(this.eyePos).applyQuaternion(rot).add(pos);

    this.localDir.set(m.look[0] - m.eye[0], m.look[1] - m.eye[1], m.look[2] - m.eye[2]).normalize();
    if (Math.abs(this.headPitch) > 1e-4) {
      this.localDir.applyAxisAngle(this.leftAxis, -this.headPitch);
    }
    if (Math.abs(this.headYaw) > 1e-4) {
      this.localDir.applyAxisAngle(this.upAxis, this.headYaw);
    }
    this.target.copy(this.localDir).multiplyScalar(10).add(this.eyePos).applyQuaternion(rot).add(pos);
    cam.lookAt(this.target);
    return m.fov;
  }

  private resolveChaseKeyOrbit(look: LookInput): number | null {
    const l = look.left, r = look.right, f = look.front;
    if (f) {
      if (l && !r) return LOOK.chaseFrontLeft;
      if (r && !l) return LOOK.chaseFrontRight;
      return LOOK.chaseFront;
    }
    if (l && !r) return LOOK.chaseLeft;
    if (r && !l) return LOOK.chaseRight;
    return null;
  }

  /** Zemin koruması + Rapier ışınıyla bariyer/ağaç içinden geçmeyi önleme (arabalar hariç) */
  private applyGroundAndObstacles(dt: number, pos: Vector3, groundAt: (x: number, z: number) => number) {
    const cam = this.camera;
    cam.position.y = Math.max(cam.position.y, groundAt(cam.position.x, cam.position.z) + LOOK.groundClearance);

    if (!this.physics) return;

    this.anchor.set(pos.x, pos.y + LOOK.rayOriginY, pos.z);
    this.rayDir.subVectors(cam.position, this.anchor);
    const desiredDist = this.rayDir.length();
    if (desiredDist < 0.2) return;
    this.rayDir.multiplyScalar(1 / desiredDist);

    // Merkez + sol/sağ kenar ışınları: ince ağaç gövdesi ya da bariyer ucunu da yakala
    this.sideVec.set(-this.rayDir.z, 0, this.rayDir.x);
    const sideLen = this.sideVec.length();
    if (sideLen > 1e-4) this.sideVec.multiplyScalar(LOOK.obstacleSideSpread / sideLen);
    else this.sideVec.set(0, 0, 0);

    const maxToi = desiredDist + LOOK.obstacleMargin;
    let closest = desiredDist;
    let hitAny = false;

    for (const s of [0, -1, 1]) {
      const ox = this.anchor.x + this.sideVec.x * s;
      const oy = this.anchor.y;
      const oz = this.anchor.z + this.sideVec.z * s;
      this.ray.origin.x = ox;
      this.ray.origin.y = oy;
      this.ray.origin.z = oz;
      this.ray.dir.x = this.rayDir.x;
      this.ray.dir.y = this.rayDir.y;
      this.ray.dir.z = this.rayDir.z;

      const hit = this.physics.castRay(this.ray, maxToi, true, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC);
      if (hit && hit.timeOfImpact < maxToi) {
        const safe = Math.max(LOOK.obstacleMinDist, hit.timeOfImpact - LOOK.obstacleMargin);
        if (safe < closest) {
          closest = safe;
          hitAny = true;
        }
      }
    }

    if (hitAny) {
      // Engel yaklaşırsa anında öne çek (asla içine girme), uzaklaşırsa yumuşakça açıl
      if (!this.obstacleActive || closest < this.obstacleDist || this.snap) {
        this.obstacleDist = closest;
      } else {
        this.obstacleDist = MathUtils.damp(this.obstacleDist, closest, LOOK.obstacleRecoverLambda, dt);
      }
      this.obstacleActive = true;
    } else if (this.obstacleActive) {
      // Engel geçilince yumuşakça geri açıl
      this.obstacleDist = this.snap ? desiredDist : MathUtils.damp(this.obstacleDist, desiredDist, LOOK.obstacleRecoverLambda, dt);
      if (desiredDist - this.obstacleDist < 0.02) {
        this.obstacleActive = false;
      }
    }

    if (this.obstacleActive && this.obstacleDist < desiredDist) {
      cam.position.copy(this.anchor).addScaledVector(this.rayDir, this.obstacleDist);
      cam.position.y = Math.max(cam.position.y, groundAt(cam.position.x, cam.position.z) + LOOK.groundClearance);
    }
  }
}
