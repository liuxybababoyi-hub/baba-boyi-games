import * as THREE from 'three';
import { studioEnvironment, radialTexture, rand, clamp } from './utils.js';

/**
 * 程序化栓动狙击枪 viewmodel。
 * 独立场景 + 独立相机，与手枪完全解耦；主循环只渲染当前激活的那一个。
 * 局部坐标：-Z 为枪口方向，+Y 向上，+X 为枪身右侧（拉栓侧）。
 */

function box(parent, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function cylinder(parent, r1, r2, h, mat, x, y, z, rx = 0, ry = 0, rz = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function sphere(parent, r, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function torus(parent, r, tube, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 24), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function makeLensMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x3d8fb4,
    emissive: 0x0a2c3e,
    emissiveIntensity: 0.55,
    metalness: 0.9,
    roughness: 0.06,
    transparent: true,
    opacity: 0.58,
    envMapIntensity: 2.4,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function flashTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.translate(128, 128);
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 118);
  g.addColorStop(0, 'rgba(255,252,236,1)');
  g.addColorStop(0.16, 'rgba(255,222,164,0.94)');
  g.addColorStop(0.46, 'rgba(255,146,48,0.36)');
  g.addColorStop(1, 'rgba(255,110,16,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-128, -128, 256, 256);
  for (let i = 0; i < 5; i += 1) {
    ctx.save();
    ctx.rotate((i / 5) * Math.PI * 2 + 0.34);
    const grad = ctx.createLinearGradient(0, 0, 122, 0);
    grad.addColorStop(0, 'rgba(255,246,214,0.95)');
    grad.addColorStop(1, 'rgba(255,130,30,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(10, -14);
    ctx.lineTo(122, 0);
    ctx.lineTo(10, 14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Sniper {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.environment = studioEnvironment();
    this.scene.environmentIntensity = 1.45;
    this.camera = new THREE.PerspectiveCamera(54, 1, 0.01, 6);

    this.gun = new THREE.Group();
    this.gun.scale.setScalar(0.6);
    this.scene.add(this.gun);

    // 动画基准位（必须在建模型前初始化）
    this.boltBase = new THREE.Vector3(0, 0.05, 0.045);
    this.magBase = new THREE.Vector3(0, -0.066, -0.045);

    this._buildLights();
    this._buildMaterials();
    this._buildGun();
    this._buildEffects();
  }

  _buildLights() {
    const key = new THREE.DirectionalLight(0xeef7ff, 1.75);
    key.position.set(1.4, 1.8, 1.3);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x8fc4de, 1.65);
    fill.position.set(-1.6, 0.4, 1.5);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xb8dcf0, 1.15);
    rim.position.set(0.3, 1.0, -1.6);
    this.scene.add(rim);
    // 从相机侧补一层冷光，避免高金属度在暗环境里看起来像纯黑
    const front = new THREE.DirectionalLight(0xd8ecf7, 2.1);
    front.position.set(0.5, 0.5, 1.8);
    this.scene.add(front);
    this.scene.add(new THREE.HemisphereLight(0xb7d6e6, 0x1e2420, 0.95));
    this.scene.add(new THREE.AmbientLight(0x3e4b52, 0.75));
  }

  _buildMaterials() {
    this.metal = new THREE.MeshStandardMaterial({ color: 0x5b666e, metalness: 0.9, roughness: 0.35 });
    this.metalDark = new THREE.MeshStandardMaterial({ color: 0x353d44, metalness: 0.88, roughness: 0.42 });
    this.metalLight = new THREE.MeshStandardMaterial({ color: 0x8a959d, metalness: 0.94, roughness: 0.26 });
    this.polymer = new THREE.MeshStandardMaterial({ color: 0x2c3a31, metalness: 0.05, roughness: 0.75 });
    this.polymerDark = new THREE.MeshStandardMaterial({ color: 0x1a221c, metalness: 0.04, roughness: 0.82 });
    this.rubber = new THREE.MeshStandardMaterial({ color: 0x0c0f0e, metalness: 0.02, roughness: 0.94 });
    this.brass = new THREE.MeshStandardMaterial({ color: 0xbf9650, metalness: 0.92, roughness: 0.28 });
    this.glass = makeLensMaterial();
    this.black = new THREE.MeshBasicMaterial({ color: 0x030404 });
  }

  _buildGun() {
    const g = this.gun;

    // ---------- 机匣 ----------
    box(g, 0.056, 0.064, 0.24, this.metal, 0, 0.022, -0.035);
    box(g, 0.06, 0.014, 0.235, this.metalDark, 0, 0.058, -0.035);
    // 顶部导轨齿
    for (let i = 0; i < 7; i += 1) {
      box(g, 0.046, 0.006, 0.013, this.metalDark, 0, 0.067, -0.132 + i * 0.03);
    }
    // 抛壳口
    box(g, 0.004, 0.021, 0.058, this.black, 0.029, 0.038, -0.012);
    box(g, 0.005, 0.006, 0.062, this.metalLight, 0.031, 0.052, -0.012);
    // 机匣侧面的铭牌痕迹
    box(g, 0.0015, 0.009, 0.07, this.metalDark, -0.029, 0.03, -0.02);
    // 扳机护圈 + 扳机
    const guard = torus(g, 0.026, 0.004, this.metalDark, 0, -0.043, 0.055, 0, Math.PI / 2, 0);
    guard.scale.set(1, 1, 0.92);
    box(g, 0.006, 0.022, 0.007, this.metalLight, 0, -0.038, 0.048, 0.24, 0, 0);

    // ---------- 枪管 / 制退器 ----------
    cylinder(g, 0.0135, 0.0135, 0.5, this.metal, 0, 0.035, -0.4, Math.PI / 2, 0, 0, 24);
    cylinder(g, 0.0175, 0.0175, 0.035, this.metalDark, 0, 0.035, -0.645, Math.PI / 2, 0, 0, 20);
    // 枪口制退器：略粗的圆柱 + 侧面排气槽
    cylinder(g, 0.0215, 0.0215, 0.075, this.metal, 0, 0.035, -0.702, Math.PI / 2, 0, 0, 20);
    cylinder(g, 0.023, 0.023, 0.01, this.metalDark, 0, 0.035, -0.74, Math.PI / 2, 0, 0, 20);
    for (let i = 0; i < 3; i += 1) {
      const z = -0.678 - i * 0.022;
      box(g, 0.044, 0.004, 0.011, this.metalDark, 0, 0.052, z);
      box(g, 0.004, 0.026, 0.011, this.metalDark, 0.021, 0.035, z);
      box(g, 0.004, 0.026, 0.011, this.metalDark, -0.021, 0.035, z);
    }
    // 枪口内孔
    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.0095, 18), this.black);
    bore.position.set(0, 0.035, -0.7465);
    bore.rotation.y = Math.PI;
    g.add(bore);
    // 枪管上的固定箍 / 导气座
    box(g, 0.036, 0.044, 0.028, this.metalDark, 0, 0.02, -0.5);
    cylinder(g, 0.0045, 0.0045, 0.19, this.metalDark, 0, 0.012, -0.44, Math.PI / 2, 0, 0, 8);

    // ---------- 护木 / 前托 ----------
    box(g, 0.048, 0.04, 0.2, this.polymer, 0, 0.006, -0.25, 0.01, 0, 0);
    box(g, 0.05, 0.008, 0.16, this.polymerDark, 0, 0.029, -0.25);
    for (let i = 0; i < 4; i += 1) {
      box(g, 0.045, 0.003, 0.006, this.polymerDark, 0, 0.008, -0.31 + i * 0.035);
    }

    // ---------- 折叠两脚架（收在枪管下方） ----------
    const bipod = new THREE.Group();
    this.bipod = bipod;
    bipod.position.set(0, -0.008, -0.47);
    g.add(bipod);
    box(bipod, 0.05, 0.015, 0.024, this.metalDark, 0, 0, 0);
    for (const side of [-1, 1]) {
      const leg = cylinder(bipod, 0.005, 0.005, 0.22, this.metalDark, side * 0.017, -0.002, 0.1, 1.42, 0, side * 0.12, 8);
      leg.position.y = -0.006;
      sphere(bipod, 0.009, this.rubber, side * 0.026, -0.011, 0.208);
    }
    box(bipod, 0.012, 0.012, 0.07, this.metalLight, 0, -0.002, 0.02);

    // ---------- 枪托 / 握把 ----------
    box(g, 0.05, 0.086, 0.27, this.polymer, 0, -0.008, 0.235, -0.055, 0, 0);
    box(g, 0.044, 0.03, 0.16, this.polymer, 0, 0.047, 0.185, -0.02, 0, 0);
    box(g, 0.045, 0.011, 0.14, this.polymerDark, 0, 0.065, 0.18);
    box(g, 0.052, 0.108, 0.024, this.rubber, 0, -0.017, 0.378, -0.05, 0, 0);
    box(g, 0.046, 0.024, 0.06, this.polymerDark, 0, -0.055, 0.32, -0.06, 0, 0);
    // 握把
    box(g, 0.042, 0.1, 0.052, this.polymer, 0, -0.083, 0.088, -0.27, 0, 0);
    box(g, 0.044, 0.014, 0.058, this.polymerDark, 0, -0.128, 0.074, -0.27, 0, 0);
    for (let i = 0; i < 5; i += 1) {
      box(g, 0.044, 0.003, 0.004, this.polymerDark, 0, -0.06 - i * 0.013, 0.062 - i * 0.0038, -0.27, 0, 0);
    }
    // 背带环
    torus(g, 0.011, 0.0025, this.metalDark, 0, -0.045, 0.34, 0, Math.PI / 2, 0);
    torus(g, 0.01, 0.0025, this.metalDark, 0, -0.02, -0.3, 0, Math.PI / 2, 0);

    // ---------- 弹匣 ----------
    const mag = new THREE.Group();
    this.mag = mag;
    mag.position.copy(new THREE.Vector3(0, -0.066, -0.045));
    g.add(mag);
    box(mag, 0.044, 0.1, 0.072, this.metalDark, 0, 0, 0, 0.08, 0, 0);
    box(mag, 0.054, 0.012, 0.084, this.polymerDark, 0, -0.056, 0, 0.08, 0, 0);
    box(mag, 0.046, 0.012, 0.074, this.metal, 0, 0.048, 0, 0.08, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.0028, 8), this.black);
      hole.position.set(0.0225, 0.026 - i * 0.019, 0.01);
      hole.rotation.y = Math.PI / 2;
      mag.add(hole);
    }

    // ---------- 拉栓（右侧，可抬起 / 后拉） ----------
    const bolt = new THREE.Group();
    this.bolt = bolt;
    bolt.position.copy(this.boltBase);
    g.add(bolt);
    cylinder(bolt, 0.0115, 0.0115, 0.14, this.metalLight, 0, 0, -0.03, Math.PI / 2, 0, 0, 16);
    cylinder(bolt, 0.0145, 0.0145, 0.018, this.metalDark, 0, 0, 0.042, Math.PI / 2, 0, 0, 16);
    // 拉栓柄：沿 +X 伸出，抬栓时绕 Z 轴向上转
    const handle = new THREE.Group();
    this.boltHandle = handle;
    bolt.add(handle);
    cylinder(handle, 0.0075, 0.0075, 0.058, this.metalLight, 0.042, 0, 0.012, 0, 0, Math.PI / 2, 12);
    cylinder(handle, 0.0055, 0.0075, 0.032, this.metalLight, 0.085, 0, 0.012, 0, 0, Math.PI / 2, 12);
    sphere(handle, 0.0125, this.metalDark, 0.107, 0, 0.012);
    // 栓体上的解脱凸轮
    box(handle, 0.012, 0.012, 0.01, this.metalDark, 0.024, 0.008, 0.012);

    // ---------- 大倍镜 ----------
    const scope = new THREE.Group();
    this.scope = scope;
    g.add(scope);
    const sy = 0.126;
    // 镜身
    cylinder(scope, 0.0215, 0.0215, 0.3, this.metalDark, 0, sy, -0.02, Math.PI / 2, 0, 0, 24);
    // 物镜筒
    cylinder(scope, 0.0315, 0.0315, 0.09, this.metalDark, 0, sy, -0.205, Math.PI / 2, 0, 0, 24);
    cylinder(scope, 0.0345, 0.0345, 0.012, this.metal, 0, sy, -0.252, Math.PI / 2, 0, 0, 24);
    // 目镜筒
    cylinder(scope, 0.029, 0.029, 0.072, this.metalDark, 0, sy, 0.165, Math.PI / 2, 0, 0, 24);
    cylinder(scope, 0.0315, 0.0315, 0.012, this.metal, 0, sy, 0.203, Math.PI / 2, 0, 0, 24);
    // 镜片（半透明蓝色，带环境反射）
    const frontLens = new THREE.Mesh(new THREE.CircleGeometry(0.0285, 32), this.glass);
    frontLens.position.set(0, sy, -0.2595);
    frontLens.rotation.y = Math.PI;
    scope.add(frontLens);
    const rearLens = new THREE.Mesh(new THREE.CircleGeometry(0.026, 32), this.glass);
    rearLens.position.set(0, sy, 0.2095);
    scope.add(rearLens);
    // 镜环（两个）
    for (const z of [-0.115, 0.055]) {
      cylinder(scope, 0.0275, 0.0275, 0.02, this.metal, 0, sy, z, Math.PI / 2, 0, 0, 20);
      // 镜环座
      box(scope, 0.038, 0.052, 0.018, this.metalDark, 0, sy - 0.045, z);
      box(scope, 0.052, 0.012, 0.024, this.metal, 0, sy - 0.072, z);
    }
    // 调节塔：顶部高低 / 侧面风偏
    cylinder(scope, 0.0135, 0.0135, 0.024, this.metalLight, 0, sy + 0.03, -0.02, 0, 0, 0, 16);
    cylinder(scope, 0.0155, 0.0155, 0.008, this.metalDark, 0, sy + 0.043, -0.02, 0, 0, 0, 16);
    cylinder(scope, 0.012, 0.012, 0.02, this.metalLight, 0.027, sy, -0.02, 0, 0, Math.PI / 2, 16);
    cylinder(scope, 0.0145, 0.0145, 0.006, this.metalDark, 0.036, sy, -0.02, 0, 0, Math.PI / 2, 16);
    // 视差调节旋钮（左侧）
    cylinder(scope, 0.011, 0.011, 0.016, this.metalDark, -0.026, sy, 0.04, 0, 0, Math.PI / 2, 14);
    // 镜身上的刻字环
    box(scope, 0.002, 0.006, 0.05, this.metalLight, 0.0225, sy + 0.004, -0.06);

    // 抛壳锚点
    this.ejectAnchor = new THREE.Object3D();
    this.ejectAnchor.position.set(0.04, 0.045, 0.01);
    g.add(this.ejectAnchor);
  }

  _buildEffects() {
    // 枪口焰
    this.muzzlePos = new THREE.Vector3(0, 0.035, -0.77);
    const flashMat = new THREE.SpriteMaterial({
      map: flashTexture(),
      color: 0xffd9a2,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
    this.flash = new THREE.Sprite(flashMat);
    this.flash.position.copy(this.muzzlePos);
    this.flash.scale.set(0.4, 0.4, 1);
    this.flash.visible = false;
    this.gun.add(this.flash);
    this.flashLife = 0;

    this.flashLight = new THREE.PointLight(0xffb76a, 0, 1.6, 2);
    this.flashLight.position.copy(this.muzzlePos);
    this.gun.add(this.flashLight);

    // 烟雾
    this.smokeMat = new THREE.SpriteMaterial({
      map: radialTexture('rgba(196,198,196,0.5)', 'rgba(196,198,196,0)'),
      color: 0x929c9c,
      transparent: true,
      depthWrite: false,
      opacity: 0.4,
    });
    this.smoke = [];
    for (let i = 0; i < 10; i += 1) {
      const s = new THREE.Sprite(this.smokeMat.clone());
      s.visible = false;
      s.userData = { life: 0, max: 1, vel: new THREE.Vector3() };
      this.scene.add(s);
      this.smoke.push(s);
    }
    this.smokeIndex = 0;

    // 抛壳
    this.shellGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.028, 8);
    this.shells = [];
    for (let i = 0; i < 8; i += 1) {
      const m = new THREE.Mesh(this.shellGeo, this.brass);
      m.visible = false;
      m.userData = { life: 0, vel: new THREE.Vector3(), spin: new THREE.Vector3() };
      this.scene.add(m);
      this.shells.push(m);
    }
    this.shellIndex = 0;
    this._muzzleWorld = new THREE.Vector3();
    this._ejectWorld = new THREE.Vector3();
  }

  resetPose() {
    this.gun.visible = true;
    this.bolt.position.copy(this.boltBase);
    this.bolt.rotation.set(0, 0, 0);
    this.boltHandle.rotation.set(0, 0, 0);
    this.mag.position.copy(this.magBase);
    this.mag.rotation.set(0, 0, 0);
    this.flash.visible = false;
    this.flashLight.intensity = 0;
    this.flashLife = 0;
    for (const s of this.smoke) s.visible = false;
    for (const sh of this.shells) sh.visible = false;
  }

  setBolt(lift, pull) {
    this.bolt.rotation.z = lift;
    this.bolt.position.z = this.boltBase.z + pull;
  }

  onShot() {
    this.flashLife = 0.085;
    this.flash.visible = true;
    this.flash.material.rotation = rand(0, Math.PI * 2);
    const s = rand(0.34, 0.45);
    this.flash.scale.set(s, s, 1);
    this.flashLight.intensity = 12;

    this.gun.updateWorldMatrix(true, true);
    this.flash.getWorldPosition(this._muzzleWorld);

    for (let i = 0; i < 2; i += 1) {
      const puff = this.smoke[this.smokeIndex];
      this.smokeIndex = (this.smokeIndex + 1) % this.smoke.length;
      puff.position.copy(this._muzzleWorld);
      puff.position.x += rand(-0.02, 0.02);
      puff.position.y += rand(-0.01, 0.02);
      puff.position.z += rand(0, 0.06);
      puff.scale.setScalar(rand(0.045, 0.07));
      puff.material.opacity = 0.32;
      puff.visible = true;
      puff.userData.life = rand(0.7, 1.0);
      puff.userData.max = puff.userData.life;
      puff.userData.vel.set(rand(-0.04, 0.06), rand(0.08, 0.16), rand(0.16, 0.34));
    }
  }

  ejectShell() {
    const shell = this.shells[this.shellIndex];
    this.shellIndex = (this.shellIndex + 1) % this.shells.length;
    this.gun.updateWorldMatrix(true, true);
    this.ejectAnchor.getWorldPosition(this._ejectWorld);
    shell.position.copy(this._ejectWorld);
    shell.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
    shell.visible = true;
    shell.userData.life = 1.5;
    shell.userData.vel.set(rand(0.9, 1.35), rand(1.0, 1.6), rand(-0.05, 0.3));
    shell.userData.spin.set(rand(-18, 18), rand(-16, 16), rand(-18, 18));
    return shell;
  }

  update(dt) {
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      if (this.flashLife <= 0) {
        this.flash.visible = false;
        this.flashLight.intensity = 0;
      } else {
        const k = this.flashLife / 0.085;
        this.flashLight.intensity = 12 * k;
        this.flash.material.opacity = clamp(k, 0, 1);
      }
    }

    for (const s of this.smoke) {
      if (!s.visible) continue;
      s.userData.life -= dt;
      if (s.userData.life <= 0) {
        s.visible = false;
        continue;
      }
      const k = s.userData.life / s.userData.max;
      s.position.addScaledVector(s.userData.vel, dt);
      s.userData.vel.multiplyScalar(1 - dt * 0.7);
      s.scale.addScalar(dt * 0.11);
      s.material.opacity = 0.32 * k;
      s.material.rotation += dt * 0.45;
    }

    for (const sh of this.shells) {
      if (!sh.visible) continue;
      sh.userData.life -= dt;
      if (sh.userData.life <= 0 || sh.position.y < -0.8) {
        sh.visible = false;
        continue;
      }
      sh.userData.vel.y -= 9.8 * dt;
      sh.position.addScaledVector(sh.userData.vel, dt);
      sh.rotation.x += sh.userData.spin.x * dt;
      sh.rotation.y += sh.userData.spin.y * dt;
      sh.rotation.z += sh.userData.spin.z * dt;
    }
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
