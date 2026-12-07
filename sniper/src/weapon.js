import * as THREE from 'three';
import { makeCanvas, canvasTexture, studioEnvironment, radialTexture, rand, clamp } from './utils.js';

function box(parent, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function cylinder(parent, r1, r2, h, mat, x, y, z, rx = 0, ry = 0, rz = 0, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function capsule(parent, r, len, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function flashTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.translate(128, 128);
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 116);
  g.addColorStop(0, 'rgba(255,255,240,1)');
  g.addColorStop(0.18, 'rgba(255,226,160,0.92)');
  g.addColorStop(0.5, 'rgba(255,158,62,0.34)');
  g.addColorStop(1, 'rgba(255,120,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 116, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 7; i += 1) {
    ctx.save();
    ctx.rotate((i / 7) * Math.PI * 2 + 0.2);
    const grad = ctx.createLinearGradient(0, 0, 124, 0);
    grad.addColorStop(0, 'rgba(255,245,210,0.9)');
    grad.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(8, -12);
    ctx.lineTo(124, 0);
    ctx.lineTo(8, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Weapon {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.environment = studioEnvironment();
    this.scene.environmentIntensity = 1.12;
    this.camera = new THREE.PerspectiveCamera(54, 1, 0.01, 6);

    this.gun = new THREE.Group();
    this.gun.scale.setScalar(0.82);
    this.scene.add(this.gun);

    const key = new THREE.DirectionalLight(0xf4f9fb, 1.7);
    key.position.set(1.2, 1.6, 1.5);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x9ecde0, 1.9);
    fill.position.set(-1.5, 0.6, 1.4);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xbcdff0, 1.0);
    rim.position.set(0.5, 1.1, -1.5);
    this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xbfd9e4, 0x2a221a, 1.0));
    this.scene.add(new THREE.AmbientLight(0x46525a, 0.8));

    this._buildMaterials();
    this._buildGun();

    // 枪口焰
    this.muzzlePos = new THREE.Vector3(0, 0.042, -0.195);
    const flashMat = new THREE.SpriteMaterial({ map: flashTexture(), color: 0xffe1ab, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false });
    this.flash = new THREE.Sprite(flashMat);
    this.flash.position.copy(this.muzzlePos);
    this.flash.scale.set(0.24, 0.24, 1);
    this.flash.visible = false;
    this.gun.add(this.flash);
    this.flashLife = 0;

    this.flashLight = new THREE.PointLight(0xffbe7c, 0, 1.4, 2);
    this.flashLight.position.copy(this.muzzlePos);
    this.gun.add(this.flashLight);

    // 烟雾对象池
    this.smokeMat = new THREE.SpriteMaterial({ map: radialTexture('rgba(190,195,196,0.5)', 'rgba(190,195,196,0)'), color: 0x9aa4a6, transparent: true, depthWrite: false, opacity: 0.4 });
    this.smoke = [];
    for (let i = 0; i < 9; i += 1) {
      const s = new THREE.Sprite(this.smokeMat.clone());
      s.visible = false;
      s.userData = { life: 0, max: 1, vel: new THREE.Vector3() };
      this.scene.add(s);
      this.smoke.push(s);
    }
    this.smokeIndex = 0;

    // 抛壳对象池
    this.shellGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.021, 8);
    this.shells = [];
    for (let i = 0; i < 10; i += 1) {
      const m = new THREE.Mesh(this.shellGeo, this.brass);
      m.visible = false;
      m.userData = { life: 0, vel: new THREE.Vector3(), spin: new THREE.Vector3() };
      this.scene.add(m);
      this.shells.push(m);
    }
    this.shellIndex = 0;
    this._muzzleWorld = new THREE.Vector3();
  }

  _buildMaterials() {
    this.slideMat = new THREE.MeshStandardMaterial({ color: 0x353e44, metalness: 0.55, roughness: 0.48 });
    this.slideDark = new THREE.MeshStandardMaterial({ color: 0x1d2429, metalness: 0.5, roughness: 0.5 });
    this.frameMat = new THREE.MeshStandardMaterial({ color: 0x171c1f, metalness: 0.22, roughness: 0.68 });
    this.gripMat = new THREE.MeshStandardMaterial({ color: 0x1b2125, metalness: 0.05, roughness: 0.9 });
    this.steelMat = new THREE.MeshStandardMaterial({ color: 0x6e7a81, metalness: 0.88, roughness: 0.28 });
    this.brass = new THREE.MeshStandardMaterial({ color: 0xc39a52, metalness: 0.92, roughness: 0.26 });
    this.skin = new THREE.MeshStandardMaterial({ color: 0xa8765a, roughness: 0.84, metalness: 0.0 });
    this.skinDark = new THREE.MeshStandardMaterial({ color: 0x8d624b, roughness: 0.88, metalness: 0.0 });
    this.glove = new THREE.MeshStandardMaterial({ color: 0x2c353a, roughness: 0.92, metalness: 0.03 });
    this.gloveHi = new THREE.MeshStandardMaterial({ color: 0x3a464b, roughness: 0.88, metalness: 0.04 });
    this.sleeve = new THREE.MeshStandardMaterial({ color: 0x20282d, roughness: 0.82, metalness: 0.05 });
    this.dot = new THREE.MeshBasicMaterial({ color: 0xa8ffd8, toneMapped: false });
    this.dotRear = new THREE.MeshBasicMaterial({ color: 0x8ce6b8, toneMapped: false });
  }

  _buildGun() {
    const gun = this.gun;

    // ---- 套筒（可后坐） ----
    const slide = new THREE.Group();
    this.slide = slide;
    gun.add(slide);

    box(slide, 0.05, 0.047, 0.216, this.slideMat, 0, 0.043, -0.045);
    box(slide, 0.034, 0.009, 0.2, this.slideDark, 0, 0.0705, -0.045);
    // 顶部斜切，弱化方块感
    box(slide, 0.013, 0.006, 0.212, this.slideMat, -0.0205, 0.0655, -0.045, 0, 0, 0.6);
    box(slide, 0.013, 0.006, 0.212, this.slideMat, 0.0205, 0.0655, -0.045, 0, 0, -0.6);
    box(slide, 0.043, 0.02, 0.032, this.slideMat, 0, 0.052, -0.152);
    // 套筒防滑纹
    for (let i = 0; i < 5; i += 1) {
      box(slide, 0.004, 0.031, 0.0045, this.slideDark, 0.0252, 0.043, 0.012 + i * 0.0095);
      box(slide, 0.004, 0.031, 0.0045, this.slideDark, -0.0252, 0.043, 0.012 + i * 0.0095);
    }
    // 左侧装饰槽 / 抽壳钩
    box(slide, 0.001, 0.012, 0.12, this.slideDark, -0.0253, 0.055, -0.06);
    box(slide, 0.004, 0.007, 0.018, this.steelMat, 0.026, 0.057, -0.015);

    // 套筒侧面刻字贴片
    const markCanvas = makeCanvas(256, 64);
    const mctx = markCanvas.getContext('2d');
    mctx.clearRect(0, 0, 256, 64);
    // 从左侧看贴片时镜像显示，所以先把文字翻转
    mctx.save();
    mctx.translate(256, 0);
    mctx.scale(-1, 1);
    mctx.fillStyle = 'rgba(205,222,228,0.9)';
    mctx.font = '600 27px Consolas, monospace';
    mctx.fillText('SR-9', 16, 36);
    mctx.font = '500 17px Consolas, monospace';
    mctx.fillStyle = 'rgba(180,198,205,0.75)';
    mctx.fillText('9×19', 188, 35);
    mctx.strokeStyle = 'rgba(180,198,205,0.3)';
    mctx.beginPath();
    mctx.moveTo(16, 44);
    mctx.lineTo(240, 44);
    mctx.stroke();
    mctx.restore();
    const markTex = canvasTexture(markCanvas);
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.072, 0.018), new THREE.MeshBasicMaterial({ map: markTex, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    mark.position.set(-0.0256, 0.038, -0.075);
    mark.rotation.y = Math.PI / 2;
    slide.add(mark);
    // 枪管
    cylinder(slide, 0.0115, 0.0115, 0.03, this.steelMat, 0, 0.041, -0.163, Math.PI / 2, 0, 0, 20);
    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.0075, 16), new THREE.MeshBasicMaterial({ color: 0x030405 }));
    bore.position.set(0, 0.041, -0.1785);
    bore.rotation.y = Math.PI;
    slide.add(bore);
    cylinder(slide, 0.009, 0.009, 0.012, this.slideDark, 0, 0.018, -0.16, Math.PI / 2, 0, 0, 12);
    // 准星
    box(slide, 0.007, 0.014, 0.01, this.slideDark, 0, 0.079, -0.148);
    const frontDot = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 8), this.dot);
    frontDot.position.set(0, 0.0855, -0.144);
    slide.add(frontDot);
    // 照门
    box(slide, 0.03, 0.006, 0.01, this.slideDark, 0, 0.0755, 0.052);
    box(slide, 0.008, 0.012, 0.009, this.slideDark, -0.0115, 0.082, 0.052);
    box(slide, 0.008, 0.012, 0.009, this.slideDark, 0.0115, 0.082, 0.052);
    for (const x of [-0.0115, 0.0115]) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.0016, 8, 8), this.dotRear);
      d.position.set(x, 0.0878, 0.0475);
      slide.add(d);
    }
    // 击锤
    box(gun, 0.012, 0.019, 0.008, this.slideDark, 0, 0.049, 0.071, -0.22, 0, 0);

    // ---- 机匣 / 下框架 ----
    box(gun, 0.046, 0.04, 0.185, this.frameMat, 0, -0.001, -0.03);
    box(gun, 0.04, 0.019, 0.105, this.frameMat, 0, -0.022, -0.085);
    for (let i = 0; i < 3; i += 1) {
      box(gun, 0.036, 0.003, 0.006, this.slideDark, 0, -0.032, -0.055 - i * 0.02);
    }
    box(gun, 0.039, 0.015, 0.045, this.frameMat, 0, 0.018, 0.055, -0.18, 0, 0);
    // 左侧空仓挂机杆 / 分解杆
    box(gun, 0.005, 0.011, 0.05, this.steelMat, -0.0265, 0.005, 0.008);
    box(gun, 0.004, 0.016, 0.007, this.slideDark, -0.0265, -0.006, 0.032);
    cylinder(gun, 0.008, 0.008, 0.004, this.steelMat, -0.0245, -0.014, -0.065, 0, 0, Math.PI / 2, 12);
    // 扳机护圈
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.0045, 8, 24), this.frameMat);
    guard.position.set(0, -0.041, -0.008);
    guard.rotation.y = Math.PI / 2;
    guard.scale.set(1, 0.83, 1.15);
    gun.add(guard);
    // 扳机
    box(gun, 0.007, 0.023, 0.006, this.steelMat, 0, -0.031, -0.004, 0.28, 0, 0);
    // 弹匣释放钮
    cylinder(gun, 0.007, 0.007, 0.005, this.slideDark, -0.026, -0.012, 0.021, 0, 0, Math.PI / 2, 10);

    // ---- 握把 ----
    const grip = new THREE.Group();
    this.grip = grip;
    grip.position.set(0, -0.03, 0.031);
    grip.rotation.x = -0.3;
    gun.add(grip);

    box(grip, 0.043, 0.118, 0.058, this.gripMat, 0, -0.062, 0);
    box(grip, 0.047, 0.026, 0.062, this.gripMat, 0, -0.112, 0.002);
    for (let i = 0; i < 6; i += 1) {
      box(grip, 0.0015, 0.004, 0.05, this.slideDark, 0.0218, -0.026 - i * 0.013, 0);
      box(grip, 0.0015, 0.004, 0.05, this.slideDark, -0.0218, -0.026 - i * 0.013, 0);
      box(grip, 0.037, 0.0035, 0.002, this.slideDark, 0, -0.026 - i * 0.013, -0.0295);
    }
    // 弹匣（可掉落 / 插入）
    const mag = new THREE.Group();
    this.mag = mag;
    this.magBaseY = -0.063;
    mag.position.set(0, this.magBaseY, 0);
    grip.add(mag);
    box(mag, 0.034, 0.104, 0.047, this.slideDark, 0, -0.004, 0);
    box(mag, 0.046, 0.012, 0.056, this.slideDark, 0, -0.06, 0);
    box(mag, 0.03, 0.008, 0.04, this.brass, 0, 0.046, 0);
    for (let i = 0; i < 4; i += 1) {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.0022, 8), new THREE.MeshBasicMaterial({ color: 0x07090a }));
      hole.position.set(0.0175, 0.028 - i * 0.02, 0);
      hole.rotation.y = Math.PI / 2;
      mag.add(hole);
    }

    // ---- 右手 ----
    this._buildHand(grip);

  }

  _buildHand(grip) {
    const hand = new THREE.Group();
    grip.add(hand);

    // 深色战术手套 + 露指，既符合靶场装备也避免大块肤色破坏轮廓
    const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), this.glove);
    palm.scale.set(0.023, 0.048, 0.038);
    palm.position.set(0.047, -0.066, 0.006);
    palm.rotation.set(0.02, 0.12, 0.1);
    hand.add(palm);
    box(hand, 0.021, 0.044, 0.045, this.glove, 0.055, -0.094, 0.012, 0.1, 0.1, 0.08);
    for (let i = 0; i < 3; i += 1) {
      box(hand, 0.007, 0.01, 0.016, this.gloveHi, 0.058, -0.076 - i * 0.015, 0.021, 0.1, 0.05, 0);
    }

    for (let i = 0; i < 4; i += 1) {
      const y = -0.032 - i * 0.0205;
      capsule(hand, 0.0085, 0.016, this.glove, 0.036, y, -0.022, 0, 0, Math.PI / 2);
      capsule(hand, 0.0078, 0.045, this.skin, 0.012, y, -0.035, 0, 0, Math.PI / 2);
      capsule(hand, 0.0072, 0.024, this.skinDark, -0.019, y - 0.004, -0.025, 0.5, 0.35, Math.PI / 2.6);
      const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.0088, 10, 8), this.gloveHi);
      knuckle.position.set(0.043, y + 0.001, -0.017);
      hand.add(knuckle);
      box(hand, 0.006, 0.0018, 0.028, this.skinDark, 0.011, y + 0.0078, -0.034, 0, 0, 0);
    }
    // 拇指压在握把左侧
    capsule(hand, 0.0095, 0.048, this.skin, -0.027, -0.041, -0.002, 0.15, 0, -0.5);
    const thumbTip = capsule(hand, 0.0075, 0.023, this.skinDark, -0.032, -0.013, -0.014, 0.1, 0, -0.12);
    thumbTip.scale.setScalar(1);
    const thumbKnuckle = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 10, 8), this.glove);
    thumbKnuckle.position.set(-0.017, -0.058, 0.012);
    hand.add(thumbKnuckle);

    // 手腕：短肤色 + 手套护腕 + 袖子，朝画面右下延伸
    capsule(hand, 0.018, 0.045, this.skin, 0.069, -0.145, 0.052, 0.28, 0.1, 0.56);
    capsule(hand, 0.023, 0.04, this.gloveHi, 0.088, -0.188, 0.069, 0.28, 0.1, 0.56);
    capsule(hand, 0.019, 0.085, this.sleeve, 0.108, -0.245, 0.09, 0.28, 0.1, 0.56);
  }

  onShot() {
    this.flashLife = 0.065;
    this.flash.visible = true;
    this.flash.material.rotation = rand(0, Math.PI * 2);
    const s = rand(0.2, 0.27);
    this.flash.scale.set(s, s, 1);
    this.flashLight.intensity = 7;

    this.gun.updateWorldMatrix(true, true);
    this.flash.getWorldPosition(this._muzzleWorld);

    // 烟雾
    const puff = this.smoke[this.smokeIndex];
    this.smokeIndex = (this.smokeIndex + 1) % this.smoke.length;
    puff.position.copy(this._muzzleWorld);
    puff.position.x += rand(-0.015, 0.015);
    puff.position.y += rand(-0.005, 0.012);
    puff.position.z += rand(0.0, 0.04);
    puff.scale.setScalar(rand(0.03, 0.05));
    puff.material.opacity = 0.3;
    puff.visible = true;
    puff.userData.life = rand(0.5, 0.75);
    puff.userData.max = puff.userData.life;
    puff.userData.vel.set(rand(-0.03, 0.05), rand(0.06, 0.12), rand(0.12, 0.26));

    // 抛壳
    const shell = this.shells[this.shellIndex];
    this.shellIndex = (this.shellIndex + 1) % this.shells.length;
    shell.position.copy(this._muzzleWorld);
    shell.position.x += 0.03;
    shell.position.y += 0.01;
    shell.position.z += 0.12;
    shell.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
    shell.visible = true;
    shell.userData.life = 1.4;
    shell.userData.vel.set(rand(0.7, 1.15), rand(0.9, 1.5), rand(0.15, 0.45));
    shell.userData.spin.set(rand(-16, 16), rand(-14, 14), rand(-16, 16));
  }

  update(dt) {
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      if (this.flashLife <= 0) {
        this.flash.visible = false;
        this.flashLight.intensity = 0;
      } else {
        this.flashLight.intensity = 7 * (this.flashLife / 0.065);
        this.flash.material.opacity = clamp(this.flashLife / 0.065, 0, 1);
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
      s.scale.addScalar(dt * 0.09);
      s.material.opacity = 0.3 * k;
      s.material.rotation += dt * 0.5;
    }

    for (const sh of this.shells) {
      if (!sh.visible) continue;
      sh.userData.life -= dt;
      if (sh.userData.life <= 0 || sh.position.y < -0.7) {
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
