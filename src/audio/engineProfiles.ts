/**
 * Araçların motor sentez profilleri.
 * Kulakla ayarlamayı kolaylaştırmak için tüm parametreler tek yerde ve Türkçe açıklamalıdır.
 * Geliştirmede `?sounds` adresiyle açılan panelden canlı değiştirilip JSON olarak kopyalanabilir.
 */

export interface ResonanceBand {
  /** Rezonans merkez frekansı (Hz) */
  freq: number;
  /** Filtre darlığı (Q): yüksek = daha tınlayan/metalik, düşük = daha geniş/yumuşak */
  q: number;
  /** Bu rezonans bandının göreli kazancı */
  gain: number;
}

export interface EngineProfile {
  /** Araç kimliği (`carsConfig.ts` ile aynı) */
  id: string;
  /** Ekranda/panelde görünen ad */
  name: string;
  /** Rölanti devri (rpm) */
  idleRpm: number;
  /** Devir kesici devri (rpm) */
  limitRpm: number;
  /** Eksantriğin/sesin açılmaya başladığı üst devir eşiği (rpm) */
  camOpenRpm: number;

  /** Rölanti ve ateşleme düzensizliği (0..1.5): yüksek = sallanan, canlı eski motor */
  irregularity: number;
  /** Yanma basınç darbesinin yükselme süresi (ms): kısa = sert/keskin, uzun = yumuşak/tok */
  pulseAttackMs: number;
  /** Yanma basınç darbesinin sönme süresi (ms): uzun = dolgun bas, kısa = kuru/çıtır */
  pulseDecayMs: number;
  /** Her ateşlemeye eklenen sıcak yanma havası/hırıltı patlaması (0..1) */
  combustNoise: number;
  /** Supap açılırken çıkan kısa basınç vuruşu (0..4): yüksek = gırtlaktan, dolgun orta ton */
  pulseEdge: number;
  /** Bu vuruşun süresi (ms): kısa = parlak/keskin, uzun = koyu/tok */
  pulseEdgeMs: number;

  /** Egzoz boru yansıma gecikmesi (ms): uzun boru = daha tok/derin rezonans */
  exhaustDelayMs: number;
  /** Egzoz gecikme hattı geri beslemesi (0..0.58): yüksek = boru tınlaması belirgin */
  exhaustFeedback: number;
  /** Gecikme hattı içi yüksek frekans sönümü (0.15..0.9): yüksek = daha koyu/boğuk boru */
  exhaustDamping: number;
  /** Egzoz 3-4 rezonans formantı (Hz, Q, gain) */
  resonances: [ResonanceBand, ResonanceBand, ResonanceBand, ResonanceBand];
  /** Egzoz düşük geçiren alt sınırı (Hz — rölanti ve gaz kesmede) */
  exhaustCutoffMin: number;
  /** Egzoz düşük geçiren üst sınırı (Hz — tam gaz yüksek devirde) */
  exhaustCutoffMax: number;
  /** Egzoz yumuşak doyum sürücüsü (tanh drive): düşük = temiz/yumuşak, yüksek = tok hırıltı */
  saturation: number;

  /** Emme (karbüratör / hava kutusu) ses seviyesi (0..1.5) */
  intakeLevel: number;
  /** Emme bant geçiren alt frekansı (Hz — kapalı gazda) */
  intakeFreqMin: number;
  /** Emme bant geçiren üst frekansı (Hz — tam gazda) */
  intakeFreqMax: number;
  /** Emme filtre darlığı (Q) */
  intakeQ: number;

  /** Supap tıkırtısı (itme çubuğu / külbütör) seviyesi (0..0.4) */
  valveTick: number;
  /** Supap tıkırtısı merkez frekansı (Hz) */
  valveFreq: number;
  /** Kayış / eksantrik zinciri uğultusu (0..0.15) */
  beltWhir: number;
  /** Devirle artan ince mekanik sürtünme dokusu (0..0.15) */
  mechHiss: number;

  /** Gaz kesilince motor freni homurtusu yoğunluğu (0..1.2) */
  overrunRumble: number;
  /** Gaz kesilince egzoz çıtırtı/patlama sıklığı (0..1.5) */
  popRate: number;
  /** Egzoz patlama şiddeti (0..1.2) */
  popIntensity: number;

  /** 1. vites ve geri viteste dişli iniltisi (0..0.35) */
  firstGearWhine: number;
  /** Hıza bağlı arka diferansiyel uğultusu (0..0.3) */
  diffWhine: number;
  /** Düz dişli yarış şanzımanı iniltisi (0..0.35) */
  straightCutWhine: number;

  /** Vites değişiminde mekanik "klak" şiddeti (0..1) */
  shiftClunkGain: number;
  /** Vites "klak" perdesi (0.7..1.4) */
  shiftClunkPitch: number;

  /** Profilin genel çıkış kazancı (tepe 1.0 altında kalacak şekilde) */
  outputGain: number;
}

/**
 * Bozkır 66 — 1198 cc Ford Kent, itme çubuklu OHV, tek karbüratör, dar tek egzoz.
 * Yumuşak, sıcak, tok, yaşlı. Hafif sallanan 800 rpm rölanti, tatlı supap tıkırtısı,
 * karbüratör emiş homurtusu ve 1./geri viteste hafif klasik dişli sesi.
 */
const bozkir66: EngineProfile = {
  id: 'bozkir-66',
  name: 'Bozkır 66',
  idleRpm: 800,
  limitRpm: 5500,
  camOpenRpm: 4200,

  irregularity: 1.05,
  pulseAttackMs: 1.15,
  pulseDecayMs: 6.2,
  combustNoise: 0.14,
  pulseEdge: 3.2,
  pulseEdgeMs: 0.85,

  exhaustDelayMs: 11.4,
  exhaustFeedback: 0.30,
  exhaustDamping: 0.78,
  resonances: [
    { freq: 85, q: 1.5, gain: 0.6 },
    { freq: 190, q: 1.5, gain: 0.95 },
    { freq: 420, q: 1.5, gain: 1.05 },
    { freq: 760, q: 1.2, gain: 0.5 },
  ],
  exhaustCutoffMin: 680,
  exhaustCutoffMax: 1550,
  saturation: 0.95,

  intakeLevel: 0.56,
  intakeFreqMin: 230,
  intakeFreqMax: 580,
  intakeQ: 1.25,

  valveTick: 0.16,
  valveFreq: 1450,
  beltWhir: 0.025,
  mechHiss: 0.022,

  overrunRumble: 0.65,
  popRate: 0.04,
  popIntensity: 0.16,

  firstGearWhine: 0.14,
  diffWhine: 0.03,
  straightCutWhine: 0.0,

  shiftClunkGain: 0.36,
  shiftClunkPitch: 0.85,

  outputGain: 0.53,
};

/**
 * Atmaca SLX — 1.6 enjeksiyonlu, arkadan itiş.
 * Gırtlaktan, tok ve hafif metalik sokak egzozu; 3000 rpm üstünde dolgun hırıltı,
 * gaz kesilince tek tük tok pat pat, hıza bağlı ince diferansiyel uğultusu.
 */
const atmacaSlx: EngineProfile = {
  id: 'atmaca-slx',
  name: 'Atmaca SLX',
  idleRpm: 850,
  limitRpm: 6200,
  camOpenRpm: 3000,

  irregularity: 0.65,
  pulseAttackMs: 0.72,
  pulseDecayMs: 5.4,
  combustNoise: 0.28,
  pulseEdge: 3.0,
  pulseEdgeMs: 0.6,

  exhaustDelayMs: 8.1,
  exhaustFeedback: 0.36,
  exhaustDamping: 0.52,
  resonances: [
    { freq: 105, q: 1.6, gain: 0.42 },
    { freq: 240, q: 1.85, gain: 1.1 },
    { freq: 620, q: 1.85, gain: 1.5 },
    { freq: 1120, q: 1.6, gain: 0.6 },
  ],
  exhaustCutoffMin: 850,
  exhaustCutoffMax: 2300,
  saturation: 1.65,

  intakeLevel: 0.46,
  intakeFreqMin: 340,
  intakeFreqMax: 960,
  intakeQ: 1.4,

  valveTick: 0.06,
  valveFreq: 1650,
  beltWhir: 0.022,
  mechHiss: 0.03,

  overrunRumble: 0.75,
  popRate: 0.34,
  popIntensity: 0.46,

  firstGearWhine: 0.05,
  diffWhine: 0.11,
  straightCutWhine: 0.0,

  shiftClunkGain: 0.42,
  shiftClunkPitch: 1.0,

  outputGain: 0.5,
};

/**
 * Poyraz Cup — 1.6 16V yarış motoru, düz geçişli egzoz.
 * Kuru, diri, sportif ve keskin — kulak tırmalamadan tiz harmonikli.
 * 950 rpm diri rölanti, baskın hava kutusu emmesi, 4500 rpm üstünde açılan yarış sesi,
 * gaz kesilince çıtırtı/patlama, ölçülü düz dişli şanzıman iniltisi, sert vites.
 */
const poyrazCup: EngineProfile = {
  id: 'poyraz-cup',
  name: 'Poyraz Cup',
  idleRpm: 950,
  limitRpm: 7000,
  camOpenRpm: 4500,

  irregularity: 0.80,
  pulseAttackMs: 0.42,
  pulseDecayMs: 3.6,
  combustNoise: 0.42,
  pulseEdge: 2.2,
  pulseEdgeMs: 0.4,

  exhaustDelayMs: 6.7,
  exhaustFeedback: 0.40,
  exhaustDamping: 0.32,
  resonances: [
    { freq: 130, q: 1.85, gain: 0.4 },
    { freq: 340, q: 1.95, gain: 1.05 },
    { freq: 900, q: 1.95, gain: 1.45 },
    { freq: 1580, q: 1.8, gain: 0.85 },
  ],
  exhaustCutoffMin: 1050,
  exhaustCutoffMax: 3000,
  saturation: 2.2,

  intakeLevel: 0.86,
  intakeFreqMin: 460,
  intakeFreqMax: 1550,
  intakeQ: 1.55,

  valveTick: 0.05,
  valveFreq: 1950,
  beltWhir: 0.032,
  mechHiss: 0.045,

  overrunRumble: 0.65,
  popRate: 1.05,
  popIntensity: 0.72,

  firstGearWhine: 0.06,
  diffWhine: 0.02,
  straightCutWhine: 0.16,

  shiftClunkGain: 0.58,
  shiftClunkPitch: 1.22,

  outputGain: 0.46,
};

/**
 * Hacıağa 131 — 1.3 itme çubuklu, tek karbüratör, arkadan itiş.
 * Atmaca'nın kardeşi ama daha ince ve daha uysal: belirgin supap tıkırtısı, karbüratör emişi,
 * hafif metalik egzoz, 4 vitesle yolda yükselen devir ve diferansiyel uğultusu.
 */
const haciaga131: EngineProfile = {
  id: 'haciaga-131',
  name: 'Hacıağa 131',
  idleRpm: 850,
  limitRpm: 5900,
  camOpenRpm: 3600,

  irregularity: 0.85,
  pulseAttackMs: 0.9,
  pulseDecayMs: 5.6,
  combustNoise: 0.2,
  pulseEdge: 2.9,
  pulseEdgeMs: 0.7,

  exhaustDelayMs: 9.4,
  exhaustFeedback: 0.33,
  exhaustDamping: 0.64,
  resonances: [
    { freq: 96, q: 1.55, gain: 0.5 },
    { freq: 220, q: 1.7, gain: 1.02 },
    { freq: 540, q: 1.7, gain: 1.25 },
    { freq: 960, q: 1.4, gain: 0.5 },
  ],
  exhaustCutoffMin: 760,
  exhaustCutoffMax: 1900,
  saturation: 1.25,

  intakeLevel: 0.52,
  intakeFreqMin: 290,
  intakeFreqMax: 760,
  intakeQ: 1.3,

  valveTick: 0.13,
  valveFreq: 1550,
  beltWhir: 0.024,
  mechHiss: 0.026,

  overrunRumble: 0.7,
  popRate: 0.14,
  popIntensity: 0.28,

  firstGearWhine: 0.1,
  diffWhine: 0.09,
  straightCutWhine: 0.0,

  shiftClunkGain: 0.4,
  shiftClunkPitch: 0.93,

  outputGain: 0.53,
};

/**
 * Bavyera 16V — 2.3 litre, 4 silindir 16 supap, her silindire ayrı gaz kelebeği, enjeksiyonlu.
 * Keskin ve metalik: baskın emme sesi, 4000 rpm üstünde canlanıp (jalopnik.com yol denemesi) 7250'ye kadar çığlık atan egzoz.
 */
const bavyera16v: EngineProfile = {
  id: 'bavyera-16v',
  name: 'Bavyera 16V',
  idleRpm: 900,
  limitRpm: 7250,
  camOpenRpm: 4000,

  irregularity: 0.55,
  pulseAttackMs: 0.5,
  pulseDecayMs: 4.4,
  combustNoise: 0.36,
  pulseEdge: 2.7,
  pulseEdgeMs: 0.46,

  exhaustDelayMs: 7.4,
  exhaustFeedback: 0.4,
  exhaustDamping: 0.38,
  resonances: [
    { freq: 118, q: 1.7, gain: 0.44 },
    { freq: 300, q: 1.9, gain: 1.05 },
    { freq: 790, q: 2.0, gain: 1.5 },
    { freq: 1420, q: 1.7, gain: 0.8 },
  ],
  exhaustCutoffMin: 950,
  exhaustCutoffMax: 2950,
  saturation: 1.9,

  intakeLevel: 1.25,
  intakeFreqMin: 420,
  intakeFreqMax: 1500,
  intakeQ: 1.55,

  valveTick: 0.07,
  valveFreq: 1850,
  beltWhir: 0.02,
  mechHiss: 0.045,

  overrunRumble: 0.7,
  popRate: 0.3,
  popIntensity: 0.42,

  firstGearWhine: 0.05,
  diffWhine: 0.05,
  straightCutWhine: 0.0,

  shiftClunkGain: 0.45,
  shiftClunkPitch: 1.1,

  outputGain: 0.47,
};

/**
 * Napoli Sprint — 1.6 çift eksantrik, iki çift boğazlı karbüratör, alüminyum blok.
 * Gazla kabaran karbüratör homurtusu (dört boğaz), sıcak ve gırtlaktan egzoz, gaz kesince patırtı; altta zincir ve supap sesi.
 */
const napoliSprint: EngineProfile = {
  id: 'napoli-sprint',
  name: 'Napoli Sprint',
  idleRpm: 850,
  limitRpm: 6600,
  camOpenRpm: 3300,

  irregularity: 1.05,
  pulseAttackMs: 0.7,
  pulseDecayMs: 4.9,
  combustNoise: 0.27,
  pulseEdge: 3.1,
  pulseEdgeMs: 0.6,

  exhaustDelayMs: 8.4,
  exhaustFeedback: 0.4,
  exhaustDamping: 0.48,
  resonances: [
    { freq: 110, q: 1.6, gain: 0.35 },
    { freq: 340, q: 1.9, gain: 1.4 },
    { freq: 740, q: 1.8, gain: 1.05 },
    { freq: 1300, q: 1.6, gain: 0.75 },
  ],
  exhaustCutoffMin: 820,
  exhaustCutoffMax: 2350,
  saturation: 1.6,

  intakeLevel: 1.4,
  intakeFreqMin: 300,
  intakeFreqMax: 900,
  intakeQ: 1.6,

  valveTick: 0.12,
  valveFreq: 1700,
  beltWhir: 0.03,
  mechHiss: 0.03,

  overrunRumble: 0.85,
  popRate: 0.6,
  popIntensity: 0.5,

  firstGearWhine: 0.09,
  diffWhine: 0.07,
  straightCutWhine: 0.0,

  shiftClunkGain: 0.38,
  shiftClunkPitch: 0.98,

  outputGain: 0.43,
};

/**
 * Yükçü 67 — 1.2 itme çubuklu, uzun kurslu (72 x 75 mm), düşük sıkıştırmalı (7.5), tek karbüratör; yük aracı.
 * Tembel ve kaba: 4500'de biten güç, yumuşak ama uzun patlama, uzun egzoz, bugüne göre gürültülü motor (auta5p.eu yol
 * denemesi) ve belirgin supap tıkırtısı. Gerçek veri: ölçüler, sıkıştırma, güç devri. Ses rengi tahmin; ölçümle
 * ayarlandı, kulakla değil.
 */
const yukcu67: EngineProfile = {
  id: 'yukcu-67',
  name: 'Yükçü 67',
  idleRpm: 800,
  limitRpm: 5200,
  camOpenRpm: 3400,

  irregularity: 1.25,
  pulseAttackMs: 1.3,
  pulseDecayMs: 7.2,
  combustNoise: 0.17,
  pulseEdge: 3.3,
  pulseEdgeMs: 1.0,

  exhaustDelayMs: 12.8,
  exhaustFeedback: 0.3,
  exhaustDamping: 0.74,
  resonances: [
    { freq: 74, q: 1.4, gain: 0.45 },
    { freq: 155, q: 1.5, gain: 0.95 },
    { freq: 340, q: 1.6, gain: 1.3 },
    { freq: 640, q: 1.3, gain: 0.8 },
  ],
  exhaustCutoffMin: 640,
  exhaustCutoffMax: 1450,
  saturation: 1.15,

  intakeLevel: 0.7,
  intakeFreqMin: 190,
  intakeFreqMax: 460,
  intakeQ: 1.2,

  valveTick: 0.28,
  valveFreq: 1300,
  beltWhir: 0.03,
  mechHiss: 0.02,

  overrunRumble: 0.85,
  popRate: 0.03,
  popIntensity: 0.14,

  firstGearWhine: 0.16,
  diffWhine: 0.04,
  straightCutWhine: 0.0,

  shiftClunkGain: 0.42,
  shiftClunkPitch: 0.8,

  outputGain: 0.5,
};

/**
 * Bozkır 71 — 1.3 itme çubuklu, kısa kurslu (81 x 63 mm), tek karbüratör; Bozkır 66'nın kasalı kardeşi.
 * Aynı motor ailesi, 1.2'den daha istekli: güç 5500'de gelir, o yüzden daha açık ve hırıltılı; rölantisi 700'de, ağır
 * ağır sallanır. Gerçek veri: ölçüler, güç devri, rölanti, en yüksek devir (5580). Ses rengi tahmin; ölçümle
 * ayarlandı, kulakla değil.
 */
const bozkir71: EngineProfile = {
  id: 'bozkir-71',
  name: 'Bozkır 71',
  idleRpm: 700,
  limitRpm: 5600,
  camOpenRpm: 3600,

  irregularity: 1.15,
  pulseAttackMs: 0.95,
  pulseDecayMs: 5.4,
  combustNoise: 0.21,
  pulseEdge: 3.3,
  pulseEdgeMs: 0.7,

  exhaustDelayMs: 10.2,
  exhaustFeedback: 0.36,
  exhaustDamping: 0.62,
  resonances: [
    { freq: 94, q: 1.5, gain: 0.5 },
    { freq: 215, q: 1.6, gain: 0.85 },
    { freq: 500, q: 1.7, gain: 1.35 },
    { freq: 880, q: 1.4, gain: 0.75 },
  ],
  exhaustCutoffMin: 780,
  exhaustCutoffMax: 1900,
  saturation: 1.3,

  intakeLevel: 0.72,
  intakeFreqMin: 260,
  intakeFreqMax: 700,
  intakeQ: 1.25,

  valveTick: 0.2,
  valveFreq: 1600,
  beltWhir: 0.025,
  mechHiss: 0.022,

  overrunRumble: 0.75,
  popRate: 0.1,
  popIntensity: 0.24,

  firstGearWhine: 0.14,
  diffWhine: 0.04,
  straightCutWhine: 0.0,

  shiftClunkGain: 0.38,
  shiftClunkPitch: 0.86,

  outputGain: 0.52,
};

export const ENGINE_PROFILES: Record<string, EngineProfile> = {
  'bozkir-66': bozkir66,
  'bozkir-71': bozkir71,
  'atmaca-slx': atmacaSlx,
  'poyraz-cup': poyrazCup,
  'haciaga-131': haciaga131,
  'bavyera-16v': bavyera16v,
  'napoli-sprint': napoliSprint,
  'yukcu-67': yukcu67,
};

export function getEngineProfile(id: string): EngineProfile {
  return ENGINE_PROFILES[id] ?? atmacaSlx;
}

export function cloneProfile(p: EngineProfile): EngineProfile {
  return {
    ...p,
    resonances: [
      { ...p.resonances[0] },
      { ...p.resonances[1] },
      { ...p.resonances[2] },
      { ...p.resonances[3] },
    ],
  };
}
