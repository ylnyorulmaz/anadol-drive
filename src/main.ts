import RAPIER from '@dimforge/rapier3d-compat';
import { ACESFilmicToneMapping, Matrix4, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } from 'three';
import './style.css';
import { AudioEngine } from './audio/AudioEngine';
import { CAMERA_NAMES, CameraRig } from './cameras';
import { carsConfig } from './carsConfig';
import { Hud, showError, showProgress } from './hud';
import { Input, type LookInput } from './input';
import { Menu } from './menu';
import { Race, RACE } from './race/Race';
import { TRAFFIC, Trip } from './road/Trip';
import { loadRecords, loadSettings, PLAIN, saveRecords, saveSettings } from './settings';
import { TouchPad } from './touch';
import { Car } from './vehicle/Car';
import { CarLights } from './vehicle/CarLights';
import { CarModel } from './vehicle/CarModel';
import { PHYSICS_DT } from './vehicle/CarPhysics';
import { simplifierReady } from './vehicle/simplify';
import { TurnSignals } from './vehicle/turnSignals';
import { Nature } from './world/nature/Nature';
import { Atmosphere } from './world/sky';
import { TyreEffects } from './world/TyreEffects';
import { World } from './world/World';

/** Varış takı bundan yakında ortaya çıkar (m): uzun yolda önünden daha önce de geçilir */
const FINISH_IN_SIGHT = 900;

async function start() {
  const canvas = document.querySelector('#view') as HTMLCanvasElement;
  const renderer = new WebGLRenderer({
    canvas, antialias: true, powerPreference: 'high-performance',
  });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  // Bütün araçlar baştan yüklenir, geçiş anında olur.
  const parts = carsConfig.map(() => 0);
  const loaded = (i: number) => (part: number) => {
    parts[i] = part;
    showProgress((parts.reduce((a, b) => a + b, 0) / parts.length) * 0.9); // kalanı pistin kurulması
  };
  const [, , ...models] = await Promise.all([RAPIER.init(), simplifierReady, ...carsConfig.map((c, i) => CarModel.load(c, loaded(i)))]);

  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 1, 0.1, 5000);
  const sky = new Atmosphere(scene, renderer);
  const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  physics.timestep = PHYSICS_DT;
  const world = new World(physics);
  scene.add(world.group, ...models.map((m) => m.root));
  const tyres = new TyreEffects(sky.dir);
  const nature = new Nature(world, sky.dir);
  const lights = new CarLights();
  scene.add(tyres.group, nature.group, lights.points);
  physics.step(); // ışın sorguları için ilk indeks

  const audio = new AudioEngine((on) => hud.setSound(on));
  const toggleSound = () => hud.setSound(audio.toggle());
  const hud = new Hud({ car: (i) => switchCar(i), toggleGearbox, toggleSound, pause: () => pause(), reset: () => tryReset() }, carsConfig.map((c) => c.name));
  hud.setSound(audio.enabled);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('sounds')) {
    void import('./audio/SoundPanel').then(({ SoundPanel }) => new SoundPanel((active) => audio.setPanelSolo(active)));
  }
  const settings = loadSettings(models.length, CAMERA_NAMES.length);
  const records = loadRecords();
  let previousRecord: number | undefined; // yarış başlarkenki rekor
  const repaint = () => models.forEach((m) => m.paint(settings.colors[m.cfg.id] ?? null, settings.stickers[m.cfg.id] ?? PLAIN));
  repaint();
  let car = new Car(physics, models[settings.car], world.offroad, world.kerbs);
  const rig = new CameraRig(camera, car.model.cfg.cameras, physics);
  rig.mode = settings.camera;

  // --- Yoldaki öteki arabalar. Yarışta oyuncunun arabasının boyalı kopyaları, yol modunda karışık trafik.
  // Modeller bir kez üretilip saklanır.
  const rivalModels = new Map<CarModel, CarModel[]>();
  let trafficModels: CarModel[] | null = null;
  let rivals: Car[] = [];
  let race: Race | null = null;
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
    race = new Race(world.track, world.startLine, world.ramps, car, rivals, settings.laps, settings.difficulty);
    previousRecord = records[car.model.cfg.id];
    rig.jump();
    refreshView();
  };

  const newTrip = () => {
    clearRace();
    if (!trafficModels) {
      trafficModels = TRAFFIC.map((t) => models.find((m) => m.cfg.id === t.car)!.paintedCopy(t.color));
      trafficModels.forEach((m) => scene.add(m.root));
    }
    putOnRoad(trafficModels);
    world.showRamps(false);
    trip = new Trip(physics, world.track, world.startLine, world.finishLine, car, rivals, settings.route);
    rig.jump();
    refreshView();
  };

  const refreshView = () => {
    rig.mounts = car.model.cfg.cameras;
    models.forEach((m) => (m.root.visible = m === car.model));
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
  };
  const setGearbox = (mode: 'auto' | 'manual') => {
    settings.gearbox = car.physics.drivetrain.mode = mode;
    saveSettings(settings);
  };
  function toggleGearbox() {
    setGearbox(car.physics.drivetrain.mode === 'auto' ? 'manual' : 'auto');
  }
  const setCamera = (index: number) => {
    rig.setMode(index);
    settings.camera = index;
    saveSettings(settings);
    if (preview === null) refreshView();
  };
  const reset = () => {
    if (trip) trip.rescue();
    else {
      const t = car.physics.body.translation();
      const s = world.track.at(world.track.nearest(t.x, t.z).index);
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
    saveSettings(settings);
    clearRace();
    const model = models[settings.car];
    if (model !== car.model) {
      car.physics.dispose();
      car = new Car(physics, model, world.offroad, world.kerbs);
    }
    car.physics.drivetrain.mode = TouchPad.active ? 'auto' : settings.gearbox; // ekranda vites tuşu yok
    driving = true;
    if (settings.mode === 'race') newRace();
    else if (settings.mode === 'road') newTrip();
    else {
      car.teleport(spot.p, spot.t);
      rig.jump();
      refreshView();
    }
    menu.close();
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
    if (index === null) {
      rig.setShowcase(false);
      rig.jump();
      refreshView();
      draw(1); // duraklatılmış yarışa dönüldüyse araba ve kamera yerine geçsin
    } else {
      models.forEach((m, i) => (m.root.visible = i === index));
      models[index].setInsideView(false);
      models[index].park(spot.p, spotTurn);
      rig.preview(models[index].cfg.cameras, first ? 2.5 : undefined);
    }
  };
  const menu = new Menu({
    settings, records, active: isActive, sound: () => audio.enabled, start: startDriving, toggleSound, setGearbox, setCamera, repaint,
    tick: (chosen) => audio.tick(chosen),
    changed: (screen) => {
      input.release();
      audio.setPaused(screen !== null && screen !== 'results');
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
    camera: () => setCamera((rig.mode + 1) % CAMERA_NAMES.length),
    car: switchCar,
    shift: (dir) => {
      const { drivetrain, speed } = car.physics;
      if (drivetrain.mode !== 'manual') setGearbox('manual'); // vitese dokunmak manuele geçirir
      drivetrain.shift(dir, speed);
    },
    toggleGearbox,
    toggleSound,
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
    }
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
        nature.update(Math.min(dt, 0.1), camera, null, []);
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
    if (car.y < -40) reset(); // haritadan düştüyse

    draw(accumulator / PHYSICS_DT, dt, input.readLook());
    tyres.update(Math.min(dt, 0.1), car, rivals);
    nature.update(Math.min(dt, 0.1), camera, car, rivals);
    if (race || trip?.state === 'finished') signals.off();
    else signals.update(dt, car.physics.speed, controls.steer, trip);
    hud.setSignal(signals.lit && signals.side > 0, signals.lit && signals.side < 0);
    updateLights();
    if (trip) world.showFinish(trip.left < FINISH_IN_SIGHT);
    audio.update(dt, { car, rivals, race: session(), camera, cameraMode: rig.showcase ? 0 : rig.mode });
    hud.update(car.physics);
    if (race) {
      const { id } = car.model.cfg, { bestLap } = race.player;
      if (bestLap < (records[id] ?? Infinity)) { // hemen yaz: yarış yarıda bırakılsa da kalsın
        records[id] = bestLap;
        saveRecords(records);
      }
    }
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

  // Konsoldan inceleme/ayar için (yalnızca `npm run dev`)
  if (import.meta.env.DEV) Object.assign(window, {
    game: {
      physics, world, nature, rig, renderer, scene, audio, menu, settings, switchCar, newRace,
      verifyAudio: () => import('./audio/offlineVerify').then((m) => m.runOfflineVerification()),
      get car() { return car; }, get race() { return race; }, get trip() { return trip; }, signals, get rivals() { return rivals; },
    },
  });

  // Bütün araçlar görünürken bir kare çiz: shader ve dokular hazır olsun, geçişte takılma olmasın.
  car.teleport(spot.p, spot.t);
  models.forEach((m) => {
    m.root.visible = true;
    m.root.position.copy(world.track.atDistance(world.startLine).p);
  });
  car.render(1);
  sky.follow(car.position);
  rig.update(0, car.position, car.rotation, 0, () => -Infinity);
  renderer.render(scene, camera);
  refreshView();
  menu.open('main');
  renderer.setAnimationLoop(frame);
  hud.ready();
}

start().catch((err) => {
  console.error(err);
  showError('Başlatılamadı. Tarayıcında WebGL 2 açık mı? Ayrıntı konsolda.');
});
