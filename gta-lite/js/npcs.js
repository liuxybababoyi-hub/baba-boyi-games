import * as THREE from '../vendor/three.module.js';
import { rand, pick, clamp, randi } from './util.js';

const SHIRTS = ['#c4553f', '#3d6d8f', '#d8c9a3', '#4b4b52', '#6d8a4b',
  '#8a5b8e', '#b88a3c', '#2f6f6a', '#9c9c9c', '#7a3b3b'];
const PANTS = ['#2a3242', '#3a3a3c', '#4a4238', '#1f2a3a', '#55504a'];
const SKINS = ['#c9996a', '#a8764f', '#e0b48a', '#8a5f3d', '#d9a97e'];

const capCache = new Map();
function cachedCapsule(r, len) {
  const k = `${r}-${len}`;
  if (!capCache.has(k)) capCache.set(k, new THREE.CapsuleGeometry(r, len, 4, 10));
  return capCache.get(k);
}
const sphCache = new Map();
function cachedSphere(r, seg = 14) {
  const k = `${r}-${seg}`;
  if (!sphCache.has(k)) sphCache.set(k, new THREE.SphereGeometry(r, seg, Math.max(6, seg - 4)));
  return sphCache.get(k);
}
const matCache = new Map();
function cachedMat(color) {
  if (!matCache.has(color)) {
    matCache.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.03 }));
  }
  return matCache.get(color);
}

class Ped {
  constructor(scene, city, center, opts = {}) {
    this.scene = scene;
    this.city = city;
    this.center = center.clone();
    this.half = 20.4;
    this.t = rand(0, 8 * this.half);
    this.dirSign = Math.random() < 0.5 ? 1 : -1;
    this.speed = rand(1.05, 1.9);
    this.state = 'walk';
    this.phase = rand(0, 6.28);
    this.downTimer = 0;
    this.fleeTimer = 0;
    this.vel = new THREE.Vector3();
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.alive = true;

    const shirt = pick(SHIRTS);
    const pants = pick(PANTS);
    const skin = pick(SKINS);

    this.group = new THREE.Group();
    this.rig = new THREE.Group();
    this.group.add(this.rig);
    const scale = rand(0.9, 1.06);
    this.rig.scale.setScalar(scale);

    const torso = new THREE.Mesh(cachedCapsule(0.235, 0.34), cachedMat(shirt));
    torso.scale.set(1, 1, 0.78);
    torso.position.y = 1.15;
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.rig.add(torso);

    const head = new THREE.Mesh(cachedSphere(0.165), cachedMat(skin));
    head.scale.set(1, 1.1, 1);
    head.position.y = 1.68;
    head.castShadow = true;
    this.rig.add(head);

    const hair = new THREE.Mesh(cachedSphere(0.172, 12), cachedMat(pick(['#241a14', '#4a3220', '#111', '#6b5b3e'])));
    hair.scale.set(1, 0.62, 1);
    hair.position.y = 1.75;
    hair.castShadow = true;
    this.rig.add(hair);

    this.legs = [];
    for (const sx of [-0.11, 0.11]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 0.78, 0);
      const leg = new THREE.Mesh(cachedCapsule(0.085, 0.56), cachedMat(pants));
      leg.position.y = -0.34;
      leg.castShadow = true;
      pivot.add(leg);
      const foot = new THREE.Mesh(cachedSphere(0.1, 10), cachedMat('#1c1d20'));
      foot.scale.set(1, 0.5, 1.5);
      foot.position.set(0, -0.72, 0.04);
      foot.castShadow = true;
      pivot.add(foot);
      this.rig.add(pivot);
      this.legs.push(pivot);
    }

    this.arms = [];
    for (const sx of [-0.3, 0.3]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 1.42, 0);
      const arm = new THREE.Mesh(cachedCapsule(0.062, 0.44), cachedMat(shirt));
      arm.position.y = -0.3;
      arm.castShadow = true;
      pivot.add(arm);
      const hand = new THREE.Mesh(cachedSphere(0.062, 10), cachedMat(skin));
      hand.position.y = -0.56;
      pivot.add(hand);
      this.rig.add(pivot);
      this.arms.push(pivot);
    }

    scene.add(this.group);
    this.updateTransform();
  }

  pathPoint(t) {
    const h = this.half, L = 2 * h, total = 4 * L;
    let u = ((t % total) + total) % total;
    const side = Math.floor(u / L);
    u -= side * L;
    switch (side) {
      case 0: return { x: -h + u, z: -h, tx: 1, tz: 0 };
      case 1: return { x: h, z: -h + u, tx: 0, tz: 1 };
      case 2: return { x: h - u, z: h, tx: -1, tz: 0 };
      default: return { x: -h, z: h - u, tx: 0, tz: -1 };
    }
  }

  nearestT() {
    // 粗略地把世界坐标映射回路径参数
    const h = this.half, L = 2 * h;
    const lx = this.pos.x - this.center.x;
    const lz = this.pos.z - this.center.z;
    if (Math.abs(lz + h) < Math.abs(lx + h) && Math.abs(lz + h) < Math.abs(lx - h)) {
      return clamp(lx + h, 0, L) + 0;
    }
    if (Math.abs(lx - h) < Math.abs(lz - h)) {
      return L + clamp(lz + h, 0, L);
    }
    if (Math.abs(lz - h) < Math.abs(lx + h)) {
      return 2 * L + clamp(h - lx, 0, L);
    }
    return 3 * L + clamp(h - lz, 0, L);
  }

  updateTransform() {
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
  }

  update(dt, player, wanted) {
    if (!this.alive) return;

    if (this.state === 'down') {
      this.downTimer -= dt;
      this.pos.addScaledVector(this.vel, dt);
      this.vel.multiplyScalar(Math.exp(-3.2 * dt));
      this.city.resolveCircle(this.pos, 0.4);
      this.group.position.copy(this.pos);
      this.rig.rotation.z = Math.PI / 2 * Math.min(1, (8 - this.downTimer) * 2);
      if (this.downTimer <= 0) this.respawn();
      return;
    }

    if (this.state === 'flee') {
      this.fleeTimer -= dt;
      const away = this.pos.clone().sub(player.pos);
      away.y = 0;
      if (away.lengthSq() < 0.01) away.set(rand(-1, 1), 0, rand(-1, 1));
      away.normalize();
      const targetSpeed = 4.6;
      this.vel.x = away.x * targetSpeed;
      this.vel.z = away.z * targetSpeed;
      this.pos.addScaledVector(this.vel, dt);
      this.city.resolveCircle(this.pos, 0.38);
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      this.animate(dt, targetSpeed);
      this.updateTransform();
      if (this.fleeTimer <= 0) {
        this.state = 'walk';
        this.t = this.nearestT();
        this.pos.y = this.city.heightAt(this.pos.x, this.pos.z);
      }
      return;
    }

    // 走路
    if (wanted > 0) {
      const d = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
      if (d < 26) {
        this.state = 'flee';
        this.fleeTimer = rand(4, 8);
        return;
      }
    }

    const sign = this.dirSign;
    this.t += this.speed * dt * sign;
    const p = this.pathPoint(this.t);
    this.pos.set(this.center.x + p.x, 0.18, this.center.z + p.z);
    this.yaw = Math.atan2(p.tx * sign, p.tz * sign);
    this.animate(dt, this.speed);
    this.updateTransform();
  }

  animate(dt, speed) {
    this.phase += speed * dt * 3.4;
    const s = Math.sin(this.phase) * 0.62;
    this.legs[0].rotation.x = s;
    this.legs[1].rotation.x = -s;
    this.arms[0].rotation.x = -s * 0.7;
    this.arms[1].rotation.x = s * 0.7;
    this.rig.position.y = Math.abs(Math.cos(this.phase)) * 0.03;
  }

  knockDown(vel) {
    if (this.state === 'down') return false;
    this.state = 'down';
    this.downTimer = rand(6, 9);
    this.vel.copy(vel);
    this.vel.y = 0;
    this.rig.rotation.z = 0;
    return true;
  }

  respawn() {
    this.state = 'walk';
    this.rig.rotation.z = 0;
    this.t = rand(0, 8 * this.half);
    this.downTimer = 0;
    this.alive = true;
    const p = this.pathPoint(this.t);
    this.pos.set(this.center.x + p.x, 0.18, this.center.z + p.z);
    this.updateTransform();
  }
}

export class NPCs {
  constructor(scene, city, blocks) {
    this.scene = scene;
    this.city = city;
    this.peds = [];
    this.blocks = blocks;

    const n = 40;
    for (let i = 0; i < n; i++) {
      const b = pick(blocks);
      this.peds.push(new Ped(scene, city, new THREE.Vector3(b.x, 0, b.z)));
    }
  }

  update(dt, player, wanted) {
    for (const p of this.peds) p.update(dt, player, wanted);
  }

  /** 车撞人检测，返回撞到的人数 */
  checkCarHits(cars, onHit) {
    let hits = 0;
    for (const car of cars) {
      const sp = car.vel.length();
      if (sp < 5) continue;
      for (const p of this.peds) {
        if (p.state === 'down') continue;
        const dx = p.pos.x - car.pos.x, dz = p.pos.z - car.pos.z;
        if (dx * dx + dz * dz < 4.6) {
          const v = car.vel.clone().multiplyScalar(0.85);
          v.y = 0;
          if (p.knockDown(v)) {
            hits++;
            onHit && onHit(p, car);
          }
        }
      }
    }
    return hits;
  }

  /** 射线打人（简单球体近似） */
  raycast(origin, dir, maxDist = 70) {
    let best = null, bestT = maxDist;
    for (const p of this.peds) {
      if (p.state === 'down') continue;
      const c = new THREE.Vector3(p.pos.x, p.pos.y + 1.0, p.pos.z);
      const toC = c.clone().sub(origin);
      const t = toC.dot(dir);
      if (t < 0 || t > maxDist) continue;
      const perp = toC.clone().sub(dir.clone().multiplyScalar(t)).length();
      if (perp < 0.8 && t < bestT) { bestT = t; best = p; }
    }
    return best;
  }
}
