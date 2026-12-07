import { formatTime } from './utils.js';

const $ = (id) => document.getElementById(id);

export class HUD {
  constructor() {
    this.el = {
      hud: $('hud'),
      start: $('start-screen'),
      result: $('result-screen'),
      pause: $('pause-screen'),
      crosshair: $('crosshair'),
      hitmarker: $('hitmarker'),
      floaters: $('floaters'),
      score: $('score'),
      combo: $('combo'),
      timer: $('timer'),
      timerLabel: document.querySelector('#hud-timer .hud-label'),
      diffTag: $('diff-tag'),
      accuracy: $('accuracy'),
      reaction: $('reaction'),
      ammoMag: $('ammo-mag'),
      ammoReserve: $('ammo-reserve'),
      weaponName: $('weapon-name'),
      weaponCn: $('weapon-cn'),
      ammoType: $('ammo-type'),
      breathWrap: $('breath-wrap'),
      breathBar: $('breath-bar'),
      breathNote: $('breath-note'),
      boltTag: $('bolt-tag'),
      prompt: $('prompt'),
      lockHint: $('lock-hint'),
      reloadWrap: $('reload-wrap'),
      reloadBar: $('reload-bar'),
      reloadPct: $('reload-pct'),
      reloadStage: $('reload-stage'),
      resultCard: document.querySelector('#result-screen .result-card'),
      resultEyebrow: $('result-eyebrow'),
      grade: $('grade'),
      resultTitle: $('result-title'),
      resultSub: $('result-sub'),
      rScore: $('r-score'),
      rAcc: $('r-acc'),
      rReact: $('r-react'),
      rCombo: $('r-combo'),
      rHits: $('r-hits'),
      rTime: $('r-time'),
      rDist: $('r-dist'),
    };
    this.cache = {};
    this.hitTimer = 0;
    this.scoped = false;
    this.faceMode = 'paper';
    this.ringsVisible = true;
    this.photoAvailable = false;
    this.photoCount = 0;
    this.targetLoading = true;

    document.querySelectorAll('.diff-card').forEach((card) => {
      card.addEventListener('click', () => {
        if (this.onStart) this.onStart(card.dataset.diff);
      });
    });
    $('btn-replay').addEventListener('click', () => this.onReplay && this.onReplay());
    $('btn-menu').addEventListener('click', () => this.onMenu && this.onMenu());
    $('btn-resume').addEventListener('click', () => this.onResume && this.onResume());
    $('btn-end').addEventListener('click', () => this.onEnd && this.onEnd());
    $('btn-switch').addEventListener('click', () => this.onSwitch && this.onSwitch());

    // 靶面切换（开始界面与暂停面板共用）
    this.faceBtns = Array.from(document.querySelectorAll('.face-btn'));
    this.ringBtns = Array.from(document.querySelectorAll('.rings-toggle'));
    this.photoHints = Array.from(document.querySelectorAll('[data-photo-hint]'));
    for (const btn of this.faceBtns) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.face;
        if (mode === 'photo' && !this.photoAvailable) return;
        this._saveSetting('range.faceMode', mode);
        this.setTargetOptions({ faceMode: mode });
        if (this.onFaceMode) this.onFaceMode(mode);
      });
    }
    for (const btn of this.ringBtns) {
      btn.addEventListener('click', () => {
        const next = !this.ringsVisible;
        this._saveSetting('range.rings', next ? '1' : '0');
        this.setTargetOptions({ ringsVisible: next });
        if (this.onRings) this.onRings(next);
      });
    }
    this._syncTargetUI();
  }

  _saveSetting(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* 隐私模式等环境忽略 */ }
  }

  /** 更新靶面选项状态；只传需要修改的字段。 */
  setTargetOptions({ faceMode, ringsVisible, photoAvailable, photoCount, loading } = {}) {
    if (faceMode !== undefined) this.faceMode = faceMode === 'photo' ? 'photo' : 'paper';
    if (ringsVisible !== undefined) this.ringsVisible = !!ringsVisible;
    if (photoAvailable !== undefined) this.photoAvailable = !!photoAvailable;
    if (photoCount !== undefined) this.photoCount = photoCount;
    if (loading !== undefined) this.targetLoading = !!loading;
    this._syncTargetUI();
  }

  _syncTargetUI() {
    for (const btn of this.faceBtns) {
      const active = btn.dataset.face === this.faceMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      if (btn.dataset.face === 'photo') {
        btn.disabled = !this.photoAvailable;
        btn.title = this.photoAvailable ? '' : 'assets/targets 为空';
      }
    }
    for (const btn of this.ringBtns) {
      btn.classList.toggle('active', this.ringsVisible);
      btn.setAttribute('aria-pressed', String(this.ringsVisible));
    }
    const hint = this.targetLoading
      ? '正在读取 assets/targets …'
      : this.photoAvailable
        ? `已载入 ${this.photoCount} 张照片 · 按靶位轮流分配`
        : 'assets/targets 为空，先放图片并运行 更新靶图.bat';
    for (const el of this.photoHints) {
      el.textContent = hint;
      el.classList.toggle('is-warn', !this.targetLoading && !this.photoAvailable);
    }
  }

  showStart() {
    this.el.start.classList.remove('hidden');
    this.el.result.classList.add('hidden');
    this.el.pause.classList.add('hidden');
    this.el.hud.classList.add('hidden');
    this._clearFloaters();
  }

  showGame() {
    this.el.start.classList.add('hidden');
    this.el.result.classList.add('hidden');
    this.el.pause.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    this.setPrompt('');
  }

  showPause() {
    if (!this.el.hud.classList.contains('hidden')) this.el.pause.classList.remove('hidden');
  }

  hidePause() {
    this.el.pause.classList.add('hidden');
  }

  showResult(data) {
    this.el.pause.classList.add('hidden');
    this.el.hud.classList.add('hidden');
    this.el.start.classList.add('hidden');
    this.el.result.classList.remove('hidden');
    this.el.resultCard.classList.toggle('failed', !!data.failed);

    this.el.resultEyebrow.textContent = data.failed
      ? 'MISSION FAILED / 任务失败'
      : 'TRAINING COMPLETE / 训练结束';
    this.el.resultTitle.textContent = data.failed ? '任务失败' : data.reason === 'time' ? '时间到' : '训练结束';
    this.el.resultSub.textContent = `${data.diffLabel} · 命中率 ${Math.round(data.accuracy * 100)}%` +
      (data.failed ? ' · 命中率低于 50%' : data.reason === 'time' ? ' · 限时结束' : '');

    this.el.grade.textContent = data.grade;
    this.el.grade.className = `grade grade-${data.grade}`;
    this.el.rScore.textContent = String(data.score);
    this.el.rAcc.textContent = `${Math.round(data.accuracy * 100)}%`;
    this.el.rReact.textContent = data.avgReaction > 0 ? `${data.avgReaction.toFixed(2)}s` : '—';
    this.el.rCombo.textContent = String(data.bestCombo);
    this.el.rHits.textContent = `${data.hits} / ${data.shots}`;
    this.el.rDist.textContent = data.maxHitDistance > 0 ? `${data.maxHitDistance.toFixed(1)} m` : '—';
    this.el.rTime.textContent = data.timeUsed >= 60
      ? `${Math.floor(data.timeUsed / 60)}分${Math.round(data.timeUsed % 60)}秒`
      : `${Math.round(data.timeUsed)}秒`;
    this.setBolt(null);
    this.setBreath(false, 1, false);
    this.setScope(false);
  }

  setDifficulty(label, infinite) {
    this.el.diffTag.textContent = label;
    this.el.timerLabel.textContent = infinite ? '自由训练' : '剩余时间';
  }

  setScore(score, combo) {
    if (this.cache.score !== score) {
      this.cache.score = score;
      this.el.score.textContent = String(score);
    }
    if (this.cache.combo !== combo) {
      this.cache.combo = combo;
      this.el.combo.textContent = `连击 ×${combo}`;
      this.el.combo.style.opacity = combo >= 3 ? '1' : '0.7';
    }
  }

  setAccuracy(acc) {
    const text = `${Math.round(acc * 100)}%`;
    if (this.cache.acc !== text) {
      this.cache.acc = text;
      this.el.accuracy.textContent = text;
    }
  }

  setReaction(sec) {
    const text = sec > 0 ? `${sec.toFixed(2)}s` : '—';
    if (this.cache.reaction !== text) {
      this.cache.reaction = text;
      this.el.reaction.textContent = text;
    }
  }

  setTimer(sec, infinite) {
    const text = infinite ? '∞' : formatTime(sec);
    if (this.cache.timer !== text) {
      this.cache.timer = text;
      this.el.timer.textContent = text;
    }
    this.el.timer.classList.toggle('warn', !infinite && sec <= 10);
  }

  setAmmo(mag, reserve, locked) {
    const res = reserve === Infinity ? '∞' : String(reserve);
    const key = `${mag}/${res}/${locked}`;
    if (this.cache.ammo === key) return;
    this.cache.ammo = key;
    this.el.ammoMag.textContent = String(mag);
    this.el.ammoReserve.textContent = res;
    this.el.ammoMag.classList.toggle('empty', mag === 0);
    this.el.ammoMag.classList.toggle('low', mag > 0 && mag <= 3);
  }

  setWeapon(key) {
    if (this.cache.weapon === key) return;
    this.cache.weapon = key;
    const sniper = key === 'sniper';
    const ak = key === 'ak';
    this.el.weaponName.textContent = ak ? 'AK-47' : sniper ? 'M-24' : 'SR-9';
    this.el.weaponCn.textContent = ak ? '突击步枪' : sniper ? '狙击枪' : '手枪';
    this.el.ammoType.textContent = ak
      ? '7.62×39mm · 弹匣 / 备弹'
      : sniper
        ? '7.62×51mm · 弹匣 / 备弹'
        : '9×19mm · 弹匣 / 备弹';
  }

  setScope(on) {
    const active = !!on;
    if (this.scoped === active) return;
    this.scoped = active;
    this.el.hud.classList.toggle('scoped', active);
    this.el.crosshair.classList.toggle('hidden', active);
    if (!active) this.setBreath(false, 1, false);
  }

  setBreath(visible, ratio = 1, cooldown = false) {
    const show = !!visible;
    if (!show) {
      if (!this.el.breathWrap.classList.contains('hidden')) this.el.breathWrap.classList.add('hidden');
      return;
    }
    this.el.breathWrap.classList.remove('hidden');
    const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
    this.el.breathBar.style.width = `${pct}%`;
    this.el.breathBar.classList.toggle('cooldown', !!cooldown);
    this.el.breathNote.textContent = cooldown ? '恢复中' : 'Shift 屏息';
  }

  setBolt(text) {
    const show = !!text;
    if (this.cache.bolt === text) return;
    this.cache.bolt = text;
    if (show) {
      this.el.boltTag.textContent = text;
      this.el.boltTag.classList.remove('hidden');
    } else {
      this.el.boltTag.classList.add('hidden');
    }
  }

  setSpread(px) {
    this.el.crosshair.style.setProperty('--gap', `${Math.max(4, Math.min(85, px)).toFixed(1)}px`);
  }

  setReload(progress, stage) {
    if (progress == null) {
      if (!this.el.reloadWrap.classList.contains('hidden')) this.el.reloadWrap.classList.add('hidden');
      return;
    }
    this.el.reloadWrap.classList.remove('hidden');
    const pct = Math.round(progress * 100);
    this.el.reloadBar.style.width = `${pct}%`;
    this.el.reloadPct.textContent = `${pct}%`;
    this.el.reloadStage.textContent = stage || '';
  }

  setLockHint(visible) {
    if (this.el.lockHint.classList.contains('hidden') === !visible) return;
    this.el.lockHint.classList.toggle('hidden', !visible);
  }

  setPrompt(text) {
    if (!text) {
      if (!this.el.prompt.classList.contains('hidden')) {
        this.el.prompt.classList.add('hidden');
      }
      this.cache.prompt = '';
      return;
    }
    if (this.cache.prompt === text) return;
    this.cache.prompt = text;
    this.el.prompt.textContent = text;
    this.el.prompt.classList.remove('hidden');
  }

  hit(bull) {
    const el = this.el.hitmarker;
    el.classList.remove('show', 'bull');
    void el.offsetWidth;
    el.classList.add('show');
    if (bull) el.classList.add('bull');
    clearTimeout(this.hitTimer);
    this.hitTimer = setTimeout(() => el.classList.remove('show', 'bull'), 220);
  }

  floater(text, x, y, bull) {
    const el = document.createElement('div');
    el.className = bull ? 'floater bull' : 'floater';
    el.textContent = text;
    const cx = Math.max(40, Math.min(window.innerWidth - 40, x));
    const cy = Math.max(50, Math.min(window.innerHeight - 50, y));
    el.style.left = `${cx}px`;
    el.style.top = `${cy}px`;
    this.el.floaters.appendChild(el);
    const anim = el.animate(
      [
        { opacity: 0, transform: 'translate(-50%, -30%) scale(0.8)' },
        { opacity: 1, transform: 'translate(-50%, -55%) scale(1.06)', offset: 0.16 },
        { opacity: 0, transform: 'translate(-50%, -130%) scale(1)', offset: 1 },
      ],
      { duration: 900, easing: 'cubic-bezier(.2,.8,.3,1)' }
    );
    anim.onfinish = () => el.remove();
  }

  resetRun() {
    this.cache = {};
    this.el.score.textContent = '0';
    this.el.combo.textContent = '连击 ×0';
    this.el.accuracy.textContent = '100%';
    this.el.reaction.textContent = '—';
    this.setReload(null);
    this.setPrompt('');
    this.setSpread(9);
    this.setBolt(null);
    this.setBreath(false, 1, false);
    this.setScope(false);
    this._clearFloaters();
  }

  _clearFloaters() {
    while (this.el.floaters.firstChild) this.el.floaters.firstChild.remove();
  }
}
