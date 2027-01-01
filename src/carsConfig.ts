import type { PaintConfig } from './vehicle/repaint';
import type { StickerSpots } from './vehicle/stickers';

/** Araç ayarları. SI birimleri: metre, kg, saniye, Newton, radyan. Araç ekseni: +Z ileri, +X sol, +Y yukarı. */

type Vec3 = [number, number, number];

export interface CarConfig {
  id: string;
  name: string;
  /** Yeni sürüş menüsündeki tek cümlelik tanıtım */
  blurb: string;
  modelPath: string;
  /** RWD: arkadan itiş, FWD: önden çekiş */
  drivetrain: 'RWD' | 'FWD';
  /** Kaynak model için ekranda gösterilecek atıf */
  credit?: { text: string; url: string };

  model: {
    /** GLB'de arabanın burnunun baktığı eksen */
    forward: '-x' | '+x' | '-z' | '+z';
    /** Verilirse model Box3 ile ölçülüp bu uzunluğa (m) ölçeklenir ve tabanı y = 0'a oturur */
    length?: number;
    /** `length` ile birlikte: gövde altının yerden yüksekliği (m) */
    groundClearance?: number;
    /** Tek parça modelde direksiyon simidini içine alan kutu (m) ve simidin yatıklığı (rad) */
    steeringBox?: { min: Vec3; max: Vec3; tilt: number };
    /** Siyah filmli cama çevrilecek (far ve ayna camı değil) ve parlatılacak malzeme adları */
    glassMaterials?: RegExp;
    /** Camlar farlarla aynı parçadaysa: bu yüksekliğin (m) altı far camıdır, filmlenmez */
    lampGlassBelow?: number;
    glossyMaterials?: RegExp;
    /** Tekerleksiz modele prosedürel Cup tekerlekleri. Z değerleri gövdenin ortasına göre (m) */
    cupWheels?: { frontZ: number; rearZ: number; halfTrack: number; radius: number; width: number; rimInches: number; spokes: number };
    /** Oyuncunun ve rakiplerin boyanacağı malzemeler */
    paint: PaintConfig;
    stickers: StickerSpots;
    /** Sol farın, ön ve arka sol sinyalin yeri (araç ekseni); sağdakiler aynalanır */
    lamps: { head: Vec3; front: Vec3; rear: Vec3 };
    /** Rakip kopyaları sadeleştirilirken yüzey yönleri korunsun (bkz. simplify.ts) */
    keepShading?: boolean;
    /** Camları opak boyanmış modelde cam bölgeleri: doku pikseli cinsinden çokgenler */
    paintedGlass?: { textureSize: number; polygons: [number, number][][] };
  };

  mass: number;
  /** Kütle merkezi yüksekliği ve dingil ortasına göre ileri kayması */
  comHeight: number;
  comForward: number;
  /** x: yunuslama, y: savrulma, z: yatma ataleti (kg m²) */
  inertia: { x: number; y: number; z: number };
  /** Çarpışma kutuları: merkez + yarı ölçüler */
  colliders: { center: Vec3; half: Vec3 }[];

  suspension: {
    restLength: number;
    travel: number;
    /** Kütleyle çarpılır. Düşük = yumuşak */
    stiffness: number;
    compression: number;
    relaxation: number;
    maxForce: number;
    /** Gövde yatması: 1 = tam fiziksel, 0 = yatmaz */
    bodyRoll: number;
  };

  tyres: {
    /** Asfaltta tutunma katsayısı */
    gripFront: number;
    gripRear: number;
    /** Viraj sertliği (N/rad, teker başına). Düşük = daha esnek yanak */
    corneringFront: number;
    corneringRear: number;
    /** Çimde ve el freni çekiliyken tutunma çarpanı */
    grassGrip: number;
    handbrakeGrip: number;
    /** Gaz verince çekiş tekerleklerinin yanal tutunması ne kadar azalsın: 0 = hiç, 1 = tam */
    powerSlide: number;
  };

  engine: {
    /** Tam gaz tork eğrisi: [devir, Nm] */
    torque: [number, number][];
    idle: number;
    /** Kalkışta debriyajın tuttuğu devir */
    launch: number;
    /** Devir kesici */
    limit: number;
    /** Gaz kesilince motorun iç sürtünmesi (Nm); motor frenini belirler */
    friction: number;
  };

  gearbox: {
    ratios: number[];
    reverse: number;
    final: number;
    efficiency: number;
    /** Vites geçişinde çekişin kesildiği süre (s) */
    shiftTime: number;
    maxReverseSpeed: number;
  };

  brakes: { force: number; biasFront: number; handbrake: number };

  /** drag = 0.5 * hava yoğunluğu * Cd * alan; diğerleri N */
  resistance: { drag: number; rolling: number; grass: number };

  steering: {
    maxAngle: number;
    /** Klavyeden direksiyon çevirme / toplama hızı (1/s) */
    turnRate: number;
    returnRate: number;
    /** Hidrolik yok: dururken direksiyon hızının kalan payı. Araba hızlandıkça hafifler; 1 = hidrolikli gibi */
    parkingRate: number;
    /** Kayarken otomatik kontra desteği: 0 = kapalı */
    counterSteer: number;
    /** Bu kayma açısından (rad) sonra spin atmayı frenler */
    maxDriftAngle: number;
    /** Direksiyon simidi / tekerlek açısı oranı */
    wheelRatio: number;
  };

  /** Zangırdama: bu hızda (km/h) başlar, `full` hızında en kuvvetli hâlini alır */
  shake: { from: number; full: number };

  /**
   * Takla: `from` km/h üstünde yanal yük `minG`'yi aşarak hızla sağdan sola geçerse gövde salınıma girer.
   * Bir çok sert (`hardG`) ya da art arda iki sert geçiş dengeyi koparır; `lift` o anda gövdeyi deviren
   * ek momenttir. Tek yöne viraj, ne kadar sert olursa olsun, asfaltta yetmez.
   */
  rollover: { from: number; minG: number; hardG: number; lift: number };

  /**
   * Takılma: toprağa ya da bordüre `from` m/s'den hızlı yan yan giren arabanın lastikleri `time` saniyede gömülür
   * ve gövdeyi `force` G ile durdurur. Alçak ve geniş arabayı devirmek daha çok ister.
   */
  trip: { from: number; time: number; force: number };

  cameras: {
    chase: { distance: number; height: number };
    hood: { eye: Vec3; look: Vec3; fov: number };
    /** null: içi gösterilecek gibi değil, bu arabada Kokpit kamerası yok */
    cockpit: { eye: Vec3; look: Vec3; fov: number } | null;
  };
}

/**
 * Sakin, yumuşak, tahmin edilebilir. Gerçek veriler:
 * 1198 cc Ford Kent, 49 bhp @ 4800, 90 Nm @ 2700 (Cortina 1200); 4 ileri 3.54 / 2.39 / 1.41 / 1.00;
 * ön aks yükü %51; 5.60-13 lastik; dönüş çapı 9,6 m. Fabrika kütlesi 828 kg, sürücü ve yakıtla ~920.
 */
const bozkir66: CarConfig = {
  id: 'bozkir-66',
  name: 'Bozkır 66',
  blurb: 'Sakin ve yumuşak, ne yapacağı belli.',
  modelPath: 'models/bozkir-66/bozkir-66.glb',
  drivetrain: 'RWD',
  model: {
    forward: '-x',
    glassMaterials: /^Auto_Glass/,
    paint: { materials: /^paint_body/i, factory: 0xb5191d },
    stickers: { door: { z: -0.13, y: 0.66, r: 0.19 }, roofZ: -0.22, hoodZ: 1.35, sillY: 0.4 },
    lamps: { head: [0.61, 0.66, 2.07], front: [0.6, 0.5, 2.1], rear: [0.6, 0.73, -2.13] },
  },

  mass: 920,
  comHeight: 0.52,
  comForward: 0.03,
  inertia: { x: 1150, y: 1250, z: 330 },
  colliders: [
    { center: [0, 0.66, 0], half: [0.78, 0.3, 2.06] },
    { center: [0, 1.14, -0.4], half: [0.6, 0.24, 0.85] },
  ],
  suspension: { restLength: 0.3, travel: 0.22, stiffness: 25, compression: 1.9, relaxation: 2.5, maxForce: 14000, bodyRoll: 0.85 },
  tyres: {
    gripFront: 0.92, gripRear: 0.88, corneringFront: 30000, corneringRear: 28000,
    grassGrip: 0.55, handbrakeGrip: 0.5, powerSlide: 0.55,
  },
  engine: {
    torque: [[800, 62], [1500, 81], [2700, 90], [3500, 87], [4200, 81], [4800, 73], [5400, 59], [5800, 46]],
    idle: 800, launch: 2300, limit: 5500, friction: 24,
  },
  gearbox: { ratios: [3.54, 2.39, 1.41, 1], reverse: 3.96, final: 4.13, efficiency: 0.9, shiftTime: 0.38, maxReverseSpeed: 8 },
  brakes: { force: 7000, biasFront: 0.62, handbrake: 5200 },
  resistance: { drag: 0.52, rolling: 135, grass: 900 },
  steering: { maxAngle: 0.58, turnRate: 3.6, returnRate: 5.5, parkingRate: 0.35, counterSteer: 0.45, maxDriftAngle: 1.2, wheelRatio: 7 },
  shake: { from: 105, full: 135 },
  rollover: { from: 80, minG: 0.5, hardG: 0.75, lift: 2 },
  trip: { from: 8.5, time: 0.12, force: 3 },
  cameras: {
    chase: { distance: 5.4, height: 1.95 },
    hood: { eye: [0, 1.16, 0.72], look: [0, 0.95, 12], fov: 66 },
    cockpit: { eye: [0.355, 1.14, -0.36], look: [0.32, 0.9, 8], fov: 72 },
  },
};

/**
 * Çevik; gazla ya da el freniyle arkasını tatlı tatlı bırakır. Gerçek veriler:
 * 1581 cc, 83 hp @ 5500, 125 Nm @ 3000; 0-100 13,2 sn, 170 km/h;
 * 5 ileri 3.612 / 2.045 / 1.357 / 1 / 0.87, ayna-mahruti 3.9 (Fiat 131); 175/70 R13; dönüş çapı 10,3 m.
 */
const atmacaSlx: CarConfig = {
  id: 'atmaca-slx',
  name: 'Atmaca SLX',
  blurb: 'Çevik, gaza ya da el frenine basınca arkasını bırakır.',
  modelPath: 'models/atmaca-slx/atmaca-slx.glb',
  drivetrain: 'RWD',
  credit: {
    text: 'Atmaca SLX modeli: Filcomet (CC-BY), değiştirildi',
    url: 'https://sketchfab.com/3d-models/28f27606bd864611aaaa9dab90ba0ae7',
  },
  model: {
    forward: '+z',
    length: 4.31,
    steeringBox: { min: [0.2, 0.55, 0.28], max: [0.6, 0.93, 0.46], tilt: 0.35 },
    paint: { materials: /lambert2SG/, factory: 0x86112d, lampBox: { min: [0.3, 0.45, -2.6], max: [0.8, 0.605, -1.9] } },
    stickers: { door: { z: 0.34, y: 0.6, r: 0.18 }, roofZ: -0.42, hoodZ: 1.42, sillY: 0.27 },
    lamps: { head: [0.5, 0.57, 1.98], front: [0.73, 0.58, 1.94], rear: [0.7, 0.585, -2.15] },
    paintedGlass: {
      textureSize: 2048,
      polygons: [
        [[386, 1824], [420, 1804], [475, 1805], [470, 1932]], // arka kelebek
        [[485, 1805], [663, 1808], [652, 1946], [479, 1942]], // arka kapı
        [[701, 1812], [974, 1812], [966, 1852], [850, 1946], [685, 1948]], // ön kapı
        [[1517, 786], [1604, 768], [1765, 752], [1930, 768], [2015, 785], [1967, 962], [1765, 940], [1565, 965]], // ön cam
        [[1567, 1465], [1765, 1468], [1965, 1465], [1995, 1570], [1870, 1590], [1660, 1590], [1536, 1572]], // arka cam
      ],
    },
  },

  mass: 970,
  comHeight: 0.5,
  comForward: 0.08,
  inertia: { x: 1300, y: 1350, z: 360 },
  colliders: [
    { center: [0, 0.58, 0], half: [0.81, 0.3, 2.1] },
    { center: [0, 1.05, -0.3], half: [0.58, 0.22, 0.85] },
  ],
  suspension: { restLength: 0.28, travel: 0.2, stiffness: 33, compression: 2.4, relaxation: 3, maxForce: 16000, bodyRoll: 0.8 },
  tyres: {
    gripFront: 1.0, gripRear: 0.89, corneringFront: 37000, corneringRear: 31500,
    grassGrip: 0.55, handbrakeGrip: 0.45, powerSlide: 1,
  },
  engine: {
    torque: [[800, 82], [1500, 106], [2200, 118], [3000, 125], [4000, 121], [5000, 112], [5500, 106], [6000, 93], [6400, 76]],
    idle: 850, launch: 2800, limit: 6200, friction: 30,
  },
  gearbox: { ratios: [3.612, 2.045, 1.357, 1, 0.87], reverse: 3.244, final: 3.9, efficiency: 0.9, shiftTime: 0.3, maxReverseSpeed: 9 },
  brakes: { force: 7800, biasFront: 0.62, handbrake: 5600 },
  resistance: { drag: 0.66, rolling: 140, grass: 900 },
  steering: { maxAngle: 0.62, turnRate: 4.2, returnRate: 6.2, parkingRate: 0.35, counterSteer: 0.65, maxDriftAngle: 0.6, wheelRatio: 7 },
  shake: { from: 118, full: 145 },
  rollover: { from: 90, minG: 0.5, hardG: 0.85, lift: 2 },
  trip: { from: 10.5, time: 0.12, force: 3 },
  cameras: {
    chase: { distance: 5.5, height: 1.85 },
    hood: { eye: [0, 1.08, 0.75], look: [0, 0.88, 12], fov: 66 },
    cockpit: { eye: [0.39, 1.04, -0.12], look: [0.35, 0.9, 8], fov: 70 },
  },
};

/**
 * Pist arabası: önden çekiş, sert, keskin, yüksek tutunma. Gerçek veriler:
 * standart 1.6 16V 106 hp, 148 Nm @ 4500, 0-100 9,5 sn, 188 km/h; pist oranları FIA homologasyon formu
 * A-5602'den (3.545 / 2.238 / 1.52 / 1.156 / 0.971, ayna-mahruti 4.077); dönüş çapı 10,4 m.
 * Tahmin: Cup motoru ~120 hp (2002 Palio Sporting'in seviyesi) ve yarış lastiği tutunması.
 */
const poyrazCup: CarConfig = {
  id: 'poyraz-cup',
  name: 'Poyraz Cup',
  blurb: 'Pist arabası: sert, keskin, yola yapışır.',
  modelPath: 'models/poyraz-cup/poyraz-cup.glb',
  drivetrain: 'FWD',
  credit: {
    text: 'Poyraz Cup modeli: Fall0X / allydevs0 (CC-BY), değiştirildi',
    url: 'https://sketchfab.com/3d-models/8a3e71d4b4234110b59b09ef663e9448',
  },
  model: {
    forward: '-z',
    length: 3.74,
    groundClearance: 0.18,
    steeringBox: { min: [0.12, 0.66, 0.17], max: [0.54, 1.07, 0.36], tilt: 0.4 },
    glassMaterials: /^(g8m3|g7m2|g6m3|g11m2|g10m3|g3m0)/,
    glossyMaterials: /^(g10m1|g9m1|g8m1|g7m0|g6m1|g0m3|g11m0|g3m)/,
    paint: { materials: /^(g10m1|g9m1|g8m1|g7m0|g6m1|g0m3|g11m0)/, factory: 0x85ff00 },
    stickers: { door: { z: 0.31, y: 0.6, r: 0.21 }, roofZ: -0.45, hoodZ: 1.42, sillY: 0.32 },
    lamps: { head: [0.5, 0.66, 1.86], front: [0.69, 0.655, 1.73], rear: [0.67, 0.98, -1.59] },
    cupWheels: { frontZ: 1.05, rearZ: -1.28, halfTrack: 0.71, radius: 0.298, width: 0.195, rimInches: 15, spokes: 8 },
  },

  mass: 950,
  comHeight: 0.42,
  comForward: 0.26,
  inertia: { x: 1050, y: 1150, z: 320 },
  colliders: [
    { center: [0, 0.62, 0.1], half: [0.79, 0.3, 1.8] },
    { center: [0, 1.14, -0.2], half: [0.58, 0.26, 0.95] },
  ],
  suspension: { restLength: 0.22, travel: 0.14, stiffness: 62, compression: 4, relaxation: 5, maxForce: 20000, bodyRoll: 0.6 },
  tyres: {
    gripFront: 1.24, gripRear: 1.18, corneringFront: 56000, corneringRear: 49000,
    grassGrip: 0.45, handbrakeGrip: 0.5, powerSlide: 0.35,
  },
  engine: {
    torque: [[900, 85], [2000, 115], [3000, 132], [4500, 150], [5500, 145], [6300, 134], [6800, 118], [7200, 98]],
    idle: 950, launch: 3600, limit: 7000, friction: 34,
  },
  gearbox: { ratios: [3.545, 2.238, 1.52, 1.156, 0.971], reverse: 3.909, final: 4.077, efficiency: 0.92, shiftTime: 0.16, maxReverseSpeed: 9 },
  brakes: { force: 10000, biasFront: 0.66, handbrake: 5600 },
  resistance: { drag: 0.86, rolling: 140, grass: 1100 },
  steering: { maxAngle: 0.54, turnRate: 6.2, returnRate: 8.2, parkingRate: 0.6, counterSteer: 0.3, maxDriftAngle: 0.7, wheelRatio: 5 },
  shake: { from: 135, full: 175 },
  rollover: { from: 110, minG: 0.7, hardG: 1.1, lift: 2 },
  trip: { from: 12, time: 0.14, force: 3 },
  cameras: {
    chase: { distance: 5, height: 1.85 },
    hood: { eye: [0, 1.2, 0.85], look: [0, 0.98, 12], fov: 66 },
    cockpit: { eye: [0.34, 1.17, -0.16], look: [0.3, 1, 8], fov: 72 },
  },
};

/**
 * Atmaca'nın atası: aynı şasi, daha az güç, dar lastik, 4 vites. Gerçek veriler:
 * 65 hp, 102 Nm, 965 kg, 150 km/h, 4,26 x 1,65 x 1,38 m (arabalar.com.tr, Murat 131 1.3);
 * 155 SR 13 lastik, dönüş çapı 10,3 m (carbaze.com, Fiat 131 1300 L);
 * 1297 cc, 4 ileri 3.667 / 2.1 / 1.361 / 1, geri 3.526, ayna-mahruti 4.1, iz 1372 / 1315 mm (FIA homologasyon formu 5701, Tofaş 131 Murat 1300).
 * Tahmin: tork eğrisinin biçimi, lastik ve yay değerleri, zangırdama ve takla eşikleri (Atmaca ile Bozkır arası).
 * Hava direnci, son hız 140-145 km/h olsun diye ayarlandı. Modelin dingil mesafesi 2,44 m (gerçeği 2,49).
 */
const haciaga131: CarConfig = {
  id: 'haciaga-131',
  name: 'Hacıağa 131',
  blurb: 'Yumuşak yaylı aile arabası, acelesi yok.',
  modelPath: 'models/haciaga-131/haciaga-131.glb',
  drivetrain: 'RWD',
  credit: {
    text: 'Hacıağa 131 modeli: typhoon476 (CC-BY), değiştirildi',
    url: 'https://sketchfab.com/3d-models/c7bfe8934a5044f5851026480aea482f',
  },
  model: {
    forward: '+z',
    glassMaterials: /^m131_window/,
    paint: { materials: /^m131_paint/, factory: 0x990d0d },
    stickers: { door: { z: 0.24, y: 0.6, r: 0.19 }, roofZ: -0.42, hoodZ: 1.34, sillY: 0.36 },
    lamps: { head: [0.52, 0.67, 1.84], front: [0.53, 0.48, 1.93], rear: [0.6, 0.68, -2.21] },
  },

  mass: 965,
  comHeight: 0.52,
  comForward: 0.07,
  inertia: { x: 1290, y: 1340, z: 360 },
  colliders: [
    { center: [0, 0.6, -0.18], half: [0.81, 0.3, 2.1] },
    { center: [0, 1.1, -0.4], half: [0.58, 0.23, 0.85] },
  ],
  suspension: { restLength: 0.29, travel: 0.21, stiffness: 28, compression: 2.1, relaxation: 2.7, maxForce: 16000, bodyRoll: 0.85 },
  tyres: {
    gripFront: 0.95, gripRear: 0.88, corneringFront: 33000, corneringRear: 29500,
    grassGrip: 0.55, handbrakeGrip: 0.47, powerSlide: 0.8,
  },
  engine: {
    torque: [[800, 66], [1500, 87], [2200, 97], [3000, 102], [3800, 99], [4600, 93], [5400, 86], [5800, 74], [6200, 58]],
    idle: 850, launch: 2500, limit: 5900, friction: 26,
  },
  gearbox: { ratios: [3.667, 2.1, 1.361, 1], reverse: 3.526, final: 4.1, efficiency: 0.9, shiftTime: 0.34, maxReverseSpeed: 9 },
  brakes: { force: 7600, biasFront: 0.62, handbrake: 5400 },
  resistance: { drag: 0.57, rolling: 145, grass: 900 },
  steering: { maxAngle: 0.62, turnRate: 3.9, returnRate: 5.8, parkingRate: 0.35, counterSteer: 0.55, maxDriftAngle: 0.8, wheelRatio: 7 },
  shake: { from: 112, full: 138 },
  rollover: { from: 85, minG: 0.48, hardG: 0.7, lift: 2 },
  trip: { from: 8.5, time: 0.11, force: 3.1 },
  cameras: {
    chase: { distance: 5.5, height: 1.9 },
    hood: { eye: [0, 1.12, 0.8], look: [0, 0.92, 12], fov: 66 },
    cockpit: { eye: [0.335, 1.13, -0.12], look: [0.32, 0.95, 8], fov: 72 },
  },
};

/**
 * Yüksek devirli, güçlü, arkadan itişli. Gerçek veriler (model E30 M3 kasası):
 * 2302 cc, 4 silindir 16 supap, 200 PS @ 6750, 240 Nm @ 4750, 1200 kg, 0-100 6,7 sn, 235 km/h;
 * devir kesici 7250-7300 (evo.co.uk, jalopnik.com);
 * 5 ileri 3.72 / 2.40 / 1.77 / 1.26 / 1, geri 4.23, ayna-mahruti 3.25; CdA 0,62 m²; 205/55 VR 15; 4345 x 1680 x 1370 mm,
 * dingil 2562, iz 1412 / 1433 mm (BMW teknik veri föyü, e30mpower.com, 7-forum.com); ön aks yükü %52 (carfolio.com).
 * Tahmin: tork eğrisinin biçimi, lastik, yay, zangırdama ve takla eşikleri. Kütleye sürücü eklendi.
 */
const bavyera16v: CarConfig = {
  id: 'bavyera-16v',
  name: 'Bavyera 16V',
  blurb: 'Güçlü ve yüksek devirli. Gaza virajda dikkatli bas.',
  modelPath: 'models/bavyera-16v/bavyera-16v.glb',
  drivetrain: 'RWD',
  credit: {
    text: 'Bavyera 16V modeli: ROH3D (CC-BY), değiştirildi',
    url: 'https://sketchfab.com/3d-models/9dea494b447e442fafbddfc7eccbf158',
  },
  model: {
    forward: '+z',
    glassMaterials: /^bv_glass/,
    lampGlassBelow: 0.72,
    paint: { materials: /^bv_paint/, factory: 0xe9e8e2, keyed: true },
    stickers: { door: { z: 0.2, y: 0.62, r: 0.2 }, roofZ: -0.75, hoodZ: 1.4, sillY: 0.33 },
    lamps: { head: [0.59, 0.62, 1.88], front: [0.585, 0.425, 1.95], rear: [0.71, 0.665, -2.17] },
  },

  mass: 1260,
  comHeight: 0.47,
  comForward: 0.04,
  inertia: { x: 1700, y: 1780, z: 460 },
  colliders: [
    { center: [0, 0.6, -0.11], half: [0.83, 0.3, 2.13] },
    { center: [0, 1.1, -0.4], half: [0.58, 0.23, 0.9] },
  ],
  suspension: { restLength: 0.24, travel: 0.16, stiffness: 46, compression: 3.2, relaxation: 4, maxForce: 22000, bodyRoll: 0.65 },
  tyres: {
    gripFront: 1.12, gripRear: 1.13, corneringFront: 70000, corneringRear: 80000,
    grassGrip: 0.48, handbrakeGrip: 0.47, powerSlide: 0.8,
  },
  engine: {
    torque: [[900, 135], [2000, 180], [3000, 208], [4000, 230], [4750, 240], [5500, 234], [6300, 219], [6750, 208], [7200, 188], [7500, 165]],
    idle: 900, launch: 3400, limit: 7250, friction: 36,
  },
  gearbox: { ratios: [3.72, 2.4, 1.77, 1.26, 1], reverse: 4.23, final: 3.25, efficiency: 0.9, shiftTime: 0.2, maxReverseSpeed: 9 },
  brakes: { force: 12500, biasFront: 0.64, handbrake: 6600 },
  resistance: { drag: 0.405, rolling: 170, grass: 1150 },
  steering: { maxAngle: 0.58, turnRate: 5, returnRate: 7.2, parkingRate: 0.75, counterSteer: 0.8, maxDriftAngle: 0.5, wheelRatio: 6 },
  shake: { from: 185, full: 240 },
  rollover: { from: 130, minG: 0.75, hardG: 1.1, lift: 2 },
  trip: { from: 13, time: 0.14, force: 3 },
  cameras: {
    chase: { distance: 5.5, height: 1.85 },
    hood: { eye: [0, 1.12, 0.75], look: [0, 0.9, 12], fov: 66 },
    cockpit: { eye: [0.36, 1.12, -0.3], look: [0.33, 0.93, 8], fov: 70 },
  },
};

/**
 * Hafif, dengeli, yatarak ama uysal dönen coupé; çift karbüratörlü motoru devir sever. Gerçek veriler (model Giulia Sprint GT, 1965):
 * 1570 cc çift eksantrik, 106 PS @ 6000, 139 Nm @ 3000, 950 kg, 180 km/h (müzede; Quattroruote ölçümü 181,9), 0-96 km/h 11,2 sn;
 * 5 ileri 3.30 / 1.99 / 1.35 / 1 / 0.79, geri 3.01, ayna-mahruti 4.555; dingil 2350 mm; dört teker disk, 155-15 lastik
 * (museoalfaromeo.com, FIA formu 5126, aroc-uk.com). Modelin tekeri gerçeğinden büyük (32 cm); toplam oran tutsun diye
 * ayna-mahruti 4.9 yazıldı. Tahmin: ağırlık dağılımı, tork eğrisinin biçimi, lastik, yay, zangırdama ve takla eşikleri.
 * Hava direnci son hıza göre ayarlandı.
 */
const napoliSprint: CarConfig = {
  id: 'napoli-sprint',
  name: 'Napoli Sprint',
  blurb: 'Hafif ve dengeli, virajda yatar ama yolunu bulur.',
  modelPath: 'models/napoli-sprint/napoli-sprint.glb',
  drivetrain: 'RWD',
  credit: {
    text: 'Napoli Sprint modeli: dagtholander (CC-BY), değiştirildi',
    url: 'https://sketchfab.com/3d-models/3b30a0277a7b45a58496c843e6588212',
  },
  model: {
    forward: '+z',
    glassMaterials: /^np_glass/,
    lampGlassBelow: 0.72,
    paint: { materials: /^np_paint/, factory: 0xa2151a },
    keepShading: true,
    stickers: { door: { z: 0.02, y: 0.66, r: 0.19 }, roofZ: -0.6, hoodZ: 1.1, sillY: 0.4 },
    lamps: { head: [0.55, 0.61, 1.78], front: [0.7, 0.65, 1.74], rear: [0.55, 0.63, -2.13] },
  },

  mass: 1010,
  comHeight: 0.48,
  comForward: 0.05,
  inertia: { x: 1230, y: 1290, z: 345 },
  colliders: [
    { center: [0, 0.62, -0.16], half: [0.79, 0.3, 1.95] },
    { center: [0, 1.06, -0.45], half: [0.56, 0.21, 0.85] },
  ],
  suspension: { restLength: 0.28, travel: 0.2, stiffness: 31, compression: 2.5, relaxation: 3.1, maxForce: 16000, bodyRoll: 0.8 },
  tyres: {
    gripFront: 0.98, gripRear: 1, corneringFront: 42000, corneringRear: 48000,
    grassGrip: 0.53, handbrakeGrip: 0.47, powerSlide: 0.8,
  },
  engine: {
    torque: [[800, 84], [1500, 112], [2200, 131], [3000, 139], [4000, 138], [5000, 133], [6000, 124], [6500, 111], [7000, 90]],
    idle: 850, launch: 2700, limit: 6600, friction: 28,
  },
  gearbox: { ratios: [3.3, 1.99, 1.35, 1, 0.79], reverse: 3.01, final: 4.9, efficiency: 0.9, shiftTime: 0.32, maxReverseSpeed: 9 },
  brakes: { force: 8700, biasFront: 0.62, handbrake: 5600 },
  resistance: { drag: 0.44, rolling: 145, grass: 950 },
  steering: { maxAngle: 0.6, turnRate: 4.3, returnRate: 6.4, parkingRate: 0.35, counterSteer: 0.8, maxDriftAngle: 0.5, wheelRatio: 7 },
  shake: { from: 135, full: 180 },
  rollover: { from: 100, minG: 0.58, hardG: 0.9, lift: 2 },
  trip: { from: 10.5, time: 0.12, force: 3 },
  cameras: {
    chase: { distance: 5.2, height: 1.8 },
    hood: { eye: [0, 1.04, 0.6], look: [0, 0.86, 12], fov: 66 },
    cockpit: { eye: [0.305, 1.06, -0.32], look: [0.28, 0.88, 8], fov: 72 },
  },
};

/**
 * Yük kamyoneti: ağır, yavaş, yumuşak yaylı; boş kasayla arkadan itiş. Gerçek veriler (1964 modeli, auta5p.eu):
 * 1221 cc OHV, 47 PS @ 4500, 1015 kg; 4485 x 1700 x 1780 mm, dingil 2685, iz 1250 / 1320 mm. Fabrika tablosu
 * (skoda1202.predseda.com): 85 Nm (8,7 kpm) @ 3000; 4 ileri 4.27 / 2.46 / 1.59 / 1, geri 5.61, ayna-mahruti 5.25,
 * 6.00-16 lastik, 100 km/h, arkada salınımlı yarım aks. Yol denemesi (auta5p.eu): boşken gerçekte ~110 km/h, dört
 * tekerde zayıf kampana fren, ağır ve boşluklu direksiyon, tam yüklüyken 0-80 25-29 sn, birinci vites senkromeçsiz.
 * Modelin tekeri gerçeğinden büyük (36,5 cm; 6.00-16 yuvarlanırken ~34,3); toplam oran tutsun diye ayna-mahruti 5.59 yazıldı.
 * Tahmin: tork eğrisinin biçimi, ağırlık dağılımı, lastik, yay, zangırdama eşikleri; salınımlı arka aks yüzünden takla
 * eşiği biraz düşük. Modelin dingil mesafesi 2,82 m (gerçeği 2,685). Hava direnci, son hız 105 km/h olsun diye
 * ayarlandı. Kütleye sürücü ve yakıt eklendi.
 */
const yukcu67: CarConfig = {
  id: 'yukcu-67',
  name: 'Yükçü 67',
  blurb: 'Ağır, yavaş, yumuşak. Yük taşır, yarışmaz.',
  modelPath: 'models/yukcu-67/yukcu-67.glb',
  drivetrain: 'RWD',
  credit: {
    text: 'Yükçü 67 modeli: grupogreen (CC-BY), değiştirildi',
    url: 'https://sketchfab.com/3d-models/a7b9bd066b544e2885eda958fe8be4bd',
  },
  model: {
    forward: '+z',
    length: 4.485,
    glassMaterials: /^glass$/,
    paint: { materials: /^paint_body/i, factory: 0x4f7480 },
    stickers: { door: { z: 0.18, y: 1.05, r: 0.2 }, roofZ: 0.12, hoodZ: 1.3, sillY: 0.69 },
    lamps: { head: [0.655, 0.8, 1.99], front: [0.697, 0.53, 1.95], rear: [0.688, 0.564, -2.34] },
  },

  mass: 1100,
  comHeight: 0.62,
  comForward: 0.085,
  inertia: { x: 2200, y: 2150, z: 620 },
  colliders: [
    { center: [0, 0.78, -0.17], half: [0.9, 0.44, 2.24] },
    { center: [0, 1.5, 0.28], half: [0.74, 0.29, 0.5] },
    { center: [0, 1.66, -1.26], half: [0.86, 0.44, 1.04] },
  ],
  suspension: { restLength: 0.34, travel: 0.26, stiffness: 26, compression: 2, relaxation: 2.6, maxForce: 16000, bodyRoll: 0.95 },
  tyres: {
    gripFront: 0.9, gripRear: 0.84, corneringFront: 30000, corneringRear: 26000,
    grassGrip: 0.55, handbrakeGrip: 0.5, powerSlide: 0.6,
  },
  engine: {
    torque: [[800, 56], [1500, 71], [2200, 80], [3000, 85], [3800, 82], [4500, 74], [5000, 63], [5400, 48]],
    idle: 800, launch: 2200, limit: 5200, friction: 22,
  },
  gearbox: { ratios: [4.27, 2.46, 1.59, 1], reverse: 5.61, final: 5.59, efficiency: 0.9, shiftTime: 0.45, maxReverseSpeed: 7 },
  brakes: { force: 6400, biasFront: 0.6, handbrake: 5400 },
  resistance: { drag: 0.96, rolling: 160, grass: 950 },
  steering: { maxAngle: 0.6, turnRate: 3.2, returnRate: 5, parkingRate: 0.25, counterSteer: 0.45, maxDriftAngle: 1.2, wheelRatio: 8 },
  shake: { from: 85, full: 108 },
  rollover: { from: 70, minG: 0.46, hardG: 0.69, lift: 2.2 },
  trip: { from: 8, time: 0.12, force: 3.2 },
  cameras: {
    chase: { distance: 6.2, height: 2.5 },
    hood: { eye: [0, 1.37, 0.95], look: [0, 1.15, 12], fov: 66 },
    cockpit: null,
  },
};

/**
 * Bozkır 66'nın kasalı kardeşi: P2 kamyoneti (1971'de seri üretim). Gerçek veriler: 1298 cc Ford Kent, 54 bg @ 5500
 * (anadolturkey.com, P2 sayfası). Fabrikanın teknik veri tablosu (anadolturkey.com, anadol_teknik_veriler.pdf):
 * 4 ileri 3.543 / 2.396 / 1.412 / 1, geri 3.324, pikapta ayna-mahruti 4.444 (binekte 4.125), rölanti 580-700, en çok
 * 5580 d/d, 6.50-13 lastik, 1000 kg'lık yaprak yaylı sabit arka aks. Tabloda geçen 65 bg brüt (SAE) güçtür.
 * 91 Nm @ 2500: aynı motorun Ford'daki net değeri (encycarpedia.com, 1970 Escort 1300).
 * Tahmin: kütle, ağırlık dağılımı, tork eğrisinin biçimi, son hız (~130 km/h; aynı motorlu binek 140, arabateknikbilgi.com)
 * ve modelin uzunluğu 4,45 m (dingil mesafesi 2,565 m'ye oranlanarak).
 * Model tek parça ve dokulu: gövde boyası dokuda kırmızı maske, camlar dokuya boyanmış (`paintedGlass`).
 */
const bozkir71: CarConfig = {
  id: 'bozkir-71',
  name: 'Bozkır 71',
  blurb: 'Bozkır 66’nın kasalısı: yumuşak, ağır, yük taşır.',
  modelPath: 'models/bozkir-71/bozkir-71.glb',
  drivetrain: 'RWD',
  model: {
    forward: '+z',
    length: 4.45,
    paint: { materials: /^paint_body/i, factory: 0x1f3d5e, keyed: true, lampBox: { min: [0.6, 0.44, 1.76], max: [0.73, 0.56, 1.93] } },
    stickers: { door: { z: -0.08, y: 0.7, r: 0.19 }, roofZ: -0.08, hoodZ: 1.22, sillY: 0.43 },
    lamps: { head: [0.535, 0.688, 1.9], front: [0.674, 0.49, 1.852], rear: [0.71, 0.575, -2.449] },
    paintedGlass: {
      textureSize: 2048,
      polygons: [
        [[367, 1978], [281, 1959], [271, 1952], [269, 1948], [262, 1805], [268, 1780], [276, 1766], [270, 1700], [273, 1689], [283, 1681], [367, 1648], [373, 1648], [376, 1649], [379, 1658], [380, 1699], [387, 1738]], // on cam
        [[877, 12], [887, 9], [917, 25], [946, 9], [990, 31], [963, 53], [932, 59], [880, 38]], // on camin ortasi, dokuda ayri parca
        [[1167, 86], [1203, 86], [1195, 126]], // on camin ust ortasi, dokuda ayri parca
        [[1048, 1132], [1040, 1136], [1039, 1142], [1051, 1314], [1053, 1373], [1055, 1378], [1058, 1379], [1125, 1328], [1129, 1322], [1129, 1315], [1118, 1134], [1115, 1130], [1109, 1128], [1056, 1131]], // sol yan cam
        [[504, 1233], [558, 1192], [564, 1188], [571, 1188], [615, 1204], [743, 1243], [747, 1247], [747, 1253], [731, 1314], [725, 1321], [718, 1321], [657, 1294], [551, 1258], [524, 1251]], // sag yan cam
        [[1377, 1020], [1381, 1020], [1387, 1010], [1388, 781], [1382, 775], [1365, 774], [1324, 774], [1317, 776], [1314, 780], [1313, 1013], [1316, 1018], [1322, 1020], [1370, 1020]], // arka cam
      ],
    },
  },

  mass: 1050,
  comHeight: 0.55,
  comForward: 0.06,
  inertia: { x: 1500, y: 1600, z: 420 },
  colliders: [
    { center: [0, 0.72, -0.22], half: [0.85, 0.43, 2.23] },
    { center: [0, 1.35, 0.01], half: [0.7, 0.2, 0.54] },
  ],
  suspension: { restLength: 0.3, travel: 0.22, stiffness: 25, compression: 1.9, relaxation: 2.5, maxForce: 15000, bodyRoll: 0.9 },
  tyres: {
    gripFront: 0.92, gripRear: 0.88, corneringFront: 30000, corneringRear: 28000,
    grassGrip: 0.55, handbrakeGrip: 0.5, powerSlide: 0.55,
  },
  engine: {
    torque: [[700, 66], [1500, 84], [2500, 91], [3500, 88], [4500, 80], [5000, 75], [5500, 69], [5800, 60]],
    idle: 700, launch: 2400, limit: 5600, friction: 26,
  },
  gearbox: { ratios: [3.543, 2.396, 1.412, 1], reverse: 3.324, final: 4.444, efficiency: 0.9, shiftTime: 0.38, maxReverseSpeed: 8 },
  brakes: { force: 7200, biasFront: 0.62, handbrake: 5200 },
  resistance: { drag: 0.6, rolling: 140, grass: 900 },
  steering: { maxAngle: 0.58, turnRate: 3.6, returnRate: 5.5, parkingRate: 0.35, counterSteer: 0.45, maxDriftAngle: 1.2, wheelRatio: 7 },
  shake: { from: 106, full: 134 },
  rollover: { from: 85, minG: 0.5, hardG: 0.75, lift: 2 },
  trip: { from: 8.5, time: 0.12, force: 3 },
  cameras: {
    chase: { distance: 5.6, height: 2.0 },
    hood: { eye: [0, 1.2, 0.95], look: [0, 0.95, 12], fov: 66 },
    cockpit: null,
  },
};

/** Sıra, ekrandaki düğmelerin ve 1-8 tuşlarının sırasıdır. Yeni araç eklemek için listeye ekle. */
export const carsConfig: CarConfig[] = [bozkir66, atmacaSlx, poyrazCup, haciaga131, bavyera16v, napoliSprint, yukcu67, bozkir71];
