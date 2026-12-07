# 巴巴博一游戏机 · 小游戏合集

纯浏览器渲染的 HTML5 / WebGL 小游戏，无需安装，点开即玩。

在线游玩：https://liuxybababoyi-hub.github.io/baba-boyi-games/

## 收录

| 目录 | 游戏 | 类型 |
| --- | --- | --- |
| `gta-3d/` | 自由之城 · GTA-3D | 3D 开放世界漫步 |
| `gta-lite/` | 自由城 · GTA-LITE | 3D 城市沙盒 |
| `isle/` | ISLE · 浮岛 | 等距视角解谜 |
| `haunted-house/` | 鬼屋逃杀 | 第一人称恐怖跑酷 |
| `sniper/` | 静默靶场 | 第一人称射击训练 |

## 本地运行

任意静态服务器即可，例如：

```bash
python -m http.server 8000
```

然后访问 `http://localhost:8000/`。直接双击 `index.html` 不行——ES Module 和 `fetch` 需要 http 协议。

## 说明

- 全部游戏为原生 Canvas / WebGL，three.js 已随仓库内置于各目录的 `vendor/`。
- 推荐桌面浏览器 + 鼠标键盘；手机端部分游戏操作受限。
