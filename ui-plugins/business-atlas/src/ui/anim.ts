import { clamp, smooth } from "./layout.ts";

/**
 * 演示动画的时间轴。进度 p 从 0 到 1：
 *   0 – 0.20  高亮：方块留在原位，标出步骤序号，并用虚线连出顺序
 *   0.19 – 0.80 方块从版图原位移动到角色泳道；复用模块分出多个副本
 *   0.67 – 1  泳道表格和说明淡入，连线和标注依次画出
 * 间隔按步骤数量收缩，步骤多时也能在 1 之内完成。
 */
export function timeline(steps: number, wires: number) {
  const n = Math.max(1, steps);
  const tileStagger = Math.min(0.024, 0.16 / n);
  const wireStagger = Math.min(0.031, 0.12 / Math.max(1, wires));
  return {
    /** 无关模块淡出、总览淡出。 */
    off: (p: number) => smooth((p - 0.04) / 0.22),
    /** 泳道、说明、标注淡入。 */
    on: (p: number) => smooth((p - 0.67) / 0.19),
    /** 步骤序号点亮。 */
    glow: (p: number) => smooth(p / 0.14),
    /** 版图上临时的顺序虚线。 */
    temp: (p: number) => smooth(p / 0.15) * (1 - smooth((p - 0.2) / 0.18)),
    /** 第 k 个方块移动的进度。 */
    tile: (p: number, k: number) => smooth((p - 0.19 - k * tileStagger) / 0.47),
    /** 复用模块的分身淡入。 */
    clone: (p: number) => smooth((p - 0.21) / 0.09),
    /** 第 i 条连线画出的进度。 */
    wire: (p: number, i: number) => clamp((p - 0.71 - i * wireStagger) / 0.09),
  };
}

export type Timeline = ReturnType<typeof timeline>;

/** 播放时长随步骤数略微增加，长旅程不会显得太赶。 */
export function duration(steps: number, reverse: boolean): number {
  const base = reverse ? 2400 : 3300;
  return base + Math.max(0, steps - 7) * 70;
}

export const SPEEDS = [0.5, 1, 1.5, 2] as const;
