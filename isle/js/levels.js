// ISLE · 关卡数据
// 坐标：x 向右、z 向下（0 起始）；缺口 = 该格没有地板
// 规则：推石入缺口 → 石块落下填平；走到光门 → 过关

const rect = (x0, z0, x1, z1) => {
  const out = [];
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) out.push([x, z]);
  return out;
};

function make({ name, cols, rows, floors, holes = [], boxes = [], start, goal }) {
  const set = new Set(floors.map(([x, z]) => `${x},${z}`));
  for (const [x, z] of holes) set.delete(`${x},${z}`);
  return {
    name, cols, rows, boxes, start, goal,
    floors: [...set].map((s) => s.split(',').map(Number)),
  };
}

export const LEVELS = [
  // 一：教会「推」和「填」
  make({
    name: '一 · 缺口',
    cols: 7, rows: 3,
    floors: [[0, 1], [1, 1], [2, 1], [4, 1], [5, 1], [6, 1]],
    boxes: [[2, 1]],
    start: [1, 1], goal: [5, 1],
  }),

  // 二：两块石头，两个缺口
  make({
    name: '二 · 双渊',
    cols: 9, rows: 3,
    floors: [[0, 1], [1, 1], [2, 1], [4, 1], [5, 1], [7, 1], [8, 1]],
    boxes: [[2, 1], [5, 1]],
    start: [1, 1], goal: [8, 1],
  }),

  // 三：石头在前，得绕到它背后
  make({
    name: '三 · 绕行',
    cols: 7, rows: 5,
    floors: [...rect(0, 0, 6, 1), ...rect(0, 3, 6, 4)],
    boxes: [[3, 1]],
    start: [1, 1], goal: [5, 4],
  }),

  // 四：C 形长廊，两处缺口方向不同
  make({
    name: '四 · 回廊',
    cols: 9, rows: 5,
    floors: [...rect(0, 0, 8, 0), ...rect(8, 0, 8, 4), ...rect(0, 4, 8, 4)],
    holes: [[4, 0], [8, 2]],
    boxes: [[3, 0], [8, 1]],
    start: [0, 0], goal: [0, 4],
  }),

  // 五：回形长廊，四处深渊、四块石头
  make({
    name: '五 · 曲径',
    cols: 9, rows: 9,
    floors: [
      ...rect(1, 1, 7, 1),
      ...rect(7, 1, 7, 7),
      ...rect(1, 7, 7, 7),
    ],
    holes: [[3, 1], [5, 1], [7, 4], [4, 7]],
    boxes: [[2, 1], [4, 1], [7, 3], [5, 7]],
    start: [1, 1], goal: [1, 7],
  }),
];
