import * as THREE from 'three';
import { makeCanvas, canvasTexture } from './utils.js';

function concreteTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3c4043';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 5200; i += 1) {
    const shade = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${Math.random() * 0.045})`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2.4, 1 + Math.random() * 2.4);
  }
  for (let i = 0; i < 7; i += 1) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 34 + Math.random() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.strokeStyle = 'rgba(14,17,19,0.72)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 4; i += 1) {
    const p = (i / 4) * 512;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }
  return canvasTexture(c, { repeat: [5, 10] });
}

function hazardTexture() {
  const c = makeCanvas(256, 64);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#171a1c';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#b8973f';
  for (let x = -96; x < 320; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 32, 0);
    ctx.lineTo(x + 58, 0);
    ctx.lineTo(x + 26, 64);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let i = 0; i < 180; i += 1) {
    ctx.fillRect(Math.random() * 256, Math.random() * 64, 1.5, 1.5);
  }
  return canvasTexture(c, { repeat: [7, 1] });
}

function signTexture(main, sub) {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(8,12,14,0.94)';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = 'rgba(150,220,235,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, 246, 118);
  ctx.fillStyle = '#d8f6fb';
  ctx.font = '600 54px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(main, 128, 56);
  ctx.fillStyle = 'rgba(120,180,195,0.8)';
  ctx.font = '500 17px Consolas, monospace';
  ctx.fillText(sub, 128, 101);
  return canvasTexture(c);
}

function addBox(parent, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

export function createRange(scene) {
  const root = new THREE.Group();
  scene.add(root);
  scene.background = new THREE.Color(0x06090b);
  scene.fog = new THREE.FogExp2(0x070a0c, 0.021);

  const floorMat = new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.93, metalness: 0.03, color: 0xbfc4c6 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x272c2f, roughness: 0.95, metalness: 0.05 });
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x1b2023, roughness: 0.9, metalness: 0.12 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x454d52, roughness: 0.55, metalness: 0.6 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x22282c, roughness: 0.48, metalness: 0.7 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x101315, roughness: 0.96, metalness: 0 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xd6f1ff, toneMapped: false });
  const warmGlow = new THREE.MeshBasicMaterial({ color: 0xffd9a4, toneMapped: false });
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false });

  // ----- 房间壳体 -----
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 40), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -13);
  root.add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(20, 40), new THREE.MeshStandardMaterial({ color: 0x14181a, roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, 4.8, -13);
  root.add(ceiling);

  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(20, 4.8), wallMat);
  backWall.position.set(0, 2.4, -33);
  root.add(backWall);

  const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(20, 4.8), wallMat);
  frontWall.position.set(0, 2.4, 7);
  frontWall.rotation.y = Math.PI;
  root.add(frontWall);

  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 4.8), wallMat);
    wall.position.set(side * 10, 2.4, -13);
    wall.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    root.add(wall);

    // 侧墙竖向板缝
    for (let z = 4; z >= -32; z -= 4) {
      addBox(root, 0.04, 4.2, 0.06, panelMat, side * 9.95, 2.3, z);
    }
  }

  // 后墙声学板 / 横向肋条
  for (let y = 0.75; y < 4.5; y += 0.72) {
    addBox(root, 19.6, 0.09, 0.14, panelMat, 0, y, -32.9);
  }
  // 挡弹墙
  const backstop = new THREE.Mesh(new THREE.BoxGeometry(18, 3.6, 0.5), darkMetal);
  backstop.position.set(0, 1.8, -30.8);
  root.add(backstop);
  for (let i = 0; i < 7; i += 1) {
    addBox(root, 18, 0.16, 0.2, rubberMat, 0, 0.35 + i * 0.48, -30.5, 0, 0, 0);
  }

  // 顶部横梁与长条灯
  for (let z = 2; z >= -30; z -= 8) {
    addBox(root, 20, 0.22, 0.16, darkMetal, 0, 4.62, z);
  }
  for (const x of [-4.2, 4.2]) {
    addBox(root, 0.2, 0.13, 33, darkMetal, x, 4.6, -13.5);
    const strip = addBox(root, 0.09, 0.05, 32.6, glowMat, x, 4.51, -13.5);
    strip.renderOrder = 1;
    for (let z = 2; z >= -30; z -= 8) {
      addBox(root, 0.26, 0.05, 0.22, metalMat, x, 4.56, z);
    }
  }

  // 靶区射灯（暖色）—— 仅灯，不投影，保证性能
  const spotData = [
    [-12.5, 0xffcf9a, 1050],
    [-19.5, 0xffd2a2, 1150],
    [-27, 0xffc894, 950],
  ];
  for (const [z, color, intensity] of spotData) {
    const spot = new THREE.SpotLight(color, intensity, 26, 0.46, 0.72, 1.4);
    spot.position.set(0, 4.55, z + 2.2);
    spot.target.position.set(0, 1.2, z - 1.5);
    root.add(spot);
    root.add(spot.target);
    addBox(root, 0.42, 0.22, 0.42, darkMetal, 0, 4.56, z + 2.2);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), warmGlow);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 4.44, z + 2.2);
    root.add(lens);
  }

  // 环境光与冷色补光
  scene.add(new THREE.HemisphereLight(0x9ab6c4, 0x1b2024, 1.1));
  scene.add(new THREE.AmbientLight(0x6a7a84, 0.44));
  const key = new THREE.DirectionalLight(0xc6d9e2, 1.9);
  key.position.set(5, 9, 7);
  scene.add(key);
  const coolA = new THREE.PointLight(0x9fdcff, 55, 20, 2);
  coolA.position.set(-4.4, 4.1, -5);
  scene.add(coolA);
  const coolB = new THREE.PointLight(0xa8e6ff, 50, 20, 2);
  coolB.position.set(4.4, 4.1, -23);
  scene.add(coolB);
  const coolC = new THREE.PointLight(0xb8dff0, 42, 22, 2);
  coolC.position.set(0, 4.2, -14);
  scene.add(coolC);
  const boothFill = new THREE.PointLight(0xcfe6ee, 24, 14, 2);
  boothFill.position.set(0, 3.3, 1.5);
  scene.add(boothFill);

  // ----- 射击线 / 隔断 -----
  const hazard = new THREE.Mesh(
    new THREE.BoxGeometry(12, 0.014, 0.3),
    new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.82 })
  );
  hazard.position.set(0, 0.01, 0);
  root.add(hazard);

  const colliders = [];
  const dividerXs = [-4.05, -1.35, 1.35, 4.05];
  for (const x of dividerXs) {
    const panel = addBox(root, 0.07, 1.5, 2.65, panelMat, x, 1.32, 1.72);
    addBox(root, 0.11, 0.07, 2.82, metalMat, x, 2.1, 1.72);
    addBox(root, 0.08, 0.58, 0.08, metalMat, x, 0.29, 0.44);
    addBox(root, 0.08, 0.58, 0.08, metalMat, x, 0.29, 3.0);
    addBox(root, 0.1, 0.05, 2.7, rubberMat, x, 0.57, 1.72);
    // 面板细横条
    for (let i = 0; i < 4; i += 1) {
      addBox(root, 0.012, 0.03, 2.55, metalMat, x + 0.04, 0.9 + i * 0.3, 1.72);
    }
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 2.85), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(x, 0.006, 1.72);
    root.add(shadow);
    colliders.push({ minX: x - 0.1, maxX: x + 0.1, minZ: 0.35, maxZ: 3.1 });
    panel.castShadow = false;
  }

  // 侧面的器材桌 / 弹箱（纯装饰，增强空间感）
  const table = addBox(root, 1.5, 0.08, 0.65, metalMat, -7.8, 0.92, 1.5);
  addBox(root, 0.08, 0.9, 0.08, darkMetal, -8.45, 0.46, 1.2);
  addBox(root, 0.08, 0.9, 0.08, darkMetal, -7.15, 0.46, 1.8);
  addBox(root, 0.35, 0.22, 0.28, rubberMat, -7.9, 1.08, 1.4);
  table.castShadow = false;
  for (const [x, z] of [[6.9, 2.2], [7.4, 2.35], [7.2, 1.9]]) {
    addBox(root, 0.5, 0.34, 0.38, rubberMat, x, 0.17, z, 0, Math.random() * 0.5, 0);
  }

  // 地面距离标识
  for (const [dist, z] of [[10, -10.2], [15, -16.2], [25, -25.2]]) {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 0.65),
      new THREE.MeshBasicMaterial({ map: signTexture(`${dist} m`, 'DISTANCE'), transparent: true, opacity: 0.88 })
    );
    sign.rotation.x = -Math.PI / 2;
    sign.position.set(-6.8, 0.012, z);
    root.add(sign);
  }

  // 顶部垂线，增加纵深
  for (const [x, z] of [[-7.2, -4], [7.2, -12], [-7.2, -20], [7.2, -27]]) {
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.4, 6), rubberMat);
    cable.position.set(x, 3.9, z);
    root.add(cable);
  }

  // 地面标线
  addBox(root, 19.4, 0.008, 0.035, new THREE.MeshBasicMaterial({ color: 0x6c7d83 }), 0, 0.006, -0.6);
  addBox(root, 19.4, 0.008, 0.035, new THREE.MeshBasicMaterial({ color: 0x6c7d83 }), 0, 0.006, 4.6);

  return { root, colliders };
}
