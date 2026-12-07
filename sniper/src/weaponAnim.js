import { clamp, lerp, damp, rand, easeIn, easeOut, easeInOut, smooth } from './utils.js';

const PISTOL_HIP_POS = { x: 0.16, y: -0.1, z: -0.435 };
const PISTOL_HIP_ROT = { x: 0.012, y: 0.2, z: 0.04 };
const PISTOL_ADS_POS = { x: 0.0, y: -0.0675, z: -0.44 };
const PISTOL_ADS_ROT = { x: 0, y: 0, z: 0 };

const SNIPER_HIP_POS = { x: 0.13, y: -0.16, z: -0.68 };
const SNIPER_HIP_ROT = { x: 0.018, y: 0.18, z: 0.045 };
const SNIPER_ADS_POS = { x: 0.02, y: -0.082, z: -0.46 };
const SNIPER_ADS_ROT = { x: 0, y: 0, z: 0 };

const AK_HIP_POS = { x: 0.16, y: -0.122, z: -0.7 };
const AK_HIP_ROT = { x: 0.015, y: 0.31, z: 0.045 };
const AK_ADS_POS = { x: 0.0, y: -0.05, z: -0.455 };
// 准星柱比照门略高；开镜时枪口微压，让两点落在同一视线
const AK_ADS_ROT = { x: -0.04, y: 0, z: 0 };

const PISTOL_RELOAD_DUR = 1.85;
const SNIPER_RELOAD_DUR = 2.4;
const AK_RELOAD_DUR = 2.6;
const AK_INSPECT_DUR = 2.2;
const INSPECT_DUR = 2.65;
const SWITCH_DUR = 0.5;
const BOLT_DUR = 1.1;
const SCOPE_EXIT_LOCK = 0.2;

export class WeaponAnim {
  constructor(weapon, audio, sniper = null, ak = null) {
    this.weapon = weapon;
    this.sniper = sniper;
    this.ak = ak;
    this.audio = audio;

    this.active = 'pistol';
    this.aimHeld = false;
    this.ads = 0;
    this.mode = 'idle';
    this.switching = null;
    this.onSwitchEnd = null;
    this.onBoltEnd = null;

    this.time = 0;
    this.reloadT = 0;
    this.reloadProgress = 0;
    this.reloadStage = '';
    this.inspectT = 0;

    this.slideLocked = false;
    this.slideLockBlend = 0;
    this.slideKick = 0;
    this.reloadSlideExtra = 0;

    this.bolt = false;
    this.boltT = 0;
    this.boltHoldOpen = false;
    this.boltEjected = false;
    this.boltLockSound = false;
    this.boltLocked = false;
    this.sniperReloadWasLocked = false;
    this.scopeExitLock = 0;

    this.akLocked = false;
    this.akReloadWasLocked = false;

    this.recoilPitch = 0;
    this.recoilBack = 0;
    this.recoilRoll = 0;
    this.swayX = 0;
    this.swayY = 0;

    this.audioFlags = {};
    this._aimingLast = false;
    this.onReloadInsert = null;
    this.onReloadEnd = null;
    this.onInspectEnd = null;
  }

  get isReloading() { return this.mode === 'reload'; }
  get isInspecting() { return this.mode === 'inspect'; }
  get isBolting() { return this.mode === 'bolt'; }
  get isSwitching() { return !!this.switching; }
  get busy() { return this.mode !== 'idle' || !!this.switching; }
  getAdsBlend() { return this.ads; }

  canFire() {
    if (this.switching || this.mode !== 'idle') return false;
    if (this.active === 'sniper' && this.scopeExitLock > 0) return false;
    return true;
  }

  setAiming(on) {
    const next = !!on;
    if (!next && this.aimHeld && this.active === 'sniper' && this.ads > 0.2) {
      this.scopeExitLock = SCOPE_EXIT_LOCK;
    }
    this.aimHeld = next;
  }

  addLook(dx, dy) {
    if (this.busy) return;
    const k = 1 - this.ads * 0.65;
    this.swayX = clamp(this.swayX + dx * 0.00006 * k, -0.055, 0.055);
    this.swayY = clamp(this.swayY + dy * 0.00005 * k, -0.04, 0.04);
  }

  kick() {
    if (this.busy) return;
    const sniper = this.active === 'sniper';
    const ak = this.active === 'ak';
    const adsK = 1 - this.ads * 0.4;
    if (ak) {
      // 步枪是重家伙：枪身后坐更大、抖动更糙
      this.recoilPitch += 0.062 * adsK;
      this.recoilBack += 0.058 * adsK;
      this.recoilRoll += rand(-0.022, 0.022);
      this.swayX += rand(-0.0032, 0.0032);
      return;
    }
    this.recoilPitch += (sniper ? 0.105 : 0.105) * adsK;
    this.recoilBack += (sniper ? 0.078 : 0.032) * adsK;
    this.recoilRoll += rand(-0.018, 0.018) * (sniper ? 1.4 : 1);
    if (!sniper) this.slideKick = Math.max(this.slideKick, 1);
    this.swayX += rand(-0.002, 0.002);
  }

  setSlideLocked(locked) {
    this.slideLocked = !!locked;
  }

  /** AK 空仓：枪机停在后方（动画中不覆盖拉机柄行程）。 */
  setAkLocked(locked) {
    this.akLocked = !!locked;
    if (this.ak && this.mode !== 'reload') {
      this.ak.setCharge(this.akLocked ? 0.9 : 0);
    }
  }

  startSwitch(to) {
    if (to !== 'pistol' && to !== 'sniper' && to !== 'ak') return false;
    if (this.switching || this.mode !== 'idle') return false;
    this.switching = { t: 0, to, half: false };
    this.aimHeld = false;
    this._aimingLast = false;
    this.recoilPitch = 0;
    this.recoilBack = 0;
    this.recoilRoll = 0;
    this.scopeExitLock = 0;
    return true;
  }

  startReload({ slideLocked = false } = {}) {
    if (this.busy) return false;
    this.mode = 'reload';
    this.reloadT = 0;
    this.reloadProgress = 0;
    this.reloadStage = '';
    this.aimHeld = false;
    this.audioFlags = {};
    this.bolt = false;
    this.boltT = 0;

    if (this.active === 'sniper' && this.sniper) {
      this.reloadStage = '退弹匣';
      this.sniperReloadWasLocked = this.boltLocked;
      this.sniper.mag.visible = true;
      this.sniper.mag.position.copy(this.sniper.magBase);
      this.sniper.mag.rotation.set(0, 0, 0);
      this.sniper.setBolt(0, this.boltLocked ? 0.1 : 0);
      return true;
    }

    if (this.active === 'ak' && this.ak) {
      this.reloadStage = '退弹匣';
      this.akReloadWasLocked = this.akLocked;
      this.ak.mag.visible = true;
      this.ak.mag.position.copy(this.ak.magBase);
      this.ak.mag.rotation.set(0, 0, 0);
      this.ak.setCharge(this.akLocked ? 0.9 : 0);
      return true;
    }

    this.reloadStage = '退弹匣';
    this.reloadWasLocked = !!slideLocked;
    this.slideLocked = !!slideLocked;
    this.slideLockBlend = slideLocked ? 1 : 0;
    this.reloadSlideExtra = 0;
    this.weapon.mag.visible = true;
    this.weapon.mag.position.set(0, this.weapon.magBaseY, 0);
    this.weapon.mag.rotation.set(0, 0, 0);
    return true;
  }

  startInspect() {
    if (this.busy) return false;
    this.mode = 'inspect';
    this.inspectT = 0;
    this.aimHeld = false;
    return true;
  }

  startBolt({ holdOpen = false } = {}) {
    if (this.mode !== 'idle' || this.switching || this.active !== 'sniper') return false;
    this.mode = 'bolt';
    this.bolt = true;
    this.boltT = 0;
    this.boltHoldOpen = !!holdOpen;
    this.boltEjected = false;
    this.boltLockSound = false;
    return true;
  }

  reset() {
    this.mode = 'idle';
    this.active = 'pistol';
    this.switching = null;
    this.reloadT = 0;
    this.reloadProgress = 0;
    this.reloadStage = '';
    this.inspectT = 0;
    this.aimHeld = false;
    this._aimingLast = false;
    this.ads = 0;
    this.slideLocked = false;
    this.slideLockBlend = 0;
    this.slideKick = 0;
    this.reloadSlideExtra = 0;
    this.recoilPitch = 0;
    this.recoilBack = 0;
    this.recoilRoll = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.bolt = false;
    this.boltT = 0;
    this.boltHoldOpen = false;
    this.boltLocked = false;
    this.sniperReloadWasLocked = false;
    this.scopeExitLock = 0;
    this.akLocked = false;
    this.akReloadWasLocked = false;
    this.weapon.mag.visible = true;
    this.weapon.mag.position.set(0, this.weapon.magBaseY, 0);
    this.weapon.mag.rotation.set(0, 0, 0);
    this.weapon.slide.position.z = 0;
    if (this.sniper) this.sniper.resetPose();
    if (this.ak) this.ak.resetPose();
  }

  _reloadAudio(p) {
    if (!this.audio) return;
    if (p > 0.04 && !this.audioFlags.magOut) {
      this.audioFlags.magOut = true;
      this.audio.magOut();
    }
    if (p > 0.5 && !this.audioFlags.magIn) {
      this.audioFlags.magIn = true;
      this.audio.magIn();
    }
    if (p > 0.7 && !this.audioFlags.slide) {
      this.audioFlags.slide = true;
      this.audio.slide();
    }
  }

  _updatePistolReload(dt) {
    this.reloadT += dt;
    const t = this.reloadT;
    const p = clamp(t / PISTOL_RELOAD_DUR, 0, 1);
    this.reloadProgress = p;
    const a = this.weapon.mag;

    if (t < 0.34) {
      a.visible = true;
      const q = easeIn(clamp((t - 0.04) / 0.3, 0, 1));
      a.position.y = this.weapon.magBaseY - q * 0.34;
      a.position.z = q * 0.02;
      a.rotation.x = q * 0.8;
      a.rotation.z = q * 0.25;
    } else if (t < 0.52) {
      a.visible = false;
      a.position.y = this.weapon.magBaseY - 0.34;
    } else if (t < 0.98) {
      a.visible = true;
      const q = easeOut(clamp((t - 0.52) / 0.46, 0, 1));
      a.position.y = this.weapon.magBaseY - (1 - q) * 0.34;
      a.position.z = (1 - q) * 0.02;
      a.rotation.x = (1 - q) * 0.5;
      a.rotation.z = (1 - q) * 0.15;
    } else {
      a.visible = true;
      a.position.y = this.weapon.magBaseY;
      a.position.z = 0;
      a.rotation.x = 0;
      a.rotation.z = 0;
    }

    if (t >= 1.0 && !this.audioFlags.inserted) {
      this.audioFlags.inserted = true;
      if (this.onReloadInsert) this.onReloadInsert();
    }

    this._reloadAudio(p);

    if (this.slideLocked) {
      this.reloadSlideExtra = t > 1.22 && t < 1.47 ? 0.012 * smooth((t - 1.22) / 0.25) : 0;
      if (t >= 1.47 && this.slideLocked) {
        this.slideLocked = false;
      }
    } else if (t > 1.26 && t < 1.4) {
      this.reloadSlideExtra = 0.006 * smooth((t - 1.26) / 0.14);
    } else {
      this.reloadSlideExtra = 0;
    }

    if (t < 0.5) this.reloadStage = '退弹匣';
    else if (t < 1.22) this.reloadStage = '插入新弹匣';
    else if (t < 1.55) this.reloadStage = this.reloadWasLocked ? '拉套筒' : '拍弹匣';
    else this.reloadStage = '回位';

    if (p >= 1) {
      this.mode = 'idle';
      this.reloadProgress = 1;
      this.reloadStage = '';
      this.reloadSlideExtra = 0;
      this.slideLocked = false;
      a.visible = true;
      a.position.set(0, this.weapon.magBaseY, 0);
      a.rotation.set(0, 0, 0);
      if (this.onReloadEnd) this.onReloadEnd();
    }
  }

  _updateSniperReload(dt) {
    this.reloadT += dt;
    const t = this.reloadT;
    const p = clamp(t / SNIPER_RELOAD_DUR, 0, 1);
    this.reloadProgress = p;
    const s = this.sniper;
    if (!s) return;

    // 1) 退匣 2) 插匣
    let magY = 0;
    let magRot = 0;
    let magVisible = true;
    if (t < 0.42) {
      const q = easeIn(clamp((t - 0.06) / 0.32, 0, 1));
      magY = -0.22 * q;
      magRot = 0.55 * q;
    } else if (t < 0.52) {
      magY = -0.22;
      magVisible = false;
    } else if (t < 1.02) {
      const q = easeOut(clamp((t - 0.52) / 0.46, 0, 1));
      magY = -0.22 * (1 - q);
      magRot = 0.4 * (1 - q);
    }
    s.mag.visible = magVisible;
    s.mag.position.set(s.magBase.x, s.magBase.y + magY, s.magBase.z);
    s.mag.rotation.set(magRot, 0, 0);

    // 3) 拉栓 4) 压栓（空仓时先保持在后）
    let lift = 0;
    let pull = this.sniperReloadWasLocked && t < 1.1 ? 0.1 : 0;
    if (t >= 1.08 && t < 1.26) {
      lift = 0.785 * easeOut((t - 1.08) / 0.18);
    } else if (t >= 1.26 && t < 1.46) {
      lift = 0.785;
      pull = 0.1 * easeInOut((t - 1.26) / 0.2);
    } else if (t >= 1.46 && t < 1.66) {
      lift = 0.785;
      pull = 0.1 * (1 - easeInOut((t - 1.46) / 0.2));
    } else if (t >= 1.66 && t < 1.84) {
      lift = 0.785 * (1 - easeInOut((t - 1.66) / 0.18));
      pull = 0;
    } else if (t >= 1.84) {
      lift = 0;
      pull = 0;
    }
    s.setBolt(lift, pull);

    if (t >= 0.98 && !this.audioFlags.inserted) {
      this.audioFlags.inserted = true;
      if (this.onReloadInsert) this.onReloadInsert();
    }
    if (this.audio) {
      if (t > 0.04 && !this.audioFlags.magOut) {
        this.audioFlags.magOut = true;
        this.audio.magOut();
      }
      if (t > 0.7 && !this.audioFlags.magIn) {
        this.audioFlags.magIn = true;
        this.audio.magIn();
      }
      if (t > 1.28 && !this.audioFlags.boltPull) {
        this.audioFlags.boltPull = true;
        this.audio.boltSlide();
      }
      if (t > 1.7 && !this.audioFlags.boltLock) {
        this.audioFlags.boltLock = true;
        this.audio.boltLock();
      }
    }

    if (t < 0.5) this.reloadStage = '退弹匣';
    else if (t < 1.05) this.reloadStage = '插入新弹匣';
    else if (t < 1.5) this.reloadStage = '拉栓';
    else if (t < 1.9) this.reloadStage = '压栓';
    else this.reloadStage = '回位';

    if (p >= 1) {
      this.mode = 'idle';
      this.reloadProgress = 1;
      this.reloadStage = '';
      this.boltLocked = false;
      this.bolt = false;
      this.sniperReloadWasLocked = false;
      s.mag.visible = true;
      s.mag.position.copy(s.magBase);
      s.mag.rotation.set(0, 0, 0);
      s.setBolt(0, 0);
      if (this.onReloadEnd) this.onReloadEnd();
    }
  }

  _updateAkReload(dt) {
    this.reloadT += dt;
    const t = this.reloadT;
    const p = clamp(t / AK_RELOAD_DUR, 0, 1);
    this.reloadProgress = p;
    const a = this.ak;
    if (!a) return;

    // 1) 退弹匣（向下 + 轻微前后晃）2) 插匣（先往里怼两下）3) 拉机柄 4) 回位
    let magY = 0;
    let magZ = 0;
    let magRot = 0;
    let magVisible = true;
    if (t < 0.4) {
      const q = easeIn(clamp((t - 0.04) / 0.32, 0, 1));
      magY = -0.3 * q;
      magZ = Math.sin(t * 36) * 0.012 * q;
      magRot = 0.5 * q;
    } else if (t < 0.5) {
      magY = -0.3;
      magVisible = false;
    } else if (t < 1.04) {
      const q = easeOut(clamp((t - 0.5) / 0.38, 0, 1));
      magY = -0.3 * (1 - q);
      magRot = 0.35 * (1 - q);
      if (t > 0.86) {
        // 两下顿挫：弹匣被手掌往里怼
        magY -= Math.abs(Math.sin(((t - 0.86) / 0.18) * Math.PI * 2)) * 0.014;
      }
    } else {
      magY = 0;
    }
    a.mag.visible = magVisible;
    a.mag.position.set(a.magBase.x, a.magBase.y + magY, a.magBase.z + magZ);
    a.mag.rotation.set(magRot, 0, magRot * 0.35);

    // 空仓时枪机已停在后方：插匣后只需再轻拉一点再释放
    const pullStart = this.akReloadWasLocked ? 0.9 : 0;
    let pull = pullStart;
    if (t >= 1.12 && t < 1.4) {
      pull = pullStart + (1 - pullStart) * easeInOut((t - 1.12) / 0.28);
    } else if (t >= 1.4 && t < 1.53) {
      pull = 1 - easeOut((t - 1.4) / 0.13);
    }
    a.setCharge(pull);

    if (t >= 0.95 && !this.audioFlags.inserted) {
      this.audioFlags.inserted = true;
      if (this.onReloadInsert) this.onReloadInsert();
    }
    if (this.audio) {
      if (t > 0.04 && !this.audioFlags.magOut) {
        this.audioFlags.magOut = true;
        this.audio.magOut();
      }
      if (t > 0.9 && !this.audioFlags.magIn) {
        this.audioFlags.magIn = true;
        this.audio.magIn();
      }
      if (t > 1.0 && !this.audioFlags.magSeat) {
        this.audioFlags.magSeat = true;
        this.audio.magSeat();
      }
      if (t > 1.12 && !this.audioFlags.chargePull) {
        this.audioFlags.chargePull = true;
        this.audio.chargePull();
      }
      if (t > 1.47 && !this.audioFlags.chargeRelease) {
        this.audioFlags.chargeRelease = true;
        this.audio.chargeRelease();
      }
    }

    if (t < 0.44) this.reloadStage = '退弹匣';
    else if (t < 1.1) this.reloadStage = '插入新弹匣';
    else if (t < 1.56) this.reloadStage = '拉机柄';
    else this.reloadStage = '回位';

    if (p >= 1) {
      this.mode = 'idle';
      this.reloadProgress = 1;
      this.reloadStage = '';
      this.akLocked = false;
      this.akReloadWasLocked = false;
      a.mag.visible = true;
      a.mag.position.copy(a.magBase);
      a.mag.rotation.set(0, 0, 0);
      a.setCharge(0);
      if (this.onReloadEnd) this.onReloadEnd();
    }
  }

  _updateInspect(dt) {
    this.inspectT += dt;
    const p = clamp(this.inspectT / (this.active === 'ak' ? AK_INSPECT_DUR : INSPECT_DUR), 0, 1);
    if (p >= 1) {
      this.mode = 'idle';
      this.inspectT = 0;
      if (this.onInspectEnd) this.onInspectEnd();
    }
  }

  _updateBolt(dt) {
    this.boltT += dt;
    const t = this.boltT;
    const s = this.sniper;
    if (!s) {
      this.mode = 'idle';
      this.bolt = false;
      return;
    }

    let lift = 0;
    let pull = 0;
    if (t < 0.16) {
      lift = 0.785 * easeOut(t / 0.16);
    } else if (t < 0.34) {
      lift = 0.785;
      pull = 0.1 * easeInOut((t - 0.16) / 0.18);
    } else if (this.boltHoldOpen) {
      lift = 0.785;
      pull = 0.1;
    } else if (t < 0.64) {
      lift = 0.785;
      pull = 0.1 * (1 - easeInOut((t - 0.34) / 0.3));
    } else if (t < 0.82) {
      lift = 0.785 * (1 - easeInOut((t - 0.64) / 0.18));
      pull = 0;
    }
    s.setBolt(lift, pull);

    if (t >= 0.2 && !this.boltEjected) {
      this.boltEjected = true;
      s.ejectShell();
      if (this.audio) this.audio.boltSlide();
    }
    if (!this.boltHoldOpen && t >= 0.64 && !this.boltLockSound) {
      this.boltLockSound = true;
      if (this.audio) this.audio.boltLock();
    }

    if (t >= BOLT_DUR) {
      this.mode = 'idle';
      this.bolt = false;
      this.boltT = 0;
      this.boltLocked = this.boltHoldOpen;
      s.setBolt(0, this.boltHoldOpen ? 0.1 : 0);
      this.boltHoldOpen = false;
      if (this.onBoltEnd) this.onBoltEnd({ locked: this.boltLocked });
    }
  }

  update(dt, input = {}) {
    this.time += dt;
    const move = clamp(input.moveAmount || 0, 0, 1);
    const phase = input.bobPhase || 0;

    if (this.scopeExitLock > 0) this.scopeExitLock = Math.max(0, this.scopeExitLock - dt);

    // 切枪：前半段放下，中点换武器，后半段抬起
    if (this.switching) {
      this.switching.t += dt;
      const half = SWITCH_DUR / 2;
      if (!this.switching.half && this.switching.t >= half) {
        this.switching.half = true;
        this.active = this.switching.to;
        this.ads = 0;
        this.recoilPitch = 0;
        this.recoilBack = 0;
        this.recoilRoll = 0;
      }
      if (this.switching.t >= SWITCH_DUR) {
        const to = this.switching.to;
        this.switching = null;
        if (this.onSwitchEnd) this.onSwitchEnd(to);
      }
    }

    const aiming = this.aimHeld && (this.mode === 'idle' || this.mode === 'bolt') && !this.switching;
    if (aiming && !this._aimingLast && this.active === 'sniper' && this.audio) this.audio.scopeIn();
    if (!aiming && this._aimingLast && this.active === 'sniper' && this.ads > 0.2) {
      this.scopeExitLock = SCOPE_EXIT_LOCK;
    }
    this._aimingLast = aiming;
    const adsSpeed = this.switching ? 26 : (this.active === 'sniper' ? 12 : this.active === 'ak' ? 11 : 13);
    this.ads = damp(this.ads, aiming ? 1 : 0, adsSpeed, dt);

    this.swayX = damp(this.swayX, 0, 7.0, dt);
    this.swayY = damp(this.swayY, 0, 7.0, dt);
    this.recoilPitch = damp(this.recoilPitch, 0, 13, dt);
    this.recoilBack = damp(this.recoilBack, 0, 15, dt);
    this.recoilRoll = damp(this.recoilRoll, 0, 12, dt);
    this.slideKick = damp(this.slideKick, 0, 26, dt);
    this.slideLockBlend = damp(this.slideLockBlend, this.slideLocked ? 1 : 0, 22, dt);

    if (this.mode === 'reload') {
      if (this.active === 'sniper') this._updateSniperReload(dt);
      else if (this.active === 'ak') this._updateAkReload(dt);
      else this._updatePistolReload(dt);
    }
    if (this.mode === 'inspect') this._updateInspect(dt);
    if (this.mode === 'bolt') this._updateBolt(dt);

    let switchDrop = 0;
    if (this.switching) {
      const half = SWITCH_DUR / 2;
      const t = this.switching.t;
      switchDrop = t < half ? easeIn(t / half) : 1 - easeOut((t - half) / half);
    }

    if (this.active === 'pistol') this._applyPistol(move, phase, switchDrop);
    else if (this.active === 'sniper') this._applySniper(move, phase, switchDrop);
    else this._applyAk(move, phase, switchDrop);

    // 手枪套筒状态（只有手枪场景会用到）
    const slideZ = this.slideLockBlend * 0.034 + this.slideKick * 0.03 + this.reloadSlideExtra;
    this.weapon.slide.position.z = slideZ;

    // 开镜时隐藏狙击枪模型，避免枪身穿过镜筒视野
    if (this.sniper) {
      this.sniper.gun.visible = !(this.active === 'sniper' && this.ads > 0.8 && !this.switching);
    }
  }

  _applyPistol(move, phase, switchDrop) {
    const ads = this.ads;
    let px = lerp(PISTOL_HIP_POS.x, PISTOL_ADS_POS.x, ads);
    let py = lerp(PISTOL_HIP_POS.y, PISTOL_ADS_POS.y, ads);
    let pz = lerp(PISTOL_HIP_POS.z, PISTOL_ADS_POS.z, ads);
    let rx = lerp(PISTOL_HIP_ROT.x, PISTOL_ADS_ROT.x, ads);
    let ry = lerp(PISTOL_HIP_ROT.y, PISTOL_ADS_ROT.y, ads);
    let rz = lerp(PISTOL_HIP_ROT.z, PISTOL_ADS_ROT.z, ads);

    const idle = 1 - ads * 0.8;
    const walk = 1 - ads * 0.85;
    const t = this.time;

    px += Math.sin(t * 0.92) * 0.0018 * idle;
    py += Math.sin(t * 1.34) * 0.0024 * idle;
    rx += Math.sin(t * 1.12) * 0.0022 * idle;
    rz += Math.sin(t * 0.73) * 0.0036 * idle;

    px += Math.sin(phase) * 0.017 * move * walk;
    py += Math.sin(phase * 2) * 0.0065 * move * walk;
    rx += Math.cos(phase * 2) * 0.007 * move * walk;
    rz += Math.sin(phase) * 0.011 * move * walk;

    px += this.swayX * 0.62;
    py -= this.swayY * 0.4;
    ry += this.swayX * 1.35;
    rx += this.swayY * 1.1;

    pz += this.recoilBack;
    rx += this.recoilPitch;
    rz += this.recoilRoll;

    let env = 0;
    if (this.mode === 'reload') {
      const tRel = this.reloadT;
      if (tRel < 0.3) env = smooth(tRel / 0.3);
      else if (tRel < 1.5) env = 1;
      else env = 1 - smooth((tRel - 1.5) / 0.35);
      px -= 0.082 * env;
      py += 0.038 * env;
      pz += 0.02 * env;
      rx += 0.12 * env;
      ry -= 0.07 * env;
      rz -= 0.34 * env;
    }

    if (this.mode === 'inspect') {
      const p = clamp(this.inspectT / INSPECT_DUR, 0, 1);
      const envIn = smooth(clamp(p / 0.16, 0, 1));
      const envOut = 1 - smooth(clamp((p - 0.82) / 0.18, 0, 1));
      const e = Math.min(envIn, envOut);
      let turn;
      if (p < 0.35) turn = 0.25 * easeInOut(clamp((p - 0.14) / 0.21, 0, 1));
      else if (p < 0.52) turn = 0.25 + 0.03 * smooth(clamp((p - 0.35) / 0.17, 0, 1));
      else turn = 0.28 + 0.72 * easeInOut(clamp((p - 0.52) / 0.3, 0, 1));
      px = lerp(px, 0.02, e);
      py = lerp(py, -0.06, e);
      pz = lerp(pz, -0.42, e);
      rx += (-0.1 + Math.sin(p * Math.PI) * 0.04) * e;
      ry += turn * Math.PI * 2 + 0.1 * e;
      rz += 0.06 * e;
    }

    py -= switchDrop * 0.42;
    rx += switchDrop * 0.5;
    pz += switchDrop * 0.04;

    const gun = this.weapon.gun;
    gun.position.set(px, py, pz);
    gun.rotation.set(rx, ry, rz);
  }

  _applySniper(move, phase, switchDrop) {
    const ads = this.ads;
    let px = lerp(SNIPER_HIP_POS.x, SNIPER_ADS_POS.x, ads);
    let py = lerp(SNIPER_HIP_POS.y, SNIPER_ADS_POS.y, ads);
    let pz = lerp(SNIPER_HIP_POS.z, SNIPER_ADS_POS.z, ads);
    let rx = lerp(SNIPER_HIP_ROT.x, SNIPER_ADS_ROT.x, ads);
    let ry = lerp(SNIPER_HIP_ROT.y, SNIPER_ADS_ROT.y, ads);
    let rz = lerp(SNIPER_HIP_ROT.z, SNIPER_ADS_ROT.z, ads);

    const idle = 1 - ads * 0.82;
    const walk = 1 - ads * 0.85;
    const t = this.time;

    // 重枪的呼吸/待机比手枪更慢、更小
    px += Math.sin(t * 0.72) * 0.0022 * idle;
    py += Math.sin(t * 1.02) * 0.0030 * idle;
    rx += Math.sin(t * 0.88) * 0.0020 * idle;
    rz += Math.sin(t * 0.61) * 0.0033 * idle;

    px += Math.sin(phase) * 0.014 * move * walk;
    py += Math.sin(phase * 2) * 0.0068 * move * walk;
    rx += Math.cos(phase * 2) * 0.0065 * move * walk;
    rz += Math.sin(phase) * 0.012 * move * walk;

    px += this.swayX * 0.55;
    py -= this.swayY * 0.35;
    ry += this.swayX * 0.9;
    rx += this.swayY * 0.85;

    pz += this.recoilBack;
    rx += this.recoilPitch;
    rz += this.recoilRoll;

    // 拉栓时枪身稍微侧倾，让右侧拉栓柄进入视野
    if (this.mode === 'bolt') {
      const envBolt = smooth(clamp(this.boltT / 0.14, 0, 1))
        * (1 - smooth(clamp((this.boltT - 0.86) / 0.22, 0, 1)));
      rz += envBolt * 0.6;
      py += envBolt * 0.035;
      px -= envBolt * 0.022;
      ry -= envBolt * 0.06;
    }

    let env = 0;
    if (this.mode === 'reload') {
      const tRel = this.reloadT;
      if (tRel < 0.3) env = smooth(tRel / 0.3);
      else if (tRel < 2.0) env = 1;
      else env = 1 - smooth((tRel - 2.0) / 0.36);
      px -= 0.075 * env;
      py += 0.048 * env;
      pz += 0.02 * env;
      rx += 0.11 * env;
      ry -= 0.08 * env;
      rz -= 0.42 * env;
    }

    if (this.mode === 'inspect') {
      const p = clamp(this.inspectT / INSPECT_DUR, 0, 1);
      const envIn = smooth(clamp(p / 0.16, 0, 1));
      const envOut = 1 - smooth(clamp((p - 0.82) / 0.18, 0, 1));
      const e = Math.min(envIn, envOut);
      let turn;
      if (p < 0.35) turn = 0.25 * easeInOut(clamp((p - 0.14) / 0.21, 0, 1));
      else if (p < 0.52) turn = 0.25 + 0.03 * smooth(clamp((p - 0.35) / 0.17, 0, 1));
      else turn = 0.28 + 0.72 * easeInOut(clamp((p - 0.52) / 0.3, 0, 1));
      px = lerp(px, 0.02, e);
      py = lerp(py, -0.15, e);
      pz = lerp(pz, -0.58, e);
      rx += (-0.08 + Math.sin(p * Math.PI) * 0.04) * e;
      ry += turn * Math.PI * 2 + 0.1 * e;
      rz += 0.05 * e;
    }

    py -= switchDrop * 0.42;
    rx += switchDrop * 0.5;
    pz += switchDrop * 0.04;

    const gun = this.sniper.gun;
    gun.position.set(px, py, pz);
    gun.rotation.set(rx, ry, rz);
  }

  _applyAk(move, phase, switchDrop) {
    if (!this.ak) return;
    const ads = this.ads;
    let px = lerp(AK_HIP_POS.x, AK_ADS_POS.x, ads);
    let py = lerp(AK_HIP_POS.y, AK_ADS_POS.y, ads);
    let pz = lerp(AK_HIP_POS.z, AK_ADS_POS.z, ads);
    let rx = lerp(AK_HIP_ROT.x, AK_ADS_ROT.x, ads);
    let ry = lerp(AK_HIP_ROT.y, AK_ADS_ROT.y, ads);
    let rz = lerp(AK_HIP_ROT.z, AK_ADS_ROT.z, ads);

    const idle = 1 - ads * 0.8;
    const walk = 1 - ads * 0.85;
    const t = this.time;

    // 重枪的呼吸更慢、幅度更小
    px += Math.sin(t * 0.68) * 0.0022 * idle;
    py += Math.sin(t * 0.97) * 0.0032 * idle;
    rx += Math.sin(t * 0.81) * 0.0022 * idle;
    rz += Math.sin(t * 0.57) * 0.0035 * idle;

    px += Math.sin(phase) * 0.019 * move * walk;
    py += Math.sin(phase * 2) * 0.0075 * move * walk;
    rx += Math.cos(phase * 2) * 0.007 * move * walk;
    rz += Math.sin(phase) * 0.013 * move * walk;

    px += this.swayX * 0.55;
    py -= this.swayY * 0.35;
    ry += this.swayX * 1.0;
    rx += this.swayY * 0.9;

    pz += this.recoilBack;
    rx += this.recoilPitch;
    rz += this.recoilRoll;

    let env = 0;
    if (this.mode === 'reload') {
      const tRel = this.reloadT;
      if (tRel < 0.3) env = smooth(tRel / 0.3);
      else if (tRel < 2.1) env = 1;
      else env = 1 - smooth((tRel - 2.1) / 0.4);
      px -= 0.07 * env;
      py += 0.055 * env;
      pz += 0.03 * env;
      rx += 0.1 * env;
      ry -= 0.1 * env;
      rz -= 0.44 * env;
    }

    if (this.mode === 'inspect') {
      const p = clamp(this.inspectT / AK_INSPECT_DUR, 0, 1);
      const envIn = smooth(clamp(p / 0.16, 0, 1));
      const envOut = 1 - smooth(clamp((p - 0.82) / 0.18, 0, 1));
      const e = Math.min(envIn, envOut);
      let turn;
      if (p < 0.36) turn = 0.22 * easeInOut(clamp((p - 0.14) / 0.22, 0, 1));
      else if (p < 0.52) turn = 0.22 + 0.03 * smooth(clamp((p - 0.36) / 0.16, 0, 1));
      else turn = 0.25 + 0.75 * easeInOut(clamp((p - 0.52) / 0.3, 0, 1));
      px = lerp(px, 0.015, e);
      py = lerp(py, -0.16, e);
      pz = lerp(pz, -0.56, e);
      rx += (-0.08 + Math.sin(p * Math.PI) * 0.05) * e;
      ry += turn * Math.PI * 2 + 0.08 * e;
      rz += 0.05 * e;
    }

    py -= switchDrop * 0.48;
    rx += switchDrop * 0.5;
    pz += switchDrop * 0.04;

    const gun = this.ak.gun;
    gun.position.set(px, py, pz);
    gun.rotation.set(rx, ry, rz);
  }
}
