import * as THREE from '../vendor/three.module.js';
import { clamp, rand, pick } from './util.js';
import { CITY } from './city.js';

const CAR_COLORS = ['#b23a34', '#2f5d8a', '#d8d2c4', '#2c2c30', '#6d7a3c',
  '#8a5a2b', '#3d7a6a', '#a8a8b0', '#c9a227', '#5a3b64'];

const MAX_SPEED = 41;      // m/s ≈ 148 km/h
const REVERSE_MAX = 9;

function part(w, h, d, color, opts = {}) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({
      color, roughness: opts.rough ?? 0.42, metalness: opts.metal ?? 0.45,
      emissive: opts.emissive ?? '#000000',
      emissiveIntensity: opts.emissive ? 1.6 : 1,
    })
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/* 侧视轮廓沿车宽方向挤出并倒角，比长方体拼接圆润得多 */
let CAR_GEO = null;
function carGeometry() {
  if (CAR_GEO) return CAR_GEO;

  const extrude = (pts, depth, bevelT, bevelS) => {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: bevelT,
      bevelSize: bevelS,
      bevelSegments: 3,
      curveSegments: 3,
      steps: 1,
    });
    g.rotateY(-Math.PI / 2);
    g.translate(depth / 2, 0, 0); // 挤出轴转到 X 后居中
    return g;
  };

  // 侧视轮廓：[车长方向 z, 高度 y]
  const bodyPts = [
    [2.06, 0.26], [2.14, 0.48], [2.13, 0.68], [2.02, 0.84],
    [1.60, 0.89], [1.10, 0.93], [0.60, 0.96], [-1.20, 0.96],
    [-1.80, 0.94], [-2.05, 0.86], [-2.14, 0.66], [-2.10, 0.44],
    [-2.00, 0.26],
  ];
  const cabinPts = [[0.98, 0.90], [0.44, 1.28], [-0.94, 1.32], [-1.56, 0.90]];
  const roofPts = [[0.52, 1.27], [-0.90, 1.31], [-0.96, 1.375], [0.57, 1.335]];

  CAR_GEO = {
    body: extrude(bodyPts, 1.70, 0.08, 0.07),
    cabin: extrude(cabinPts, 1.56, 0.05, 0.05),
    roof: extrude(roofPts, 1.58, 0.02, 0.025),
  };
  return CAR_GEO;
}

function paintMat(color) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.42,
    metalness: 0.32,
    clearcoat: 0.55,
    clearcoatRoughness: 0.2,
    envMapIntensity: 0.7,
  });
}

let UID = 1;

export class Car {
  constructor(scene, city, { x, z, yaw = 0, color, police = false }) {
    this.id = UID++;
    this.city = city;
    this.police = police;
    this.color = police ? '#1c1f26' : (color || pick(CAR_COLORS));
    this.pos = new THREE.Vector3(x, 0, z);
    this.yaw = yaw;
    this.vel = new THREE.Vector3();
    this.speed = 0;
    this.steer = 0;
    this.wheelSpin = 0;
    this.mode = 'traffic';       // traffic | police | player | idle
    this.node = null;
    this.target = new THREE.Vector3();
    this.bustedTimer = 0;

    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);

    const G = carGeometry();
    const paint = paintMat(this.color);

    const shell = new THREE.Mesh(G.body, paint);
    shell.castShadow = true;
    shell.receiveShadow = true;
    this.body.add(shell);

    const glass = new THREE.MeshPhysicalMaterial({
      color: '#0e141b', roughness: 0.08, metalness: 0.9,
      clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.5,
    });
    const cabin = new THREE.Mesh(G.cabin, glass);
    cabin.castShadow = true;
    this.body.add(cabin);

    const roof = new THREE.Mesh(G.roof, paint);
    roof.castShadow = true;
    this.body.add(roof);

    // 底盘/侧裙
    const under = part(1.78, 0.2, 3.95, '#121316', { rough: 0.85, metal: 0.1 });
    under.position.y = 0.23;
    this.body.add(under);

    // 前格栅
    const grille = part(1.02, 0.22, 0.1, '#16181b', { rough: 0.7, metal: 0.3 });
    grille.position.set(0, 0.56, 2.10);
    this.body.add(grille);

    // 前后灯
    const headMat = new THREE.MeshStandardMaterial({
      color: '#fff8e0', emissive: '#ffe9a8', emissiveIntensity: 1.2, roughness: 0.2,
    });
    this.headMat = headMat;
    for (const sx of [-0.58, 0.58]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.15, 0.12), headMat);
      hl.position.set(sx, 0.70, 2.07);
      this.body.add(hl);
    }
    const tailMat = new THREE.MeshStandardMaterial({
      color: '#7a1a16', emissive: '#ff2a1e', emissiveIntensity: 0.9, roughness: 0.4,
    });
    this.tailMat = tailMat;
    for (const sx of [-0.58, 0.58]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.12), tailMat);
      tl.position.set(sx, 0.78, -2.06);
      this.body.add(tl);
    }

    // 轮子
    const wheelGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.26, 18);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.20, 0.20, 0.28, 16);
    hubGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.95 });
    const hubMat = new THREE.MeshStandardMaterial({ color: '#8d9096', roughness: 0.35, metalness: 0.85 });
    this.wheels = [];
    for (const [sx, sz] of [[-0.86, 1.42], [0.86, 1.42], [-0.86, -1.42], [0.86, -1.42]]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, 0.37, sz);
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.castShadow = true;
      const hub = new THREE.Mesh(hubGeo, hubMat);
      pivot.add(w, hub);
      this.body.add(pivot);
      this.wheels.push({ pivot, mesh: w, front: sz > 0 });
    }

    if (police) {
      const barBase = part(1.2, 0.1, 0.32, '#0d0f12', { metal: 0.3, rough: 0.6 });
      barBase.position.set(0, 1.40, -0.2);
      this.body.add(barBase);
      this.sirenRed = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.26),
        new THREE.MeshStandardMaterial({ color: '#ff2b2b', emissive: '#ff2020', emissiveIntensity: 2 }));
      this.sirenRed.position.set(-0.3, 1.48, -0.2);
      this.sirenBlue = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.26),
        new THREE.MeshStandardMaterial({ color: '#2b6bff', emissive: '#2050ff', emissiveIntensity: 2 }));
      this.sirenBlue.position.set(0.3, 1.48, -0.2);
      this.body.add(this.sirenRed, this.sirenBlue);

      const stripe = part(1.86, 0.16, 2.4, '#e8e8e8', { rough: 0.5, metal: 0.3 });
      stripe.position.set(0, 0.70, -0.1);
      this.body.add(stripe);
    }

    this.group.position.copy(this.pos);
    scene.add(this.group);
  }

  get forward() {
    return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  pickTarget() {
    const { i, j } = this.node;
    const options = [];
    if (this.i > 0) options.push({ i: this.i - 1, j: this.j, axis: 0, dir: -1 });
    if (this.i < CITY.blocks) options.push({ i: this.i + 1, j: this.j, axis: 0, dir: 1 });
    if (this.j > 0) options.push({ i: this.i, j: this.j - 1, axis: 1, dir: -1 });
    if (this.j < CITY.blocks) options.push({ i: this.i, j: this.j + 1, axis: 1, dir: 1 });
    if (!options.length) return;
    const o = pick(options);
    this.i = o.i; this.j = o.j; this.axis = o.axis; this.dir = o.dir;
    const lane = 3.4 * o.dir;
    if (o.axis === 0) {
      this.target.set(-CITY.half + o.i * CITY.cell + lane, 0, -CITY.half + o.j * CITY.cell);
    } else {
      this.target.set(-CITY.half + o.i * CITY.cell, 0, -CITY.half + o.j * CITY.cell + lane);
    }
  }

  /** AI 驾驶：朝着 target 打方向 */
  aiDrive(dt, maxSpeed = 9) {
    const dx = this.target.x - this.pos.x;
    const dz = this.target.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const desired = Math.atan2(dx, dz);
    const diff = ((desired - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const steer = clamp(diff * 2.2, -1, 1);

    let throttle = 1;
    if (dist < 16) throttle = 0.35;
    if (Math.abs(diff) > 1.2) throttle = -0.6;

    this.simulate(dt, { accel: throttle, steer, handbrake: false }, maxSpeed);

    if (dist < 6.5) {
      if (this.mode === 'traffic') this.pickTarget();
      else this.target.copy(this.target);
    }
  }

  simulate(dt, ctrl, maxSpeed = MAX_SPEED) {
    const fwd = this.forward;
    const speed = this.vel.dot(fwd);

    let accel = 0;
    if (ctrl.accel > 0) {
      accel = 13 * ctrl.accel * (1 - clamp(speed / maxSpeed, 0, 0.95));
    } else if (ctrl.accel < 0) {
      accel = speed > 0.5 ? 26 * ctrl.accel : 7 * ctrl.accel;
    }
    // 空气阻力 + 滚阻
    const drag = 0.28 + 0.0055 * speed * speed;
    const dragAcc = -Math.sign(speed) * Math.min(drag, Math.abs(speed) * 3);

    let newSpeed = speed + (accel + dragAcc) * dt;
    if (speed > 0 && ctrl.accel <= 0) newSpeed = Math.max(0, newSpeed + 2.2 * dt * -1);
    newSpeed = clamp(newSpeed, -REVERSE_MAX, maxSpeed);
    if (Math.abs(newSpeed) < 0.15 && ctrl.accel === 0) newSpeed = 0;

    // 转向
    const gripFactor = 1 - clamp(Math.abs(newSpeed) / 70, 0, 0.55);
    const steerRate = ctrl.steer * 2.35 * gripFactor * clamp(Math.abs(newSpeed) / 5, 0, 1);
    this.yaw += steerRate * dt * Math.sign(newSpeed || 1);
    this.steer = ctrl.steer;

    const fwd2 = this.forward;
    const vel = fwd2.clone().multiplyScalar(newSpeed);

    // 横向抓地（手刹时抓地力下降 → 漂移）
    const lateral = this.vel.clone().sub(fwd.clone().multiplyScalar(speed));
    const grip = ctrl.handbrake ? 1.6 : 7.5;
    lateral.multiplyScalar(Math.exp(-grip * dt));
    if (lateral.length() > 9) lateral.setLength(9);

    this.vel.copy(vel).add(lateral);
    this.pos.addScaledVector(this.vel, dt);

    // 碰撞
    const before = this.pos.clone();
    if (this.city.resolveCircle(this.pos, 1.35)) {
      const push = this.pos.clone().sub(before);
      this.pos.add(push.multiplyScalar(0.6));
      this.vel.multiplyScalar(-0.22);
      this.speed = this.vel.length();
      this.hitWall = true;
    } else {
      this.hitWall = false;
    }

    this.speed = this.vel.dot(this.forward);

    // 视觉
    this.group.position.copy(this.pos);
    this.group.position.y = 0;
    this.group.rotation.y = this.yaw;
    this.body.rotation.z = clamp(-this.vel.clone().sub(this.forward.multiplyScalar(this.speed)).length() * 0.012 * Math.sign(steerRate), -0.09, 0.09);

    this.wheelSpin += this.speed * dt * 2.6;
    for (const w of this.wheels) {
      w.mesh.rotation.x = this.wheelSpin;
      if (w.front) w.pivot.rotation.y = this.steer * 0.5;
    }
  }

  brakeLights(on) {
    this.tailMat.emissiveIntensity = on ? 2.4 : 0.7;
  }

  blinkSiren(t) {
    if (!this.police) return;
    const on = Math.floor(t * 4) % 2 === 0;
    this.sirenRed.material.emissiveIntensity = on ? 3 : 0.15;
    this.sirenBlue.material.emissiveIntensity = on ? 0.15 : 3;
  }

  setHeadlights(k) {
    this.headMat.emissiveIntensity = 0.4 + k * 2.2;
    this.tailMat.emissiveIntensity = 0.5 + k * 1.2;
  }

  dispose(scene) {
    scene.remove(this.group);
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
    });
  }
}

export class Vehicles {
  constructor(scene, city) {
    this.scene = scene;
    this.city = city;
    this.cars = [];
    this.police = [];
  }

  spawnTraffic(count = 16) {
    for (let n = 0; n < count; n++) {
      const onX = Math.random() < 0.5;
      const i = Math.floor(Math.random() * (CITY.blocks + 1));
      const j = Math.floor(Math.random() * (CITY.blocks + 1));
      const dir = Math.random() < 0.5 ? 1 : -1;
      const x = onX ? -CITY.half + i * CITY.cell + 3.4 * dir : -CITY.half + i * CITY.cell;
      const z = onX ? -CITY.half + j * CITY.cell : -CITY.half + j * CITY.cell + 3.4 * dir;
      const car = new Car(this.scene, this.city, { x, z, yaw: onX ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2) });
      car.mode = 'traffic';
      car.node = { i, j };
      car.axis = onX ? 0 : 1;
      car.dir = dir;
      car.i = i; car.j = j;
      car.pickTarget();
      this.cars.push(car);
    }
  }

  spawnParked(count = 14) {
    for (let n = 0; n < count; n++) {
      const p = this.city.randomRoadPoint();
      // 停靠在路边
      const car = new Car(this.scene, this.city, {
        x: p.x + rand(-4, 4), z: p.z + rand(-4, 4),
        yaw: rand(0, Math.PI * 2),
      });
      car.mode = 'idle';
      this.cars.push(car);
    }
  }

  spawnPolice(near) {
    const car = new Car(this.scene, this.city, {
      x: near.x + rand(-30, 30), z: near.z - 60,
      yaw: 0, police: true,
    });
    car.mode = 'police';
    this.police.push(car);
    this.cars.push(car);
    return car;
  }

  removeCar(car) {
    car.dispose(this.scene);
    this.cars = this.cars.filter(c => c !== car);
    this.police = this.police.filter(c => c !== car);
  }

  nearest(pos, maxDist = 5, exclude = null) {
    let best = null, bestD = maxDist;
    for (const c of this.cars) {
      if (c === exclude || c.mode === 'player') continue;
      const d = Math.hypot(c.pos.x - pos.x, c.pos.z - pos.z);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  updateTraffic(dt) {
    for (const c of this.cars) {
      if (c.mode === 'traffic') {
        c.aiDrive(dt, 9 + (c.id % 4) * 1.4);
      } else if (c.mode === 'police') {
        c.blinkSiren(performance.now() / 1000);
      }
    }

    // 车与车简单分离
    for (let i = 0; i < this.cars.length; i++) {
      const a = this.cars[i];
      for (let j = i + 1; j < this.cars.length; j++) {
        const b = this.cars[j];
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.001 && d < 3.6) {
          const push = (3.6 - d) * 0.5;
          const nx = dx / d, nz = dz / d;
          a.pos.x -= nx * push; a.pos.z -= nz * push;
          b.pos.x += nx * push; b.pos.z += nz * push;
          a.vel.multiplyScalar(0.7);
          b.vel.multiplyScalar(0.7);
        }
      }
    }
  }
}
