import { rand } from './utils.js';

/**
 * 全部用 WebAudio 合成，无外部音频文件。
 * AudioContext 必须在用户手势（点击难度卡）后初始化。
 */
export class RangeAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.ready = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);

    const len = Math.floor(this.ctx.sampleRate * 1.2);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.ready = true;
  }

  _burst({ dur = 0.08, freq = 1600, q = 0.8, type = 'bandpass', gain = 0.4, rate = 1, delay = 0, attack = 0.001 }) {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = rate;

    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.03);
  }

  _tone({ freq = 200, end = 60, dur = 0.2, gain = 0.3, type = 'sine', delay = 0, attack = 0.002 }) {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(end, 1), t0 + dur);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(env);
    env.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  shot() {
    if (!this.ready) return;
    const p = rand(0.93, 1.07);
    this._burst({ dur: 0.085, freq: 1700 * p, q: 0.55, gain: 0.62, rate: p });
    this._burst({ dur: 0.045, freq: 5400 * p, q: 1.1, gain: 0.3, rate: p });
    this._burst({ dur: 0.3, freq: 700, q: 0.4, gain: 0.1, type: 'lowpass', rate: 0.9, delay: 0.01 });
    this._tone({ freq: 118 * p, end: 36, dur: 0.15, gain: 0.55 });
    this._tone({ freq: 240 * p, end: 90, dur: 0.08, gain: 0.2, type: 'triangle' });
  }

  sniperShot() {
    if (!this.ready) return;
    const p = rand(0.94, 1.06);
    // 更低的基频 + 更长的低频尾巴，和手枪的短促爆裂区分开
    this._burst({ dur: 0.12, freq: 1250 * p, q: 0.5, gain: 0.8, rate: 0.82 * p });
    this._burst({ dur: 0.05, freq: 4200 * p, q: 1.2, gain: 0.26, rate: 0.9 });
    this._burst({ dur: 0.95, freq: 320, q: 0.35, gain: 0.16, type: 'lowpass', rate: 0.6, delay: 0.02 });
    this._tone({ freq: 76 * p, end: 24, dur: 0.42, gain: 0.72 });
    this._tone({ freq: 150 * p, end: 54, dur: 0.24, gain: 0.22, type: 'triangle' });
    this._tone({ freq: 38, end: 22, dur: 0.7, gain: 0.18 });
  }

  akShot() {
    if (!this.ready) return;
    const p = rand(0.96, 1.04);
    // 比手枪更沉、更炸：更低的中频 + 更长一点的低频尾巴；音高随机避免连发糊成噪音
    this._burst({ dur: 0.14, freq: 1100 * p, q: 0.5, gain: 0.88, rate: 0.7 * p });
    this._burst({ dur: 0.06, freq: 3600 * p, q: 1.05, gain: 0.3, rate: 0.85 * p });
    this._burst({ dur: 0.4, freq: 300, q: 0.35, gain: 0.18, type: 'lowpass', rate: 0.55, delay: 0.012 });
    this._tone({ freq: 64 * p, end: 25, dur: 0.26, gain: 0.65 });
    this._tone({ freq: 138 * p, end: 48, dur: 0.12, gain: 0.2, type: 'triangle' });
    this._tone({ freq: 34, end: 20, dur: 0.34, gain: 0.16 });
  }

  shellEject() {
    // 7.62 铜壳落地/磕碰的一声轻响，音量刻意压低
    this._burst({ dur: 0.03, freq: 5200, q: 1.8, gain: 0.04, type: 'highpass', delay: 0.12 });
    this._tone({ freq: 2600, end: 1900, dur: 0.045, gain: 0.018, type: 'square', delay: 0.13 });
  }

  chargePull() {
    // 拉机柄后拉：金属滑轨 + 到位轻撞
    this._burst({ dur: 0.14, freq: 2400, q: 0.8, gain: 0.16, type: 'highpass' });
    this._burst({ dur: 0.05, freq: 1100, q: 1.3, gain: 0.14, delay: 0.12 });
    this._tone({ freq: 1200, end: 380, dur: 0.05, gain: 0.05, type: 'square', delay: 0.13 });
  }

  chargeRelease() {
    // 拉机柄释放回位：清脆的金属"咔"
    this._burst({ dur: 0.03, freq: 5400, q: 1.5, gain: 0.22, type: 'highpass' });
    this._tone({ freq: 1600, end: 650, dur: 0.05, gain: 0.08, type: 'square' });
    this._burst({ dur: 0.06, freq: 760, q: 1.1, gain: 0.12, delay: 0.03 });
  }

  boltSlide() {
    // 金属滑轨：高频摩擦 + 后端轻撞
    this._burst({ dur: 0.16, freq: 2600, q: 0.8, gain: 0.16, type: 'highpass' });
    this._burst({ dur: 0.08, freq: 1100, q: 1.2, gain: 0.15, delay: 0.1 });
    this._tone({ freq: 900, end: 300, dur: 0.06, gain: 0.06, type: 'square', delay: 0.14 });
  }

  boltLock() {
    // 闭锁咔
    this._burst({ dur: 0.03, freq: 5200, q: 1.4, gain: 0.24, type: 'highpass' });
    this._tone({ freq: 1500, end: 600, dur: 0.045, gain: 0.09, type: 'square' });
    this._burst({ dur: 0.05, freq: 700, q: 1.2, gain: 0.14, delay: 0.04 });
  }

  scopeIn() {
    // 轻布料 / 金属摩擦
    this._burst({ dur: 0.18, freq: 1700, q: 0.5, gain: 0.05, type: 'bandpass' });
    this._burst({ dur: 0.05, freq: 3400, q: 1.1, gain: 0.06, delay: 0.12 });
    this._tone({ freq: 420, end: 260, dur: 0.07, gain: 0.025, type: 'triangle', delay: 0.13 });
  }

  heartbeat() {
    // 两下很轻的心跳
    this._tone({ freq: 56, end: 38, dur: 0.12, gain: 0.16 });
    this._tone({ freq: 50, end: 34, dur: 0.1, gain: 0.1, delay: 0.16 });
  }

  switchWeapon() {
    this._burst({ dur: 0.1, freq: 1900, q: 0.7, gain: 0.08, type: 'bandpass' });
    this._tone({ freq: 260, end: 150, dur: 0.06, gain: 0.05, type: 'triangle', delay: 0.08 });
  }

  dry() {
    this._burst({ dur: 0.018, freq: 3800, q: 2, gain: 0.22, type: 'highpass' });
    this._tone({ freq: 1900, end: 900, dur: 0.03, gain: 0.05, type: 'square' });
  }

  empty() {
    this._burst({ dur: 0.02, freq: 3200, q: 1.6, gain: 0.28, type: 'highpass' });
    this._tone({ freq: 1400, end: 700, dur: 0.05, gain: 0.08, type: 'square' });
    this._tone({ freq: 2600, end: 1800, dur: 0.04, gain: 0.04 });
  }

  magOut() {
    this._burst({ dur: 0.13, freq: 2600, q: 0.9, gain: 0.16, type: 'highpass' });
    this._burst({ dur: 0.035, freq: 900, q: 1.4, gain: 0.18, delay: 0.14 });
    this._tone({ freq: 300, end: 120, dur: 0.09, gain: 0.1, type: 'triangle', delay: 0.14 });
  }

  magIn() {
    this._burst({ dur: 0.06, freq: 1100, q: 0.8, gain: 0.24 });
    this._tone({ freq: 170, end: 70, dur: 0.11, gain: 0.28 });
    this._tone({ freq: 850, end: 500, dur: 0.03, gain: 0.06, type: 'square', delay: 0.02 });
  }

  magSeat() {
    // 弹匣到位的第二段"咔哒"：更闷、更短
    this._burst({ dur: 0.035, freq: 1300, q: 1.2, gain: 0.2 });
    this._tone({ freq: 220, end: 90, dur: 0.08, gain: 0.22 });
    this._burst({ dur: 0.03, freq: 900, q: 1.4, gain: 0.16, delay: 0.08 });
    this._tone({ freq: 300, end: 120, dur: 0.05, gain: 0.1, type: 'square', delay: 0.08 });
  }

  slide() {
    this._burst({ dur: 0.1, freq: 3300, q: 0.7, gain: 0.2, type: 'highpass' });
    this._burst({ dur: 0.04, freq: 1800, q: 1.5, gain: 0.22, delay: 0.16 });
    this._tone({ freq: 1200, end: 400, dur: 0.05, gain: 0.08, type: 'square', delay: 0.16 });
  }

  hitPaper() {
    this._burst({ dur: 0.07, freq: 460, q: 0.5, gain: 0.3, type: 'lowpass' });
    this._tone({ freq: 190, end: 105, dur: 0.1, gain: 0.16 });
  }

  hitSteel() {
    const p = rand(0.94, 1.06);
    this._tone({ freq: 2050 * p, end: 1780 * p, dur: 0.42, gain: 0.16 });
    this._tone({ freq: 3120 * p, end: 2700 * p, dur: 0.26, gain: 0.08 });
    this._tone({ freq: 4300 * p, end: 3900 * p, dur: 0.14, gain: 0.035 });
    this._burst({ dur: 0.02, freq: 6000, q: 1, gain: 0.1, type: 'highpass' });
  }

  ui() {
    this._tone({ freq: 720, end: 540, dur: 0.05, gain: 0.035, type: 'triangle' });
  }
}
