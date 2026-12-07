import * as THREE from 'three';
import { makeCanvas, canvasTexture, studioEnvironment, radialTexture, rand, clamp } from './utils.js';
/**
 * 程序化 AK-47 viewmodel。
 * 独立场景 + 独立相机，与手枪 / 狙击枪解耦；主循环只渲染当前激活的枪。
 * 局部坐标：-Z 为枪口方向，+Y 向上，+X 为枪身右侧（拉机柄 / 抛壳口）。
 * 木纹全部由 canvas 生成，不加载外部贴图。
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
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function torus(parent, r, tube, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 20), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}
/** 暖棕木纹：底色 + 细长波浪纹 + 少量深色木节。 */
function woodTexture() {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0, '#5f3d21');
  g.addColorStop(0.35, '#6b4526');
  g.addColorStop(0.7, '#754c2a');
  g.addColorStop(1, '#5c3a1f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 150; i += 1) {
    const y = Math.random() * 128;
    const amp = rand(0.4, 2.2);
    const dark = Math.random() < 0.55;
    ctx.strokeStyle = dark
      ? `rgba(38,20,8,${rand(0.06, 0.2)})`
      : `rgba(168,116,66,${rand(0.05, 0.16)})`;
    ctx.lineWidth = rand(0.5, 1.7);
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) {
      ctx.lineTo(x, y + Math.sin(x * 0.022 + i * 1.7) * amp);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 4; i += 1) {
    ctx.strokeStyle = 'rgba(32,16,6,0.28)';
    ctx.lineWidth = rand(2, 4);
    ctx.beginPath();
    ctx.ellipse(rand(40, 470), rand(20, 108), rand(10, 26), rand(3, 7), rand(-0.3, 0.3), 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = canvasTexture(c, { repeat: [2, 1] });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
function flashTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.translate(128, 128);
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 118);
  g.addColorStop(0, 'rgba(255,252,232,1)');
  g.addColorStop(0.17, 'rgba(255,218,142,0.96)');
  g.addColorStop(0.48, 'rgba(255,142,42,0.4)');
  g.addColorStop(1, 'rgba(255,102,14,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-128, -128, 256, 256);
  for (let i = 0; i < 8; i += 1) {
    ctx.save();
    ctx.rotate((i / 8) * Math.PI * 2 + 0.21);
    const grad = ctx.createLinearGradient(0, 0, 124, 0);
    grad.addColorStop(0, 'rgba(255,246,210,0.95)');
    grad.addColorStop(1, 'rgba(255,126,26,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(9, -15);
    ctx.lineTo(124, 0);
    ctx.lineTo(9, 15);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
export class AK47 {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.environment = studioEnvironment();
    this.scene.environmentIntensity = 1.3;
    this.camera = new THREE.PerspectiveCamera(54, 1, 0.01, 6);
    this.gun = new THREE.Group();
    this.gun.scale.setScalar(0.55);
    this.scene.add(this.gun);
    // 动画基准位（建模型前初始化）
    this.magBase = new THREE.Vector3(0, -0.014, 0.012);
    this.chargeBase = new THREE.Vector3(0.031, 0.043, 0.035);
    this.chargePull = 0;
    this.chargeKick = 0;
    this._buildLights();
    this._buildMaterials();
    this._buildGun();
    this._buildEffects();
  }
  _buildLights() {
    const key = new THREE.DirectionalLight(0xf2f8ff, 1.8);
    key.position.set(1.4, 1.8, 1.3);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x8fc4de, 1.5);
    fill.position.set(-1.6, 0.5, 1.4);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xb8dcf0, 1.1);
    rim.position.set(0.3, 1.0, -1.6);
    this.scene.add(rim);
    // 偏暖的正面补光，让木质护木和枪托的木纹看得清
    const front = new THREE.DirectionalLight(0xffe4c4, 1.9);
    front.position.set(0.4, 0.7, 1.8);
    this.scene.add(front);
    this.scene.add(new THREE.HemisphereLight(0xb7d6e6, 0x241d16, 1.0));
    this.scene.add(new THREE.AmbientLight(0x46525a, 0.75));
  }
  _buildMaterials() {
    this.metal = new THREE.MeshStandardMaterial({ color: 0x24292d, metalness: 0.88, roughness: 0.42 });
    this.metalMid = new THREE.MeshStandardMaterial({ color: 0x333a3f, metalness: 0.86, roughness: 0.46 });
    this.metalLight = new THREE.MeshStandardMaterial({ color: 0x66717a, metalness: 0.92, roughness: 0.3 });
    this.wood = new THREE.MeshStandardMaterial({ map: woodTexture(), color: 0xffffff, metalness: 0.05, roughness: 0.72 });
    this.woodDark = new THREE.MeshStandardMaterial({ color: 0x4d3019, metalness: 0.05, roughness: 0.78 });
    this.bakelite = new THREE.MeshStandardMaterial({ color: 0x3a2418, metalness: 0.05, roughness: 0.62 });
    this.brass = new THREE.MeshStandardMaterial({ color: 0xc09048, metalness: 0.92, roughness: 0.28 });
    this.black = new THREE.MeshBasicMaterial({ color: 0x030404 });
  }
  _buildGun() {
    const g = this.gun;
    // ---------- 机匣 / 顶盖 ----------
    box(g, 0.058, 0.064, 0.285, this.metal, 0, 0.02, 0.018);
    box(g, 0.056, 0.014, 0.27, this.metalMid, 0, 0.056, 0.018);
    box(g, 0.014, 0.008, 0.266, this.metal, -0.024, 0.0655, 0.018, 0, 0, 0.55);
    box(g, 0.014, 0.008, 0.266, this.metal, 0.024, 0.0655, 0.018, 0, 0, -0.55);
    box(g, 0.05, 0.006, 0.018, this.metalMid, 0, 0.069, 0.145);
    for (const z of [-0.075, 0.015, 0.1]) {
      cylinder(g, 0.004, 0.004, 0.003, this.metalLight, 0.0296, 0.03, z, 0, 0, Math.PI / 2, 8);
      cylinder(g, 0.004, 0.004, 0.003, this.metalLight, -0.0296, 0.03, z, 0, 0, Math.PI / 2, 8);
    }
    // 抛壳口（右侧）+ 枪机
    box(g, 0.003, 0.024, 0.092, this.black, 0.0297, 0.041, -0.012);
    box(g, 0.004, 0.007, 0.096, this.metalLight, 0.0313, 0.058, -0.012);
    box(g, 0.0025, 0.014, 0.078, this.metalLight, 0.0308, 0.042, -0.01);
    box(g, 0.004, 0.005, 0.02, this.metalMid, 0.0313, 0.028, -0.056);
    // 机匣侧面的铭文贴片（检视时可读）
    const mc = makeCanvas(256, 64);
    const mctx = mc.getContext('2d');
    mctx.clearRect(0, 0, 256, 64);
    mctx.save();
    mctx.translate(256, 0);
    mctx.scale(-1, 1);
    mctx.fillStyle = 'rgba(198,214,218,0.92)';
    mctx.font = '600 26px Consolas, monospace';
    mctx.fillText('AK-47', 14, 33);
    mctx.font = '500 15px Consolas, monospace';
    mctx.fillStyle = 'rgba(174,192,198,0.72)';
    mctx.fillText('7.62×39', 150, 32);
    mctx.strokeStyle = 'rgba(174,192,198,0.32)';
    mctx.beginPath();
    mctx.moveTo(14, 41);
    mctx.lineTo(242, 41);
    mctx.stroke();
    mctx.restore();
    const mark = new THREE.Mesh(
      new THREE.PlaneGeometry(0.086, 0.022),
      new THREE.MeshBasicMaterial({ map: canvasTexture(mc), transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
    );
    mark.position.set(-0.0296, 0.035, 0.035);
    mark.rotation.y = Math.PI / 2;
    g.add(mark);
    // ---------- 枪管 / 导气管 / 准星 ----------
    cylinder(g, 0.012, 0.012, 0.44, this.metal, 0, 0.045, -0.32, Math.PI / 2, 0, 0, 22);
    cylinder(g, 0.0085, 0.0085, 0.3, this.metalMid, 0, 0.079, -0.26, Math.PI / 2, 0, 0, 14);
    box(g, 0.034, 0.052, 0.026, this.metal, 0, 0.06, -0.447);
    box(g, 0.03, 0.052, 0.026, this.metal, 0, 0.052, -0.573);
    cylinder(g, 0.0034, 0.0034, 0.034, this.metalMid, 0, 0.096, -0.573, 0, 0, 0, 8);
    sphere(g, 0.0042, this.metalLight, 0, 0.114, -0.573);
    for (const s of [-1, 1]) {
      box(g, 0.0055, 0.038, 0.011, this.metal, s * 0.0125, 0.09, -0.573, 0, 0, s * 0.12);
    }
    // 表尺（照门）
    box(g, 0.034, 0.008, 0.05, this.metalMid, 0, 0.074, 0.092);
    box(g, 0.032, 0.005, 0.032, this.metal, 0, 0.081, 0.086, -0.18, 0, 0);
    box(g, 0.007, 0.008, 0.012, this.metalMid, -0.008, 0.087, 0.078);
    box(g, 0.007, 0.008, 0.012, this.metalMid, 0.008, 0.087, 0.078);
    // 斜切枪口制退器：短圆柱 + 倾斜的枪口面 + 侧排气槽
    const brake = new THREE.Group();
    brake.position.set(0, 0.045, -0.622);
    g.add(brake);
    cylinder(brake, 0.017, 0.017, 0.052, this.metalMid, 0, 0, 0, Math.PI / 2, 0, 0, 18);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.0125, 18), this.black);
    face.position.set(0, 0.004, -0.0265);
    face.rotation.set(0, Math.PI, 0.36);
    brake.add(face);
    box(brake, 0.026, 0.004, 0.023, this.black, 0, 0.0155, -0.006);
    box(brake, 0.004, 0.02, 0.016, this.black, 0.0155, 0.004, -0.006);
    // ---------- 木质护木（上下两片） ----------
    box(g, 0.052, 0.046, 0.228, this.wood, 0, 0.004, -0.24, 0.015, 0, 0);
    box(g, 0.05, 0.012, 0.2, this.woodDark, 0, -0.023, -0.243, 0.04, 0, 0);
    for (let i = 0; i < 3; i += 1) {
      box(g, 0.048, 0.003, 0.007, this.woodDark, 0, -0.014, -0.185 - i * 0.043);
    }
    box(g, 0.044, 0.03, 0.19, this.wood, 0, 0.078, -0.235);
    box(g, 0.052, 0.06, 0.014, this.metal, 0, 0.018, -0.362);
    box(g, 0.052, 0.06, 0.012, this.metal, 0, 0.018, -0.12);
    torus(g, 0.01, 0.0022, this.metalMid, 0, -0.038, -0.34, 0, Math.PI / 2, 0);
    // ---------- 木托 / 金属托底板 ----------
    const stock = new THREE.Group();
    stock.position.set(0, -0.006, 0.16);
    stock.rotation.x = 0.085;
    g.add(stock);
    box(stock, 0.048, 0.072, 0.282, this.wood, 0, -0.018, 0.138, -0.015, 0, 0);
    box(stock, 0.044, 0.03, 0.16, this.wood, 0, 0.032, 0.095);
    box(stock, 0.052, 0.09, 0.015, this.metalMid, 0, -0.021, 0.288);
    torus(stock, 0.011, 0.0024, this.metalMid, 0, -0.064, 0.215, 0, Math.PI / 2, 0);
    // ---------- 握把 / 扳机 / 保险 ----------
    box(g, 0.04, 0.098, 0.052, this.bakelite, 0, -0.078, 0.094, -0.32, 0, 0);
    box(g, 0.042, 0.014, 0.058, this.bakelite, 0, -0.126, 0.078, -0.32, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      box(g, 0.041, 0.0035, 0.005, this.woodDark, 0, -0.055 - i * 0.016, 0.077 - i * 0.0055, -0.32, 0, 0);
    }
    const guard = torus(g, 0.025, 0.0038, this.metalMid, 0, -0.043, 0.062, 0, Math.PI / 2, 0);
    guard.scale.set(1, 1, 1.15);
    box(g, 0.006, 0.024, 0.007, this.metalLight, 0, -0.038, 0.053, 0.26, 0, 0);
    box(g, 0.004, 0.012, 0.078, this.metalMid, 0.0313, 0.036, 0.062, 0, 0, -0.22);
    // 弹匣释放卡笋
    box(g, 0.006, 0.014, 0.01, this.metalLight, 0, -0.012, -0.002, 0.2, 0, 0);
    // ---------- 香蕉形弹匣（7.62 弧度） ----------
    const mag = new THREE.Group();
    this.mag = mag;
    mag.position.copy(this.magBase);
    g.add(mag);
    const segLen = 0.031;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < 8; i += 1) {
      const th = i * 0.083;
      const dy = Math.cos(th) * segLen;
      const dz = Math.sin(th) * segLen;
      const seg = new THREE.Group();
      seg.position.set(0, cy - dy / 2, cz - dz / 2);
      seg.rotation.x = th;
      mag.add(seg);
      box(seg, 0.046, 0.031, 0.074, i % 2 ? this.metalMid : this.metal, 0, 0, 0);
      box(seg, 0.048, 0.005, 0.006, this.metalLight, 0, 0.006, -0.038);
      box(seg, 0.0025, 0.024, 0.004, this.metalLight, -0.0242, 0, 0);
      box(seg, 0.0025, 0.024, 0.004, this.metalLight, 0.0242, 0, 0);
      cy -= dy;
      cz -= dz;
    }
    box(mag, 0.05, 0.008, 0.075, this.metalMid, 0, cy - 0.002, cz);
    box(mag, 0.036, 0.012, 0.058, this.brass, 0, 0.012, 0.004);
    // ---------- 拉机柄（右侧，可动） ----------
    const charge = new THREE.Group();
    this.charge = charge;
    charge.position.copy(this.chargeBase);
    g.add(charge);
    box(charge, 0.011, 0.012, 0.042, this.metalLight, 0, 0, 0);
    cylinder(charge, 0.0075, 0.0075, 0.02, this.metalMid, 0.015, 0, 0, 0, 0, Math.PI / 2, 12);
    sphere(charge, 0.0095, this.metalMid, 0.026, 0, 0);
    box(charge, 0.003, 0.012, 0.06, this.metalLight, -0.003, -0.001, -0.035);
    box(g, 0.004, 0.006, 0.09, this.black, 0.0305, 0.068, 0.02);
    // 抛壳锚点
    this.ejectAnchor = new THREE.Object3D();
    this.ejectAnchor.position.set(0.04, 0.05, 0.0);
    g.add(this.ejectAnchor);
  }
  _buildEffects() {
    this.muzzlePos = new THREE.Vector3(0, 0.045, -0.665);
    const flashMat = new THREE.SpriteMaterial({
      map: flashTexture(),
      color: 0xffd49a,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
    this.flash = new THREE.Sprite(flashMat);
    this.flash.position.copy(this.muzzlePos);
    this.flash.scale.set(0.46, 0.46, 1);
    this.flash.visible = false;
    this.gun.add(this.flash);
    this.flashLife = 0;
    this.flashLight = new THREE.PointLight(0xffb768, 0, 1.9, 2);
    this.flashLight.position.copy(this.muzzlePos);
    this.gun.add(this.flashLight);
    this.smokeMat = new THREE.SpriteMaterial({
      map: radialTexture('rgba(198,198,192,0.5)', 'rgba(198,198,192,0)'),
      color: 0x9aa09c,
      transparent: true,
      depthWrite: false,
      opacity: 0.36,
    });
    this.smoke = [];
    for (let i = 0; i < 16; i += 1) {
      const s = new THREE.Sprite(this.smokeMat.clone());
      s.visible = false;
      s.userData = { life: 0, max: 1, vel: new THREE.Vector3() };
      this.scene.add(s);
      this.smoke.push(s);
    }
    this.smokeIndex = 0;
    // 600 RPM 下弹壳会在空中同时存在十几枚，池子开大一点
    this.shellGeo = new THREE.CylinderGeometry(0.0062, 0.0062, 0.031, 8);
    this.shells = [];
    for (let i = 0; i < 22; i += 1) {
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
  /** 拉机柄行程：0 = 闭锁，1 = 完全后拉。 */
  setCharge(pull) {
    this.chargePull = clamp(pull, 0, 1);
  }
  resetPose() {
    this.gun.visible = true;
    this.mag.position.copy(this.magBase);
    this.mag.rotation.set(0, 0, 0);
    this.mag.visible = true;
    this.chargePull = 0;
    this.chargeKick = 0;
    this.charge.position.copy(this.chargeBase);
    this.flash.visible = false;
    this.flashLight.intensity = 0;
    this.flashLife = 0;
    for (const s of this.smoke) s.visible = false;
    for (const sh of this.shells) sh.visible = false;
  }
  onShot() {
    this.flashLife = 0.07;
    this.flash.visible = true;
    this.flash.material.opacity = 1;
    this.flash.material.rotation = rand(0, Math.PI * 2);
    const s = rand(0.42, 0.56);
    this.flash.scale.set(s, s, 1);
    this.flashLight.intensity = 15;
    this.chargeKick = 1;
    this.gun.updateWorldMatrix(true, true);
    this.flash.getWorldPosition(this._muzzleWorld);
    // 淡烟：每发一团，连续射击时叠成薄雾
    const puff = this.smoke[this.smokeIndex];
    this.smokeIndex = (this.smokeIndex + 1) % this.smoke.length;
    puff.position.copy(this._muzzleWorld);
    puff.position.x += rand(-0.02, 0.02);
    puff.position.y += rand(-0.008, 0.016);
    puff.position.z += rand(0.01, 0.06);
    puff.scale.setScalar(rand(0.045, 0.068));
    puff.material.opacity = 0.26;
    puff.visible = true;
    puff.userData.life = rand(0.45, 0.7);
    puff.userData.max = puff.userData.life;
    puff.userData.vel.set(rand(-0.03, 0.05), rand(0.08, 0.16), rand(0.12, 0.26));
    this.ejectShell();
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
    shell.userData.vel.set(rand(0.95, 1.4), rand(0.95, 1.55), rand(-0.02, 0.32));
    shell.userData.spin.set(rand(-20, 20), rand(-18, 18), rand(-20, 20));
    return shell;
  }
  update(dt) {
    // 拉机柄：换弹行程 + 每发自动循环的短促后坐
    this.chargeKick = Math.max(0, this.chargeKick - dt * 26);
    this.charge.position.set(
      this.chargeBase.x,
      this.chargeBase.y,
      this.chargeBase.z + this.chargePull * 0.105 + this.chargeKick * 0.026
    );
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      if (this.flashLife <= 0) {
        this.flash.visible = false;
        this.flashLight.intensity = 0;
      } else {
        const k = this.flashLife / 0.07;
        this.flashLight.intensity = 15 * k;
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
      s.userData.vel.multiplyScalar(1 - dt * 0.75);
      s.scale.addScalar(dt * 0.1);
      s.material.opacity = 0.26 * k;
      s.material.rotation += dt * 0.5;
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
