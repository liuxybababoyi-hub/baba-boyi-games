import * as THREE from '../vendor/three.module.js';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rand = (a, b) => a + Math.random() * (b - a);
export const randi = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const TAU = Math.PI * 2;

export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}
export function shortAngle(from, to) {
  return wrapAngle(to - from);
}
export function dampAngle(a, b, lambda, dt) {
  return a + shortAngle(a, b) * (1 - Math.exp(-lambda * dt));
}

/* ---------------------------------------------------------------- canvas */

export function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') };
}

function speckle(g, w, h, count, alpha, light) {
  for (let i = 0; i < count; i++) {
    const s = Math.random() * 2 + 0.5;
    g.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * (light || 1)})`;
    g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}

/* 一张贴图 = 6m 宽 x 8m 高（3 扇窗 x 2 层） */
export function facadeTextures(base, win, litChance = 0.35) {
  const W = 512, H = 512;
  const { c, g } = canvas2d(W, H);
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  speckle(g, W, H, 2600, 0.045);

  // 竖向壁柱：受光面 + 阴影面，让平墙有起伏
  for (let col = 0; col <= 3; col++) {
    const x = col * (W / 3);
    g.fillStyle = 'rgba(255,255,255,0.07)';
    g.fillRect(x - 3, 0, 5, H);
    g.fillStyle = 'rgba(0,0,0,0.13)';
    g.fillRect(x + 2, 0, 3, H);
  }
  // 楼板线
  g.fillStyle = 'rgba(0,0,0,0.22)';
  for (let row = 0; row <= 2; row++) g.fillRect(0, row * (H / 2) - 3, W, 6);
  g.fillStyle = 'rgba(255,255,255,0.06)';
  for (let row = 0; row <= 2; row++) g.fillRect(0, row * (H / 2) + 3, W, 2);

  const lit = canvas2d(W, H);
  lit.g.fillStyle = '#000';
  lit.g.fillRect(0, 0, W, H);

  const cols = 3, rows = 2;
  const cw = W / cols, ch = H / rows;
  for (let r = 0; r < rows; r++) {
    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const x = cIdx * cw + cw * 0.19;
      const y = r * ch + ch * 0.2;
      const w = cw * 0.62, h = ch * 0.54;

      // 窗洞比玻璃深一圈，做出内凹感
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(x - 4, y - 4, w + 8, h + 10);

      g.fillStyle = win;
      g.fillRect(x, y, w, h);
      // 玻璃：上亮下暗，模拟天空反射
      const grad = g.createLinearGradient(x, y, x, y + h);
      grad.addColorStop(0, 'rgba(255,255,255,0.30)');
      grad.addColorStop(0.45, 'rgba(255,255,255,0.04)');
      grad.addColorStop(1, 'rgba(0,0,0,0.26)');
      g.fillStyle = grad;
      g.fillRect(x, y, w, h);

      // 百叶帘（随机放下一部分）
      let blind = 0;
      if (Math.random() < 0.32) {
        blind = 0.25 + Math.random() * 0.45;
        const bh = h * blind;
        g.fillStyle = 'rgba(226,221,206,0.82)';
        g.fillRect(x, y, w, bh);
        g.strokeStyle = 'rgba(120,116,104,0.5)';
        g.lineWidth = 1;
        for (let by = y + 3; by < y + bh; by += 5) {
          g.beginPath(); g.moveTo(x, by); g.lineTo(x + w, by); g.stroke();
        }
      }

      // 窗框与中挺
      g.strokeStyle = 'rgba(0,0,0,0.45)';
      g.lineWidth = 3;
      g.strokeRect(x, y, w, h);
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(x + w / 2 - 1.5, y, 3, h);
      g.fillRect(x, y + h * 0.42, w, 2);

      // 窗台：亮边 + 投在墙上的阴影
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.fillRect(x - 8, y + h + 4, w + 16, 4);
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.fillRect(x - 8, y + h + 8, w + 16, 5);

      if (Math.random() < litChance) {
        const warm = Math.random() < 0.75 ? '#ffd98a' : '#bfe3ff';
        lit.g.fillStyle = warm;
        lit.g.fillRect(x, y, w, h);
        if (blind > 0) {
          lit.g.fillStyle = '#000';
          lit.g.fillRect(x, y, w, h * blind);
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 16;

  const emap = new THREE.CanvasTexture(lit.c);
  emap.colorSpace = THREE.SRGBColorSpace;
  emap.wrapS = emap.wrapT = THREE.RepeatWrapping;
  emap.anisotropy = 16;

  return { map, emap };
}

/** 人行道石板：1 张贴图 = 1.2m x 1.2m，2x2 块石板 + 缝 */
export function pavingTexture(base = '#9a9a92', slabs = 2) {
  const S = 256;
  const { c, g } = canvas2d(S, S);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);

  const w = S / slabs;
  for (let y = 0; y < slabs; y++) {
    for (let x = 0; x < slabs; x++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
      g.fillRect(x * w, y * w, w, w);
      // 石板边缘的磨损
      g.fillStyle = 'rgba(0,0,0,0.05)';
      g.fillRect(x * w + 1, y * w + w - 4, w - 2, 3);
    }
  }
  // 缝
  g.fillStyle = 'rgba(30,30,32,0.35)';
  for (let i = 0; i <= slabs; i++) {
    g.fillRect(i * w - 1.5, 0, 3, S);
    g.fillRect(0, i * w - 1.5, S, 3);
  }
  speckle(g, S, S, 900, 0.05);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  return t;
}

export function noiseTexture(color, variance = 12, size = 128, repeat = 1) {
  const { c, g } = canvas2d(size, size);
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  const base = new THREE.Color(color);
  for (let i = 0; i < 2400; i++) {
    const v = (Math.random() - 0.5) * variance;
    const col = base.clone().offsetHSL(0, 0, v / 255);
    g.fillStyle = `#${col.getHexString()}`;
    const s = Math.random() * 3 + 1;
    g.fillRect(Math.random() * size, Math.random() * size, s, s);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  return t;
}

/* ------------------------------------------------------------- geometry */

/** 累积三角面，最后一次性 build，减少 draw call */
export class GeoBuilder {
  constructor() {
    this.p = []; this.n = []; this.u = []; this.c = [];
  }

  tri(a, b, c, ua, ub, uc, nrm, col) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.u.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    for (let i = 0; i < 3; i++) {
      this.n.push(nrm[0], nrm[1], nrm[2]);
      this.c.push(col.r, col.g, col.b);
    }
  }

  quad(p0, p1, p2, p3, uv0, uv1, uv2, uv3, nrm, col) {
    this.tri(p0, p1, p2, uv0, uv1, uv2, nrm, col);
    this.tri(p0, p2, p3, uv0, uv2, uv3, nrm, col);
  }

  /** 带正确 UV 缩放的盒子；uvw/uvh = 每米对应多少贴图单位 */
  addBox(cx, cy, cz, w, h, d, col, uvw = 1 / 6, uvh = 1 / 8, roofCol = null) {
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const faces = [
      { c: [hw, 0, 0], u: [0, 0, -1], ul: d, v: [0, 1, 0], vl: h, n: [1, 0, 0] },
      { c: [-hw, 0, 0], u: [0, 0, 1], ul: d, v: [0, 1, 0], vl: h, n: [-1, 0, 0] },
      { c: [0, 0, hd], u: [1, 0, 0], ul: w, v: [0, 1, 0], vl: h, n: [0, 0, 1] },
      { c: [0, 0, -hd], u: [-1, 0, 0], ul: w, v: [0, 1, 0], vl: h, n: [0, 0, -1] },
      { c: [0, hh, 0], u: [1, 0, 0], ul: w, v: [0, 0, -1], vl: d, n: [0, 1, 0] },
      { c: [0, -hh, 0], u: [1, 0, 0], ul: w, v: [0, 0, 1], vl: d, n: [0, -1, 0] },
    ];
    for (const f of faces) {
      const uc = roofCol && f.n[1] !== 0 ? roofCol : col;
      const du = uvw, dv = uvh;
      const ux = f.u[0] * f.ul / 2, uy = f.u[1] * f.ul / 2, uz = f.u[2] * f.ul / 2;
      const vx = f.v[0] * f.vl / 2, vy = f.v[1] * f.vl / 2, vz = f.v[2] * f.vl / 2;
      const bx = cx + f.c[0], by = cy + f.c[1], bz = cz + f.c[2];
      const p0 = [bx - ux - vx, by - uy - vy, bz - uz - vz];
      const p1 = [bx + ux - vx, by + uy - vy, bz + uz - vz];
      const p2 = [bx + ux + vx, by + uy + vy, bz + uz + vz];
      const p3 = [bx - ux + vx, by - uy + vy, bz - uz + vz];
      const U = f.ul * du, V = f.vl * dv;
      this.quad(
        p0, p1, p2, p3,
        [0, 0], [U, 0], [U, V], [0, V],
        f.n, uc
      );
    }
  }

  addCylinder(cx, cy, cz, r, h, seg, col, uvw = 1 / 6, uvh = 1 / 8) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r;
      const x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
      const nx0 = Math.cos(a0), nz0 = Math.sin(a0);
      const nx1 = Math.cos(a1), nz1 = Math.sin(a1);
      const u0 = (i / seg) * TAU * r * uvw, u1 = ((i + 1) / seg) * TAU * r * uvw;
      const V = h * uvh;
      this.quad(
        [x0, cy, z0], [x1, cy, z1], [x1, cy + h, z1], [x0, cy + h, z0],
        [u0, 0], [u1, 0], [u1, V], [u0, V],
        [nx0, 0, nz0], col
      );
    }
  }

  build() {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/* ----------------------------------------------------------------- audio */

export class AudioBus {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
  }

  ensure() {
    if (this.ctx) return this.ctx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  noiseBuffer(seconds = 0.3) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    return buf;
  }

  startEngine() {
    const ctx = this.ensure();
    if (!ctx || this.engine) return;
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'square';
    o1.frequency.value = 55; o2.frequency.value = 82;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    o1.connect(filter); o2.connect(filter);
    filter.connect(gain); gain.connect(this.master);
    o1.start(); o2.start();
    this.engine = { o1, o2, filter, gain };
  }

  setEngine(ratio, throttle) {
    if (!this.engine) return;
    const t = this.ctx.currentTime;
    const base = 42 + ratio * 120;
    this.engine.o1.frequency.setTargetAtTime(base, t, 0.08);
    this.engine.o2.frequency.setTargetAtTime(base * 1.51, t, 0.08);
    this.engine.filter.frequency.setTargetAtTime(300 + ratio * 1400, t, 0.1);
    this.engine.gain.gain.setTargetAtTime(0.03 + Math.abs(throttle) * 0.05 + ratio * 0.04, t, 0.1);
  }

  stopEngine() {
    if (!this.engine) return;
    const e = this.engine, t = this.ctx.currentTime;
    e.gain.gain.setTargetAtTime(0, t, 0.12);
    setTimeout(() => {
      try { e.o1.stop(); e.o2.stop(); } catch (err) { /* already stopped */ }
    }, 400);
    this.engine = null;
  }

  siren(level) {
    const ctx = this.ensure();
    if (!ctx) return;
    if (!this.sirenNode) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 720;
      const g = ctx.createGain();
      g.gain.value = 0;
      o.connect(g); g.connect(this.master);
      o.start();
      this.sirenNode = { o, g };
    }
    const t = ctx.currentTime;
    this.sirenNode.g.gain.setTargetAtTime(level > 0 ? 0.035 : 0, t, 0.2);
    if (level > 0) {
      const two = Math.floor(t * 1.6) % 2 === 0 ? 780 : 560;
      this.sirenNode.o.frequency.setTargetAtTime(two, t, 0.05);
    }
  }

  burst(type) {
    const ctx = this.ensure();
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(type === 'gun' ? 0.18 : 0.25);
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    if (type === 'gun') {
      f.type = 'highpass'; f.frequency.value = 900;
      g.gain.value = 0.28;
    } else if (type === 'hit') {
      f.type = 'lowpass'; f.frequency.value = 500;
      g.gain.value = 0.35;
    } else {
      f.type = 'bandpass'; f.frequency.value = 1200;
      g.gain.value = 0.05;
    }
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
  }
}
