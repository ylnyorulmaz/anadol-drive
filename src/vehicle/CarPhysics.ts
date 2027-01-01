import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import type { CarConfig } from '../carsConfig';
import { Drivetrain } from './Drivetrain';

export const PHYSICS_DT = 1 / 120;

/**
 * Araç ekseni: +Z ileri, +X sol, +Y yukarı. Orijin: dingillerin ortası, yer seviyesi.
 * Tekerlek sırası: FL, FR, RL, RR.
 */
export interface WheelLayout {
  center: Vector3;
  radius: number;
}

export interface DriveInput {
  throttle: number; // 0..1  (W)
  brake: number; // 0..1  (S; otomatikte dururken geri vites)
  steer: number; // -1..1, + = sola
  handbrake: boolean;
}

const G = 9.81;
/** Toprak ve çimendeki tümseklerin yumuşak yayda hissedilen yarı yüksekliği (m) ve direksiyonu sağa sola çekme açısı (rad) */
const BUMP = 0.065, TUG = 0.06;
/** Arazinin verilen noktadaki pürüzü, -1..1 */
const bump = (x: number, z: number) => (Math.sin(x * 0.9 + z * 0.5) + Math.sin(z * 0.8 - x * 0.6 + 2) + Math.sin(x * 2.1 - z * 1.7)) / 3;
/** Gövdenin zemine ve bariyere sürtünmesi: normalde ve takla atarken */
const BODY_FRICTION = 0.25, ROLL_FRICTION = 0.9;
/** İki pedal da boşken lastiğin sessizce taşıdığı ek kayma (m/s): gazı kesince viraj izi ve dumanı fren gibi görünmesin */
const COAST_SLACK = 2.5;
/**
 * Çimde tam gaz. Klavyede yarım gaz yok; fazla güç patinaja gidip tutunmayı da yiyince araba yokuşta çakılı kalıyordu.
 * `loss`: patinajın tutunmadan yediği en büyük pay (karesi); asfaltta 0.8. `bite`: çekiş, kalan tutunmanın en çok bu
 * katı olur, fazlası yalnız görünürde patinajdır. Rapier boyuna kuvveti yarım sayar, 2'de tekerlek bırakır.
 * Yüksek hızda motor bu sınıra ulaşmaz, yani çimdeki son hız değişmez.
 */
const GRASS = { loss: 0.5, bite: 1.8 };
const spot = new Vector3();
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class CarPhysics {
  readonly body: RAPIER.RigidBody;
  readonly vehicle: RAPIER.DynamicRayCastVehicleController;
  readonly drivetrain: Drivetrain;

  /** Görsel taraf bunları okur */
  readonly spin = [0, 0, 0, 0];
  readonly suspension = [0, 0, 0, 0];
  /** Tekerleğin bastığı yer: 0 havada, 1 asfalt, 2 çim/toprak */
  readonly surface = [0, 0, 0, 0];
  /** Lastiğin zemine sürtünme hızı (m/s); tutunurken 0. Duman, toz ve iz bundan çıkar, sürüşü etkilemez. */
  readonly slide = [0, 0, 0, 0];
  /** 1 = gaz da fren de boş, araba kendi kendine yavaşlıyor; pedala basıldıkça 0'a iner. Yalnız efektler okur. */
  coasting = 0;
  steerAngle = 0;
  /** Bu hızda direksiyonun açabileceği en büyük açı */
  steerLimit = 0.5;
  braking = false;
  /** Yere basan tekerlek sayısı */
  grounded = 0;
  /** İleri hız (m/s, geri giderken negatif) */
  speed = 0;
  /** Zangırdama şiddeti (0..1), yüksek hızdan ya da bozuk zeminden; görüntü ve ses okur */
  shake = 0;
  /** Toprağın, çimenin arabayı dövme şiddeti (0..1): basan tekerlek sayısı ve hızla artar */
  rough = 0;
  /** Sürüş saati (s): titreşimin fazı */
  clock = 0;
  /** 1 = dik, 0 = yan yatmış, -1 = tavan üstünde */
  upright = 1;

  /** Takla salınımı: yumuşatılmış yanal yük (G), son savrulduğu yan, o yandan beri geçen süre ve birikmiş savrulma */
  private latG = 0;
  private swingSide = 0;
  private sinceSwing = 9;
  private swing = 0;
  /** Yük az önce öbür yana geçti, sertliğine bakılıyor */
  private thrown = false;
  private tipping = false;
  /** Yan kayan arabanın kenar lastikleri toprağa ne kadar gömüldü (0..1) ve takılıp devrilmeye başladı mı */
  private dig = 0;
  private tripped = false;

  private _slipAngle = 0;
  private _wheelSpin = 0;
  private _locked = false;
  private _grassRatio = 0;

  /** Yanal kayma açısı (rad) — ses sentezi için salt-okunur */
  get slipAngle() {
    return this._slipAngle;
  }

  /** Çekiş tekerleği patinaj oranı (0..1) — ses sentezi için salt-okunur */
  get wheelSpin() {
    return this._wheelSpin;
  }

  /** El freniyle arka tekerlekler kilitli mi — ses sentezi için salt-okunur */
  get locked() {
    return this._locked;
  }

  /** Çim/toprak üstündeki tekerlek oranı (0..1) — ses sentezi için salt-okunur */
  get grassRatio() {
    return this._grassRatio;
  }

  readonly connectionY: number[];
  private steerInput = 0;
  private readonly bumpHeight: number;
  readonly wheelbase: number;
  private readonly fwd = new Vector3();
  private readonly left = new Vector3();
  private readonly q = new Quaternion();

  constructor(
    private world: RAPIER.World,
    readonly cfg: CarConfig,
    readonly wheels: WheelLayout[],
    /** Çim/toprak collider'ları: buralarda tutunma düşer */
    private offroad: Set<number>,
    /** Bordür collider'ları: yan yan çarpan lastik takılır */
    private kerbs: Set<number>,
  ) {
    const S = cfg.suspension;
    this.bumpHeight = BUMP * Math.sqrt(25 / S.stiffness); // sert yay aynı tümsekte daha çok sarsılır, havaya fırlamasın
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setCanSleep(false)
        .setCcdEnabled(true)
        .setAngularDamping(0.15)
        .setAdditionalMassProperties(
          cfg.mass, { x: 0, y: cfg.comHeight, z: cfg.comForward }, cfg.inertia, { x: 0, y: 0, z: 0, w: 1 },
        ),
    );
    // Kütle yukarıda verildiği için collider yoğunluğu 0.
    const R = 0.1;
    for (const { center, half } of cfg.colliders) {
      const c = RAPIER.ColliderDesc.roundCuboid(half[0] - R, half[1] - R, half[2] - R, R).setTranslation(...center);
      world.createCollider(c.setDensity(0).setFriction(BODY_FRICTION).setRestitution(0.1), this.body);
    }

    const zF = (wheels[0].center.z + wheels[1].center.z) / 2, zR = (wheels[2].center.z + wheels[3].center.z) / 2;
    this.wheelbase = zF - zR;

    const driven = cfg.drivetrain === 'FWD' ? 0 : 2;
    this.drivetrain = new Drivetrain(cfg, wheels[driven].radius);

    this.vehicle = world.createVehicleController(this.body);
    this.vehicle.indexUpAxis = 1;
    this.vehicle.setIndexForwardAxis = 2;

    this.connectionY = wheels.map((w, i) => {
      // Yaylar arabanın ağırlığıyla çökünce tekerlekler tam modeldeki yerinde dursun.
      const share = i < 2 ? (cfg.comForward - zR) / this.wheelbase : (zF - cfg.comForward) / this.wheelbase;
      const sag = (G * share) / (2 * S.stiffness);
      const y = w.center.y + S.restLength - sag;
      this.vehicle.addWheel(
        { x: w.center.x, y, z: w.center.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, S.restLength, w.radius,
      );
      this.vehicle.setWheelSuspensionStiffness(i, S.stiffness);
      this.vehicle.setWheelSuspensionCompression(i, S.compression);
      this.vehicle.setWheelSuspensionRelaxation(i, S.relaxation);
      this.vehicle.setWheelMaxSuspensionTravel(i, S.travel);
      this.vehicle.setWheelMaxSuspensionForce(i, S.maxForce);
      this.suspension[i] = S.restLength - sag;
      return y;
    });
  }

  /** Araç değişiminde: önceki arabanın yeri, yönü ve hızıyla devam et. */
  takeOver(other: CarPhysics) {
    const p = other.body.translation();
    this.body.setTranslation({ x: p.x, y: p.y + 0.03, z: p.z }, true);
    this.body.setRotation(other.body.rotation(), true);
    this.body.setLinvel(other.body.linvel(), true);
    this.body.setAngvel(other.body.angvel(), true);
    this.drivetrain.mode = other.drivetrain.mode;
    this.drivetrain.gear = Math.min(other.drivetrain.gear, this.drivetrain.topGear);
  }

  reset(position: Vector3, heading: Vector3) {
    const yaw = Math.atan2(heading.x, heading.z);
    this.body.setTranslation({ x: position.x, y: position.y + 0.12, z: position.z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steerInput = this.steerAngle = this.speed = this.coasting = 0;
    this._slipAngle = this._wheelSpin = this._grassRatio = 0;
    this._locked = false;
    this.shake = this.rough = this.latG = this.swingSide = this.swing = 0;
    this.sinceSwing = 9;
    this.thrown = this.tipping = false;
    this.dig = 0;
    this.setTripped(false);
    this.upright = 1;
    this.surface.fill(0);
    this.slide.fill(0);
    this.drivetrain.reset();
  }

  /** world.step()'ten hemen önce, her fizik adımında bir kez çağrılır. */
  step(input: DriveInput) {
    const dt = PHYSICS_DT;
    const { body, vehicle, fwd, left, cfg } = this;
    const { tyres: T, steering: S, brakes: B } = cfg;

    const r = body.rotation();
    this.q.set(r.x, r.y, r.z, r.w);
    fwd.set(0, 0, 1).applyQuaternion(this.q);
    left.set(1, 0, 0).applyQuaternion(this.q);
    const v = body.linvel();
    const vLong = v.x * fwd.x + v.y * fwd.y + v.z * fwd.z;
    const vLat = v.x * left.x + v.y * left.y + v.z * left.z;
    const speedAbs = Math.abs(vLong);
    this.speed = vLong;
    this.clock += dt;
    this.upright = 1 - 2 * (r.x * r.x + r.z * r.z);

    // --- Direksiyon: hız arttıkça yalnızca lastiğin taşıyabileceği açıya izin ver
    const rate = Math.abs(input.steer) < 0.01 || input.steer * this.steerInput < 0 ? S.returnRate : S.turnRate;
    const heavy = S.parkingRate + (1 - S.parkingRate) * Math.min(1, speedAbs / 10);
    this.steerInput += clamp(input.steer - this.steerInput, -rate * heavy * dt, rate * heavy * dt);
    const limit = Math.min(S.maxAngle, (1.35 * this.wheelbase * T.gripFront * G) / Math.max(1, vLong * vLong) + 0.18);
    this.steerLimit = limit;
    const slip = vLong > 5 ? Math.atan2(vLat, vLong) : 0;
    // Otomatik kontra yalnızca gerçek arka savrulmada (>8°) devreye girsin; normal viraj girişini söndürmesin
    const yawRate = body.angvel().y;
    const oversteerSlip = slip * yawRate < 0 ? Math.sign(slip) * Math.max(0, Math.abs(slip) - 0.14) : 0;
    // Zangırdayan araba düz gitmez, direksiyon elde hafif gezinir
    const rattle = clamp((vLong * 3.6 - cfg.shake.from) / (cfg.shake.full - cfg.shake.from), 0, 1) * (this.grounded / 4);
    // Yoldan çıkınca zemin direksiyonu elden almaya çalışır; yavaşlayınca diner, yola dönülebilir
    const ground = clamp((Math.hypot(vLong, vLat) - 3) / 15, 0, 1);
    this.rough += (this._grassRatio * ground - this.rough) * Math.min(1, dt * 10);
    this.shake = Math.max(rattle, this.rough * 0.9);
    const wander =
      rattle * 0.004 * (Math.sin(this.clock * 13) + 0.6 * Math.sin(this.clock * 47)) +
      this.rough * TUG * (Math.sin(this.clock * 5.3) + 0.7 * Math.sin(this.clock * 9.1) + 0.4 * Math.sin(this.clock * 23)) / 1.5;
    this.steerAngle = clamp(this.steerInput * limit + oversteerSlip * S.counterSteer + wander, -S.maxAngle, S.maxAngle);

    // --- Pedallar ve vites. Otomatikte S dururken geri vitese geçirir; manuelde vitesi oyuncu seçer.
    const gears = this.drivetrain;
    let throttle = input.throttle, brake = input.brake * B.force;
    if (gears.mode === 'auto') {
      if (gears.gear > 0 && input.brake > 0 && input.throttle === 0 && vLong < 0.5) gears.gear = -1;
      else if (gears.gear < 0 && input.throttle > 0 && vLong > -0.5) gears.gear = 1;
      if (gears.gear < 0) {
        throttle = input.throttle > 0 || vLong < -cfg.gearbox.maxReverseSpeed ? 0 : input.brake;
        brake = input.throttle * B.force;
      }
    }
    const { drive, engineBrake } = gears.step(input.handbrake && cfg.drivetrain === 'RWD' ? 0 : throttle, vLong, dt);
    this.braking = brake > 0;
    // Pedala basılmıyorken: motor freni, neredeyse duruyorsa sabit tut (yokuşta kaymasın)
    const coast = throttle === 0 && brake === 0 && speedAbs < 0.4 ? 1500 : engineBrake;

    this.coasting = input.handbrake ? 0 : clamp(1 - 4 * Math.max(input.throttle, input.brake), 0, 1);

    const drivesFront = cfg.drivetrain === 'FWD';
    const at = body.translation();
    let grounded = 0, grass = 0, sideForce = 0, maxSpin = 0;
    const slideSide = Math.sign(vLat);
    const caught: number[] = []; // kaydığı yandaki, toprağa ya da bordüre basan tekerlekler
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const contact = vehicle.wheelIsInContact(i);
      const under = contact ? vehicle.wheelGroundObject(i) : null;
      const onGrass = under !== null && this.offroad.has(under.handle);
      if (contact) grounded++;
      if (onGrass) grass++;
      if ((onGrass || (under !== null && this.kerbs.has(under.handle))) && this.wheels[i].center.x * slideSide > 0) caught.push(i);
      // Tümsekler: çizilen zemin düz, yayın boyu oynar; gövde zıplar, lastiğin yere basışı değişir
      const { x: wx, z: wz } = this.wheels[i].center;
      const rise = onGrass ? this.bumpHeight * ground * bump(at.x + left.x * wx + fwd.x * wz, at.z + left.z * wx + fwd.z * wz) : 0;
      vehicle.setWheelSuspensionRestLength(i, cfg.suspension.restLength + rise);
      sideForce += (vehicle.wheelSideImpulse(i) ?? 0) / dt;

      // Rapier normalde yanal hızı anında sıfırlar. Sertliği hıza göre ölçekleyince
      // yanal kuvvet kayma açısıyla orantılı olur, yani gerçek lastik gibi esner.
      const cornering = front ? T.corneringFront : T.corneringRear;
      vehicle.setWheelSideFrictionStiffness(i, clamp((cornering * dt) / (Math.max(speedAbs, 1.5) * (cfg.mass / 2)), 0.005, 0.5));

      const driven = front === drivesFront;
      const locked = !front && input.handbrake;
      let grip = front ? T.gripFront : T.gripRear;
      if (onGrass) grip *= T.grassGrip;
      if (locked && speedAbs > 1) grip *= T.handbrakeGrip;

      // Sürtünme dairesi: çekişe harcanan tutunma yanal tutunmadan eksilir.
      // Gaz arkadan itişte kıçı, önden çekişte burnu dışarı kaydırır.
      let engine = !driven || locked ? 0 : drive / 2;
      const load = Math.max(500, vehicle.wheelSuspensionForce(i) ?? 0);
      const demand = Math.abs(engine) / (grip * load);
      if (engine !== 0) grip *= Math.sqrt(1 - Math.min(onGrass ? GRASS.loss : 0.8, (demand * T.powerSlide) ** 2));
      if (onGrass) engine = clamp(engine, -GRASS.bite * grip * load, GRASS.bite * grip * load);
      vehicle.setWheelFrictionSlip(i, grip);

      const pedalForce = (brake * (front ? B.biasFront : 1 - B.biasFront)) / 2;
      const brakeForce = pedalForce + (driven ? coast / 2 : 0) + (locked ? B.handbrake / 2 : 0);
      vehicle.setWheelEngineForce(i, engine);
      vehicle.setWheelBrake(i, brakeForce * dt); // Rapier'de fren, adım başına impulstur
      if (front) vehicle.setWheelSteering(i, this.steerAngle);

      const patinaj = demand > 1 ? Math.min(6, (demand - 1) * 12) * Math.sign(engine) : 0;
      if (contact && driven && engine !== 0 && demand > 1) {
        maxSpin = Math.max(maxSpin, clamp((demand - 1) * 1.4, 0, 1));
      }
      this.surface[i] = contact ? (onGrass ? 2 : 1) : 0;
      this.slide[i] = 0;
      if (contact) {
        const x = wx, z = wz, turn = front ? this.steerAngle : 0;
        const along = vLong - yawRate * x, across = vLat + yawRate * z;
        const roll = Math.abs(along * Math.cos(turn) + across * Math.sin(turn));
        const side = Math.abs(across * Math.cos(turn) - along * Math.sin(turn));
        // Yanda: lastiğin esneyerek taşıdığı açının üstü. Boyda: kilit, patinaj ya da tutunma sınırına dayanan fren (ABS yok).
        // Motor freni sayılmaz: virajda yükü boşalan iç tekerlek gazı kesince fren izi bırakıyordu.
        const scrub = Math.max(0, side - ((grip * load) / cornering) * Math.max(speedAbs, 1.5) - COAST_SLACK * this.coasting);
        const drag = locked ? roll : Math.max(Math.abs(patinaj), 0.35 * roll * clamp((pedalForce / (grip * load) - 0.55) / 0.35, 0, 1));
        this.slide[i] = Math.hypot(scrub, drag);
      }
      const rolling = locked && contact ? 0 : (vLong + patinaj) / this.wheels[i].radius;
      this.spin[i] = (this.spin[i] + rolling * dt) % (Math.PI * 2);
    }

    this.grounded = grounded;
    this._slipAngle = Math.hypot(vLong, vLat) > 1.2 ? Math.atan2(vLat, Math.max(Math.abs(vLong), 0.5)) : 0;
    this._wheelSpin = maxSpin;
    this._locked = input.handbrake;
    this._grassRatio = grass / 4;

    // --- Hava ve yuvarlanma direnci
    const vMag = Math.hypot(v.x, v.y, v.z);
    if (vMag > 0.3) {
      const resist = cfg.resistance.drag * vMag * vMag + (grounded / 4) * cfg.resistance.rolling + (grass / 4) * cfg.resistance.grass;
      const j = Math.min((resist * dt) / vMag, cfg.mass * 0.5);
      body.applyImpulse({ x: -v.x * j, y: -v.y * j, z: -v.z * j }, true);
    }

    // --- Gövde yatması: Rapier yanal kuvveti kütle merkezine yakın uygular (devrilmeyi önlemek için).
    // Eksik kalan momenti geri ekliyoruz; yumuşak yaylar arabayı virajın dışına yatırıyor.
    const tipping = this.updateSwing(sideForce, speedAbs, dt);
    const maxSide = tipping ? 12000 : 8000;
    const lever = cfg.suspension.bodyRoll + (tipping ? cfg.rollover.lift : 0);
    const roll = clamp(sideForce, -maxSide, maxSide) * cfg.comHeight * lever * dt;
    if (grounded >= 2) body.applyTorqueImpulse({ x: fwd.x * roll, y: fwd.y * roll, z: fwd.z * roll }, true);

    this.updateTrip(caught, v, dt);

    // --- Denge desteği: tekerlekler yerden kesilince yan yatmayı toparlar (tek yanı rampaya çıkma gibi)
    if (!tipping && !this.tripped && grounded <= 2 && left.y > -0.9 && left.y < 0.9 && this.q.x ** 2 + this.q.z ** 2 < 0.35) {
      const w = body.angvel();
      const rollRate = w.x * fwd.x + w.y * fwd.y + w.z * fwd.z;
      const j = (-left.y * 45 - rollRate * 7) * cfg.inertia.z * dt;
      body.applyTorqueImpulse({ x: fwd.x * j, y: fwd.y * j, z: fwd.z * j }, true);
    }

    // --- Drift desteği: açı fazla büyüyünce savrulmayı yumuşatır, spin yerine yanlama sürer
    const excess = Math.abs(slip) - S.maxDriftAngle;
    const spinRate = body.angvel().y;
    if (excess > 0 && grounded >= 2 && slip * spinRate < 0) {
      body.applyTorqueImpulse({ x: 0, y: -spinRate * cfg.inertia.y * Math.min(1, excess * 4) * 6 * dt, z: 0 }, true);
    }

    // Tekerlek ışınları yalnızca zemini görsün; başka arabanın üstüne tırmanmasın
    vehicle.updateVehicle(dt, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC);

    for (let i = 0; i < 4; i++) {
      this.suspension[i] = vehicle.wheelSuspensionLength(i) ?? cfg.suspension.restLength;
    }
  }

  /**
   * Sert zikzakta gövdenin salınımını biriktirir. Yük bir yandan öbürüne hızla geçtikçe artar, düz gidince söner.
   * true: denge koptu, direksiyonu toplamayan takla atar.
   */
  private updateSwing(sideForce: number, speedAbs: number, dt: number): boolean {
    const R = this.cfg.rollover;
    this.latG += (sideForce / (this.cfg.mass * G) - this.latG) * Math.min(1, dt * 12);
    this.sinceSwing += dt;
    this.swing *= Math.exp(-dt / 2.5);
    const load = Math.abs(this.latG);
    if (load > R.minG) {
      const side = Math.sign(this.latG);
      if (side !== this.swingSide) {
        this.thrown = this.sinceSwing < 0.5 && speedAbs * 3.6 > R.from;
        if (this.thrown) this.swing += 0.6;
      }
      if (this.thrown && load > R.hardG) { // savrulma sertse bir kez daha say
        this.swing += 0.6;
        this.thrown = false;
      }
      this.swingSide = side;
      this.sinceSwing = 0;
    }
    if (this.swing > 1) this.tipping = true;
    // Direksiyonu toplayıp yükü boşaltan ya da yavaşlayan kurtarır
    else if ((load < 0.3 && this.upright > 0.95) || speedAbs < 6) this.tipping = false;
    return this.tipping;
  }

  /**
   * Savrulup toprağa ya da bordüre yan giren arabanın kenar lastikleri gömülür: gövde devam etmek ister, tekerlek
   * durur ve araba takılıp devrilir. Kaç tur atacağını yan hızı belirler. Yoldan çıkmadan gazı kesip burnunu
   * kaydığı yöne çeviren kurtarır. Düz ya da yavaş girişte hiçbir şey olmaz.
   */
  private updateTrip(caught: number[], v: { x: number; y: number; z: number }, dt: number) {
    const { body, fwd, cfg } = this, T = cfg.trip;
    // Yatay düzlemde arabanın yanına doğru hız; araba yatsa da yönü değişmez
    const flat = Math.hypot(fwd.x, fwd.z) || 1, sx = fwd.z / flat, sz = -fwd.x / flat;
    const side = v.x * sx + v.z * sz, speed = Math.abs(side);

    const sinking = caught.length > 0 && speed > (this.tripped ? 2 : T.from);
    this.dig = clamp(this.dig + (sinking ? dt / T.time : -dt / 0.25), 0, 1);
    if (this.dig === 1) this.setTripped(true);
    // Tekerlekleri üstünde durulunca biter
    else if (this.tripped && this.grounded >= 3 && this.upright > 0.9 && speed < 2) this.setTripped(false);
    if (!sinking || this.dig < 0.3) return;

    const j = (-Math.sign(side) * T.force * this.dig * cfg.mass * G * dt) / 2;
    const p = body.translation();
    for (const i of caught) {
      const { x, z } = this.wheels[i].center, y = this.connectionY[i] - this.suspension[i] - this.wheels[i].radius;
      spot.set(x, y, z).applyQuaternion(this.q);
      body.applyImpulseAtPoint({ x: sx * j, y: 0, z: sz * j }, { x: p.x + spot.x, y: p.y + spot.y, z: p.z + spot.z }, true);
    }
  }

  /** Takla sırasında sac yere takılır ki araba yan yatıp kaymasın, yuvarlansın */
  private setTripped(on: boolean) {
    if (on === this.tripped) return;
    this.tripped = on;
    for (let i = 0; i < this.body.numColliders(); i++) this.body.collider(i).setFriction(on ? ROLL_FRICTION : BODY_FRICTION);
    this.body.setAngularDamping(on ? 0.5 : 0.15); // sonsuza kadar dönmesin
  }

  dispose() {
    this.world.removeVehicleController(this.vehicle);
    this.world.removeRigidBody(this.body);
  }
}
