import * as THREE from 'three';
import { createRange } from './range.js';
import { Weapon } from './weapon.js';
import { Sniper } from './sniper.js';
import { AK47 } from './ak.js';
import { Scope } from './scope.js';
import { WeaponAnim } from './weaponAnim.js';
import { HUD } from './hud.js';
import { RangeAudio } from './audio.js';
import { Game } from './game.js';
import { targetAssets } from './targets.js';
import { clamp, damp } from './utils.js';

const errorEl = document.getElementById('error-banner');
function reportError(message) {
  if (!errorEl) return;
  errorEl.textContent += `${errorEl.textContent ? '\n' : ''}${message}`;
}
window.addEventListener('error', (e) => reportError(`ERROR: ${e.message || e.error}`));
window.addEventListener('unhandledrejection', (e) => reportError(`REJECTION: ${(e.reason && e.reason.message) || e.reason}`));

const params = new URLSearchParams(location.search);
const pose = params.get('pose') || '';
const autoMode = params.has('autostart') || (!!pose && pose !== 'start');
const startMode = params.get('mode') || 'normal';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.autoClear = false;
renderer.setClearColor(0x05080a, 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.32;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 100);
camera.rotation.order = 'YXZ';
const range = createRange(scene);

const weapon = new Weapon();
scene.environment = weapon.scene.environment;
scene.environmentIntensity = 0.22;
weapon.resize(window.innerWidth / window.innerHeight);

const sniper = new Sniper();
sniper.resize(window.innerWidth / window.innerHeight);

const ak = new AK47();
ak.resize(window.innerWidth / window.innerHeight);

const audio = new RangeAudio();
const hud = new HUD();
const scope = new Scope(document.getElementById('scope-overlay'));
const anim = new WeaponAnim(weapon, audio, sniper, ak);

const BASE_HEIGHT = 1.65;
const WALK_SPEED = 4.0;
const SLOW_SPEED = 2.0;
const player = { x: 0, z: 3.55, yaw: 0, pitch: 0, vx: 0, vz: 0, jumpY: 0, vy: 0, grounded: true };
let everLocked = false;
let recoilPitch = 0;
let recoilYaw = 0;
let bobPhase = 0;
let bobAmount = 0;
let elapsed = 0;
let jumpQueued = false;

// 屏息：最多 4 秒；耗尽后 3 秒内不能再次屏息
const BREATH_MAX = 4;
const breath = { remaining: BREATH_MAX, cooldown: 0, holding: false, heartTimer: 0 };

function requestLock() {
  if (autoMode) return;
  if (document.pointerLockElement === canvas) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (e) {
    // 某些环境（无头 / 权限策略）不支持指针锁定
  }
}

function releaseLock() {
  if (document.pointerLockElement) document.exitPointerLock();
}

const game = new Game({
  scene,
  camera,
  hud,
  audio,
  anim,
  weapon,
  sniper,
  ak,
  onRecoil: (pitch, yaw) => {
    recoilPitch = clamp(recoilPitch + pitch, 0, 0.24);
    recoilYaw = clamp(recoilYaw + yaw, -0.05, 0.05);
  },
  onEnd: () => {
    releaseLock();
    game.setTrigger(false);
    anim.setAiming(false);
  },
});

hud.onStart = (key) => {
  audio.init();
  game.startRun(key);
  requestLock();
};
hud.onReplay = () => {
  audio.init();
  game.startRun(game.difficultyKey);
  requestLock();
};
hud.onMenu = () => game.toMenu();
hud.onResume = () => {
  audio.init();
  game.resume();
  requestLock();
};
hud.onEnd = () => game.endRun('manual');
hud.onSwitch = () => game.toMenu();

/* ---------- 靶面设置（localStorage 记忆 + URL 参数覆盖） ---------- */
function readSetting(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}

const queryFace = params.get('faces');
const queryRings = params.get('rings');
let faceMode = queryFace === 'photo' || queryFace === 'paper'
  ? queryFace
  : (readSetting('range.faceMode') === 'photo' ? 'photo' : 'paper');
let ringsVisible = queryRings != null
  ? !['0', 'false', 'off'].includes(queryRings.toLowerCase())
  : readSetting('range.rings') !== '0';

game.setFaceMode(faceMode);
game.setRings(ringsVisible);
hud.onFaceMode = (mode) => game.setFaceMode(mode);
hud.onRings = (on) => game.setRings(on);
hud.setTargetOptions({ faceMode, ringsVisible, photoAvailable: false, loading: true });

targetAssets.load().then((images) => {
  const available = images.length > 0;
  if (faceMode === 'photo' && !available) {
    faceMode = 'paper';
    game.setFaceMode('paper');
    console.warn('[靶图] assets/targets 没有可用图片，已回落标准靶纸');
  }
  hud.setTargetOptions({
    faceMode,
    ringsVisible,
    photoAvailable: available,
    photoCount: images.length,
    loading: false,
  });
});

/* ---------- 输入 ---------- */
const keys = { KeyW: false, KeyA: false, KeyS: false, KeyD: false, ShiftLeft: false, ShiftRight: false };

window.addEventListener('keydown', (e) => {
  if (e.code in keys) keys[e.code] = true;
  if (e.code === 'Space') {
    e.preventDefault();
    if (game.state === 'playing') jumpQueued = true;
  }
  if (e.code === 'KeyR') game.reload();
  if (e.code === 'KeyF') game.inspect();
  if (e.code === 'Digit1') game.switchWeapon('pistol');
  if (e.code === 'Digit2') game.switchWeapon('sniper');
  if (e.code === 'Digit3') game.switchWeapon('ak');
  if (e.code === 'KeyQ') game.switchWeapon('prev');
  if (e.code === 'Escape' && game.state === 'playing' && !document.pointerLockElement) game.pause();
});
window.addEventListener('keyup', (e) => {
  if (e.code in keys) keys[e.code] = false;
});
window.addEventListener('blur', () => {
  Object.keys(keys).forEach((k) => { keys[k] = false; });
  game.setTrigger(false);
  game.setAiming(false);
});

window.addEventListener('mousedown', (e) => {
  if (e.target.closest && e.target.closest('.screen')) return;
  if (e.button === 2) {
    e.preventDefault();
    if (game.state === 'playing') game.setAiming(true);
    return;
  }
  if (e.button !== 0) return;
  if (game.state === 'paused') {
    requestLock();
    return;
  }
  if (game.state !== 'playing') return;
  if (autoMode) {
    game.setTrigger(true);
    return;
  }
  if (document.pointerLockElement !== canvas) {
    requestLock();
    return;
  }
  game.setTrigger(true);
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 2) game.setAiming(false);
  if (e.button === 0) game.setTrigger(false);
});
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas || autoMode) return;
  // 开镜后按 FOV 比例降低灵敏度：14° 时约为默认的 19%
  const scoped = anim.active === 'sniper' && anim.getAdsBlend() > 0.02;
  const sensScale = scoped ? clamp(camera.fov / 72, 0.16, 1) : 1;
  const sensitivity = 0.00215 * sensScale;
  player.yaw -= e.movementX * sensitivity;
  player.pitch = clamp(player.pitch - e.movementY * sensitivity, -1.45, 1.45);
  anim.addLook(e.movementX, e.movementY);
});
window.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    everLocked = true;
    hud.hidePause();
    if (game.state === 'paused') game.resume();
  } else if (everLocked && game.state === 'playing' && !autoMode) {
    game.pause();
  }
});

canvas.addEventListener('click', () => {
  if (game.state === 'paused') {
    game.resume();
    requestLock();
  } else if (game.state === 'playing' && !document.pointerLockElement && !autoMode) {
    requestLock();
  }
});

/* ---------- 移动与相机 ---------- */
function updateMovement(dt) {
  const playing = game.state === 'playing';
  const forward = playing ? (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) : 0;
  const strafe = playing ? (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) : 0;
  const slow = keys.ShiftLeft || keys.ShiftRight;
  const speed = slow ? SLOW_SPEED : WALK_SPEED;

  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  let wx = (-sin * forward + cos * strafe);
  let wz = (-cos * forward - sin * strafe);
  const len = Math.hypot(wx, wz);
  if (len > 0) {
    wx = (wx / len) * speed;
    wz = (wz / len) * speed;
  }
  player.vx = damp(player.vx, wx, 11, dt);
  player.vz = damp(player.vz, wz, 11, dt);
  player.x += player.vx * dt;
  player.z += player.vz * dt;

  // 与隔断的简单 AABB 碰撞
  const r = 0.3;
  for (const c of range.colliders) {
    const minX = c.minX - r;
    const maxX = c.maxX + r;
    const minZ = c.minZ - r;
    const maxZ = c.maxZ + r;
    if (player.x > minX && player.x < maxX && player.z > minZ && player.z < maxZ) {
      const dl = player.x - minX;
      const dr = maxX - player.x;
      const dt2 = player.z - minZ;
      const db = maxZ - player.z;
      const m = Math.min(dl, dr, dt2, db);
      if (m === dl) player.x = minX;
      else if (m === dr) player.x = maxX;
      else if (m === dt2) player.z = minZ;
      else player.z = maxZ;
    }
  }
  player.x = clamp(player.x, -8.6, 8.6);
  player.z = clamp(player.z, -0.6, 6.2);

  if (jumpQueued) {
    jumpQueued = false;
    if (player.grounded && playing) {
      player.vy = 3.25;
      player.grounded = false;
    }
  }
  if (!player.grounded) {
    player.vy -= 9.8 * dt;
    player.jumpY += player.vy * dt;
    if (player.jumpY <= 0) {
      player.jumpY = 0;
      player.vy = 0;
      player.grounded = true;
    }
  }

  const groundSpeed = Math.hypot(player.vx, player.vz);
  const targetAmount = clamp(groundSpeed / WALK_SPEED, 0, 1);
  if (player.grounded && targetAmount > 0.04) bobPhase += dt * (3.4 + groundSpeed * 1.35);
  bobAmount = damp(bobAmount, player.grounded ? targetAmount : 0, 8, dt);
  game.setMovement(playing ? bobAmount : 0);
}

function updateBreath(dt) {
  const scoped = game.state === 'playing' && anim.active === 'sniper' && anim.getAdsBlend() > 0.45;
  const shift = keys.ShiftLeft || keys.ShiftRight;

  if (!scoped) {
    breath.holding = false;
    breath.cooldown = 0;
    breath.remaining = Math.min(BREATH_MAX, breath.remaining + dt * 1.8);
    breath.heartTimer = 0;
  } else if (breath.cooldown > 0) {
    // 屏息耗尽后的 3 秒恢复期，期间按住 Shift 也无效
    breath.holding = false;
    breath.cooldown = Math.max(0, breath.cooldown - dt);
    breath.remaining = Math.min(BREATH_MAX, breath.remaining + dt * (BREATH_MAX / 3));
    breath.heartTimer = 0;
  } else if (shift) {
    if (!breath.holding) {
      breath.holding = true;
      breath.heartTimer = 1.35;
      audio.heartbeat();
    }
    breath.remaining = Math.max(0, breath.remaining - dt);
    breath.heartTimer -= dt;
    if (breath.heartTimer <= 0) {
      breath.heartTimer = 1.35;
      audio.heartbeat();
    }
    if (breath.remaining <= 0) {
      breath.remaining = 0;
      breath.holding = false;
      breath.cooldown = 3;
    }
  } else {
    breath.holding = false;
    breath.remaining = Math.min(BREATH_MAX, breath.remaining + dt * 1.1);
    breath.heartTimer = 0;
  }

  hud.setBreath(scoped, breath.remaining / BREATH_MAX, breath.cooldown > 0);
  return scoped;
}

function updateCamera(dt) {
  const ads = anim.getAdsBlend();
  const breathe = Math.sin(elapsed * 1.28) * 0.0055 * (1 - bobAmount * 0.75);
  const bobX = Math.sin(bobPhase) * 0.0115 * bobAmount;
  const bobY = Math.sin(bobPhase * 2) * 0.015 * bobAmount;
  const rightX = Math.cos(player.yaw);
  const rightZ = -Math.sin(player.yaw);
  const roll = Math.sin(bobPhase) * 0.0045 * bobAmount;

  const isSniperView = anim.active === 'sniper';
  const scopeAmt = isSniperView ? ads : 0;
  const moving = Math.hypot(player.vx, player.vz) > 0.55 || bobAmount > 0.08;
  // 呼吸晃动：0.35° / 0.55Hz；屏息降到 15%；移动时 ×2.2
  const breathScale = (breath.holding ? 0.15 : 1) * (moving ? 2.2 : 1);
  const swayPitch = Math.sin(elapsed * Math.PI * 2 * 0.55) * 0.0061 * breathScale * scopeAmt;
  const swayYaw = Math.sin(elapsed * Math.PI * 2 * 0.37 + 1.9) * 0.0040 * breathScale * scopeAmt;

  camera.position.set(
    player.x + rightX * bobX,
    BASE_HEIGHT + player.jumpY + bobY + breathe,
    player.z + rightZ * bobX
  );
  camera.rotation.set(
    player.pitch + recoilPitch + swayPitch,
    player.yaw + recoilYaw + swayYaw,
    roll
  );

  // 暂停 / 结算时收起开镜视野，FOV 回到默认
  const adsForFov = game.state === 'playing' ? ads : 0;
  const targetFov = isSniperView
    ? 72 - (72 - 12) * adsForFov
    : 72 - 17 * adsForFov;
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov = damp(camera.fov, targetFov, isSniperView ? 14 : 12, dt);
    camera.updateProjectionMatrix();
  }
}

function updateRecoil(dt) {
  // 狙击枪的 2.5° 上跳需要在约 0.25 秒内基本回正，回弹比手枪更快；AK 更重、回弹稍慢
  const settle = game.currentWeapon === 'sniper' ? 11.5 : game.currentWeapon === 'ak' ? 4.6 : 5.2;
  recoilPitch = damp(recoilPitch, 0, settle, dt);
  recoilYaw = damp(recoilYaw, 0, settle, dt);
}

/* ---------- 主循环 ---------- */
const clock = new THREE.Clock();
let accumulated = 0;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  elapsed += dt;

  if (autoMode) {
    if (pose === 'ads') game.setAiming(true);
    if (pose === 'reload' && !anim.isReloading) anim.startReload({ slideLocked: false });
    if (pose === 'inspect' && !anim.isInspecting) anim.startInspect();
  }

  updateMovement(dt);
  game.update(dt);
  hud.setLockHint(!autoMode && game.state === 'playing' && document.pointerLockElement !== canvas);
  const animDt = game.state === 'paused' ? 0 : dt;
  anim.update(animDt, { moveAmount: bobAmount, bobPhase });

  const scopeBlend = anim.active === 'sniper' && game.state === 'playing' ? anim.getAdsBlend() : 0;
  hud.setScope(anim.active === 'sniper' && game.state === 'playing' && scopeBlend > 0.5);
  updateBreath(dt);
  scope.update(scopeBlend);

  updateRecoil(dt);
  updateCamera(dt);
  weapon.update(animDt);
  sniper.update(animDt);
  ak.update(animDt);

  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  const view = anim.active === 'sniper' ? sniper : anim.active === 'ak' ? ak : weapon;
  renderer.render(view.scene, view.camera);

  if (autoMode && pose === 'fire') {
    accumulated += dt;
    if (accumulated > 0.25) {
      accumulated = 0;
      game.setTrigger(true);
      setTimeout(() => game.setTrigger(false), 40);
    }
  }
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  weapon.resize(w / h);
  sniper.resize(w / h);
  ak.resize(w / h);
  scope.resize();
});

if (autoMode) {
  game.startRun(startMode);
  // 调试 / 截图：?weapon=ak|sniper|pistol 直接切到指定武器
  const startWeapon = params.get('weapon');
  if (startWeapon === 'ak' || startWeapon === 'sniper' || startWeapon === 'pistol') {
    game.switchWeapon(startWeapon);
  }
} else if (pose !== 'start') {
  hud.showStart();
}
// 调试 / 自动化测试入口（不影响正常玩法）
window.__game = game;
window.__range = {
  game, anim, weapon, sniper, ak, scope, hud, camera, renderer, scene, player, breath, targetAssets,
  // 供自动化验收读取相机后坐；用 getter 保证拿到实时值
  recoil: { get pitch() { return recoilPitch; }, get yaw() { return recoilYaw; } },
};
document.body.dataset.ready = '1';
requestAnimationFrame(frame);
