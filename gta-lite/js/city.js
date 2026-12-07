import * as THREE from '../vendor/three.module.js';
import { GeoBuilder, facadeTextures, noiseTexture, pavingTexture, rand, randi, pick, TAU, clamp } from './util.js';

export const CITY = {
  blocks: 8,
  block: 46,
  road: 14,
  cell: 60,
  half: 240,
};

const { blocks: N, cell: CELL, half: HALF, block: BLK } = CITY;

function addCone(g, cy, r, h, seg, col) {
  const apex = [0, cy + h, 0];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
    const p0 = [Math.cos(a0) * r, cy, Math.sin(a0) * r];
    const p1 = [Math.cos(a1) * r, cy, Math.sin(a1) * r];
    const nx = (p0[0] + p1[0]) / 2, nz = (p0[2] + p1[2]) / 2;
    const len = Math.hypot(nx, nz) || 1;
    g.tri(p0, p1, apex,
      [0, 0], [1, 0], [0.5, 1],
      [nx / len, 0.35, nz / len], col);
  }
}

function radialTexture(inner = 'rgba(255,214,140,0.9)', outer = 'rgba(255,214,140,0)',
  mid = 'rgba(255,214,140,0.45)') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.45, mid);
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class City {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.colliders = [];      // {x0,x1,z0,z1,h}
    this.blockRects = [];     // 人行道范围
    this.roadX = [];          // 纵向道路中线 x
    this.roadZ = [];
    this.lampHeads = null;
    this.lampPools = null;
    this.buildingMats = [];

    this.spawn = new THREE.Vector3(0, 0, 0);
  }

  build() {
    const t0 = performance.now();
    this.makeGround();
    this.makeRoads();
    this.makeBlocks();
    this.makeLamps();
    this.makeTrees();
    this.makeHills();
    this.buildMeshes();
    this.findSpawn();
    console.log(`[city] built in ${(performance.now() - t0).toFixed(0)}ms,`,
      this.colliders.length, 'buildings');
  }

  /* ------------------------------------------------------------ ground */

  makeGround() {
    const grass = noiseTexture('#4a5f3a', 26, 256, 1);
    grass.repeat.set(120, 120);
    const grassGeo = new THREE.PlaneGeometry(2400, 2400);
    grassGeo.rotateX(-Math.PI / 2);
    const grassMesh = new THREE.Mesh(grassGeo, new THREE.MeshStandardMaterial({
      map: grass, roughness: 1, metalness: 0,
    }));
    grassMesh.position.y = -0.06;
    grassMesh.receiveShadow = true;
    this.group.add(grassMesh);

    const asphalt = noiseTexture('#3a3d43', 10, 256, 1);
    asphalt.repeat.set(40, 40);
    const cityGeo = new THREE.PlaneGeometry(HALF * 2 + 40, HALF * 2 + 40);
    cityGeo.rotateX(-Math.PI / 2);
    const cityMesh = new THREE.Mesh(cityGeo, new THREE.MeshStandardMaterial({
      map: asphalt, roughness: 1, metalness: 0,
    }));
    cityMesh.position.y = 0;
    cityMesh.receiveShadow = true;
    this.group.add(cityMesh);
  }

  makeRoads() {
    for (let i = 0; i <= N; i++) {
      this.roadX.push(-HALF + i * CELL);
      this.roadZ.push(-HALF + i * CELL);
    }

    const g = new GeoBuilder();
    const white = new THREE.Color('#d9d9cf');
    const yellow = new THREE.Color('#c9a227');
    const dashLen = 3, gap = 4.5, width = 0.3;

    for (const x of this.roadX) {
      for (let z = -HALF + 2; z < HALF - 2; z += dashLen + gap) {
        if (this.nearIntersection(x, z)) continue;
        g.addBox(x, 0.02, z + dashLen / 2, width, 0.02, dashLen, yellow, 1, 1);
      }
      // 路缘白线
      for (const off of [-CITY.road / 2 + 0.55, CITY.road / 2 - 0.55]) {
        for (let z = -HALF; z < HALF; z += 8) {
          if (this.nearIntersection(x + off, z + 4)) continue;
          g.addBox(x + off, 0.02, z + 4, 0.16, 0.02, 7.4, white, 1, 1);
        }
      }
    }
    for (const z of this.roadZ) {
      for (let x = -HALF + 2; x < HALF - 2; x += dashLen + gap) {
        if (this.nearIntersection(x, z)) continue;
        g.addBox(x + dashLen / 2, 0.02, z, dashLen, 0.02, width, yellow, 1, 1);
      }
      for (const off of [-CITY.road / 2 + 0.55, CITY.road / 2 - 0.55]) {
        for (let x = -HALF; x < HALF; x += 8) {
          if (this.nearIntersection(x + 4, z + off)) continue;
          g.addBox(x + 4, 0.02, z + off, 7.4, 0.02, 0.16, white, 1, 1);
        }
      }
    }

    // 斑马线：路口四边，条纹长边与车流方向一致
    const cwOff = CITY.road / 2 + 2.9;  // 离路口中心的距离
    const cwLen = 2.6, stripeW = 0.72;
    for (const rx of this.roadX) {
      for (const rz of this.roadZ) {
        for (const sx of [-1, 1]) {
          for (let z = -CITY.road / 2 + 1.1; z <= CITY.road / 2 - 1.1; z += 1.55) {
            g.addBox(rx + sx * cwOff, 0.025, rz + z, cwLen, 0.02, stripeW, white, 1, 1);
          }
        }
        for (const sz of [-1, 1]) {
          for (let x = -CITY.road / 2 + 1.1; x <= CITY.road / 2 - 1.1; x += 1.55) {
            g.addBox(rx + x, 0.025, rz + sz * cwOff, stripeW, 0.02, cwLen, white, 1, 1);
          }
        }
      }
    }

    const geo = g.build();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.85, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  nearIntersection(x, z) {
    const r = CITY.road / 2 + 2.5;
    for (const rx of this.roadX) if (Math.abs(x - rx) < r) {
      for (const rz of this.roadZ) if (Math.abs(z - rz) < r) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------ blocks */

  makeBlocks() {
    this.walls = [
      new GeoBuilder(), new GeoBuilder(), new GeoBuilder(),
    ];
    this.roofs = new GeoBuilder();
    this.sidewalkG = new GeoBuilder();
    this.grassG = new GeoBuilder();

    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const cx = -HALF + i * CELL + CELL / 2;
        const cz = -HALF + j * CELL + CELL / 2;
        const x0 = cx - BLK / 2, x1 = cx + BLK / 2;
        const z0 = cz - BLK / 2, z1 = cz + BLK / 2;

        this.blockRects.push({ x0, x1, z0, z1 });

        // 人行道台面
        const sw = new THREE.Color('#9a9a92');
        this.sidewalkG.addBox(cx, 0.09, cz, BLK, 0.18, BLK, sw, 1 / 6, 1 / 6);

        const dist = Math.hypot(cx, cz);
        const roll = Math.random();
        if (roll < 0.09 || (dist > 175 && roll < 0.3)) {
          // 公园
          const gr = new THREE.Color('#4f6b3c');
          this.grassG.addBox(cx, 0.185, cz, BLK - 7, 0.02, BLK - 7, gr, 1 / 4, 1 / 4);
          this.parkSpots = this.parkSpots || [];
          this.parkSpots.push({ x: cx, z: cz, r: BLK / 2 - 6 });
          continue;
        }

        this.placeLots(cx, cz, dist);
      }
    }
  }

  placeLots(cx, cz, dist) {
    const inner = BLK - 8; // 楼最大占用 38m
    const layout = Math.random();
    let lots;
    if (layout < 0.3) {
      lots = [[cx, cz, inner, inner]];
    } else if (layout < 0.55) {
      const w = inner * rand(0.42, 0.55);
      lots = [
        [cx - inner / 2 + w / 2, cz, w, inner * rand(0.7, 1)],
        [cx + inner / 2 - (inner - w) / 2, cz, inner - w, inner * rand(0.7, 1)],
      ];
    } else {
      const half = inner / 2;
      const sx = rand(0.42, 0.56), sz = rand(0.42, 0.56);
      const w0 = inner * sx, w1 = inner - w0;
      const d0 = inner * sz, d1 = inner - d0;
      lots = [
        [cx - inner / 2 + w0 / 2, cz - inner / 2 + d0 / 2, w0, d0],
        [cx + inner / 2 - w1 / 2, cz - inner / 2 + d0 / 2, w1, d0],
        [cx - inner / 2 + w0 / 2, cz + inner / 2 - d1 / 2, w0, d1],
        [cx + inner / 2 - w1 / 2, cz + inner / 2 - d1 / 2, w1, d1],
      ];
    }

    for (const [lx, lz, lw, ld] of lots) {
      const gap = rand(0.9, 1.8);
      const w = Math.max(7, lw - gap * 2);
      const d = Math.max(7, ld - gap * 2);
      let h = rand(9, 24);
      if (dist < 165) h = rand(16, 40);
      if (dist < 110 && Math.random() < 0.4) h = rand(46, 88);
      if (w < 14 || d < 14) h = Math.min(h, 46);

      this.addBuilding(lx, lz, w, d, h);
    }
  }

  addBuilding(x, z, w, d, h) {
    const style = h > 40 ? 0 : h > 20 ? 1 : 2;
    const tint = 0.72 + Math.random() * 0.42;
    const col = new THREE.Color(tint, tint, tint * (0.96 + Math.random() * 0.08));

    const gb = this.walls[style];
    gb.addBox(x, 0.18 + h / 2, z, w, h, d, col, 1 / 6, 1 / 8);

    // 女儿墙 + 设备房
    const rc = new THREE.Color(0.55 + Math.random() * 0.12, 0.55, 0.52);
    const top = 0.18 + h;
    this.roofs.addBox(x, top + 0.25, z, w + 0.5, 0.5, d + 0.5, rc, 1 / 4, 1 / 4);
    if (w > 10 && d > 10) {
      const n = randi(0, 3);
      for (let i = 0; i < n; i++) {
        const bw = rand(2, Math.min(6, w * 0.3));
        const bd = rand(2, Math.min(6, d * 0.3));
        const bh = rand(1.2, 3.4);
        this.roofs.addBox(
          x + rand(-w / 2 + bw, w / 2 - bw) * 0.6,
          top + 0.5 + bh / 2,
          z + rand(-d / 2 + bd, d / 2 - bd) * 0.6,
          bw, bh, bd, rc.clone().multiplyScalar(0.85), 1 / 4, 1 / 4
        );
      }
    }

    this.colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h });
  }

  /* ------------------------------------------------------------- props */

  makeLamps() {
    const poleG = new GeoBuilder();
    const dark = new THREE.Color('#33373b');
    poleG.addBox(0, 3, 0, 0.22, 6, 0.22, dark, 1, 1);
    poleG.addBox(0.9, 6.05, 0, 1.9, 0.16, 0.16, dark, 1, 1);
    const poleGeo = poleG.build();

    const headG = new GeoBuilder();
    headG.addBox(1.85, 5.92, 0, 0.75, 0.22, 0.42, new THREE.Color('#ffffff'), 1, 1);
    const headGeo = headG.build();

    const positions = [];
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const cx = -HALF + i * CELL + CELL / 2;
        const cz = -HALF + j * CELL + CELL / 2;
        const o = BLK / 2 - 1.4;
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          positions.push({ x: cx + sx * o, z: cz + sz * o, rot: Math.atan2(-sx, -sz) });
        }
      }
    }

    const poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.4 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, positions.length);
    poles.castShadow = true;

    this.lampHeadMat = new THREE.MeshStandardMaterial({
      color: '#fff3c4', emissive: '#ffcf6b', emissiveIntensity: 0, roughness: 0.5,
    });
    const heads = new THREE.InstancedMesh(headGeo, this.lampHeadMat, positions.length);

    const poolGeo = new THREE.PlaneGeometry(24, 24);
    poolGeo.rotateX(-Math.PI / 2);
    this.lampPoolMat = new THREE.MeshBasicMaterial({
      map: radialTexture(), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pools = new THREE.InstancedMesh(poolGeo, this.lampPoolMat, positions.length);

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    positions.forEach((pos, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pos.rot);
      p.set(pos.x, 0, pos.z);
      m.compose(p, q, s);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      // 光池放在灯头正下方：本地 +X 经 Y 轴旋转后为 (cos, 0, -sin)
      const dx = Math.cos(pos.rot) * 1.85, dz = -Math.sin(pos.rot) * 1.85;
      m.compose(new THREE.Vector3(pos.x + dx, 0.05, pos.z + dz), q, s);
      pools.setMatrixAt(i, m);
    });

    this.group.add(poles, heads, pools);
    this.lampHeads = heads;
    this.lampPools = pools;
  }

  makeTrees() {
    const g = new GeoBuilder();
    const trunk = new THREE.Color('#4a3524');
    const leafA = new THREE.Color('#2f5e34');
    const leafB = new THREE.Color('#3d7340');
    g.addCylinder(0, 0, 0, 0.22, 2.4, 6, trunk, 1, 1);
    addCone(g, 1.9, 1.9, 3.4, 7, leafA);
    addCone(g, 3.4, 1.45, 2.8, 7, leafB);
    const geo = g.build();

    const spots = [];
    // 公园里的树
    for (const p of (this.parkSpots || [])) {
      const n = randi(6, 11);
      for (let i = 0; i < n; i++) {
        const a = rand(0, TAU), r = rand(2, p.r);
        spots.push({ x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r, s: rand(0.8, 1.3) });
      }
    }
    // 城外绿化带
    for (let i = 0; i < 420; i++) {
      const a = rand(0, TAU);
      const r = rand(HALF + 22, 640);
      spots.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: rand(0.9, 1.9) });
    }

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    const inst = new THREE.InstancedMesh(geo, mat, spots.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    spots.forEach((s, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, TAU));
      sc.set(s.s, s.s * rand(0.9, 1.2), s.s);
      m.compose(new THREE.Vector3(s.x, 0, s.z), q, sc);
      inst.setMatrixAt(i, m);
    });
    this.group.add(inst);
  }

  makeHills() {
    const mat = new THREE.MeshStandardMaterial({ color: '#33452f', roughness: 1, flatShading: true });
    const geos = [];
    for (let i = 0; i < 16; i++) {
      const a = rand(0, TAU);
      const dist = rand(620, 860);
      const r = rand(120, 240);
      const h = rand(45, 130);
      const geo = new THREE.ConeGeometry(r, h, randi(5, 7));
      geo.translate(Math.cos(a) * dist, h / 2 - 12, Math.sin(a) * dist);
      geos.push(geo);
    }
    // 合并成一个 mesh
    let total = 0;
    geos.forEach(gg => { total += gg.attributes.position.count; });
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
    let off = 0;
    for (const gg of geos) {
      const p = gg.attributes.position.array, n = gg.attributes.normal.array;
      pos.set(p, off * 3); nor.set(n, off * 3);
      off += gg.attributes.position.count;
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const mesh = new THREE.Mesh(merged, mat);
    this.group.add(mesh);
  }

  buildMeshes() {
    const styles = [
      facadeTextures('#26333f', '#7fa6c9', 0.4),   // 玻璃塔楼
      facadeTextures('#6d4a38', '#241c18', 0.28),  // 砖楼
      facadeTextures('#8b8c85', '#3a4046', 0.22),  // 混凝土
    ];

    styles.forEach((tex, i) => {
      const geo = this.walls[i].build();
      if (!geo) return;
      const mat = new THREE.MeshStandardMaterial({
        map: tex.map,
        emissiveMap: tex.emap,
        emissive: new THREE.Color('#ffcf8a'),
        emissiveIntensity: 0,
        vertexColors: true,
        roughness: i === 0 ? 0.28 : 0.9,
        metalness: i === 0 ? 0.55 : 0.02,
        envMapIntensity: i === 0 ? 1.0 : 0.35,
      });
      this.buildingMats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    });

    const roofTex = noiseTexture('#6f706b', 24, 128, 1);
    const roofGeo = this.roofs.build();
    if (roofGeo) {
      const mesh = new THREE.Mesh(roofGeo, new THREE.MeshStandardMaterial({
        map: roofTex, vertexColors: true, roughness: 1, metalness: 0,
      }));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    // UV 是 1/6 每米，repeat 5 → 一张 1.2m 石板贴图
    const swTex = pavingTexture('#9a9a92', 2);
    swTex.repeat.set(5, 5);
    const swGeo = this.sidewalkG.build();
    if (swGeo) {
      const mesh = new THREE.Mesh(swGeo, new THREE.MeshStandardMaterial({
        map: swTex, vertexColors: true, roughness: 1,
      }));
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    const grGeo = this.grassG.build();
    if (grGeo) {
      const mesh = new THREE.Mesh(grGeo, new THREE.MeshStandardMaterial({
        color: '#55743f', vertexColors: true, roughness: 1,
      }));
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  findSpawn() {
    // 中心路口附近的一条车道
    const x = this.roadX[4] + 4;
    const z = this.roadZ[4] + 26;
    this.spawn.set(x, 0, z);
  }

  /* ------------------------------------------------------------ queries */

  heightAt(x, z) {
    for (const b of this.blockRects) {
      if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return 0.18;
    }
    return 0;
  }

  /** 圆 vs 建筑 AABB，就地修正 pos，返回是否碰撞 */
  resolveCircle(pos, r) {
    let hit = false;
    for (const c of this.colliders) {
      if (pos.x > c.x0 - r && pos.x < c.x1 + r && pos.z > c.z0 - r && pos.z < c.z1 + r) {
        const dl = pos.x - (c.x0 - r);
        const dr = (c.x1 + r) - pos.x;
        const db = pos.z - (c.z0 - r);
        const df = (c.z1 + r) - pos.z;
        const m = Math.min(dl, dr, db, df);
        if (m === dl) pos.x = c.x0 - r;
        else if (m === dr) pos.x = c.x1 + r;
        else if (m === db) pos.z = c.z0 - r;
        else pos.z = c.z1 + r;
        hit = true;
      }
    }
    return hit;
  }

  insideBuilding(x, z, pad = 0) {
    for (const c of this.colliders) {
      if (x > c.x0 - pad && x < c.x1 + pad && z > c.z0 - pad && z < c.z1 + pad) return true;
    }
    return false;
  }

  randomRoadPoint() {
    const useX = Math.random() < 0.5;
    const lines = useX ? this.roadX : this.roadZ;
    const line = pick(lines);
    const t = rand(-HALF + 8, HALF - 8);
    return useX ? new THREE.Vector3(line + rand(-3, 3), 0, t) : new THREE.Vector3(t, 0, line + rand(-3, 3));
  }

  /** 沿道路取一个离 (x,z) 不太远的点 */
  randomRoadPointNear(x, z, minD = 60, maxD = 160) {
    for (let i = 0; i < 60; i++) {
      const p = this.randomRoadPoint();
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > minD && d < maxD) return p;
    }
    return this.randomRoadPoint();
  }

  setNight(k) {
    // k: 0 白天 → 1 夜晚
    if (this.lampHeadMat) this.lampHeadMat.emissiveIntensity = k * 2.2;
    if (this.lampPoolMat) this.lampPoolMat.opacity = k * 0.95;
    for (const m of this.buildingMats) m.emissiveIntensity = k * 0.9;
  }
}
