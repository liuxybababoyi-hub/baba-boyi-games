import * as THREE from '../vendor/three.module.js';
import { City, CITY } from './city.js';
import { Player } from './player.js';
import { Vehicles } from './vehicles.js';
import { NPCs } from './npcs.js';
import { HUD } from './hud.js';
import { AudioBus, clamp, damp, dampAngle, lerp, rand } from './util.js';

/* ------------------------------------------------------------------ setup */

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#9fb6c9', 220, 900);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 2600);

/* sky ------------------------------------------------------------------- */

const skyUniforms = {
  top: { value: new THREE.Color('#3a86c9') },
  bottom: { value: new THREE.Color('#d8ecf7') },
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  sunColor: { value: new THREE.Color('#fff0cf') },
  glow: { value: 1 },
};

function skyMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main(){
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir;
      uniform vec3 sunColor; uniform float glow;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(bottom, top, pow(h, 0.72));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * pow(s, 380.0) * 3.2;
        col += sunColor * pow(s, 6.0) * 0.16 * glow;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

const sky = new THREE.Mesh(new THREE.SphereGeometry(1600, 32, 20), skyMaterial(skyUniforms));
sky.frustumCulled = false;
scene.add(sky);

/* 环境反射：把天空烘成 PMREM，金属车漆和玻璃幕墙才有真实反光 */
const pmrem = new THREE.PMREMGenerator(renderer);
const envUniforms = {
  top: { value: new THREE.Color() },
  bottom: { value: new THREE.Color() },
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  sunColor: { value: new THREE.Color('#fff0cf') },
  glow: { value: 1 },
};
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 20), skyMaterial(envUniforms)));

let envRT = null;
let envHour = -99;
function refreshEnv(force = false) {
  if (!force && Math.abs(state.hours - envHour) < 1) return;
  envHour = state.hours;
  envUniforms.top.value.copy(skyUniforms.top.value);
  envUniforms.bottom.value.copy(skyUniforms.bottom.value);
  envUniforms.sunDir.value.copy(skyUniforms.sunDir.value);
  envUniforms.sunColor.value.copy(skyUniforms.sunColor.value);
  envUniforms.glow.value = skyUniforms.glow.value;
  const rt = pmrem.fromScene(envScene, 0.02, 1, 200);
  scene.environment = rt.texture;
  if (envRT) envRT.dispose();
  envRT = rt;
}

// 星空
const starGeo = new THREE.BufferGeometry();
{
  const n = 1400;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const y = Math.random() * 0.9 + 0.05;
    const r = Math.sqrt(1 - y * y);
    pos[i * 3] = Math.cos(a) * r * 1400;
    pos[i * 3 + 1] = y * 1400;
    pos[i * 3 + 2] = Math.sin(a) * r * 1400;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
}
const starMat = new THREE.PointsMaterial({
  color: '#cfd8ff', size: 2.6, sizeAttenuation: false,
  transparent: true, opacity: 0, depthWrite: false,
});
const stars = new THREE.Points(starGeo, starMat);
stars.frustumCulled = false;
scene.add(stars);

/* lights ---------------------------------------------------------------- */

const hemi = new THREE.HemisphereLight('#a9c7e8', '#3d3a33', 0.85);
scene.add(hemi);

const sun = new THREE.DirectionalLight('#fff3dc', 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 700;
sun.shadow.camera.left = -150;
sun.shadow.camera.right = 150;
sun.shadow.camera.top = 150;
sun.shadow.camera.bottom = -150;
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.03;
sun.target = new THREE.Object3D();
scene.add(sun, sun.target);

// 夜间月光（不投影，只做冷色补光）
const moon = new THREE.DirectionalLight('#9fb6e6', 0);
moon.position.set(-160, 220, 120);
scene.add(moon);

/* world ----------------------------------------------------------------- */

const city = new City(scene);
city.build();

const player = new Player(scene, city);
const vehicles = new Vehicles(scene, city);
vehicles.spawnTraffic(18);
vehicles.spawnParked(12);

const pedBlocks = city.blockRects.filter((_, i) => i % 2 === 0).map(b => ({
  x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2,
}));
const npcs = new NPCs(scene, city, pedBlocks);

const hud = new HUD();
hud.blocks = city.blockRects;

const audio = new AudioBus();

/* mission marker -------------------------------------------------------- */

const markerGroup = new THREE.Group();
const beamMat = new THREE.MeshBasicMaterial({
  color: '#f0c419', transparent: true, opacity: 0.22,
  blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 46, 16, 1, true), beamMat);
beam.position.y = 23;
beam.rotation.x = Math.PI; // 无所谓，双面
markerGroup.add(beam);

const ringMat = new THREE.MeshBasicMaterial({
  color: '#f0c419', transparent: true, opacity: 0.9,
  blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
const ring = new THREE.Mesh(new THREE.RingGeometry(2.3, 3.0, 36), ringMat);
ring.rotation.x = -Math.PI / 2;
ring.position.y = 0.06;
markerGroup.add(ring);
markerGroup.visible = false;
scene.add(markerGroup);

/* state ----------------------------------------------------------------- */

const state = {
  started: false,
  paused: false,
  money: 0,
  wanted: 0,
  heat: 0,
  hours: 9.4,
  driving: null,
  driveYaw: 0,
  marker: null,
  missionStage: 0,
  shotCooldown: 0,
  policeTimer: 0,
  bustedTimer: 0,
};

const keys = { f: false, b: false, l: false, r: false, sprint: false, jump: false };
let camYaw = Math.PI;
let camPitch = 0.12;
let pointerLocked = false;

/* input ----------------------------------------------------------------- */

function onKey(e, down) {
  const k = e.code;
  switch (k) {
    case 'KeyW': case 'ArrowUp': keys.f = down; break;
    case 'KeyS': case 'ArrowDown': keys.b = down; break;
    case 'KeyA': case 'ArrowLeft': keys.l = down; break;
    case 'KeyD': case 'ArrowRight': keys.r = down; break;
    case 'ShiftLeft': case 'ShiftRight': keys.sprint = down; break;
    case 'Space': keys.jump = down; e.preventDefault(); break;
    case 'KeyF':
      if (down && !e.repeat) toggleVehicle();
      break;
    case 'KeyM':
      if (down && !e.repeat) {
        audio.setMuted(!audio.muted);
        hud.toast(audio.muted ? '已静音' : '声音已开启');
      }
      break;
    default: break;
  }
}

window.addEventListener('keydown', (e) => onKey(e, true));
window.addEventListener('keyup', (e) => onKey(e, false));

canvas.addEventListener('mousedown', (e) => {
  if (!state.started || e.button !== 0) return;
  if (!pointerLocked) {
    const lock = canvas.requestPointerLock();
    if (lock && lock.catch) lock.catch(() => {});
    return;
  }
  if (!state.driving) shoot();
});

document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  document.getElementById('pause').classList.toggle('hidden', pointerLocked || !state.started);
  if (!pointerLocked) {
    keys.f = keys.b = keys.l = keys.r = keys.sprint = keys.jump = false;
  }
});

document.addEventListener('mousemove', (e) => {
  if (!pointerLocked) return;
  camYaw -= e.movementX * 0.0023;
  camPitch = clamp(camPitch + e.movementY * 0.0018, -0.42, 0.85);
});

document.getElementById('pause').addEventListener('click', () => canvas.requestPointerLock());
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

document.getElementById('start-btn').addEventListener('click', () => {
  audio.ensure();
  document.getElementById('start').classList.add('hidden');
  hud.show(true);
  hud.setMoney(0);
  state.started = true;
  const lock = canvas.requestPointerLock();
  if (lock && lock.catch) lock.catch(() => {});
  startMission();
  hud.toast('欢迎来到自由城 · 路边的车随便抢', false);
});

/* vehicles -------------------------------------------------------------- */

function toggleVehicle() {
  if (!state.started) return;
  if (state.driving) {
    const car = state.driving;
    const side = new THREE.Vector3(Math.cos(car.yaw), 0, -Math.sin(car.yaw)).multiplyScalar(2.6);
    player.pos.copy(car.pos).add(side);
    player.pos.y = city.heightAt(player.pos.x, player.pos.z);
    player.vel.set(0, 0, 0);
    car.mode = 'idle';
    car.brakeLights(false);
    state.driving = null;
    player.setVisible(true);
    hud.showSpeed(false);
    hud.showCrosshair(true);
    audio.stopEngine();
    camYaw = car.yaw + Math.PI;
    return;
  }

  const car = vehicles.nearest(player.pos, 5.2);
  if (!car) {
    hud.toast('附近没有车');
    return;
  }
  state.driving = car;
  car.mode = 'player';
  car.police = false;
  player.setVisible(false);
  hud.showSpeed(true);
  hud.showCrosshair(false);
  audio.startEngine();
  audio.ensure();
  hud.toast('已上车 · WASD 驾驶 / 空格 手刹 / F 下车');
}

/* combat ---------------------------------------------------------------- */

const tracerMat = new THREE.LineBasicMaterial({ color: '#ffe9a0', transparent: true, opacity: 0.9 });
const tracers = [];

function shoot() {
  if (state.shotCooldown > 0) return;
  state.shotCooldown = 0.24;
  audio.burst('gun');

  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const origin = camera.position.clone().addScaledVector(dir, 0.4);

  const ped = npcs.raycast(origin, dir, 90);

  // 打到障碍物就截断
  let end = origin.clone().addScaledVector(dir, 80);
  for (const t of [6, 12, 18, 26, 36, 50, 70]) {
    const p = origin.clone().addScaledVector(dir, t);
    if (city.insideBuilding(p.x, p.z, 0.2)) { end = p; break; }
  }

  if (ped) {
    const to = new THREE.Vector3(ped.pos.x, ped.pos.y + 1.0, ped.pos.z);
    end = to;
    const knock = dir.clone().multiplyScalar(6);
    ped.knockDown(knock);
    audio.burst('hit');
    addWanted(1);
    hud.toast('当街开枪，警察来了', true);
  }

  const geo = new THREE.BufferGeometry().setFromPoints([origin, end]);
  const line = new THREE.Line(geo, tracerMat.clone());
  scene.add(line);
  tracers.push({ line, t: 0.09 });
}

function addWanted(n) {
  state.wanted = clamp(state.wanted + n, 0, 5);
  state.heat = 0;
  hud.setStars(state.wanted);
}

/* mission --------------------------------------------------------------- */

function setMarker(p) {
  state.marker = p.clone();
  markerGroup.position.set(p.x, 0, p.z);
  markerGroup.visible = true;
}

function startMission() {
  state.missionStage = 0;
  const p = city.randomRoadPointNear(player.pos.x, player.pos.z, 70, 190);
  setMarker(p);
  hud.setMission('任务：前往黄标接货');
}

function updateMission(dt) {
  if (!state.marker) return;
  ring.rotation.z += dt * 1.2;
  const d = Math.hypot(player.pos.x - state.marker.x, player.pos.z - state.marker.z);

  if (d < 5) {
    if (state.missionStage === 0) {
      state.missionStage = 1;
      state.money += 150;
      hud.setMoney(state.money);
      audio.burst('hit');
      hud.toast('接到货了 · +$150，送到下一个黄标');
      const p = city.randomRoadPointNear(player.pos.x, player.pos.z, 90, 220);
      setMarker(p);
      hud.setMission('任务：把货送到目的地');
    } else {
      state.money += 500;
      hud.setMoney(state.money);
      hud.toast('交付完成 · +$500');
      hud.setMission('');
      markerGroup.visible = false;
      state.marker = null;
      setTimeout(() => { if (state.started) startMission(); }, 3500);
    }
  }
}

/* day / night ----------------------------------------------------------- */

const SKY_KEYS = [
  [0, '#05070f', '#0a1020'],
  [4.5, '#0b1226', '#26304a'],
  [6.2, '#27406b', '#c98a63'],
  [8, '#3f74ad', '#cfe0ee'],
  [12, '#3a86c9', '#dceef8'],
  [16.5, '#3d6fae', '#f2d0a4'],
  [18.6, '#2a3358', '#e0764a'],
  [20.2, '#0b1122', '#2a2a44'],
  [24, '#05070f', '#0a1020'],
];

const tmpA = new THREE.Color(), tmpB = new THREE.Color();

function skyPalette(h) {
  h = ((h % 24) + 24) % 24;
  let i = 0;
  while (i < SKY_KEYS.length - 2 && h > SKY_KEYS[i + 1][0]) i++;
  const [h0, t0, b0] = SKY_KEYS[i];
  const [h1, t1, b1] = SKY_KEYS[i + 1];
  const k = clamp((h - h0) / (h1 - h0), 0, 1);
  tmpA.set(t0).lerp(new THREE.Color(t1), k);
  tmpB.set(b0).lerp(new THREE.Color(b1), k);
  return { top: tmpA, bottom: tmpB };
}

function updateSky(dt) {
  state.hours = (state.hours + dt * (24 / 900)) % 24; // 一整天 15 分钟

  const ang = (state.hours / 24) * Math.PI * 2 - Math.PI / 2;
  const sunDir = new THREE.Vector3(Math.cos(ang), Math.sin(ang), 0.34).normalize();

  const pal = skyPalette(state.hours);
  skyUniforms.top.value.lerp(pal.top, 0.1);
  skyUniforms.bottom.value.lerp(pal.bottom, 0.1);
  skyUniforms.sunDir.value.copy(sunDir);
  skyUniforms.glow.value = clamp(sunDir.y * 3 + 0.4, 0.1, 1.4);

  const day = clamp(sunDir.y * 2.4 + 0.25, 0, 1);
  const night = 1 - clamp((sunDir.y + 0.06) * 4.2, 0, 1);

  starMat.opacity = night * 0.95;
  scene.fog.color.copy(pal.bottom).multiplyScalar(0.92);

  sun.intensity = 3.1 * day;
  sun.color.setHSL(0.1, 0.35, lerp(0.62, 0.75, day));
  hemi.intensity = lerp(0.42, 1.25, day);
  hemi.color.setHSL(0.58, 0.35, lerp(0.28, 0.62, day));
  hemi.groundColor.setHSL(0.1, 0.18, lerp(0.09, 0.22, day));
  moon.intensity = 0.5 * night;

  sun.position.copy(player.pos).addScaledVector(sunDir, 240);
  sun.target.position.copy(player.pos);
  sun.target.updateMatrixWorld();

  city.setNight(night);
  refreshEnv();

  for (const c of vehicles.cars) c.setHeadlights(night);

  hud.setClock(state.hours);
}

/* police ---------------------------------------------------------------- */

function updatePolice(dt) {
  const want = state.wanted;
  if (want === 0) {
    state.heat += dt * 0.6;
    state.policeTimer = 0;
    if (vehicles.police.length && state.heat > 6) {
      for (const p of [...vehicles.police]) vehicles.removeCar(p);
    }
    return;
  }

  state.heat += dt;
  if (state.heat > 22) {
    state.heat = 0;
    state.wanted = Math.max(0, state.wanted - 1);
    hud.setStars(state.wanted);
    hud.toast('风头过了 · 通缉 -1');
  }

  const desired = Math.min(3, want);
  state.policeTimer -= dt;
  if (vehicles.police.length < desired && state.policeTimer <= 0) {
    state.policeTimer = 2.5;
    vehicles.spawnPolice(player.pos);
    hud.toast('警车出动！', true);
  }

  for (const cop of vehicles.police) {
    const dx = player.pos.x - cop.pos.x;
    const dz = player.pos.z - cop.pos.z;
    const dist = Math.hypot(dx, dz);
    const desiredYaw = Math.atan2(dx, dz);
    let diff = ((desiredYaw - cop.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    let steer = clamp(diff * 2.6, -1, 1);
    let accel = dist > 14 ? 1 : -0.2;
    if (cop.hitWall) { steer = 0.9; accel = -0.5; }
    cop.simulate(dt, { accel, steer, handbrake: false }, 34);
    cop.blinkSiren(performance.now() / 1000);
  }

  const near = vehicles.police.find(p =>
    Math.hypot(p.pos.x - player.pos.x, p.pos.z - player.pos.z) < 7);
  if (near && !state.driving) {
    state.bustedTimer += dt;
    if (state.bustedTimer > 1.4) busted();
  } else {
    state.bustedTimer = Math.max(0, state.bustedTimer - dt);
  }

  audio.siren(state.wanted > 0 ? 1 : 0);
}

function busted() {
  state.bustedTimer = 0;
  state.wanted = 0;
  hud.setStars(0);
  state.money = Math.max(0, state.money - 300);
  hud.setMoney(state.money);

  if (state.driving) {
    state.driving.mode = 'idle';
    state.driving = null;
    player.setVisible(true);
    hud.showSpeed(false);
    hud.showCrosshair(true);
    audio.stopEngine();
  }
  player.pos.copy(city.spawn);
  player.pos.y = city.heightAt(player.pos.x, player.pos.z);
  player.vel.set(0, 0, 0);
  camYaw = Math.PI;
  for (const p of [...vehicles.police]) vehicles.removeCar(p);
  hud.toast('你被抓了 · -$300', true);
}

/* camera ---------------------------------------------------------------- */

function updateCamera(dt) {
  if (state.driving) {
    const car = state.driving;
    state.driveYaw = dampAngle(state.driveYaw, car.yaw, 4.5, dt);
    const dist = 10.5, pitch = 0.2;
    const fwd = new THREE.Vector3(Math.sin(state.driveYaw), 0, Math.cos(state.driveYaw));
    const target = new THREE.Vector3(car.pos.x, car.pos.y + 1.4, car.pos.z);
    const desired = target.clone()
      .addScaledVector(fwd, -dist * Math.cos(pitch))
      .add(new THREE.Vector3(0, dist * Math.sin(pitch) + 1.1, 0));
    camera.position.lerp(desired, 1 - Math.exp(-11 * dt));
    camera.lookAt(target.clone().addScaledVector(fwd, 5));
    return;
  }

  const target = new THREE.Vector3(player.pos.x, player.pos.y + 1.5, player.pos.z);
  const cosP = Math.cos(camPitch), sinP = Math.sin(camPitch);
  const back = new THREE.Vector3(-Math.sin(camYaw) * cosP, sinP, -Math.cos(camYaw) * cosP);

  let dist = 6.3;
  for (; dist > 1.4; dist -= 0.45) {
    const px = target.x + back.x * dist;
    const pz = target.z + back.z * dist;
    if (!city.insideBuilding(px, pz, 0.45)) break;
  }
  const desired = target.clone().addScaledVector(back, dist);
  camera.position.lerp(desired, 1 - Math.exp(-16 * dt));
  camera.lookAt(target);
}

/* loop ------------------------------------------------------------------ */

const clock = new THREE.Clock();

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!state.started) {
    // 未开始时也让它慢慢转，预览好看
    updateSky(dt * 0.2);
    renderer.render(scene, camera);
    return;
  }
  if (state.paused) return;

  state.shotCooldown = Math.max(0, state.shotCooldown - dt);

  if (state.driving) {
    const car = state.driving;
    const accel = (keys.f ? 1 : 0) - (keys.b ? 1 : 0);
    const steer = (keys.l ? 1 : 0) - (keys.r ? 1 : 0);
    car.simulate(dt, { accel, steer, handbrake: keys.jump }, 41);
    car.brakeLights(accel < 0 || keys.jump);
    player.pos.copy(car.pos);
    player.pos.y = 0;
    player.yaw = car.yaw;

    const kmh = car.speed * 3.6;
    hud.setSpeed(kmh);
    audio.setEngine(clamp(Math.abs(car.speed) / 41, 0, 1), accel);
  } else {
    player.update(dt, keys, camYaw);
  }

  vehicles.updateTraffic(dt);
  npcs.update(dt, player, state.wanted);

  // 撞人
  if (state.driving) {
    npcs.checkCarHits([state.driving], () => {
      addWanted(1);
      hud.toast('撞人了！', true);
    });
  }

  updatePolice(dt);
  updateMission(dt);
  updateSky(dt);
  updateCamera(dt);

  // 曳光弹
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i];
    t.t -= dt;
    t.line.material.opacity = Math.max(0, t.t / 0.09) * 0.9;
    if (t.t <= 0) {
      scene.remove(t.line);
      t.line.geometry.dispose();
      t.line.material.dispose();
      tracers.splice(i, 1);
    }
  }

  // 任务点特效
  if (state.marker) {
    markerGroup.rotation.y += dt * 0.6;
    beamMat.opacity = 0.16 + Math.sin(performance.now() / 400) * 0.06;
  }

  hud.updateMinimap(
    state.driving ? { pos: player.pos, yaw: player.yaw } : player,
    vehicles.cars, npcs.peds, state.marker
  );

  renderer.render(scene, camera);
}

/* resize ---------------------------------------------------------------- */

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.addEventListener('visibilitychange', () => {
  state.paused = document.hidden;
});

/* boot ------------------------------------------------------------------ */

document.getElementById('loading').classList.add('hidden');
camera.position.set(0, 12, 30);
camera.lookAt(0, 0, 0);
refreshEnv(true);
frame();

// 供调试用
window.__game = {
  state, player, city, vehicles, npcs, camera, scene, renderer, hud, THREE, shoot, updateSky,
  look: (y, p) => { camYaw = y; camPitch = p; },
  key: (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code })),
};
