import * as THREE from 'three';
import { makeCanvas, canvasTexture, rand, clamp, lerp, damp, easeInOut, pingPong, TAU } from './utils.js';

const FACE_SIZE = 256;
const BASE_R = 0.42;
const FACE_Y = 1.55;
const POPUP_DOWN_Y = -0.78;

/* ---------- 本地照片靶图 ---------- */
const TARGET_INDEX_URL = new URL('../assets/targets/index.json', import.meta.url);
const TARGET_BASE_URL = new URL('../assets/targets/', import.meta.url);

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`无法加载 ${url}`));
    img.src = url;
  });
}

/** 读取 assets/targets/index.json 并预加载图片；任何失败都只警告，不抛出。 */
export const targetAssets = {
  images: [],
  loaded: false,
  _promise: null,
  _listeners: [],

  load() {
    if (!this._promise) this._promise = this._load();
    return this._promise;
  },

  async _load() {
    let files = [];
    try {
      const res = await fetch(TARGET_INDEX_URL, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data && data.images)) files = data.images.filter((f) => typeof f === 'string');
      } else {
        console.warn(`[靶图] assets/targets/index.json 读取失败（HTTP ${res.status}），使用标准靶纸`);
      }
    } catch (e) {
      console.warn('[靶图] assets/targets/index.json 不可用，使用标准靶纸', e);
    }

    const images = [];
    for (const file of files) {
      // 中文与空格文件名需要编码后拼 URL
      const url = new URL(encodeURIComponent(file), TARGET_BASE_URL).href;
      try {
        images.push({ file, url, image: await loadImage(url) });
      } catch (e) {
        console.warn(`[靶图] 照片加载失败，已回落标准靶纸：${file}`, e);
      }
    }

    this.images = images;
    this.loaded = true;
    for (const fn of this._listeners.splice(0)) fn(images);
    return images;
  },

  onChange(fn) {
    if (this.loaded) fn(this.images);
    else this._listeners.push(fn);
  },

  /** 按靶位创建序号轮流分配；同一局内序号固定，照片就不会变。 */
  photoFor(index) {
    if (!this.images.length) return null;
    const i = Number.isFinite(index) ? index : 0;
    return this.images[((i % this.images.length) + this.images.length) % this.images.length];
  },
};

const LAYOUTS = {
  easy: {
    list: [
      { type: 'static', x: -4.6, z: -10 }, { type: 'static', x: -1.6, z: -10 },
      { type: 'static', x: 1.6, z: -10 }, { type: 'static', x: 4.6, z: -10 },
      { type: 'static', x: -3.4, z: -16 }, { type: 'static', x: 0, z: -16 },
      { type: 'static', x: 3.4, z: -16 },
      { type: 'static', x: -3, z: -24 }, { type: 'static', x: 0, z: -24 },
      { type: 'static', x: 3, z: -24 },
    ],
  },
  normal: {
    list: [
      { type: 'static', x: -4, z: -10 }, { type: 'static', x: 0, z: -10 },
      { type: 'static', x: 4, z: -10 },
      { type: 'static', x: -5, z: -16 }, { type: 'static', x: -2, z: -16 },
      { type: 'static', x: 2, z: -16 }, { type: 'static', x: 5, z: -16 },
      { type: 'static', x: 0, z: -25 },
      { type: 'mover', x: 0, z: -13, amp: 3.4, speed: 1.15 },
      { type: 'mover', x: 0, z: -21, amp: 3.8, speed: 1.0 },
    ],
  },
  hard: {
    list: [
      { type: 'static', x: -3.6, z: -10 }, { type: 'static', x: 3.6, z: -10 },
      { type: 'static', x: -5.2, z: -16 }, { type: 'static', x: 0, z: -16 },
      { type: 'static', x: 5.2, z: -16 }, { type: 'static', x: 0, z: -26 },
      { type: 'mover', x: 0, z: -13, amp: 4.0, speed: 2.3 },
      { type: 'mover', x: 0, z: -21, amp: 4.4, speed: 2.5 },
      { type: 'popup', x: 6.0, z: -11.5 },
      { type: 'popup', x: -6.0, z: -19.5 },
    ],
    popup: { up: [1.0, 1.8], down: [0.9, 2.0] },
  },
  hell: {
    list: [
      { type: 'mover', x: 0, z: -11, amp: 4.4, speed: 3.2 },
      { type: 'mover', x: 0, z: -15.5, amp: 5.0, speed: 2.9 },
      { type: 'mover', x: 0, z: -20, amp: 4.2, speed: 3.4 },
      { type: 'mover', x: 0, z: -25.5, amp: 5.0, speed: 3.0 },
      { type: 'popup', x: -6.2, z: -13 }, { type: 'popup', x: 6.2, z: -18 },
      { type: 'popup', x: -6.2, z: -23 }, { type: 'popup', x: 6.2, z: -27 },
    ],
    popup: { up: [1.0, 1.5], down: [0.65, 1.5] },
  },
};

function drawPaperFace(target) {
  const { ctx } = target;
  const S = FACE_SIZE;
  const R = S / 2 - 3;

  ctx.beginPath();
  ctx.arc(S / 2, S / 2, R, 0, TAU);
  ctx.fillStyle = '#e5dec9';
  ctx.fill();

  // 纸面颗粒
  for (let i = 0; i < 700; i += 1) {
    ctx.fillStyle = `rgba(40,35,25,${Math.random() * 0.05})`;
    const a = Math.random() * TAU;
    const d = Math.sqrt(Math.random()) * R;
    ctx.fillRect(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 1.5, 1.5);
  }

  // 内环（5 分）
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, R * 0.52, 0, TAU);
  ctx.fillStyle = '#262c30';
  ctx.fill();

  // 靶心（10 分）
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, R * 0.24, 0, TAU);
  ctx.fillStyle = '#c14b33';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, R * 0.055, 0, TAU);
  ctx.fillStyle = '#f2e6cf';
  ctx.fill();

  if (target.ringsVisible) {
    // 环线与刻度
    ctx.strokeStyle = 'rgba(22,27,30,0.9)';
    ctx.lineWidth = 2;
    for (const k of [1, 0.76, 0.52, 0.38, 0.24]) {
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, R * k, 0, TAU);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(245,238,220,0.28)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * TAU;
      ctx.beginPath();
      ctx.moveTo(S / 2 + Math.cos(a) * R * 0.53, S / 2 + Math.sin(a) * R * 0.53);
      ctx.lineTo(S / 2 + Math.cos(a) * R * 0.97, S / 2 + Math.sin(a) * R * 0.97);
      ctx.stroke();
    }
  }
}

/** 照片上叠的引导线：5 分环、10 分环 + 中心小十字，白线带 1px 暗描边。 */
function drawPhotoRings(ctx, cx, cy, R) {
  const rings = [R * 0.52, R * 0.24];
  const arm = Math.max(6, R * 0.075);
  const pass = (color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (const rr of rings) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, TAU);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();
  };
  pass('rgba(0,0,0,0.5)', 4);
  pass('rgba(255,255,255,0.55)', 2);
}

function drawPhotoFace(target) {
  const { ctx } = target;
  const S = FACE_SIZE;
  const cx = S / 2;
  const cy = S / 2;
  const R = S / 2 - 3;
  const entry = targetAssets.photoFor(target.photoIndex);
  target.photoUsed = entry ? entry.file : null;
  const img = entry && entry.image;
  const iw = img ? (img.naturalWidth || img.width) : 0;
  const ih = img ? (img.naturalHeight || img.height) : 0;
  if (!iw || !ih) {
    // 没图片或加载失败：静默回落到标准靶纸
    target.photoUsed = null;
    drawPaperFace(target);
    return;
  }

  // cover 缩放：保持比例铺满圆形，居中裁切，不拉伸
  const scale = Math.max((R * 2) / iw, (R * 2) / ih);
  const w = iw * scale;
  const h = ih * scale;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.clip();
  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  ctx.restore();
  target.photoRect = { x: cx - w / 2, y: cy - h / 2, w, h };

  if (target.ringsVisible) drawPhotoRings(ctx, cx, cy, R);
}

function drawHoles(target) {
  const { ctx, holes, radius } = target;
  const S = FACE_SIZE;
  for (const h of holes) {
    const cx = (h.x / radius * 0.5 + 0.5) * S;
    const cy = (0.5 - h.y / radius * 0.5) * S;
    const r = Math.max(2.5, h.r * (S / 2) / radius);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = 'rgba(8,9,10,0.96)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.4, 0, TAU);
    ctx.strokeStyle = 'rgba(225,215,190,0.32)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - r * 0.25, cy - r * 0.25, r * 0.5, 0, TAU);
    ctx.fillStyle = 'rgba(30,32,34,0.7)';
    ctx.fill();
  }
}

function drawFace(target) {
  const { ctx } = target;
  const S = FACE_SIZE;
  ctx.clearRect(0, 0, S, S);

  // 圆外始终是深色底
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 1, 0, TAU);
  ctx.fillStyle = '#11161a';
  ctx.fill();

  if (target.faceMode === 'photo') drawPhotoFace(target);
  else drawPaperFace(target);

  // 弹孔永远在最上层
  drawHoles(target);
  target.texture.needsUpdate = true;
}

function makeFace(radius, { faceMode = 'paper', ringsVisible = true, photoIndex = 0 } = {}) {
  const canvas = makeCanvas(FACE_SIZE, FACE_SIZE);
  const ctx = canvas.getContext('2d');
  const target = {
    radius,
    canvas,
    ctx,
    holes: [],
    faceMode,
    ringsVisible,
    photoIndex,
    photoUsed: null,
    photoRect: null,
    texture: canvasTexture(canvas),
  };
  const mat = new THREE.MeshStandardMaterial({
    map: target.texture,
    emissive: 0xffe4bf,
    emissiveMap: target.texture,
    emissiveIntensity: 0.17,
    roughness: 0.78,
    metalness: 0.03,
  });
  const face = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), mat);
  target.face = face;
  target.material = mat;
  drawFace(target);
  return target;
}

const matsCache = [];

function mats() {
  if (!matsCache.length) {
    matsCache.push(
      new THREE.MeshStandardMaterial({ color: 0x3d454a, roughness: 0.5, metalness: 0.7 }),
      new THREE.MeshStandardMaterial({ color: 0x22282c, roughness: 0.62, metalness: 0.55 }),
      new THREE.MeshStandardMaterial({ color: 0x0e1113, roughness: 0.92, metalness: 0.1 }),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.36, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: 0xc98b3a, toneMapped: false })
    );
  }
  return { metal: matsCache[0], dark: matsCache[1], rubber: matsCache[2], shadow: matsCache[3], led: matsCache[4] };
}

function addBox(parent, w, h, d, mat, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addCylinder(parent, r, h, mat, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 12), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export class Targets {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.list = [];
    this.faces = [];
    this.time = 0;
    this.scale = 1;
    this.faceMode = 'paper';
    this.ringsVisible = true;
    // 图片异步加载完成后，照片模式立即重绘
    targetAssets.onChange(() => {
      if (this.faceMode === 'photo') this.redrawAll();
    });
  }

  get photoCount() {
    return targetAssets.images.length;
  }

  setFaceMode(mode) {
    this.faceMode = mode === 'photo' ? 'photo' : 'paper';
    for (const t of this.list) {
      t.faceMode = this.faceMode;
      drawFace(t);
    }
  }

  setRings(on) {
    this.ringsVisible = !!on;
    for (const t of this.list) {
      t.ringsVisible = this.ringsVisible;
      drawFace(t);
    }
  }

  redrawAll() {
    for (const t of this.list) drawFace(t);
  }

  build(diffKey, { scale = 1 } = {}) {
    this.clear();
    this.time = 0;
    this.scale = scale;
    const layout = LAYOUTS[diffKey] || LAYOUTS.easy;
    const M = mats();
    const radius = BASE_R * scale;
    const opts = layout.popup || { up: [1.2, 2.0], down: [1.2, 2.4] };

    layout.list.forEach((spec, index) => {
      this._makeTarget(spec, index, radius, M, opts);
    });
  }

  _makeTarget(spec, index, radius, M, popupOpts) {
    const group = new THREE.Group();
    group.position.set(spec.x, FACE_Y, spec.z);
    this.root.add(group);

    const target = makeFace(radius, {
      faceMode: this.faceMode,
      ringsVisible: this.ringsVisible,
      photoIndex: index,
    });
    target.face.position.set(0, 0, 0.035);
    group.add(target.face);
    target.face.userData.target = target;

    // 金属边框
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.02, 0.012, 8, 44), M.metal);
    rim.position.set(0, 0, 0.02);
    group.add(rim);
    for (let i = 0; i < 4; i += 1) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      addBox(group, 0.03, 0.03, 0.025, M.metal, Math.cos(a) * radius * 1.02, Math.sin(a) * radius * 1.02, 0.035);
    }

    target.type = spec.type;
    target.group = group;
    target.baseX = spec.x;
    target.z = spec.z;
    target.amp = spec.amp || 0;
    target.speed = spec.speed || 0;
    target.phase = Math.random();
    target.active = spec.type !== 'popup';
    target.rearm = 0;
    target.flash = 0;
    target.readySince = 0;
    target.stateUp = false;
    target.level = spec.type === 'popup' ? 0 : 1;
    target.downTimer = rand(0.4, 1.8) + index * 0.17;
    target.upTimer = 0;
    target.upMin = popupOpts.up[0];
    target.upMax = popupOpts.up[1];
    target.downMin = popupOpts.down[0];
    target.downMax = popupOpts.down[1];
    target.wasHittable = spec.type !== 'popup';
    target.hitCount = 0;

    const poleTop = FACE_Y - radius + 0.02;

    if (spec.type === 'static') {
      addCylinder(group, 0.023, poleTop, M.metal, 0, -FACE_Y + poleTop / 2, 0.005);
      addBox(group, radius * 1.35, 0.035, 0.42, M.dark, 0, -FACE_Y + 0.018, 0.06);
      addBox(group, 0.34, 0.02, 0.3, M.rubber, 0, -FACE_Y + 0.045, 0.06);
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2.1, radius * 2.4), M.shadow);
      sh.rotation.x = -Math.PI / 2;
      sh.position.set(0, -FACE_Y + 0.052, 0.08);
      group.add(sh);
    } else if (spec.type === 'mover') {
      const railY = 2.96;
      const span = spec.amp * 2 + 2.1;
      // 导轨、吊杆固定在场景里，不随滑车移动
      addBox(this.root, span, 0.075, 0.09, M.metal, spec.x, railY, spec.z + 0.02);
      for (const side of [-1, 1]) {
        addCylinder(this.root, 0.012, 4.8 - railY - 0.02, M.metal, spec.x + side * span / 2, railY + (4.8 - railY) / 2 - 0.02, spec.z + 0.02);
        addBox(this.root, 0.12, 0.05, 0.2, M.dark, spec.x + side * span / 2, railY + 0.02, spec.z + 0.02);
      }
      addBox(group, 0.18, 0.13, 0.18, M.dark, 0, railY - FACE_Y - 0.03, 0.02);
      addCylinder(group, 0.019, railY - (FACE_Y + radius) - 0.02, M.metal, 0, (radius + railY - FACE_Y) / 2 - 0.01, 0.005);
    } else {
      // 升降靶：地面槽口 + 升降杆
      addBox(this.root, 0.92, 0.02, 0.56, M.dark, spec.x, 0.012, spec.z);
      addBox(this.root, 0.86, 0.025, 0.045, M.led, spec.x, 0.028, spec.z - 0.26);
      addBox(this.root, 0.86, 0.025, 0.045, M.led, spec.x, 0.028, spec.z + 0.26);
      addCylinder(group, 0.026, 1.0, M.metal, 0, -radius - 0.36, 0.005);
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 3.6, radius * 2.2), M.shadow);
      sh.rotation.x = -Math.PI / 2;
      sh.position.set(0, -FACE_Y + 0.02, 0);
      group.add(sh);
      group.position.y = POPUP_DOWN_Y;
    }

    this.list.push(target);
    this.faces.push(target.face);
  }

  update(dt) {
    this.time += dt;
    for (const t of this.list) {
      if (t.flash > 0) {
        t.flash = Math.max(0, t.flash - dt);
        t.material.emissiveIntensity = 0.17 + (t.flash / 0.13) * 1.25;
      }

      if (t.rearm > 0) {
        t.rearm -= dt;
        if (t.rearm <= 0) {
          t.rearm = 0;
          if (t.type !== 'popup') {
            t.active = true;
            t.readySince = this.time;
            t.material.color.setScalar(1);
          }
        }
      }

      if (t.type === 'mover') {
        const period = (4 * t.amp) / Math.max(t.speed, 0.001);
        t.group.position.x = t.baseX + t.amp * pingPong(this.time / period + t.phase);
      } else if (t.type === 'popup') {
        if (t.stateUp) {
          t.upTimer -= dt;
          if (t.upTimer <= 0) {
            t.stateUp = false;
            t.downTimer = rand(t.downMin, t.downMax);
          }
        } else if (t.rearm <= 0) {
          t.downTimer -= dt;
          if (t.downTimer <= 0) {
            t.stateUp = true;
            t.upTimer = rand(t.upMin, t.upMax);
          }
        }
        t.level = damp(t.level, t.stateUp ? 1 : 0, 9.5, dt);
        t.group.position.y = lerp(POPUP_DOWN_Y, FACE_Y, easeInOut(t.level));
        const nowHittable = t.stateUp && t.level > 0.88 && t.rearm <= 0;
        if (nowHittable && !t.wasHittable) t.readySince = this.time;
        t.wasHittable = nowHittable;
      }
    }
  }

  isHittable(t) {
    if (!t || t.rearm > 0) return false;
    if (t.type === 'popup') return t.stateUp && t.level > 0.88;
    return t.active;
  }

  scoreAt(t, local) {
    const r = Math.hypot(local.x, local.y);
    const R = t.radius;
    if (r <= R * 0.24) return { score: 10, bull: true, zone: '靶心' };
    if (r <= R * 0.52) return { score: 5, bull: false, zone: '内环' };
    return { score: 2, bull: false, zone: '外环' };
  }

  applyHit(t, local) {
    t.hitCount += 1;
    t.holes.push({ x: local.x, y: local.y, r: rand(0.011, 0.018) });
    if (t.holes.length > 46) t.holes.shift();
    drawFace(t);
    t.flash = 0.13;
    t.material.emissiveIntensity = 1.3;

    if (t.type === 'popup') {
      t.rearm = 0.8;
      t.stateUp = false;
      t.downTimer = rand(0.7, 1.6);
      t.wasHittable = false;
    } else {
      t.active = false;
      t.rearm = 0.5;
      t.material.color.setScalar(0.6);
    }
  }

  clear() {
    for (const t of this.list) {
      t.material.dispose();
      t.texture.dispose();
      t.face.geometry.dispose();
    }
    for (const m of matsCache) m.dispose();
    matsCache.length = 0;
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const m = o.material;
      if (m && m.isMaterial) m.dispose();
    });
    this.root.clear();
    this.list = [];
    this.faces = [];
  }
}
