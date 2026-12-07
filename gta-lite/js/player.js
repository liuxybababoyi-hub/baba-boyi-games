import * as THREE from '../vendor/three.module.js';
import { clamp, damp, dampAngle } from './util.js';

const WALK = 4.6;
const SPRINT = 9.2;
const ACCEL = 34;
const GRAVITY = 26;
const JUMP = 8.4;

/* 奶蛙配色 */
const SKIN = '#eab417';
const BELLY = '#c4a274';
const LIMB = '#6b6536';
const EYE_RING = '#c3d47f';
const PUPIL = '#0d0e07';
const MOUTH = '#3b3218';

/* 侧影控制点 [半径, 高度]：梨形，下盘宽、往上收进头部 */
const BODY_PTS = [
  [0.000, 0.495], [0.150, 0.505], [0.285, 0.560], [0.378, 0.660],
  [0.430, 0.790], [0.448, 0.890], [0.444, 0.995], [0.425, 1.100],
  [0.392, 1.205], [0.350, 1.300], [0.310, 1.385], [0.286, 1.450],
  [0.280, 1.520], [0.274, 1.590], [0.258, 1.660], [0.222, 1.722],
  [0.150, 1.772], [0.000, 1.795],
];

const ZS = 0.94; // 前后方向略扁，正面更宽

const PROFILE = (() => {
  const pts = BODY_PTS.map(([r, y]) => new THREE.Vector3(r, y, 0));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.42);
  return curve.getPoints(96).map(p => ({ r: Math.max(0, p.x), y: p.y }));
})();

function radiusAt(y) {
  const P = PROFILE;
  if (y <= P[0].y) return P[0].r;
  if (y >= P[P.length - 1].y) return 0;
  for (let i = 1; i < P.length; i++) {
    if (y <= P[i].y) {
      const a = P[i - 1], b = P[i];
      const t = (y - a.y) / Math.max(1e-6, b.y - a.y);
      return a.r + (b.r - a.r) * t;
    }
  }
  return 0;
}

function slopeAt(y) {
  const d = 0.012;
  return (radiusAt(y + d) - radiusAt(Math.max(0.56, y - d))) / d;
}

/** 奶黄肚皮：贴合身体曲面的补片，避免球体硬切产生的穿插 */
function bellyGeometry(y0, y1, halfAngle, lift = 0.008) {
  const SU = 30, SV = 34;
  const pos = [], nor = [], idx = [];
  for (let i = 0; i <= SV; i++) {
    const v = i / SV;
    const y = y0 + (y1 - y0) * v;
    const k = Math.sqrt(Math.max(0, 1 - Math.pow((v - 0.5) / 0.5, 2)));
    const aMax = halfAngle * k;
    const r0 = radiusAt(y) + lift;
    const dr = slopeAt(y);
    for (let j = 0; j <= SU; j++) {
      const a = ((j / SU) - 0.5) * 2 * aMax;
      const sa = Math.sin(a), ca = Math.cos(a);
      pos.push(sa * r0, y, ca * r0 * ZS);
      const nx = sa * ZS, ny = -dr * ZS, nz = ca;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nor.push(nx / nl, ny / nl, nz / nl);
    }
  }
  for (let i = 0; i < SV; i++) {
    for (let j = 0; j < SU; j++) {
      const a = i * (SU + 1) + j, b = a + 1, c = a + SU + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

function phys(color, rough, clear = 0) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: rough,
    metalness: 0.0,
    clearcoat: clear,
    clearcoatRoughness: 0.42,
  });
}

function solid(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const Y_UP = new THREE.Vector3(0, 1, 0);

/** 两点之间的一段锥形柱体，用来拼出手臂、腿 */
function segment(a, b, rA, rB, mat, seg = 16) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = solid(new THREE.CylinderGeometry(rB, rA, len, seg, 1, true), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(Y_UP, dir.normalize());
  return m;
}

function joint(p, r, mat) {
  const m = solid(new THREE.SphereGeometry(r, 16, 12), mat);
  m.position.copy(p);
  return m;
}

/**
 * 奶蛙：一体梨形黄色身体、奶黄椭圆肚皮、橄榄绿短手短脚、
 * 两侧外凸的大眼睛和一道细横线嘴。
 */
export class Player {
  constructor(scene, city) {
    this.city = city;
    this.pos = city.spawn.clone();
    this.pos.y = city.heightAt(this.pos.x, this.pos.z);
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI;
    this.onGround = true;
    this.speed = 0;
    this.phase = 0;
    this.visible = true;

    this.group = new THREE.Group();
    this.rig = new THREE.Group();
    this.group.add(this.rig);

    const skin = phys(SKIN, 0.45, 0.55);
    const skinDeep = phys(SKIN, 0.55, 0.35);
    const bellyMat = phys(BELLY, 0.74, 0.12);
    const limbMat = phys(LIMB, 0.64, 0.15);

    // ---- 身体 ----
    const body = solid(
      new THREE.LatheGeometry(PROFILE.map(p => new THREE.Vector2(p.r, p.y)), 56),
      skin
    );
    body.scale.z = ZS;
    this.rig.add(body);
    this.body = body;

    // ---- 肚皮 ----
    const belly = solid(bellyGeometry(0.70, 1.27, 0.74), bellyMat);
    this.rig.add(belly);

    // ---- 眼睛：位置在头部两侧、朝外偏前 ----
    this.eyes = [];
    const eyeY = 1.588;
    const eyeA = 0.94;
    const eyeR = 0.10;
    const rHead = radiusAt(eyeY);
    for (const sx of [-1, 1]) {
      const a = eyeA * sx;
      const out = new THREE.Vector3(Math.sin(a) * ZS, 0, Math.cos(a)).normalize();
      // 眼球大部分埋进头部，只在表面露出一小片
      const sink = rHead - eyeR * 0.7;
      const c = new THREE.Vector3(
        Math.sin(a) * sink,
        eyeY,
        Math.cos(a) * sink * ZS
      );

      const eyeball = solid(new THREE.SphereGeometry(eyeR, 22, 18), phys(EYE_RING, 0.3, 0.6));
      eyeball.position.copy(c);
      this.rig.add(eyeball);

      const pupil = solid(new THREE.SphereGeometry(0.058, 18, 14), phys(PUPIL, 0.22, 0.5));
      pupil.position.copy(c).addScaledVector(out, 0.056);
      this.rig.add(pupil);

      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), phys('#ffffff', 0.1, 0.9));
      glint.position.copy(c).addScaledVector(out, 0.098);
      glint.position.y += 0.028;
      glint.position.x += sx * 0.012;
      this.rig.add(glint);

      this.eyes.push(eyeball);
    }

    // ---- 嘴：一道细横线 ----
    const mouthY = 1.452;
    const mouth = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.105, 4, 10), phys(MOUTH, 0.5));
    mouth.rotation.z = Math.PI / 2;
    mouth.position.set(0, mouthY, radiusAt(mouthY) * ZS + 0.002);
    this.rig.add(mouth);

    // ---- 手臂：肩→肘→腕，手搭在肚皮上 ----
    this.arms = [];
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.315, 1.215, 0.05);

      const shoulder = new THREE.Vector3(0, 0, 0);
      const elbow = new THREE.Vector3(sx * 0.07, -0.17, 0.18);
      const wrist = new THREE.Vector3(sx * -0.10, -0.30, 0.35);

      pivot.add(segment(shoulder, elbow, 0.105, 0.085, limbMat));
      pivot.add(joint(elbow, 0.085, limbMat));
      pivot.add(segment(elbow, wrist, 0.085, 0.068, limbMat));

      const hand = solid(new THREE.SphereGeometry(0.09, 16, 12), limbMat);
      hand.scale.set(1, 0.92, 1.18);
      hand.position.copy(wrist).add(new THREE.Vector3(sx * -0.015, -0.01, 0.055));
      pivot.add(hand);

      // 四根手指
      for (let f = 0; f < 4; f++) {
        const fx = (f - 1.5) * 0.036;
        const finger = solid(new THREE.CapsuleGeometry(0.019, 0.055, 3, 8), limbMat);
        finger.rotation.x = 0.95;
        finger.position.copy(hand.position).add(
          new THREE.Vector3(sx * 0.012 + fx, -0.05, 0.06)
        );
        pivot.add(finger);
      }

      this.rig.add(pivot);
      this.arms.push(pivot);
    }

    // ---- 腿：上半段与身体同色，脚掌橄榄绿带脚趾 ----
    this.legs = [];
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.192, 0.66, 0);

      const hip = new THREE.Vector3(0, 0, 0);
      const ankle = new THREE.Vector3(sx * 0.048, -0.485, 0.015);
      pivot.add(segment(hip, ankle, 0.162, 0.118, skinDeep));
      pivot.add(joint(hip, 0.162, skinDeep));

      const foot = solid(new THREE.SphereGeometry(0.135, 18, 14), limbMat);
      foot.scale.set(1.05, 0.5, 1.72);
      foot.position.set(ankle.x, -0.585, ankle.z + 0.10);
      pivot.add(foot);

      for (let t = 0; t < 3; t++) {
        const toe = solid(new THREE.SphereGeometry(0.053, 12, 10), limbMat);
        toe.scale.set(1, 0.7, 1.15);
        toe.position.set(ankle.x + (t - 1) * 0.07, -0.585, ankle.z + 0.275);
        pivot.add(toe);
      }

      this.rig.add(pivot);
      this.legs.push(pivot);
    }

    this.group.position.copy(this.pos);
    scene.add(this.group);
  }

  get eye() {
    return new THREE.Vector3(this.pos.x, this.pos.y + 1.55, this.pos.z);
  }

  update(dt, input, camYaw) {
    const fwd = new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw));
    // 屏幕右方向 = forward × up
    const right = new THREE.Vector3(-Math.cos(camYaw), 0, Math.sin(camYaw));

    const move = new THREE.Vector3();
    if (input.f) move.add(fwd);
    if (input.b) move.sub(fwd);
    if (input.r) move.add(right);
    if (input.l) move.sub(right);

    const moving = move.lengthSq() > 0.0001;
    if (moving) move.normalize();

    const target = moving ? (input.sprint ? SPRINT : WALK) : 0;
    const desiredX = move.x * target;
    const desiredZ = move.z * target;

    this.vel.x = damp(this.vel.x, desiredX, ACCEL / Math.max(target, 4), dt);
    this.vel.z = damp(this.vel.z, desiredZ, ACCEL / Math.max(target, 4), dt);

    // 重力与跳跃
    if (input.jump && this.onGround) {
      this.vel.y = JUMP;
      this.onGround = false;
    }
    this.vel.y -= GRAVITY * dt;

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;

    this.city.resolveCircle(this.pos, 0.45);

    const ground = this.city.heightAt(this.pos.x, this.pos.z);
    if (this.pos.y <= ground) {
      this.pos.y = ground;
      this.vel.y = 0;
      this.onGround = true;
    }

    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.speed = hs;

    // 朝向
    if (moving) {
      const desiredYaw = Math.atan2(move.x, move.z);
      this.yaw = dampAngle(this.yaw, desiredYaw, 14, dt);
    }

    // 走路动画：小碎步 + 左右摇摆（胖墩的步态）
    this.phase += hs * dt * 3.0;
    const swing = clamp(hs / WALK, 0, 1.3);
    const s = Math.sin(this.phase) * 0.42 * swing;
    this.legs[0].rotation.x = s;
    this.legs[1].rotation.x = -s;
    this.arms[0].rotation.x = -s * 0.22;
    this.arms[1].rotation.x = s * 0.22;

    this.rig.position.y = Math.abs(Math.cos(this.phase)) * 0.05 * swing;
    this.rig.rotation.z = Math.sin(this.phase) * 0.085 * swing;
    this.rig.rotation.x = -0.05 * clamp(hs / SPRINT, 0, 1);
    const breathe = 1 + Math.sin(this.phase * 2) * 0.012 * swing;
    this.rig.scale.set(1, breathe, 1);

    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
  }

  setVisible(v) {
    this.visible = v;
    this.group.visible = v;
  }
}
