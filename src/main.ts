import RAPIER from '@dimforge/rapier3d-compat';
import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import './style.css';
import { AudioEngine } from './audio/AudioEngine';
import { CameraRig } from './cameras';
import { carsConfig } from './carsConfig';
import { Hud, showError } from './hud';
import { Input } from './input';
import { Race, RACE } from './race/Race';
import { Car } from './vehicle/Car';
import { CarModel } from './vehicle/CarModel';
import { PHYSICS_DT } from './vehicle/CarPhysics';
import { simplifierReady } from './vehicle/simplify';
import { Atmosphere } from './world/sky';
import { World } from './world/World';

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
  const [, , ...models] = await Promise.all([RAPIER.init(), simplifierReady, ...carsConfig.map((c) => CarModel.load(c))]);

  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 1, 0.1, 5000);
  const sky = new Atmosphere(scene, renderer);
  const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  physics.timestep = PHYSICS_DT;
  const world = new World(physics);
  scene.add(world.group, ...models.map((m) => m.root));
  physics.step(); // ışın sorguları için ilk indeks

  const audio = new AudioEngine((on) => hud.setSound(on));
  const toggleSound = () => hud.setSound(audio.toggle());
  const hud = new Hud({ car: (i) => switchCar(i), toggleGearbox, toggleRivals, toggleSound, restart: () => newRace() }, carsConfig.map((c) => c.name));
  hud.setSound(audio.enabled);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('sounds')) {
    void import('./audio/SoundPanel').then(({ SoundPanel }) => new SoundPanel((active) => audio.setPanelSolo(active)));
  }
  let car = new Car(physics, models[0], world.offroad);
  const rig = new CameraRig(camera, car.model.cfg.cameras, physics);

  // --- Rakipler: oyuncunun arabasının boyalı kopyaları. Modeller bir kez üretilip saklanır.
  const rivalModels = new Map<CarModel, CarModel[]>();
  let rivals: Car[] = [];
  let race: Race | null = null;

  const clearRace = () => {
    for (const r of rivals) {
      r.physics.dispose();
      r.model.root.visible = false;
    }
    rivals = [];
    race = null;
  };
  const newRace = () => {
    clearRace();
    let copies = rivalModels.get(car.model);
    if (!copies) {
      copies = RACE.rivals.map((r) => car.model.paintedCopy(r.color));
      copies.forEach((m) => scene.add(m.root));
      rivalModels.set(car.model, copies);
    }
    rivals = copies.map((m) => {
      m.root.visible = true;
      return new Car(physics, m, world.offroad);
    });
    race = new Race(world.track, world.startLine, world.ramps, car, rivals);
    rig.jump();
    refreshView();
  };

  const refreshView = () => {
    rig.mounts = car.model.cfg.cameras;
    models.forEach((m) => (m.root.visible = m === car.model));
    car.model.setInsideView(rig.mode === 2 && !rig.showcase);
    hud.setCamera(rig.name);
    hud.setCar(models.indexOf(car.model), car.physics.cfg.engine.limit);
    hud.setRivals(race !== null);
    hud.setShowcase(rig.showcase);
  };
  const switchCar = (index: number) => {
    const model = models[index];
    if (!model || model === car.model) return;
    const old = car;
    car = new Car(physics, model, world.offroad);
    car.physics.takeOver(old.physics); // aynı yer, yön, hız ve vites modu
    old.physics.dispose();
    car.snap();
    rig.resetLook();
    if (race) newRace(); // rakipler de yeni arabaya geçsin
    else refreshView();
  };
  function toggleRivals() {
    if (race) clearRace();
    else newRace();
    refreshView();
  }
  function toggleGearbox() {
    const g = car.physics.drivetrain;
    g.mode = g.mode === 'auto' ? 'manual' : 'auto';
  }
  const reset = () => {
    const t = car.physics.body.translation();
    const s = world.track.at(world.track.nearest(t.x, t.z).index);
    car.teleport(s.p, s.t);
    rig.jump();
  };
  const input = new Input({
    reset: () => { if (race?.state !== 'countdown') reset(); },
    camera: () => {
      rig.next();
      refreshView();
    },
    car: switchCar,
    shift: (dir) => {
      const { drivetrain, speed } = car.physics;
      drivetrain.mode = 'manual'; // vitese dokunmak manuele geçirir
      drivetrain.shift(dir, speed);
    },
    toggleGearbox,
    toggleRivals,
    toggleSound,
    toggleShowcase: () => {
      rig.setShowcase(!rig.showcase);
      refreshView();
    },
    exitShowcase: () => {
      if (!rig.showcase) return;
      rig.setShowcase(false);
      refreshView();
    },
    restart: () => newRace(),
  }, canvas);
  hud.setCredits(carsConfig.flatMap((c) => c.credit ?? []));

  // --- Çözünürlük: kare süresi 60 FPS'i aşarsa kademeli düşür
  let pixelRatio = Math.min(devicePixelRatio, 2);
  const resize = () => {
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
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

  let last = performance.now(), accumulator = 0;
  const frame = (now: number) => {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    adaptResolution(dt);

    const controls = input.read(Math.min(dt, 0.1));
    accumulator += Math.min(dt, 0.1);
    while (accumulator >= PHYSICS_DT) {
      if (race) race.step(controls);
      else car.physics.step(controls);
      physics.step();
      race?.measure();
      car.capture();
      rivals.forEach((r) => r.capture());
      accumulator -= PHYSICS_DT;
    }
    if (car.y < -40) reset(); // haritadan düştüyse

    const alpha = accumulator / PHYSICS_DT;
    car.render(alpha);
    rivals.forEach((r) => r.render(alpha));
    rig.update(dt, car.position, car.rotation, car.physics.speed, (x, z) => world.track.terrainHeight(x, z), input.readLook());
    audio.update(dt, { car, rivals, race, camera, cameraMode: rig.showcase ? 0 : rig.mode });
    sky.follow(car.position);
    hud.update(car.physics);
    hud.updateRace(race);
    renderer.render(scene, camera);
  };

  // Konsoldan inceleme/ayar için (yalnızca `npm run dev`)
  if (import.meta.env.DEV) Object.assign(window, {
    game: {
      physics, world, rig, renderer, scene, audio, switchCar, newRace, toggleRivals,
      verifyAudio: () => import('./audio/offlineVerify').then((m) => m.runOfflineVerification()),
      get car() { return car; }, get race() { return race; }, get rivals() { return rivals; },
    },
  });

  // Bütün araçlar görünürken bir kare çiz: shader ve dokular hazır olsun, geçişte takılma olmasın.
  newRace();
  models.forEach((m) => {
    m.root.visible = true;
    m.root.position.copy(world.track.atDistance(world.startLine).p);
  });
  car.render(1);
  sky.follow(car.position);
  rig.update(0, car.position, car.rotation, 0, () => -Infinity);
  renderer.render(scene, camera);
  refreshView();
  renderer.setAnimationLoop(frame);
  hud.show();
}

start().catch((err) => {
  console.error(err);
  showError('Başlatılamadı. Tarayıcında WebGL 2 açık mı? Ayrıntı konsolda.');
});
