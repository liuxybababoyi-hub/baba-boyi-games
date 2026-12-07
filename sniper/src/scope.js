import { clamp } from './utils.js';

/**
 * 全屏 2D 遮罩：黑色矩形 + destination-out 挖圆，形成真正的镜筒视野。
 * 主 WebGL 画面不被裁剪（避免 border-radius 的锯齿），只有圆外的 2D 层被涂黑。
 * 分划、暗角都画在同一张 canvas 上，线宽按 devicePixelRatio 对齐到物理像素。
 */
export class Scope {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 0;
    this.height = 0;
    this.radius = 0;
    this.blend = 0;
    this.visible = false;
    this._lastBlend = -1;
    this._lastKey = '';
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.max(1, Math.round(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.height * this.dpr));
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    // 直径约屏幕高度的 62%
    this.radius = this.canvas.height * 0.31;
    this._lastBlend = -1;
    this._lastKey = '';
  }

  /**
   * blend: 0 = 完全收起，1 = 完全开镜。只在变化明显时重绘，静止开镜不产生额外开销。
   */
  update(blend) {
    const b = clamp(blend, 0, 1);
    this.blend = b;
    this.visible = b > 0.002;
    const key = `${this.canvas.width}x${this.canvas.height}:${this.dpr}`;
    if (!this.visible) {
      if (this._lastBlend !== 0 || this._lastKey !== key) {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.canvas.style.display = 'none';
        this._lastBlend = 0;
        this._lastKey = key;
      }
      return;
    }
    this.canvas.style.display = 'block';
    if (Math.abs(b - this._lastBlend) < 0.004 && key === this._lastKey) return;
    this._lastBlend = b;
    this._lastKey = key;
    this._draw(b);
  }

  _draw(blend) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const cx = Math.round(W / 2);
    const cy = Math.round(H / 2);
    const R = this.radius;
    const dpr = this.dpr;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);

    // 纯黑遮罩 + 挖圆
    ctx.save();
    ctx.globalAlpha = blend;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    // 挖圆必须用不透明度 1，否则过渡期间圆内会残留一层灰
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 圆内暗角：只在边缘 25% 半径范围内压暗，中心保持干净
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();
    const vignette = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(0.72, 'rgba(0,0,0,0.10)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.62)');
    ctx.globalAlpha = blend;
    ctx.fillStyle = vignette;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    ctx.restore();

    // 1.5px 镜筒内壁
    ctx.save();
    ctx.globalAlpha = blend;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
    ctx.lineWidth = Math.max(1.5, dpr * 1.2);
    ctx.beginPath();
    ctx.arc(cx, cy, R - ctx.lineWidth * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 分划随遮罩后半段出现
    const reticle = clamp((blend - 0.45) / 0.55, 0, 1);
    if (reticle > 0.01) this._drawReticle(cx, cy, R, reticle, dpr);
  }

  _drawReticle(cx, cy, R, alpha, dpr) {
    const ctx = this.ctx;
    // 坐标对齐到物理像素中心，保证 1px 线锐利
    const px = Math.round(cx) + 0.5;
    const py = Math.round(cy) + 0.5;
    const line = Math.max(1, Math.round(dpr));
    const gap = Math.max(5 * dpr, R * 0.022);
    const arm = R * 0.91;

    // 浅色分划 + 深色描边：在纸靶、深色环、亮灯带上都能看清
    const strokePath = (style, width) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(px, py - gap);
      ctx.lineTo(px, py - arm);
      ctx.moveTo(px, py + gap);
      ctx.lineTo(px, py + arm);
      ctx.moveTo(px - gap, py);
      ctx.lineTo(px - arm, py);
      ctx.moveTo(px + gap, py);
      ctx.lineTo(px + arm, py);
      ctx.stroke();
    };

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'butt';
    strokePath('rgba(0, 0, 0, 0.78)', line * 3);
    strokePath('rgba(226, 238, 238, 0.94)', line);

    // 中心红点：外圈深色保证干净，内圈红色
    const dotR = Math.max(1.7 * dpr, R * 0.008);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.beginPath();
    ctx.arc(px, py, dotR + Math.max(1, dpr * 0.9), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(226, 58, 40, 0.97)';
    ctx.beginPath();
    ctx.arc(px, py, dotR, 0, Math.PI * 2);
    ctx.fill();

    // 下方密位刻度：4 道短横线，越远越短
    const start = R * 0.16;
    const step = R * 0.105;
    const drawMil = (style, width) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      for (let i = 0; i < 4; i += 1) {
        const y = Math.round(py + start + step * i) + (line % 2 ? 0 : 0.5);
        const half = R * (0.052 - i * 0.009);
        ctx.beginPath();
        ctx.moveTo(px - half, y);
        ctx.lineTo(px + half, y);
        ctx.stroke();
      }
    };
    drawMil('rgba(0, 0, 0, 0.72)', line * 3);
    drawMil('rgba(222, 235, 235, 0.9)', line);

    // 中心两侧极短的横向基准线
    const tick = R * 0.028;
    ctx.globalAlpha = alpha * 0.8;
    const sideTick = (style, width) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(px - R * 0.12, py);
      ctx.lineTo(px - R * 0.12, py + tick);
      ctx.moveTo(px + R * 0.12, py);
      ctx.lineTo(px + R * 0.12, py + tick);
      ctx.stroke();
    };
    sideTick('rgba(0, 0, 0, 0.65)', line * 3);
    sideTick('rgba(210, 228, 228, 0.8)', line);
    ctx.restore();
  }
}
