import * as THREE from '../vendor/three.module.js';
import { LEVELS } from './levels.js';

/* ------------------------------------------------------------------ 基础 */

const app = document.getElementById('app');
const canvas = document.getElementById('scene');
const elLevel = document.getElementById('level-name');
const elMoves = document.getElementById('moves');
const elStart = document.getElementById('start');
const elWin = document.getElementById('win');
const elWinTitle = document.getElementById('win-title');
const elWinNote = document.getElementById('win-note');
const elNext = document.getElementById('next-btn');
const elLoading = document.getElementById('loading');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#101635', 0.0075);

const camera = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 300);

const CAM_DIR = new THREE.Vector3(1, 1.02, 1).normalize();
camera.position.copy(CAM_DIR).multiplyScalar(26);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight('#e8f0ff', '#54547a', 1.9));

const sun = new THREE.DirectionalLight('#fff2d8', 1.45);
sun.position.set(9, 15, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 3.2;
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.035;
scene.add(sun);
scene.add(sun.target);

const rim = new THREE.DirectionalLight('#8fa6ff', 0.55);
rim.position.set(-10, 6, -8);
scene.add(rim);

/* ------------------------------------------------------------------ 材质 */

const C = {
  tileTop: new THREE.Color('#efe5cf'),
  tileSide: new THREE.Color('#c3b391'),
  band: new THREE.Color('#a8977a'),
  boxTop: '#f0855f',
  boxSide: '#d45f3f',
  boxBot: '#a84329',
  goal: '#ffcf6b',
  coat: '#2f7d78',
  head: '#f7e9d2',
  scarf: '#e2705a',
};

const matTiles = new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 0.93, metalness: 0.0,
});

const matBoxTop = new THREE.MeshStandardMaterial({ color: C.boxTop, roughness: 0.72 });
const matBoxSide = new THREE.MeshStandardMaterial({ color: C.boxSide, roughness: 0.8 });
const matBoxBot = new THREE.MeshStandardMaterial({ color: C.boxBot, roughness: 0.9 });
const MAT_BOX = [matBoxSide, matBoxSide, matBoxTop, matBoxBot, matBoxSide, matBoxSide];

const matPatchTop = new THREE.MeshStandardMaterial({ color: '#e6dbc0', roughness: 0.9 });
const matPatchSide = new THREE.MeshStandardMaterial({ color: '#bfae8c', roughness: 0.92 });
const MAT_PATCH = [matPatchSide, matPatchSide, matPatchTop, matPatchSide, matPatchSide, matPatchSide];

const playerMats = {
  coat: new THREE.MeshStandardMaterial({ color: C.coat, roughness: 0.62, metalness: 0.05 }),
  head: new THREE.MeshStandardMaterial({ color: C.head, roughness: 0.72 }),
  scarf: new THREE.MeshStandardMaterial({ color: C.scarf, roughness: 0.7 }),
  dark: new THREE.MeshStandardMaterial({ color: '#20263a', roughness: 0.5 }),
};

/* ------------------------------------------------------------------ 工具 */

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const kk = (x, z) => x + ',' + z;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** 一次性合并所有地板格，几何体按面着色，避免上百个 draw call */
function buildTileGeometry(cells, offX, offZ) {
  const pos = [], nor = [], col = [];
  const quad = (a, b, c, d, n, color) => {
    for (const p of [a, b, c, a, c, d]) {
      pos.push(p[0], p[1], p[2]);
      nor.push(n[0], n[1], n[2]);
    }
    for (let i = 0; i < 6; i++) col.push(color.r, color.g, color.b);
  };
  const H = 0.34;
  for (const [cx, cz] of cells) {
    const x = cx - offX, z = cz - offZ;
    const w = 1.0, d = 1.0;
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    const y0 = -H, y1 = 0;
    // 轻微色差，避免一片死板
    const v = 0.965 + ((cx * 37 + cz * 71) % 7) * 0.006;
    const top = C.tileTop.clone().multiplyScalar(v);
    const side = C.tileSide.clone().multiplyScalar(v);
    const band = C.band.clone().multiplyScalar(v);

    quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0], top);
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], side);
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], side);
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], side);
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], side);
    // 底边一道稍深的收口，等距视角下像石材的厚度分层
    quad([x1, y0, z1], [x1, y0, z0], [x1, y0 + 0.075, z0], [x1, y0 + 0.075, z1], [1, 0, 0], band);
    quad([x0, y0, z1], [x1, y0, z1], [x1, y0 + 0.075, z1], [x0, y0 + 0.075, z1], [0, 0, 1], band);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

function radialTexture(inner = 'rgba(120,170,255,0.55)', outer = 'rgba(120,170,255,0)') {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.55, 'rgba(120,170,255,0.14)');
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ 关卡运行时 */

let L = null;              // 当前关数据
let group = null;          // 当前关所有物体
let floors = new Set();
let boxes = new Map();     // "x,z" -> mesh
let player = null;
let playerMesh = null;
let goalMesh = null;
let tileMesh = null;
let boxMeshes = [];
let offX = 0, offZ = 0;
let levelIndex = 0;
let moves = 0;
let busy = false;
let running = false;
let won = false;

const anims = [];
function anim(dur, onUpdate, onEnd) {
  anims.push({ t: 0, dur, onUpdate, onEnd });
}
function stepAnims(dt) {
  for (let i = anims.length - 1; i >= 0; i--) {
    const a = anims[i];
    a.t += dt;
    const k = Math.min(1, a.t / a.dur);
    a.onUpdate(k);
    if (k >= 1) {
      anims.splice(i, 1);
      if (a.onEnd) a.onEnd();
    }
  }
}

function clearLevel() {
  anims.length = 0;
  if (group) {
    scene.remove(group);
    group.traverse((o) => {
      if (o.isMesh || o.isPoints) {
        if (o.geometry) o.geometry.dispose();
      }
    });
  }
  group = new THREE.Group();
  scene.add(group);
  boxes.clear();
  boxMeshes = [];
  floors = new Set();
  playerMesh = null;
  goalMesh = null;
  tileMesh = null;
  busy = false;
  won = false;
}

function loadLevel(i) {
  clearLevel();
  levelIndex = clamp(i, 0, LEVELS.length - 1);
  const data = LEVELS[levelIndex];
  L = data;
  offX = (data.cols - 1) / 2;
  offZ = (data.rows - 1) / 2;
  moves = 0;
  updateHUD();

  for (const [x, z] of data.floors) floors.add(kk(x, z));

  // 地板
  tileMesh = new THREE.Mesh(buildTileGeometry(data.floors, offX, offZ), matTiles);
  tileMesh.castShadow = true;
  tileMesh.receiveShadow = true;
  group.add(tileMesh);

  // 底部辉光
  const span = Math.max(data.cols, data.rows);
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(span * 2.6, span * 2.6),
    new THREE.MeshBasicMaterial({
      map: radialTexture(), transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = -0.62;
  group.add(glow);

  // 石块
  const boxGeo = new THREE.BoxGeometry(0.86, 0.9, 0.86);
  for (const [x, z] of data.boxes) {
    const m = new THREE.Mesh(boxGeo, MAT_BOX);
    m.castShadow = true;
    m.receiveShadow = true;
    m.position.set(x - offX, 0.45, z - offZ);
    group.add(m);
    boxes.set(kk(x, z), m);
    boxMeshes.push(m);
  }

  // 光门
  buildGoal(data.goal);

  // 角色
  buildPlayer(data.start);

  // 阴影范围
  const s = span * 0.85 + 2;
  const sc = sun.shadow.camera;
  sc.left = -s; sc.right = s; sc.top = s; sc.bottom = -s;
  sc.near = 1; sc.far = 70;
  sc.updateProjectionMatrix();
  sun.target.position.set(0, 0, 0);
  sun.target.updateMatrixWorld();

  frameCamera();

  // 浮尘
  addDust(span);

  elLevel.textContent = data.name;
  elLoading.classList.add('hidden');
}

function frameCamera() {
  const aspect = innerWidth / innerHeight;
  // 按等距投影后的实际包围反推正交视域，比用 cols/rows 估更准
  const fwd = CAM_DIR.clone().negate();
  const rx = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd).normalize();
  const uy = new THREE.Vector3().crossVectors(fwd, rx).normalize();
  const cells = [...L.floors, ...L.boxes, L.goal];
  const v = new THREE.Vector3();
  let halfR = 0, halfU = 0;
  for (const [cx, cz] of cells) {
    for (const ox of [-0.5, 0.5]) for (const oz of [-0.5, 0.5]) {
      for (const y of [-0.34, 0, 1.0]) {
        v.set(cx - offX + ox, y, cz - offZ + oz);
        halfR = Math.max(halfR, Math.abs(v.dot(rx)));
        halfU = Math.max(halfU, Math.abs(v.dot(uy)));
      }
    }
  }
  const m = 1.2;
  let w = halfR * 2 * m;
  let h = halfU * 2 * m;
  if (w / h < aspect) w = h * aspect;
  else h = w / aspect;
  camera.left = -w / 2;
  camera.right = w / 2;
  camera.top = h / 2;
  camera.bottom = -h / 2;
  camera.updateProjectionMatrix();
}

function buildGoal([gx, gz]) {
  const g = new THREE.Group();
  g.position.set(gx - offX, 0, gz - offZ);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.31, 0.045, 12, 40),
    new THREE.MeshStandardMaterial({
      color: C.goal, emissive: new THREE.Color(C.goal), emissiveIntensity: 1.4,
      roughness: 0.35, metalness: 0.2,
    })
  );
  ring.position.y = 0.46;
  ring.rotation.y = Math.PI / 4;
  g.add(ring);

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 20, 16),
    new THREE.MeshBasicMaterial({
      color: '#fff1c9', transparent: true, opacity: 0.75,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  core.position.y = 0.46;
  g.add(core);

  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 18, 14),
    new THREE.MeshBasicMaterial({
      color: '#ffcf6b', transparent: true, opacity: 0.14,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  halo.position.y = 0.46;
  g.add(halo);

  const light = new THREE.PointLight('#ffcf8a', 2.4, 7, 2);
  light.position.y = 0.6;
  g.add(light);

  group.add(g);
  goalMesh = g;
  g.userData.ring = ring;
  g.userData.core = core;
  g.userData.halo = halo;
}

function buildPlayer([px, pz]) {
  const g = new THREE.Group();

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.2, 8, 20), playerMats.coat);
  body.position.y = 0.44;
  g.add(body);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.07, 20), playerMats.scarf);
  collar.position.y = 0.62;
  g.add(collar);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 20), playerMats.head);
  head.position.y = 0.82;
  g.add(head);

  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), playerMats.dark);
    eye.position.set(sx * 0.065, 0.845, 0.165);
    g.add(eye);
  }

  const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.3, 0.05), playerMats.scarf);
  scarf.position.set(0.12, 0.55, -0.14);
  scarf.rotation.z = -0.18;
  g.add(scarf);

  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.position.set(px - offX, 0, pz - offZ);
  group.add(g);

  player = { x: px, z: pz };
  playerMesh = g;
}

function addDust(span) {
  const count = 90;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * span * 2.2;
    pos[i * 3 + 1] = Math.random() * 4.2 - 0.4;
    pos[i * 3 + 2] = (Math.random() - 0.5) * span * 2.2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    color: '#ffe3b0', size: 0.045, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  }));
  pts.userData.seed = Math.random() * 100;
  group.add(pts);
  dust = pts;
}

let dust = null;

/* ------------------------------------------------------------------ 移动 */

function updateHUD() {
  elMoves.textContent = '步数 ' + moves;
}

function inb(x, z) {
  return x >= 0 && x < L.cols && z >= 0 && z < L.rows;
}
function isGoal(x, z) {
  return L.goal[0] === x && L.goal[1] === z;
}
function walkable(x, z) {
  return inb(x, z) && floors.has(kk(x, z)) && !boxes.has(kk(x, z));
}

function hop(nx, nz, onEnd) {
  const fm = playerMesh;
  const fromX = fm.position.x, fromZ = fm.position.z;
  const toX = nx - offX, toZ = nz - offZ;
  busy = true;
  anim(0.19, (k) => {
    const e = easeInOut(k);
    fm.position.x = fromX + (toX - fromX) * e;
    fm.position.z = fromZ + (toZ - fromZ) * e;
    fm.position.y = Math.sin(Math.PI * k) * 0.26;
    fm.rotation.z = Math.sin(Math.PI * k) * 0.05;
  }, () => {
    fm.position.set(toX, 0, toZ);
    fm.rotation.z = 0;
    player.x = nx;
    player.z = nz;
    busy = false;
    if (onEnd) onEnd();
  });
}

function slideBox(mesh, bx, bz) {
  const from = mesh.position.clone();
  const to = new THREE.Vector3(bx - offX, 0.45, bz - offZ);
  anim(0.17, (k) => {
    const e = easeOut(k);
    mesh.position.lerpVectors(from, to, e);
    mesh.position.y = 0.45 + Math.sin(Math.PI * k) * 0.05;
  }, () => {
    mesh.position.copy(to);
  });
}

function dropBox(mesh, bx, bz) {
  const from = mesh.position.clone();
  const to = new THREE.Vector3(bx - offX, -0.45, bz - offZ);
  const idx = boxMeshes.indexOf(mesh);
  if (idx >= 0) boxMeshes.splice(idx, 1);
  anim(0.26, (k) => {
    const e = easeIn(k);
    mesh.position.lerpVectors(from, to, e);
  }, () => {
    group.remove(mesh);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1, 0.34, 1), MAT_PATCH);
    cap.position.set(bx - offX, -0.17, bz - offZ);
    cap.receiveShadow = true;
    cap.castShadow = true;
    cap.scale.setScalar(0.82);
    group.add(cap);
    anim(0.14, (k) => {
      cap.scale.setScalar(0.82 + 0.18 * easeOut(k));
    });
  });
}

function tryStep(dx, dz) {
  if (!running || busy || won) return false;
  const nx = player.x + dx, nz = player.z + dz;
  if (!inb(nx, nz)) return false;
  const nk = kk(nx, nz);

  if (boxes.has(nk)) {
    const bx = nx + dx, bz = nz + dz;
    if (!inb(bx, bz)) return false;
    const bk = kk(bx, bz);
    if (boxes.has(bk) || isGoal(bx, bz)) return false;

    const mesh = boxes.get(nk);
    boxes.delete(nk);
    moves++;
    updateHUD();

    if (floors.has(bk)) {
      boxes.set(bk, mesh);
      slideBox(mesh, bx, bz);
    } else {
      floors.add(bk);
      dropBox(mesh, bx, bz);
    }
    hop(nx, nz);
    return true;
  }

  if (!floors.has(nk)) return false;
  moves++;
  updateHUD();
  if (isGoal(nx, nz)) {
    hop(nx, nz, () => setTimeout(winLevel, 260));
    return true;
  }
  hop(nx, nz);
  return true;
}

function pathTo(tx, tz) {
  if (!walkable(tx, tz)) return null;
  const sk = kk(player.x, player.z);
  const tk = kk(tx, tz);
  if (sk === tk) return [];
  const prev = new Map([[sk, null]]);
  const q = [[player.x, player.z]];
  while (q.length) {
    const [x, z] = q.shift();
    if (x === tx && z === tz) break;
    for (const [dx, dz] of DIRS) {
      const nx = x + dx, nz = z + dz, nk = kk(nx, nz);
      if (prev.has(nk) || !walkable(nx, nz)) continue;
      prev.set(nk, kk(x, z));
      q.push([nx, nz]);
    }
  }
  if (!prev.has(tk)) return null;
  const out = [];
  let cur = tk;
  while (cur && cur !== sk) {
    out.push(cur.split(',').map(Number));
    cur = prev.get(cur);
  }
  return out.reverse();
}

function walkAlong(path) {
  if (!path || !path.length) return;
  const next = path.shift();
  const guard = levelIndex;
  hop(next[0], next[1], () => {
    if (levelIndex !== guard) return;
    if (isGoal(next[0], next[1])) { setTimeout(winLevel, 200); return; }
    if (!path.length) return;
    if (boxes.has(kk(path[0][0], path[0][1]))) return;
    walkAlong(path);
  });
  moves++;
  updateHUD();
}

function winLevel() {
  if (won) return;
  won = true;
  const last = levelIndex === LEVELS.length - 1;
  elWinTitle.textContent = last ? '抵达尽头' : '关卡完成';
  elWinNote.textContent = last
    ? `五个浮岛都走过了 · 共 ${moves} 步`
    : `用 ${moves} 步 · ${L.name}`;
  elNext.textContent = last ? '回到第一关' : '下一关';
  elWin.classList.remove('hidden');
}

/* ------------------------------------------------------------------ 输入 */

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function pickCell(ev) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const targets = [tileMesh, goalMesh, ...boxMeshes].filter(Boolean);
  const hit = raycaster.intersectObjects(targets, true)[0];
  if (!hit) return null;
  return {
    x: Math.round(hit.point.x + offX),
    z: Math.round(hit.point.z + offZ),
  };
}

canvas.addEventListener('pointerdown', (ev) => {
  if (!running || busy || won) return;
  const cell = pickCell(ev);
  if (!cell) return;
  const dx = cell.x - player.x, dz = cell.z - player.z;
  if (dx === 0 && dz === 0) return;
  if (Math.abs(dx) + Math.abs(dz) === 1) {
    tryStep(dx, dz);
    return;
  }
  const path = pathTo(cell.x, cell.z);
  if (path) walkAlong(path);
});

addEventListener('keydown', (ev) => {
  if (!running) return;
  const map = {
    ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
    W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
  };
  if (ev.key === 'r' || ev.key === 'R') {
    loadLevel(levelIndex);
    return;
  }
  const d = map[ev.key];
  if (d) {
    ev.preventDefault();
    tryStep(d[0], d[1]);
  }
});

/* ------------------------------------------------------------------ 循环 */

const clock = new THREE.Clock();

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  if (L) frameCamera();
}

addEventListener('resize', resize);

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);

  stepAnims(dt);

  if (goalMesh) {
    const t = performance.now() * 0.001;
    goalMesh.userData.ring.rotation.z = t * 0.5;
    goalMesh.userData.ring.position.y = 0.46 + Math.sin(t * 1.6) * 0.035;
    goalMesh.userData.core.position.y = goalMesh.userData.ring.position.y;
    const s = 1 + Math.sin(t * 2.2) * 0.06;
    goalMesh.userData.halo.scale.setScalar(s);
    goalMesh.userData.halo.material.opacity = 0.12 + Math.sin(t * 2.2) * 0.04;
  }

  if (playerMesh && !busy) {
    playerMesh.position.y = Math.sin(performance.now() * 0.0022) * 0.012;
  }

  if (dust) {
    const p = dust.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) + dt * 0.16;
      if (y > 4.0) y = -0.4;
      p.setY(i, y);
    }
    p.needsUpdate = true;
    dust.rotation.y += dt * 0.02;
  }

  renderer.render(scene, camera);
}

/* ------------------------------------------------------------------ 启动 */

document.getElementById('start-btn').addEventListener('click', () => {
  elStart.classList.add('hidden');
  running = true;
});

elNext.addEventListener('click', () => {
  elWin.classList.add('hidden');
  const last = levelIndex === LEVELS.length - 1;
  loadLevel(last ? 0 : levelIndex + 1);
  running = true;
});

loadLevel(0);
resize();
tick();

// 调试口子
window.__isle = {
  get level() { return levelIndex; },
  get cam() {
    return { l: camera.left, r: camera.right, t: camera.top, b: camera.bottom, pos: camera.position.toArray() };
  },
  screenOf(x, z) {
    const v = new THREE.Vector3(x - offX, 0, z - offZ).project(camera);
    return [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight)];
  },
  get state() { return { player: { ...player }, moves, boxes: boxes.size, floors: floors.size }; },
  loadLevel, tryStep,
  setCam(dir) {
    camera.position.copy(new THREE.Vector3(...dir).normalize().multiplyScalar(40));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  },
};
