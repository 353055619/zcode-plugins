import type { Edge, Graph } from "../shared/selectors.ts";
import type { Id, Journey, Module } from "../shared/types.ts";

/** 中心点加宽高的矩形，单位是舞台坐标系的像素。 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export const clamp = (x: number, min = 0, max = 1) => Math.max(min, Math.min(max, x));
export const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const LEGEND = 42;
const LEVEL = 150;
const TILE_H = 126;
const MIN_UNIT = 150;
const MAX_UNIT = 280;
const MAX_TILE_W = 320;
/** 自适应缩小的下限：再小的内容靠平移查看。 */
export const MIN_FIT = 0.5;
/** 没有下级的业务领域只占一行标签的高度。 */
const EMPTY_H = 64;

export interface Band {
  id: Id;
  x: number;
  y: number;
  w: number;
  h: number;
  labelW: number;
}

export interface MapLayout {
  /** 自适应缩放：世界坐标 × k = 舞台坐标。 */
  k: number;
  bands: Band[];
  /** 每个领域一行放得下的列数；超出时折到下一行。 */
  perLine: number;
  tiles: Record<Id, Rect>;
  /** 可见模块被折叠起来的下级数量。 */
  hidden: Record<Id, number>;
  /** 版图内容的总尺寸（不含图例），用来限制平移范围。 */
  size: { w: number; h: number };
}

/**
 * 功能版图布局。顶层模块各占一块（业务领域），下级按「叶子占一列、父级盖在子级上方」排布，
 * 行数和列数完全由数据决定，不同分支可以有不同深度。
 * 下级太多、一行放不下时自动折行，方块不会被压成细条；高度超出窗口时整体缩小，
 * 缩到下限后靠平移查看。
 */
export function layoutMap(modules: Module[], size: { w: number; h: number }): MapLayout {
  const empty: MapLayout = { k: 1, bands: [], perLine: 1, tiles: {}, hidden: {}, size: { w: size.w, h: Math.max(0, size.h - LEGEND) } };
  const roots = modules.filter((m) => m.parentId === null);
  if (!roots.length || size.w <= 0 || size.h <= 0) return empty;
  const byId = new Map(modules.map((m) => [m.id, m]));
  const kids = (id: Id | null): Module[] => (id !== null && byId.get(id)?.collapsed ? [] : modules.filter((m) => m.parentId === id));
  const countBelow = (id: Id): number => modules.filter((m) => m.parentId === id).reduce((n, m) => n + 1 + countBelow(m.id), 0);
  // 折叠起来的模块：记下藏了多少个下级，方块上显示「+N」
  const hidden: Record<Id, number> = {};
  for (const module of modules) {
    if (module.collapsed) hidden[module.id] = countBelow(module.id);
  }

  interface Placed {
    a: number;
    b: number;
    depth: number;
    root: number;
  }
  const placed = new Map<Id, Placed>();
  const levels: number[] = [];
  const cols: number[] = [];
  roots.forEach((root, r) => {
    let next = 0;
    let deepest = 0;
    const walk = (node: Module, depth: number): [number, number] => {
      let span: [number, number];
      const children = kids(node.id);
      if (!children.length) span = [next, next++];
      else {
        // 子级从左到右各占若干列，父级横跨它们的列。
        let first: [number, number] | null = null;
        let last: [number, number] = [0, 0];
        for (const child of children) {
          last = walk(child, depth + 1);
          first ??= last;
        }
        span = [(first ?? last)[0], last[1]];
      }
      deepest = Math.max(deepest, depth);
      placed.set(node.id, { a: span[0], b: span[1], depth, root: r });
      return span;
    };
    for (const child of kids(root.id)) walk(child, 1);
    levels[r] = deepest;
    cols[r] = next;
  });

  const labelW = clamp(size.w * 0.226, 150, 250);
  const fitH = size.h - LEGEND;
  /* 缩放和折行互相影响：缩得越小，一行能放的列越多，行数越少。
     给定缩放就能算出行数和总高度，所以在「下限」和 1 之间二分，找最大的放得下的缩放。
     下面的尺寸都是舞台像素。 */
  const measure = (scale: number) => {
    const room = Math.max(0, size.w - labelW * scale);
    const perLine = Math.max(1, Math.floor(room / (MIN_UNIT * scale)));
    const widest = Math.max(1, ...cols.map((n) => Math.min(n, perLine)));
    const colW = clamp(room / widest, MIN_UNIT * scale, MAX_UNIT * scale);
    const lines = cols.map((n) => Math.max(1, Math.ceil(n / perLine)));
    const totalW = labelW * scale + widest * colW;
    const totalH = levels.reduce((sum, n, r) => sum + (n ? n * lines[r] * LEVEL : EMPTY_H), 0) * scale;
    return { perLine, widest, colW, lines, totalW, totalH, fits: totalH <= fitH + 0.5 && totalW <= size.w + 0.5 };
  };
  let k = 1;
  if (!measure(1).fits) {
    k = MIN_FIT;
    if (measure(MIN_FIT).fits) {
      // 放得下的最大缩放（含下限）在 low 一侧，放不下的在 high 一侧
      let low = MIN_FIT;
      let high = 1;
      for (let i = 0; i < 14; i++) {
        const mid = (low + high) / 2;
        if (measure(mid).fits) low = mid;
        else high = mid;
      }
      k = low;
    }
  }
  const { perLine, widest, colW, lines, totalW, totalH } = measure(k);
  const ox = (size.w - totalW) / 2;
  const extra = Math.max(0, fitH - totalH) / roots.length;

  const bands: Band[] = [];
  const tiles: Record<Id, Rect> = {};
  let top = LEGEND;
  roots.forEach((root, r) => {
    const rows = lines[r];
    const levelCount = Math.max(1, levels[r]);
    const bandH = (levels[r] ? levelCount * rows * LEVEL : EMPTY_H) * k + extra;
    const step = bandH / (levelCount * rows);
    const startX = ox + labelW * k + (widest * colW - colW * Math.min(cols[r], perLine)) / 2;
    // 领域底色和分隔线横跨整个舞台，方块在这一行里居中
    bands.push({ id: root.id, x: 0, y: top, w: size.w, h: bandH, labelW: labelW * k });
    for (const [id, p] of placed) {
      if (p.root !== r) continue;
      // 跨行的父级画在起始那一行，只盖住同一行里的子级
      const line = Math.floor(p.a / perLine);
      const first = p.a - line * perLine;
      const last = Math.min(p.b, (line + 1) * perLine - 1) - line * perLine;
      const span = last - first + 1;
      tiles[id] = {
        x: startX + colW * (first + last + 1) / 2,
        y: top + ((p.depth - 1) * rows + line + 0.5) * step,
        w: Math.min(colW * span - 14, MAX_TILE_W * k),
        h: Math.min(TILE_H, step * 0.84),
      };
    }
    top += bandH;
  });
  return { k, bands, perLine, tiles, hidden, size: { w: Math.max(totalW, size.w), h: top - LEGEND } };
}

/** 用户缩放和平移作用在自适应结果之上。 */
export interface View {
  k: number;
  x: number;
  y: number;
}

export const IDENTITY_VIEW: View = { k: 1, x: 0, y: 0 };

export function applyView(rect: Rect, view: View): Rect {
  if (view.k === 1 && view.x === 0 && view.y === 0) return rect;
  return { x: rect.x * view.k + view.x, y: rect.y * view.k + view.y, w: rect.w * view.k, h: rect.h * view.k };
}

/* ---------- 旅程泳道 ---------- */

export interface LaneLayout {
  k: number;
  ox: number;
  laneName: number;
  colW: number;
  headerH: number;
  rows: number;
  cols: number;
  rowH: number[];
  /** 每一行在舞台上占用的纵向范围（已含缩放）。 */
  rowBands: { top: number; bottom: number }[];
  /** 每个步骤在舞台上的位置；没有步骤时为 null。 */
  slots: (Rect | null)[];
  matrix: Rect;
  /** 没有指定角色或阶段的步骤放进末尾的「未安排」行或列。 */
  extraRow: boolean;
  extraCol: boolean;
}

const LANE_HEADER = 47;
const LANE_INFO = 121;
const LANE_TILE_H = 82;
const LANE_GAP = 18;

/**
 * 泳道布局：角色为行、阶段为列；同一格里的多个步骤上下堆叠，
 * 行高、列宽按内容计算，放不下时整体缩小。
 */
export function layoutLanes(journey: Journey, size: { w: number; h: number }): LaneLayout {
  const roles = journey.roles;
  const phases = journey.phases;
  const rowOf = (id: Id | null) => (id === null ? -1 : roles.findIndex((r) => r.id === id));
  const colOf = (id: Id | null) => (id === null ? -1 : phases.findIndex((p) => p.id === id));
  const extraRow = journey.steps.some((s) => rowOf(s.roleId) < 0);
  const extraCol = journey.steps.some((s) => colOf(s.phaseId) < 0);
  const rows = Math.max(1, roles.length + (extraRow ? 1 : 0));
  const cols = Math.max(1, phases.length + (extraCol ? 1 : 0));
  const cells = new Map<string, number[]>();
  journey.steps.forEach((step, i) => {
    const r = rowOf(step.roleId) >= 0 ? rowOf(step.roleId) : rows - 1;
    const c = colOf(step.phaseId) >= 0 ? colOf(step.phaseId) : cols - 1;
    const key = `${r}|${c}`;
    cells.set(key, [...(cells.get(key) ?? []), i]);
  });
  const laneName = clamp(size.w * 0.125, 112, 180);
  const colW = clamp((size.w - laneName) / cols, MIN_UNIT, MAX_UNIT);
  const naturalW = laneName + cols * colW;
  const matrixH = Math.max(120, size.h - LANE_INFO);
  const base = (matrixH - LANE_HEADER) / rows;
  const rowH: number[] = [];
  for (let r = 0; r < rows; r++) {
    let n = 1;
    for (const [key, list] of cells) if (key.startsWith(`${r}|`)) n = Math.max(n, list.length);
    rowH[r] = Math.max(base, n * LANE_TILE_H + (n + 1) * 16);
  }
  const naturalH = LANE_HEADER + rowH.reduce((a, b) => a + b, 0);
  const k = Math.min(1, size.w / naturalW, matrixH / naturalH);
  const ox = (size.w - naturalW * k) / 2;

  const slots: (Rect | null)[] = journey.steps.map(() => null);
  const rowTop: number[] = [];
  let acc = LANE_HEADER;
  for (let r = 0; r < rows; r++) {
    rowTop[r] = acc;
    acc += rowH[r];
  }
  for (const [key, list] of cells) {
    const [r, c] = key.split("|").map(Number);
    const n = list.length;
    const th = Math.min(LANE_TILE_H, (rowH[r] - 16 - LANE_GAP * (n - 1)) / n);
    const startY = rowTop[r] + (rowH[r] - (n * th + LANE_GAP * (n - 1))) / 2;
    list.forEach((stepIndex, i) => {
      slots[stepIndex] = {
        x: ox + (laneName + colW * (c + 0.5)) * k,
        y: (startY + th / 2 + i * (th + LANE_GAP)) * k,
        w: Math.min(190, colW - 34) * k,
        h: th * k,
      };
    });
  }
  return {
    k,
    ox,
    laneName,
    colW,
    headerH: LANE_HEADER,
    rows,
    cols,
    rowH,
    rowBands: rowTop.map((top, r) => ({ top: top * k, bottom: (top + rowH[r]) * k })),
    slots,
    matrix: { x: ox, y: 0, w: naturalW * k, h: naturalH * k },
    extraRow,
    extraCol,
  };
}

/* ---------- 连线 ---------- */

export interface Wire {
  edge: Edge;
  /** 折线的转折点，首尾是箭头的起止。 */
  points: Point[];
  /** 退回线是否从方块外侧绕行。 */
  bend: boolean;
  label: Point | null;
}

const right = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y });
const left = (r: Rect): Point => ({ x: r.x - r.w / 2, y: r.y });
const bottom = (r: Rect): Point => ({ x: r.x, y: r.y + r.h / 2 });
const top = (r: Rect): Point => ({ x: r.x, y: r.y - r.h / 2 });
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * 连线路径。线画在方块下面，所以被方块挡住的段落看不见，只需要保证起点、终点和拐角清楚。
 * 前进线先按原型的走法（横到目标那一列，再竖着进入目标的上面或下面）；
 * 会被别的方块挡住时改走列旁的空隙，从目标侧面进入。
 * 退回线绕到外面走：从方块侧面出去，沿列旁的空隙走到一条横向通道，再从侧面进入目标。
 * 竖线一直在列旁的空隙里，不会穿过同一格里叠在一起的其他方块；
 * 横向通道选在起点和目标所在几行里空着的位置（默认在它们下方），同样避开别的方块。
 * 传入泳道布局时按行判断范围；不传时把两段竖线之间的所有方块都当作障碍。
 */
export function routeWires(graph: Graph, slots: (Rect | null)[], lanes?: LaneLayout): Wire[] {
  const wires: Wire[] = [];
  const bands = lanes?.rowBands ?? [];
  const rowOf = (y: number) => bands.findIndex((band) => y >= band.top - 0.5 && y <= band.bottom + 0.5);
  // 列旁空隙的宽度随整体缩放变化，始终落在两列方块之间
  const gutter = Math.max(8, 14 * (lanes?.k ?? 1));
  // 一段横线（axis 为 "y"）或竖线（axis 为 "x"）是否穿过起点、目标以外的方块
  const blocked = (axis: "x" | "y", value: number, from: number, to: number, a: Rect, b: Rect) => {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    return slots.some((s) => {
      if (!s || s === a || s === b) return false;
      const [fixed, fixedHalf, moved, movedHalf] = axis === "y" ? [s.y, s.h / 2, s.x, s.w / 2] : [s.x, s.w / 2, s.y, s.h / 2];
      return Math.abs(fixed - value) < fixedHalf && moved + movedHalf > lo && moved - movedHalf < hi;
    });
  };
  for (const edge of graph.edges) {
    const a = slots[edge.from];
    const b = slots[edge.to];
    if (!a || !b) continue;
    let points: Point[];
    let bend = false;
    let label: Point | null;
    const sameRow = Math.abs(a.y - b.y) < 1;
    const sameCol = Math.abs(a.x - b.x) < 1;
    if (edge.kind === "return") {
      bend = true;
      // 目标在右边就从左边绕，在左边就从右边绕；起点和目标用同一侧，线不会拐回自己身上
      const side = b.x >= a.x ? -1 : 1;
      const exitX = a.x + side * (a.w / 2 + gutter);
      const enterX = b.x + side * (b.w / 2 + gutter);
      const channelY = returnChannel(slots, a, b, Math.min(exitX, enterX), Math.max(exitX, enterX), rowOf);
      points = [
        { x: a.x + side * a.w / 2, y: a.y },
        { x: exitX, y: a.y },
        { x: exitX, y: channelY },
        { x: enterX, y: channelY },
        { x: enterX, y: b.y },
        { x: b.x + side * b.w / 2, y: b.y },
      ];
      label = { x: (exitX + enterX) / 2, y: channelY };
    } else if (sameRow) {
      const forward = b.x >= a.x;
      points = [forward ? right(a) : left(a), forward ? left(b) : right(b)];
      label = mid(points[0], points[1]);
    } else if (sameCol) {
      const down = b.y > a.y;
      points = [down ? bottom(a) : top(a), down ? top(b) : bottom(b)];
      label = mid(points[0], points[1]);
    } else {
      const forward = b.x >= a.x;
      const down = b.y > a.y;
      const dirX = forward ? 1 : -1;
      const out = { x: a.x + dirX * a.w / 2, y: a.y };
      // 拐在目标那一列（原型走法）：横线在 a.y，竖线沿目标那一列的中心
      const corner = { x: b.x, y: a.y };
      if (!blocked("y", a.y, out.x, b.x, a, b) && !blocked("x", b.x, a.y, b.y, a, b)) {
        points = [out, corner, down ? top(b) : bottom(b)];
        label = corner;
      } else {
        // 拐在目标那一列旁边的空隙里，从目标朝着起点的一侧进入
        const enter = { x: b.x - dirX * (b.w / 2 + gutter), y: b.y };
        if (!blocked("y", a.y, out.x, enter.x, a, b)) {
          points = [out, { x: enter.x, y: a.y }, enter, { x: b.x - dirX * b.w / 2, y: b.y }];
          label = { x: enter.x, y: a.y };
        } else {
          // 起点这一行也不通：沿起点旁的空隙走到目标那一行，再横着进入目标
          const exit = { x: out.x + dirX * gutter, y: a.y };
          points = [out, exit, { x: exit.x, y: b.y }, { x: b.x - dirX * b.w / 2, y: b.y }];
          label = { x: exit.x, y: b.y };
        }
      }
    }
    wires.push({ edge, points, bend, label });
  }
  return wires;
}

/** 退回线的横向通道：横线经过的范围里（含起点、目标所在的那一列）的方块都要避开，
 *  取离起点和目标最近的空位，一样近时走下方。 */
function returnChannel(slots: (Rect | null)[], a: Rect, b: Rect, from: number, to: number, rowOf: (y: number) => number): number {
  const rowA = rowOf(a.y);
  const rowB = rowOf(b.y);
  const lo = Math.min(rowA, rowB);
  const hi = Math.max(rowA, rowB);
  const inSpan = slots.flatMap((s) => (s && s.x + s.w / 2 > from && s.x - s.w / 2 < to ? [s] : []));
  const within = inSpan.filter((s) => rowA < 0 || rowB < 0 || (rowOf(s.y) >= lo && rowOf(s.y) <= hi));
  if (!within.length) return Math.max(a.y + a.h / 2, b.y + b.h / 2) + 18;
  // 下方候选：这几行里最低的方块之下；紧挨着下一行的方块时取两者中间，不会压到下一行
  const floor = Math.max(...within.map((s) => s.y + s.h / 2));
  const nextTop = Math.min(Infinity, ...inSpan.flatMap((s) => (rowOf(s.y) > hi ? [s.y - s.h / 2] : [])));
  const below = floor + Math.min(18, Math.max(0, (nextTop - floor) / 2));
  const ceiling = Math.min(...within.map((s) => s.y - s.h / 2));
  const prevBottom = Math.max(-Infinity, ...inSpan.flatMap((s) => (rowOf(s.y) < lo ? [s.y + s.h / 2] : [])));
  const above = ceiling - Math.min(18, Math.max(0, (ceiling - prevBottom) / 2));
  return below - a.y + (below - b.y) <= a.y - above + (b.y - above) ? below : above;
}

/** 主线序号：可选步骤不占号。 */
export function stepNumbers(journey: Journey): (number | null)[] {
  let n = 0;
  return journey.steps.map((s) => (s.optional ? null : ++n));
}

export function polylineLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return total;
}

/** 把一条折线按进度截断，用于连线「画出来」的动画。 */
export function cutPolyline(points: Point[], progress: number): Point[] {
  const total = polylineLength(points);
  const limit = total * clamp(progress);
  const out: Point[] = [points[0]];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    if (walked + len <= limit) {
      out.push(to);
      walked += len;
    } else {
      const t = len ? (limit - walked) / len : 0;
      out.push({ x: mix(from.x, to.x, t), y: mix(from.y, to.y, t) });
      break;
    }
  }
  return out;
}
