import * as THREE from 'three';
import { Targets } from './targets.js';
import { rand } from './utils.js';

export const DIFFICULTIES = {
  easy: {
    label: '新手', time: 0, mag: 15, reserve: Infinity, spread: 0.0030, scale: 1, layout: 'easy',
    desc: '无限时间与弹药',
  },
  normal: {
    label: '普通', time: 90, mag: 15, reserve: 90, spread: 0.0043, scale: 1, layout: 'normal',
    desc: '静止 + 慢速横移',
  },
  hard: {
    label: '困难', time: 60, mag: 15, reserve: 60, spread: 0.0055, scale: 1, layout: 'hard',
    desc: '高速横移 + 弹出靶',
  },
  hell: {
    label: '地狱', time: 45, mag: 15, reserve: 48, spread: 0.0067, scale: 0.6, layout: 'hell',
    accuracyFail: 0.5, desc: '全动态 · 命中率低于 50% 失败',
  },
};

const GRADE_THRESHOLDS = {
  easy: { S: 280, A: 190, B: 110 },
  normal: { S: 240, A: 160, B: 80 },
  hard: { S: 200, A: 130, B: 70 },
  hell: { S: 170, A: 110, B: 55 },
};

const FIRE_INTERVAL = 0.145;
const BLOOM_MAX = 0.019;
const AK_FIRE_INTERVAL = 0.1; // 600 发/分
const AK_BLOOM_MAX = 0.022;
const AK_BLOOM_PER_SHOT = 0.0018;
const AK_BLOOM_DECAY = 0.08;
const BURST_RESET = 0.35;

function gradeFor(key, score, accuracy) {
  const t = GRADE_THRESHOLDS[key] || GRADE_THRESHOLDS.normal;
  if (accuracy >= 0.7 && score >= t.S) return 'S';
  if (accuracy >= 0.55 && score >= t.A) return 'A';
  if (score >= t.B) return 'B';
  return 'C';
}

export class Game {
  constructor({ scene, camera, hud, audio, anim, weapon, sniper, ak, onRecoil, onEnd }) {
    this.scene = scene;
    this.camera = camera;
    this.hud = hud;
    this.audio = audio;
    this.anim = anim;
    this.weapon = weapon;
    this.sniper = sniper;
    this.ak = ak;
    this.onRecoil = onRecoil || (() => {});
    this.onEnd = onEnd || (() => {});
    this.targets = new Targets(scene);
    this.raycaster = new THREE.Raycaster();

    this.state = 'menu';
    this.difficultyKey = 'normal';
    this.cfg = DIFFICULTIES.normal;
    this.faceMode = 'paper';
    this.ringsVisible = true;
    this.aiming = false;
    this.triggerHeld = false;
    this.moveAmount = 0;

    this.currentWeapon = 'pistol';
    this.lastWeapon = 'pistol';
    this.weaponAmmo = null;
    this.pendingReload = false;
    this.pendingSwitch = null;
    this.maxHitDistance = 0;

    this.score = 0;
    this.shots = 0;
    this.hits = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.reactionSum = 0;
    this.reactionCount = 0;
    this.ammo = 0;
    this.reserve = 0;
    this.elapsed = 0;
    this.timeLeft = 0;
    this.bloom = 0;
    this.lastFire = -99;
    this.lastDry = -99;
    this.akBurst = 0;
    this.akBloom = 0;
    this.akDryLatch = false;

    this._dir = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._origin = new THREE.Vector3();

    this.anim.onReloadInsert = () => this._finishReloadInsert();
    this.anim.onReloadEnd = () => this._finishReloadEnd();
    this.anim.onInspectEnd = () => {
      this.hud.setPrompt(this.ammo === 0 ? '弹匣已空 · 按 R 换弹' : '');
    };
    this.anim.onBoltEnd = () => {
      if (this.pendingReload) {
        this.pendingReload = false;
        this.reload();
      } else if (this.ammo === 0) {
        this.hud.setPrompt(this.reserve !== Infinity && this.reserve <= 0
          ? '备弹耗尽 · Esc 结束训练'
          : '弹匣已空 · 按 R 换弹');
      }
    };
    this.anim.onSwitchEnd = () => this._onSwitchAnimEnd();

    // 开始界面背后的展示靶
    this.targets.build('easy');
  }

  startRun(key) {
    this.difficultyKey = DIFFICULTIES[key] ? key : 'normal';
    this.cfg = DIFFICULTIES[this.difficultyKey];
    this.targets.build(this.cfg.layout, { scale: this.cfg.scale });

    this.state = 'playing';
    this.score = 0;
    this.shots = 0;
    this.hits = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.reactionSum = 0;
    this.reactionCount = 0;
    this.ammo = 15;
    this.reserve = this.cfg.reserve;
    this.elapsed = 0;
    this.timeLeft = this.cfg.time || Infinity;
    this.bloom = 0;
    this.lastFire = -99;
    this.lastDry = -99;
    this.akBurst = 0;
    this.akBloom = 0;
    this.akDryLatch = false;
    this.triggerHeld = false;
    this.aiming = false;
    this.moveAmount = 0;
    this.currentWeapon = 'pistol';
    this.lastWeapon = 'pistol';
    this.pendingReload = false;
    this.pendingSwitch = null;
    this.maxHitDistance = 0;
    // 三把枪的弹药各自独立记忆。新手难度沿用无限备弹；狙击 5 / 30，AK 30 / 120。
    const sniperReserve = this.cfg.reserve === Infinity ? Infinity : 30;
    const akReserve = this.cfg.reserve === Infinity ? Infinity : 120;
    this.weaponAmmo = {
      pistol: { mag: 15, ammo: 15, reserve: this.cfg.reserve },
      sniper: { mag: 5, ammo: 5, reserve: sniperReserve },
      ak: { mag: 30, ammo: 30, reserve: akReserve },
    };

    this.anim.reset();
    this.hud.resetRun();
    this.hud.showGame();
    this.hud.setDifficulty(this.cfg.label, !this.cfg.time);
    this.hud.setWeapon('pistol');
    this.hud.setAmmo(this.ammo, this.reserve, false);
    this.hud.setTimer(this.timeLeft, !this.cfg.time);
    this.hud.setScore(0, 0);
    this.hud.setAccuracy(1);
    this.hud.setReaction(0);
    this.hud.setSpread(9);
  }

  setAiming(on) {
    this.aiming = !!on;
    this.anim.setAiming(this.aiming && this.state === 'playing');
  }

  /** 切换靶面模式：paper / photo，已存在的靶子立即重绘。 */
  setFaceMode(mode) {
    this.faceMode = mode === 'photo' ? 'photo' : 'paper';
    this.targets.setFaceMode(this.faceMode);
  }

  /** 显示 / 隐藏环线（照片模式尤其有用）。 */
  setRings(on) {
    this.ringsVisible = !!on;
    this.targets.setRings(this.ringsVisible);
  }

  get photoCount() {
    return this.targets.photoCount;
  }

  setMovement(amount) {
    this.moveAmount = amount;
  }

  getMagSize() {
    if (this.currentWeapon === 'sniper') return 5;
    if (this.currentWeapon === 'ak') return 30;
    return 15;
  }

  _syncAmmoState() {
    if (!this.weaponAmmo) return;
    const st = this.weaponAmmo[this.currentWeapon];
    if (!st) return;
    st.ammo = this.ammo;
    st.reserve = this.reserve;
  }

  switchWeapon(key) {
    if (this.state !== 'playing') return false;
    if (key === 'prev') key = this.lastWeapon;
    if (key !== 'pistol' && key !== 'sniper' && key !== 'ak') return false;
    if (key === this.currentWeapon && !this.anim.isSwitching) return false;
    if (this.anim.busy) {
      this.pendingSwitch = key;
      this.hud.setPrompt('动作中 · 稍后切换武器');
      return false;
    }
    this._applySwitch(key);
    return true;
  }

  _applySwitch(key) {
    if (!this.weaponAmmo) return false;
    this._syncAmmoState();
    this.lastWeapon = this.currentWeapon;
    this.currentWeapon = key;
    const st = this.weaponAmmo[key];
    this.ammo = st.ammo;
    this.reserve = st.reserve;
    this.aiming = false;
    this.triggerHeld = false;
    this.bloom = 0;
    this.akBurst = 0;
    this.akBloom = 0;
    this.akDryLatch = false;
    this.anim.setAiming(false);
    if (!this.anim.startSwitch(key)) return false;
    this.audio.switchWeapon();
    this.hud.setWeapon(key);
    this.hud.setAmmo(this.ammo, this.reserve, this.ammo === 0);
    this.hud.setReload(null);
    const names = { pistol: '手枪', sniper: '狙击枪', ak: 'AK-47' };
    this.hud.setPrompt(`切换武器 · ${names[key]}`);
    return true;
  }

  _onSwitchAnimEnd() {
    if (this.pendingSwitch && this.pendingSwitch !== this.currentWeapon) {
      const next = this.pendingSwitch;
      this.pendingSwitch = null;
      this._applySwitch(next);
      return;
    }
    this.pendingSwitch = null;
    this.hud.setPrompt(this.ammo === 0 ? '弹匣已空 · 按 R 换弹' : '');
  }

  setTrigger(held) {
    const was = this.triggerHeld;
    this.triggerHeld = !!held;
    if (!held) {
      // 松开扳机后允许下一次空仓时再响一次空击
      this.akDryLatch = false;
      return;
    }
    if (this.state !== 'playing') return;
    // 栓动枪是单发武器：按一次打一发，拉栓结束后不因按住而自动续射
    if (this.currentWeapon === 'sniper' && was) return;
    this.tryFire();
  }

  reload() {
    if (this.state !== 'playing') return false;
    if (this.anim.isBolting) {
      // 拉栓中按 R：排队，等栓推回、压下的动作结束后自动开始换弹
      this.pendingReload = true;
      this.hud.setPrompt('拉栓完成后换弹');
      return false;
    }
    if (this.anim.busy) {
      // AK 的换弹 / 拉机柄 / 检视中按 R 排队，动作结束再执行，避免"按了没反应"
      if (this.currentWeapon === 'ak' && !this.anim.isReloading) {
        this.pendingReload = true;
        this.hud.setPrompt('动作结束后换弹');
      }
      return false;
    }
    const magSize = this.getMagSize();
    if (this.ammo >= magSize) return false;
    if (this.reserve !== Infinity && this.reserve <= 0) {
      this.hud.setPrompt('备弹耗尽 · Esc 结束训练');
      return false;
    }
    this.hud.setPrompt('');
    return this.anim.startReload({ slideLocked: this.currentWeapon === 'pistol' && this.ammo === 0 });
  }

  inspect() {
    if (this.state !== 'playing' || this.anim.busy) return false;
    if (!this.anim.startInspect()) return false;
    this.hud.setPrompt('检视武器中 · 射击已锁定');
    return true;
  }

  _finishReloadInsert() {
    const need = this.getMagSize() - this.ammo;
    const take = this.reserve === Infinity ? need : Math.min(need, this.reserve);
    this.ammo += take;
    if (this.reserve !== Infinity) this.reserve -= take;
    this.akDryLatch = false;
    this._syncAmmoState();
    this.hud.setAmmo(this.ammo, this.reserve, false);
    this.hud.setPrompt('');
  }

  _finishReloadEnd() {
    this.akDryLatch = false;
    this.hud.setAmmo(this.ammo, this.reserve, false);
    if (this.ammo === 0) this.hud.setPrompt('弹匣已空 · 按 R 换弹');
  }

  tryFire() {
    if (this.state !== 'playing') return;
    if (!this.anim.canFire()) return;
    const sniper = this.currentWeapon === 'sniper';
    const ak = this.currentWeapon === 'ak';
    const now = this.elapsed;
    const gap = now - this.lastFire;
    if (!sniper && !ak && gap < FIRE_INTERVAL) return;
    if (sniper && gap < 0.09) return;
    if (ak && gap < AK_FIRE_INTERVAL) return;

    if (this.ammo <= 0) {
      if (ak) {
        // 按住不松时只响一次空击，之后的连发请求直接忽略
        if (this.akDryLatch) return;
        this.akDryLatch = true;
        this.lastDry = now;
        this.lastFire = now;
        this.audio.dry();
        this.anim.setAkLocked(true);
      } else {
        if (now - this.lastDry < 0.4) return;
        this.lastDry = now;
        this.lastFire = now;
        if (sniper) this.audio.dry();
        else {
          this.audio.empty();
          this.anim.setSlideLocked(true);
        }
      }
      this.hud.setPrompt(this.reserve !== Infinity && this.reserve <= 0
        ? '备弹耗尽 · Esc 结束训练'
        : '弹匣已空 · 按 R 换弹');
      return;
    }

    this.lastFire = now;
    this.ammo -= 1;
    this.shots += 1;

    const ads = this.anim.getAdsBlend();
    if (sniper) {
      this.audio.sniperShot();
      if (this.sniper) this.sniper.onShot();
      this.anim.kick();
      // 镜内明显上跳：约 2.5°，由相机后坐阻尼在 0.25s 左右回正
      this.onRecoil(0.0436, rand(-0.0026, 0.0026));
      this.bloom = Math.min(BLOOM_MAX, this.bloom + 0.0025);
    } else if (ak) {
      this.audio.akShot();
      this.audio.shellEject();
      if (this.ak) this.ak.onShot();
      this.anim.kick();
      // L 形弹道：前 5 发基本直上，之后带确定性右偏 + 随机水平漂移
      if (gap > BURST_RESET) this.akBurst = 0;
      this.akBurst += 1;
      const yaw = this.akBurst <= 5 ? rand(-0.0016, 0.0016) : rand(-0.003, 0.0087);
      this.onRecoil(0.0157 * (1 - ads * 0.15), yaw);
      this.akBloom = Math.min(AK_BLOOM_MAX, this.akBloom + AK_BLOOM_PER_SHOT);
    } else {
      this.audio.shot();
      this.weapon.onShot();
      this.anim.kick();
      this.onRecoil(0.0115 * (1 - ads * 0.35), rand(-0.0032, 0.0032) * (1 - ads * 0.5));
      this.bloom = Math.min(BLOOM_MAX, this.bloom + 0.0048 * (1 - ads * 0.55));
    }

    if (this.ammo === 0) {
      if (ak) {
        this.anim.setAkLocked(true);
        this.akDryLatch = true;
      } else if (!sniper) {
        this.anim.setSlideLocked(true);
      }
      this.hud.setPrompt(this.reserve !== Infinity && this.reserve <= 0
        ? '备弹耗尽 · Esc 结束训练'
        : '弹匣已空 · 按 R 换弹');
    }
    this.hud.setAmmo(this.ammo, this.reserve, this.ammo === 0);
    this._syncAmmoState();

    // 栓动步枪：每发之后强制进入拉栓循环，期间不能开火
    if (sniper) this.anim.startBolt({ holdOpen: this.ammo === 0 });

    const hit = this._castShot();
    if (hit) {
      const target = hit.object.userData.target;
      const local = hit.object.worldToLocal(hit.point.clone());
      const info = this.targets.scoreAt(target, local);
      this.maxHitDistance = Math.max(this.maxHitDistance, hit.distance);
      this.hits += 1;
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.reactionSum += Math.max(0.05, this.targets.time - target.readySince);
      this.reactionCount += 1;
      this.score += info.score;
      this.targets.applyHit(target, local);

      if (info.bull) this.audio.hitSteel();
      else this.audio.hitPaper();
      this.hud.hit(info.bull);

      const v = hit.point.clone().project(this.camera);
      const sx = (v.x * 0.5 + 0.5) * window.innerWidth + rand(-22, 22);
      const sy = (-v.y * 0.5 + 0.5) * window.innerHeight - 8;
      this.hud.floater(`+${info.score}${info.bull ? ' 靶心' : ''}`, sx, sy, info.bull);
    } else {
      this.combo = 0;
    }

    this.hud.setScore(this.score, this.combo);
    this.hud.setAccuracy(this.shots ? this.hits / this.shots : 1);

    if (this.cfg.accuracyFail && this.shots >= 10 && this.hits / this.shots < this.cfg.accuracyFail) {
      this.endRun('accuracy');
    }
  }

  _castShot() {
    const spread = this.getSpreadRad();
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(this._dir);
    this._right.crossVectors(this._dir, this.camera.up).normalize();
    this._up.crossVectors(this._right, this._dir).normalize();
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * Math.tan(spread);
    this._dir
      .addScaledVector(this._right, Math.cos(angle) * radius)
      .addScaledVector(this._up, Math.sin(angle) * radius)
      .normalize();

    this._origin.setFromMatrixPosition(this.camera.matrixWorld);
    this.raycaster.set(this._origin, this._dir);
    this.raycaster.far = 90;
    const hits = this.raycaster.intersectObjects(this.targets.faces, false);
    for (const hit of hits) {
      if (this.targets.isHittable(hit.object.userData.target)) return hit;
    }
    return null;
  }

  getSpreadRad() {
    const ads = this.anim.getAdsBlend();
    const move = Math.min(1, this.moveAmount || 0);
    if (this.currentWeapon === 'ak') {
      // 首发最准，连发按发数线性扩大；停火 0.35s 后在 update 里回落
      return (0.0058 + move * 0.014 + this.akBloom) * (1 - ads * 0.55);
    }
    if (this.currentWeapon === 'sniper') {
      if (ads > 0.55) {
        // 镜内：基础精度极高，移动时轻微失准
        return 0.00035 + move * 0.0022;
      }
      return 0.0062 + move * 0.014 + this.bloom * 0.3;
    }
    return (this.cfg.spread + move * 0.011 + this.bloom) * (1 - ads * 0.6);
  }

  _spreadPx() {
    const halfH = window.innerHeight / 2;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    return (Math.tan(this.getSpreadRad()) / Math.tan(fov / 2)) * halfH;
  }

  update(dt) {
    if (this.state !== 'playing') return;
    this.elapsed += dt;
    this.targets.update(dt);
    this.anim.setAiming(this.aiming);
    this.bloom = Math.max(0, this.bloom - dt * 0.052);

    // AK：停火超过 0.35s 才回落散布并清空连发计数
    if (this.currentWeapon === 'ak') {
      if (this.elapsed - this.lastFire > BURST_RESET) {
        this.akBurst = 0;
        this.akBloom = Math.max(0, this.akBloom - dt * AK_BLOOM_DECAY);
      }
    } else {
      this.akBurst = 0;
      this.akBloom = 0;
    }

    if (this.cfg.time) {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.hud.setTimer(0, false);
        this.endRun('time');
        return;
      }
    }

    // 排队动作：拉栓结束后换弹、动作结束后切枪
    if (this.pendingReload && !this.anim.busy) {
      this.pendingReload = false;
      this.reload();
    }
    if (this.pendingSwitch && !this.anim.busy) {
      const next = this.pendingSwitch;
      this.pendingSwitch = null;
      if (next !== this.currentWeapon) this._applySwitch(next);
    }

    if (this.triggerHeld && this.currentWeapon !== 'sniper') this.tryFire();

    const accuracy = this.shots ? this.hits / this.shots : 1;
    this.hud.setTimer(this.timeLeft, !this.cfg.time);
    this.hud.setScore(this.score, this.combo);
    this.hud.setAccuracy(accuracy);
    this.hud.setReaction(this.reactionCount ? this.reactionSum / this.reactionCount : 0);
    this.hud.setSpread(this._spreadPx());
    const akEmpty = this.currentWeapon === 'ak' && this.ammo === 0 && !this.anim.isReloading;
    this.hud.setBolt(this.anim.isBolting ? '拉栓' : akEmpty ? '空仓' : null);

    if (this.anim.isReloading) this.hud.setReload(this.anim.reloadProgress, this.anim.reloadStage);
    else this.hud.setReload(null);
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.triggerHeld = false;
    this.aiming = false;
    this.anim.setAiming(false);
    this.hud.setBolt(null);
    this.hud.setBreath(false, 1, false);
    this.hud.showPause();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.anim.setAiming(this.aiming);
    this.hud.hidePause();
  }

  endRun(reason = 'manual') {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    this.state = 'ended';
    this.triggerHeld = false;
    this.anim.setAiming(false);
    this.hud.setBolt(null);
    this.hud.setBreath(false, 1, false);
    this.hud.hidePause();

    const accuracy = this.shots ? this.hits / this.shots : 0;
    const failed = reason === 'accuracy' || (!!this.cfg.accuracyFail && this.shots > 0 && accuracy < this.cfg.accuracyFail);
    const timeUsed = this.cfg.time ? this.cfg.time - Math.max(0, this.timeLeft) : this.elapsed;
    const avgReaction = this.reactionCount ? this.reactionSum / this.reactionCount : 0;
    const grade = gradeFor(this.difficultyKey, this.score, accuracy);

    this.hud.setReload(null);
    this.hud.showResult({
      difficulty: this.difficultyKey,
      diffLabel: this.cfg.label,
      score: this.score,
      shots: this.shots,
      hits: this.hits,
      accuracy,
      avgReaction,
      bestCombo: this.bestCombo,
      maxHitDistance: this.maxHitDistance,
      timeUsed,
      grade,
      failed,
      reason,
    });
    this.onEnd(reason);
  }

  toMenu() {
    this.state = 'menu';
    this.triggerHeld = false;
    this.aiming = false;
    this.anim.reset();
    this.targets.build('easy');
    this.hud.hidePause();
    this.hud.showStart();
  }
}
