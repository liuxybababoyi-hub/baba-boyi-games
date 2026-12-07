import { CITY } from './city.js';

const $ = (id) => document.getElementById(id);

export class HUD {
  constructor() {
    this.money = $('money');
    this.stars = $('stars');
    this.clock = $('clock');
    this.mission = $('mission');
    this.toastEl = $('toast');
    this.speedo = $('speedo');
    this.speedVal = $('speed-val');
    this.crosshair = $('crosshair');
    this.hud = $('hud');

    this.starEls = [];
    for (let i = 0; i < 5; i++) {
      const s = document.createElement('i');
      s.textContent = '★';
      this.stars.appendChild(s);
      this.starEls.push(s);
    }

    this.cv = $('minimap');
    this.ctx = this.cv.getContext('2d');
    this._toastTimer = 0;
    this._stars = -1;
    this._missionText = '';
  }

  show(on) {
    this.hud.classList.toggle('hidden', !on);
  }

  setMoney(v) {
    this.money.textContent = '$' + v.toLocaleString('en-US');
  }

  setStars(n) {
    if (n === this._stars) return;
    this._stars = n;
    this.starEls.forEach((el, i) => {
      el.classList.toggle('on', i < n);
      if (i < n) {
        el.classList.remove('flash');
        void el.offsetWidth;
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 260);
      }
    });
  }

  setClock(hours) {
    const h = Math.floor(hours) % 24;
    const m = Math.floor((hours % 1) * 60);
    this.clock.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  setMission(text) {
    if (text === this._missionText) return;
    this._missionText = text;
    this.mission.classList.add('fade');
    setTimeout(() => {
      this.mission.textContent = text;
      this.mission.classList.remove('fade');
    }, 180);
  }

  toast(msg, bad = false) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.toggle('bad', bad);
    this.toastEl.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), 2200);
  }

  setSpeed(kmh) {
    this.speedVal.textContent = Math.round(Math.abs(kmh));
  }

  showSpeed(on) {
    this.speedo.classList.toggle('hidden', !on);
  }

  showCrosshair(on) {
    this.crosshair.classList.toggle('hidden', !on);
  }

  updateMinimap(player, cars, peds, marker, zoom = 0.86) {
    const ctx = this.ctx;
    const W = this.cv.width, H = this.cv.height;
    const cx = W / 2, cy = H / 2;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#10141a';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(zoom, zoom);
    ctx.translate(-player.pos.x, -player.pos.z);

    // 道路
    ctx.strokeStyle = '#3c434d';
    ctx.lineWidth = CITY.road;
    ctx.beginPath();
    for (const x of CITY_ROADS_X()) {
      ctx.moveTo(x, -CITY.half);
      ctx.lineTo(x, CITY.half);
    }
    for (const z of CITY_ROADS_Z()) {
      ctx.moveTo(-CITY.half, z);
      ctx.lineTo(CITY.half, z);
    }
    ctx.stroke();

    // 街区
    ctx.fillStyle = '#1a1f26';
    for (const b of this.blocks || []) {
      ctx.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    }

    ctx.restore();

    const toScreen = (x, z) => [cx + (x - player.pos.x) * zoom, cy + (z - player.pos.z) * zoom];

    // 任务点
    if (marker) {
      const [mx, my] = toScreen(marker.x, marker.z);
      if (mx > -10 && mx < W + 10 && my > -10 && my < H + 10) {
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#f0c419';
        ctx.shadowColor = '#f0c419';
        ctx.shadowBlur = 12;
        ctx.fillRect(-5, -5, 10, 10);
        ctx.restore();
      }
    }

    // 车
    for (const c of cars) {
      const [x, y] = toScreen(c.pos.x, c.pos.z);
      if (x < 0 || x > W || y < 0 || y > H) continue;
      ctx.fillStyle = c.police ? '#ff3b30' : (c.mode === 'player' ? '#8ef0c0' : '#7f8b99');
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }

    // 行人
    ctx.fillStyle = 'rgba(220,225,235,.45)';
    for (const p of peds) {
      const [x, y] = toScreen(p.pos.x, p.pos.z);
      if (x < 0 || x > W || y < 0 || y > H) continue;
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }

    // 玩家
    ctx.save();
    ctx.translate(cx, cy);
    const dx = Math.sin(player.yaw), dy = Math.cos(player.yaw);
    ctx.rotate(Math.atan2(dx, -dy));
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fillStyle = '#f4f1e8';
    ctx.shadowColor = 'rgba(0,0,0,.8)';
    ctx.shadowBlur = 4;
    ctx.fill();
    ctx.restore();

    // 边框暗角
    const grd = ctx.createRadialGradient(cx, cy, W * 0.3, cx, cy, W * 0.62);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, 'rgba(0,0,0,.45)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);
  }
}

function CITY_ROADS_X() {
  const out = [];
  for (let i = 0; i <= CITY.blocks; i++) out.push(-CITY.half + i * CITY.cell);
  return out;
}
function CITY_ROADS_Z() {
  return CITY_ROADS_X();
}
