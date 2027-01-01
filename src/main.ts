import RAPIER from '@dimforge/rapier3d-compat';
import { ACESFilmicToneMapping, Matrix4, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, setConsoleFunction, Vector3, WebGLRenderer } from 'three';
import './style.css';
import { AudioEngine } from './audio/AudioEngine';
import { Radio } from './audio/Radio';
import { CAMERA_NAMES, cameraCount, CameraRig } from './cameras';
import { carsConfig } from './carsConfig';
import { Hud, showError, showNotice } from './hud';
import { Input, type LookInput } from './input';
import { loadCars } from './loadCars';
import { log, startLog } from './log';
import { Menu } from './menu';
import { drawForm, Race, RACE } from './race/Race';
import { TRAFFIC, Trip } from './road/Trip';
import { PlayerError, safe } from './safe';
import { loadRecords, loadSettings, PLAIN, saveRecords, saveSettings } from './settings';
import { TouchPad } from './touch';
import { Car } from './vehicle/Car';
import { CarLights } from './vehicle/CarLights';
import type { CarModel } from './vehicle/CarModel';
import { PHYSICS_DT } from './vehicle/CarPhysics';
import { simplifierReady } from './vehicle/simplify';
import { TurnSignals } from './vehicle/turnSignals';
import { Nature } from './world/nature/Nature';
import { Atmosphere } from './world/sky';
import { TyreEffects } from './world/TyreEffects';
import { World } from './world/World';

/** Varış takı bundan yakında ortaya çıkar (m): uzun yolda önünden daha önce de geçilir */
const FINISH_IN_SIGHT = 900;
/** Üst üste bu kadar kare bozulursa sürüş bırakılıp menüye dönülür; menüde de sürerse oyun durur */
const BAD_FRAMES = { leave: 3, stop: 10 };
/** Kopan görüntü bu kadar sürede dönmezse yeniden yükleme önerilir (ms); sayfa arkadayken sayılmaz */
const GPU_WAIT = 8000;
/** Kare hızı sürerken bu aralıkla günlüğe yazılır (s) */
const PACE_EVERY = 30;
const LEFT = 'Bir hata oldu, sürüş yarıda kaldı. Menüden yeniden başlayabilirsin.';
const STOPPED = 'Oyun bir hata yüzünden durdu. Yeniden dene; rekorların ve ayarların silinmez.';
const CUT = {
  warn: 'Yolu kestin, bu tur böyle sayılmaz. Yola dön (R) seni ayrıldığın yere koyar.',
  voided: 'Yolu kestiğin için bu tur sayılmadı.',
};
const GPU_GONE = 'Ekran kartı bağlantısı koptu ve geri gelmedi. Yeniden dene; rekorların ve ayarların silinmez.';

function openRenderer(canvas: HTMLCanvasElement) {
  try {
    const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    log.info('görüntü', 'WebGL 2 açıldı', { kart: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER), doku: renderer.capabilities.maxTextureSize });
    return renderer;
  } catch (err) {
    throw new PlayerError('Tarayıcın 3B görüntüyü (WebGL 2) açamadı. Tarayıcını güncelle, ayarlarında donanım hızlandırmanın açık olduğuna bak.', err);
  }
}

async function start() {
  const canvas = document.querySelector('#view') as HTMLCanvasElement;
  log.info('açılış', 'Cihaz', {
    tarayıcı: navigator.userAgent, ekran: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, dokunmatik: matchMedia('(pointer: coarse)').matches,
    çekirdek: navigator.hardwareConcurrency, internet: navigator.onLine, adres: location.search,
  });
  // Three.js'in kendi uyarıları da (gölgelendirici, doku, kopan bağlam) günlüğe düşsün
  setConsoleFunction((type, message, ...rest) => log[type === 'log' ? 'info' : type]('three', message, rest.length ? rest.join(' ') : undefined));
  const renderer = openRenderer(canvas);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  // Bütün araçlar baştan yüklenir, geçiş anında olur.
  const [models] = await Promise.all([
    loadCars(carsConfig),
    RAPIER.init().catch((err: unknown) => { throw new PlayerError('Tarayıcın oyunun fizik motorunu açamadı. Tarayıcını güncelleyip yeniden dene.', err); }),
    simplifierReady,
  ]);
  const usable = models.filter((m) => m !== null);
  if (!usable.length) throw new PlayerError('Araba modelleri inmedi. İnternetini kontrol edip yeniden dene.');
  let mark = performance.now();
  const step = (what: string) => {
    const now = performance.now();
    log.debug('açılış', `${what}, ${Math.round(now - mark)} ms`);
    mark = now;
  };

  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 1, 0.1, 5000);
  const sky = new Atmosphere(scene, renderer);
  const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  physics.timestep = PHYSICS_DT;
  const world = new World(physics);
  scene.add(world.group, ...usable.map((m) => m.root));
  step('Pist kuruldu');
  const tyres = new TyreEffects(sky.dir);
  const nature = new Nature(world, sky.dir);
  const lights = new CarLights();
  scene.add(tyres.group, nature.group, lights.points);
  step('Çevre kuruldu');
  physics.step(); // ışın sorguları için ilk indeks

  let stopped = false; // hata yüzünden durdu
  const audio = new AudioEngine((on) => {
    hud.setSound(on);
    menu.refresh(); // açılamadıysa ayarlarda yazsın
  });
  const toggleSound = () => {
    hud.setSound(audio.toggle());
    allowRadio();
  };
  const radio = new Radio({ hiss: (level) => audio.setHiss(level), show: (genre, detail) => hud.setRadio(genre, detail), notice: showNotice });
  /** Yayın yalnız sürerken ve ses açıkken çalar */
  const allowRadio = () => radio.allow(!stopped && audio.enabled && !document.hidden && (menu.screen === null || menu.screen === 'results'));
  const turnRadio = () => {
    if (!audio.enabled) return showNotice('Ses kapalı. Radyo için önce sesi aç.', 4);
    radio.pick(radio.following);
    settings.radio = radio.playing;
    saveSettings(settings);
  };
  const hud = new Hud({ car: (i) => switchCar(i), toggleGearbox, toggleSound, radio: turnRadio, pause: () => pause(), reset: () => tryReset() }, carsConfig.map((c) => c.name));
  hud.setSound(audio.enabled);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('sounds')) {
    void import('./audio/SoundPanel').then(({ SoundPanel }) => new SoundPanel((active) => audio.setPanelSolo(active)));
  }
  const settings = loadSettings(models.length, CAMERA_NAMES.length);
  const records = loadRecords();
  if (!models[settings.car]) settings.car = models.indexOf(usable[0]); // kayıtlı arabanın modeli inmedi
  log.info('açılış', 'Tercihler', { ...settings, araba: carsConfig[settings.car].name, rekorlar: records, ses: audio.enabled });
  let previousRecord: number | undefined; // yarış başlarkenki rekor
  const repaint = () => usable.forEach((m) => m.paint(settings.colors[m.cfg.id] ?? null, settings.stickers[m.cfg.id] ?? PLAIN));
  repaint();
  /** Seçili arabanın modeli; menü inmeyen arabayı seçtirmez */
  const chosen = () => models[settings.car] ?? usable[0];
  let car = new Car(physics, chosen(), world.offroad, world.kerbs);
  const rig = new CameraRig(camera, car.model.cfg.cameras, physics);
  rig.setMode(settings.camera);

  // --- Yoldaki öteki arabalar. Yarışta oyuncunun arabasının boyalı kopyaları, yol modunda karışık trafik.
  // Modeller bir kez üretilip saklanır.
  const rivalModels = new Map<CarModel, CarModel[]>();
  let trafficModels: CarModel[] | null = null;
  let rivals: Car[] = [];
  let race: Race | null = null;
  let favourite: number | undefined; // son yarışın en usta rakibi
  const told = { cut: false, voided: 0 }; // kestirme için oyuncuya ne söylendi
  let trip: Trip | null = null;
  const signals = new TurnSignals((on) => audio.relay(on));

  const clearRace = () => {
    for (const r of rivals) {
      r.physics.dispose();
      r.model.root.visible = false;
    }
    rivals = [];
    race = trip = null;
    world.showRamps(true);
    world.showFinish(false);
    signals.off();
    tyres.clear();
  };
  const putOnRoad = (copies: CarModel[]) => {
    rivals = copies.map((m) => {
      m.root.visible = true;
      return new Car(physics, m, world.offroad, world.kerbs);
    });
  };
  const newRace = () => {
    clearRace();
    let copies = rivalModels.get(car.model);
    if (!copies) {
      copies = RACE.rivals.map((r) => car.model.paintedCopy(r.color));
      copies.forEach((m) => scene.add(m.root));
      rivalModels.set(car.model, copies);
    }
    putOnRoad(copies);
    const form = drawForm(favourite);
    favourite = form[0];
    race = new Race(world.track, world.startLine, world.ramps, car, rivals, settings.laps, settings.difficulty, form);
    previousRecord = records[car.model.cfg.id];
    told.cut = false;
    told.voided = 0;
    rig.jump();
    refreshView();
    log.info('yarış', 'Yeni yarış', { araba: car.model.cfg.name, tur: settings.laps, zorluk: settings.difficulty, vites: car.physics.drivetrain.mode, favori: RACE.rivals[favourite].name });
  };

  const newTrip = () => {
    clearRace();
    if (!trafficModels) {
      trafficModels = TRAFFIC.map((t) => (usable.find((m) => m.cfg.id === t.car) ?? usable[0]).paintedCopy(t.color));
      trafficModels.forEach((m) => scene.add(m.root));
    }
    putOnRoad(trafficModels);
    world.showRamps(false);
    trip = new Trip(physics, world.track, world.startLine, world.finishLine, car, rivals, settings.route);
    rig.jump();
    refreshView();
    log.info('yol', 'Yeni yol', { araba: car.model.cfg.name, yol: settings.route, metre: Math.round(trip.left), vites: car.physics.drivetrain.mode });
  };

  const refreshView = () => {
    rig.mounts = car.model.cfg.cameras;
    usable.forEach((m) => (m.root.visible = m === car.model));
    car.model.setInsideView(rig.mode === 2 && !rig.showcase);
    hud.setCamera(rig.name);
    hud.setCar(models.indexOf(car.model), car.physics.cfg.engine.limit);
    hud.setMode(race ? 'race' : trip ? 'road' : 'free');
    hud.setShowcase(rig.showcase);
  };
  const switchCar = (index: number) => {
    const model = models[index];
    if (!model || model === car.model || race || trip) return; // yarışta ve yolda araba değişmez
    settings.car = index;
    saveSettings(settings);
    const old = car;
    car = new Car(physics, model, world.offroad, world.kerbs);
    car.physics.takeOver(old.physics); // aynı yer, yön, hız ve vites modu
    old.physics.dispose();
    car.snap();
    rig.resetLook();
    refreshView();
    log.debug('sürüş', `Araba: ${model.cfg.name}`);
  };
  const setGearbox = (mode: 'auto' | 'manual') => {
    settings.gearbox = car.physics.drivetrain.mode = mode;
    log.debug('sürüş', `Vites: ${mode}`);
    saveSettings(settings);
  };
  function toggleGearbox() {
    setGearbox(car.physics.drivetrain.mode === 'auto' ? 'manual' : 'auto');
  }
  const setCamera = (index: number) => {
    rig.setMode(index);
    settings.camera = index;
    log.debug('sürüş', `Kamera: ${CAMERA_NAMES[index]}`);
    saveSettings(settings);
    if (preview === null) refreshView();
  };
  const reset = () => {
    log.debug('sürüş', 'Yola döndü', { kmh: Math.round(car.physics.speed * 3.6), dik: +car.physics.upright.toFixed(2) });
    if (trip) trip.rescue();
    else {
      const t = car.physics.body.translation();
      const s = race ? race.returnPlayer() : world.track.at(world.track.nearest(t.x, t.z).index);
      car.teleport(s.p, s.t);
    }
    rig.jump();
  };

  // --- Menü. Arkada ya donmuş yarış karesi ya da start çizgisinde dönen seçili araba durur.
  let driving = false; // en az bir kez başlatıldı mı
  let preview: number | null = null;
  const spot = world.track.atDistance(world.startLine);
  const spotTurn = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(spot.left, new Vector3().crossVectors(spot.t, spot.left).normalize(), spot.t),
  );
  const session = () => race ?? trip;
  const isActive = () => driving && session()?.state !== 'finished';
  const startDriving = () => {
    showNotice('');
    try {
      prepareDrive();
    } catch (err) {
      log.error('sürüş', 'Başlatılamadı', err);
      try {
        leaveDrive('Sürüş başlatılamadı. Yeniden dene; yine olmazsa sayfayı yenile.');
      } catch (e) {
        log.error('sürüş', 'Toparlanamadı', e);
        stopGame(STOPPED);
      }
    }
  };
  const prepareDrive = () => {
    saveSettings(settings);
    clearRace();
    const model = chosen();
    if (model !== car.model) {
      car.physics.dispose();
      car = new Car(physics, model, world.offroad, world.kerbs);
    }
    car.physics.drivetrain.mode = TouchPad.active ? 'auto' : settings.gearbox; // ekranda vites tuşu yok
    driving = true;
    radio.pick(settings.mode === 'race' ? null : settings.radio); // yarışta motor ve lastik duyulsun, isteyen açar
    if (settings.mode === 'race') newRace();
    else if (settings.mode === 'road') newTrip();
    else {
      car.teleport(spot.p, spot.t);
      rig.jump();
      refreshView();
      log.info('sürüş', 'Serbest sürüş', { araba: car.model.cfg.name, vites: car.physics.drivetrain.mode });
    }
    menu.close();
  };
  /** Sürüş bozuldu: arabaları kaldırır, start çizgisine yeni bir araba koyar, ana menüye döner */
  const leaveDrive = (why: string) => {
    driving = false;
    accumulator = 0;
    clearRace();
    car.physics.dispose(); // bozulan sayılar tekerlek denetleyicisinde de kalır, sıfırlamak yetmez
    car = new Car(physics, chosen(), world.offroad, world.kerbs);
    car.teleport(spot.p, spot.t);
    menu.home();
    showNotice(why);
  };
  /** Arabaları ve kamerayı son fizik durumuna yerleştirir */
  const draw = (alpha: number, dt = 0, look?: LookInput) => {
    car.render(alpha);
    rivals.forEach((r) => r.render(alpha));
    rig.shake = car.physics.shake + car.physics.rough * 0.8; // toprakta asfalttakinden beter sallanır
    rig.update(dt, car.position, car.rotation, car.physics.speed, (x, z) => world.track.terrainHeight(x, z), look);
    sky.follow(car.position);
  };
  const setPreview = (index: number | null) => {
    if (index === preview) return;
    const first = preview === null;
    preview = index;
    if (first || index === null) aimView();
    rivals.forEach((r) => (r.model.root.visible = index === null));
    tyres.group.visible = index === null;
    if (index !== null) lights.points.visible = false;
    const shown = index === null ? null : models[index];
    if (!shown) {
      rig.setShowcase(false);
      rig.jump();
      refreshView();
      draw(1); // duraklatılmış yarışa dönüldüyse araba ve kamera yerine geçsin
    } else {
      usable.forEach((m) => (m.root.visible = m === shown));
      shown.setInsideView(false);
      shown.park(spot.p, spotTurn);
      rig.preview(shown.cfg.cameras, first ? 2.5 : undefined);
    }
  };
  const menu = new Menu({
    settings, records, active: isActive, start: startDriving, available: (i) => models[i] !== null,
    sound: () => (audio.broken ? 'broken' : audio.enabled ? 'on' : 'off'),
    toggleSound, setGearbox, setCamera, repaint,
    tick: (chosen) => audio.tick(chosen),
    changed: (screen) => {
      input.release();
      audio.setPaused(screen !== null && screen !== 'results');
      allowRadio();
      setPreview(screen === 'race' || (screen !== null && screen !== 'results' && !isActive()) ? settings.car : null);
      aimView(); // panelin boyu ekrandan ekrana değişir
      hud.show(driving && preview === null);
    },
  }, carsConfig);
  const pause = () => {
    if (rig.showcase) {
      rig.setShowcase(false);
      refreshView();
    }
    menu.open('main');
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && menu.screen === null) pause();
    allowRadio(); // sonuç ekranında menü açılmaz
  });

  /** Yarışta ışık yok; yolda ve boş pistte sinyaller, yolda trafiğin farları da */
  const updateLights = () => {
    lights.begin(renderer.domElement.height, pixelRatio, camera.fov);
    if (!race) {
      const { lit, side } = signals, blink = performance.now() % 700 < 380;
      lights.add(car, camera.position, { head: 0, left: lit && side > 0, right: lit && side < 0 });
      trip?.traffic.forEach((t) => lights.add(t.car, camera.position, {
        head: t.wrecked ? 0 : t.flash && performance.now() % 320 < 160 ? 2.5 : 1,
        left: t.wrecked && blink, right: t.wrecked && blink,
      }));
    }
    lights.end();
  };

  const tryReset = () => { if (race?.state !== 'countdown') reset(); };
  const input = new Input({
    reset: tryReset,
    camera: () => setCamera((rig.mode + 1) % cameraCount(car.model.cfg.cameras)),
    car: switchCar,
    shift: (dir) => {
      const { drivetrain, speed } = car.physics;
      if (drivetrain.mode !== 'manual') setGearbox('manual'); // vitese dokunmak manuele geçirir
      drivetrain.shift(dir, speed);
    },
    toggleGearbox,
    toggleSound,
    radio: turnRadio,
    toggleShowcase: () => {
      rig.setShowcase(!rig.showcase);
      refreshView();
    },
    escape: () => {
      if (!rig.showcase) return pause();
      rig.setShowcase(false);
      refreshView();
    },
    pause,
    menuKey: (e) => menu.key(e),
  }, canvas, new TouchPad(document.querySelector('#touch') as HTMLElement));
  hud.setCredits(carsConfig.flatMap((c) => c.credit ?? []));

  // --- Çözünürlük: kare süresi 60 FPS'i aşarsa kademeli düşür
  let pixelRatio = Math.min(devicePixelRatio, 2);
  function resize() {
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(innerWidth, innerHeight, false);
    aimView();
  }
  /** Menüde araba, soldaki panelin yanında (dikey ekranda üstünde) kalan boşluğa ortalanır */
  function aimView() {
    camera.aspect = innerWidth / innerHeight;
    const panel = document.querySelector('#screens > :not([hidden])')?.getBoundingClientRect();
    if (preview !== null && panel) {
      const wide = innerWidth > innerHeight;
      const shiftX = wide ? -panel.right / 2 : 0, shiftY = wide ? 0 : (innerHeight - Math.max(panel.top, 160)) / 2;
      camera.setViewOffset(innerWidth, innerHeight, shiftX, shiftY, innerWidth, innerHeight);
    } else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();
  let slowTime = 0, frameAvg = 1 / 60;
  const adaptResolution = (dt: number) => {
    if (dt > 0.2) return; // sekme değişimi vb.
    frameAvg += (dt - frameAvg) * 0.05;
    slowTime = frameAvg > 1 / 54 ? slowTime + dt : 0;
    if (slowTime > 1.5 && pixelRatio > 0.75) {
      pixelRatio = Math.max(0.75, pixelRatio * 0.85);
      slowTime = 0;
      resize();
      log.info('görüntü', `Kareler yavaş, çözünürlük ${pixelRatio.toFixed(2)} oldu`, { kareHızı: Math.round(1 / frameAvg) });
    }
  };

  // Kare hızı özeti: yalnız sürerken, sayı tutmaktan başka iş yapmaz
  const pace = { time: 0, frames: 0, worst: 0 };
  const notePace = (dt: number) => {
    if (dt > 0.5) return log.debug('görüntü', `Uzun donma, ${Math.round(dt * 1000)} ms`);
    pace.time += dt;
    pace.frames++;
    pace.worst = Math.max(pace.worst, dt);
    if (pace.time < PACE_EVERY) return;
    log.info('görüntü', `${Math.round(pace.frames / pace.time)} kare/s`, { enUzunKareMs: Math.round(pace.worst * 1000), çözünürlük: +pixelRatio.toFixed(2) });
    pace.time = pace.frames = pace.worst = 0;
  };

  // Süs sayılan parçalar: biri bozulursa yalnız o durur
  const updateTyres = safe('duman ve iz', (dt: number) => tyres.update(dt, car, rivals), () => { tyres.group.visible = false; });
  const updateNature = safe('çevre', (dt: number, driving: boolean) => nature.update(dt, camera, driving ? car : null, driving ? rivals : []));
  const updateSignals = safe('sinyal', (dt: number, steer: number) => {
    if (race || trip?.state === 'finished') signals.off();
    else signals.update(dt, car.physics.speed, steer, trip);
    hud.setSignal(signals.lit && signals.side > 0, signals.lit && signals.side < 0);
    updateLights();
  }, () => { lights.points.visible = false; });

  const updateRadio = safe('radyo', (dt: number) => radio.update(dt, car.physics.shake, car.physics.upright), () => radio.pick(null));

  const tellCut = ({ cut, voided }: Race) => {
    if (voided !== told.voided) showNotice(CUT.voided);
    else if (cut !== told.cut) showNotice(cut ? CUT.warn : '');
    told.cut = cut;
    told.voided = voided;
  };

  const flipped = document.querySelector('#flipped') as HTMLElement;
  let flippedFor = 0;
  let last = performance.now(), accumulator = 0;
  const frame = (now: number) => {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    adaptResolution(dt);

    if (menu.screen !== null && menu.screen !== 'results') {
      const look = input.readLook();
      if (preview !== null) {
        rig.update(dt, spot.p, spotTurn, 0, (x, z) => world.track.terrainHeight(x, z), look);
        sky.follow(spot.p);
        updateNature(Math.min(dt, 0.1), false);
      }
      renderer.render(scene, camera);
      return;
    }

    const controls = input.read(Math.min(dt, 0.1));
    accumulator += Math.min(dt, 0.1);
    while (accumulator >= PHYSICS_DT) {
      if (race) race.step(controls);
      else if (trip) trip.step(controls);
      else car.physics.step(controls);
      physics.step();
      race?.measure();
      trip?.measure();
      car.capture();
      rivals.forEach((r) => r.capture());
      accumulator -= PHYSICS_DT;
    }
    if (car.broken || rivals.some((r) => r.broken)) { // sürerse Rapier de çöker; hemen bırak
      log.error('fizik', `Arabanın sayıları bozuldu (NaN), ${car.broken ? 'oyuncununki' : 'başka araba'}`);
      return leaveDrive(LEFT);
    }
    if (car.y < -40) reset(); // haritadan düştüyse
    notePace(dt);

    draw(accumulator / PHYSICS_DT, dt, input.readLook());
    updateTyres(Math.min(dt, 0.1));
    updateNature(Math.min(dt, 0.1), true);
    updateSignals(dt, controls.steer);
    if (trip) world.showFinish(trip.left < FINISH_IN_SIGHT);
    audio.update(dt, { car, rivals, race: session(), camera, cameraMode: rig.showcase ? 0 : rig.mode });
    updateRadio(Math.min(dt, 0.1));
    hud.update(car.physics);
    if (race) {
      const { id } = car.model.cfg, { bestLap } = race.player;
      if (bestLap < (records[id] ?? Infinity)) { // hemen yaz: yarış yarıda bırakılsa da kalsın
        records[id] = bestLap;
        log.info('yarış', `Yeni rekor, ${car.model.cfg.name} ${bestLap.toFixed(2)} s`);
        saveRecords(records);
      }
    }
    if (race) tellCut(race);
    hud.updateRace(race, records[car.model.cfg.id]);
    hud.updateTrip(trip);
    // Devrilip duran oyuncuya yola dönüşü hatırlat
    flippedFor = car.physics.upright < 0.4 && Math.abs(car.physics.speed) < 4 ? flippedFor + dt : 0;
    flipped.hidden = flippedFor < 0.8 || session()?.state === 'finished';
    if (session()?.state === 'finished') {
      if (menu.screen === null) menu.open('results');
      if (race) menu.updateResults(race, previousRecord);
      if (trip) menu.updateArrival(trip);
    }
    renderer.render(scene, camera);
  };

  // --- Bozulan kare. Tek seferlikse geçilir; sürüyorsa sürüş bırakılır; menüde de sürüyorsa oyun durur.
  let badFrames = 0, gpuLost = false;
  const stopGame = (why: string) => {
    stopped = true;
    renderer.setAnimationLoop(null);
    audio.setPaused(true);
    allowRadio();
    showNotice('');
    showError(why);
  };
  const guardedFrame = (now: number) => {
    if (gpuLost) {
      last = now;
      return;
    }
    try {
      frame(now);
      badFrames = 0;
    } catch (err) {
      log.error('kare', driving ? 'Sürerken hata' : 'Menüde hata', err);
      badFrames++;
      try {
        if (badFrames === BAD_FRAMES.leave && driving) leaveDrive(LEFT);
        else if (badFrames >= BAD_FRAMES.stop) stopGame(STOPPED);
      } catch (e) {
        log.error('kare', 'Sürüş toparlanamadı', e);
        stopGame(STOPPED);
      }
    }
  };

  // --- Ekran kartı bağlantısı kopması (telefon belleği dolunca, sürücü çökünce). Three.js kendi kaynaklarını yeniden kurar.
  let gpuTimer = 0;
  const waitForGpu = () => {
    clearTimeout(gpuTimer);
    gpuTimer = window.setTimeout(() => {
      if (!gpuLost) return;
      if (document.hidden) return waitForGpu();
      log.error('görüntü', 'Ekran kartı bağlantısı dönmedi');
      stopGame(GPU_GONE);
    }, GPU_WAIT);
  };
  const loseGpu = () => {
    gpuLost = true;
    log.error('görüntü', 'Ekran kartı bağlantısı koptu', { doku: renderer.info.memory.textures, geometri: renderer.info.memory.geometries, çözünürlük: pixelRatio });
    if (menu.screen === null) pause();
    showNotice('Görüntü koptu, geri gelmesi bekleniyor', Infinity);
    waitForGpu();
  };
  canvas.addEventListener('webglcontextlost', loseGpu);
  canvas.addEventListener('webglcontextrestored', () => { // Three.js'inki daha önce kaydoldu, önce o çalışır
    clearTimeout(gpuTimer);
    if (stopped) return;
    try {
      sky.paintSky();
      resize();
      gpuLost = false;
      log.info('görüntü', 'Ekran kartı bağlantısı geri geldi');
      showNotice('Görüntü geri geldi', 3);
    } catch (err) {
      log.error('görüntü', 'Görüntü yeniden kurulamadı', err);
      stopGame(GPU_GONE);
    }
  });

  // Konsoldan inceleme/ayar için (yalnızca `npm run dev`)
  if (import.meta.env.DEV) Object.assign(window, {
    game: {
      physics, world, sky, nature, rig, renderer, scene, audio, radio, menu, settings, switchCar, newRace,
      verifyAudio: () => import('./audio/offlineVerify').then((m) => m.runOfflineVerification()),
      get car() { return car; }, get race() { return race; }, get trip() { return trip; }, signals, get rivals() { return rivals; },
    },
  });

  // Bütün araçlar görünürken bir kare çiz: shader ve dokular hazır olsun, geçişte takılma olmasın.
  car.teleport(spot.p, spot.t);
  usable.forEach((m) => {
    m.root.visible = true;
    m.root.position.copy(world.track.atDistance(world.startLine).p);
  });
  car.render(1);
  sky.follow(car.position);
  rig.update(0, car.position, car.rotation, 0, () => -Infinity);
  renderer.render(scene, camera);
  refreshView();
  step('İlk kare çizildi');
  menu.open('main');
  renderer.setAnimationLoop(guardedFrame);
  if (renderer.getContext().isContextLost()) loseGpu(); // yüklenirken koptuysa olay kaçmıştır
  hud.ready();
  log.info('açılış', `Oyun hazır, ${(performance.now() / 1000).toFixed(1)} s`, usable.length < models.length ? { eksikAraba: models.length - usable.length } : undefined);
}

document.documentElement.dataset.started = ''; // index.html'deki yedek hata ekranı devreden çıksın
startLog();
start().catch((err: unknown) => {
  log.error('açılış', 'Oyun açılamadı', err);
  showError(err instanceof PlayerError ? err.message : 'Oyun açılamadı. Yeniden dene; yine olmazsa kaydı kopyalayıp gönder.');
});
