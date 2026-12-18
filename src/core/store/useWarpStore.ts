import { create } from "zustand";

export type WarpPhase = "idle" | "in" | "hold" | "out";
export type WarpDirection = "in" | "out" | "switch";

/**
 * 零 React 重渲染的 60fps 实时三维空间跃迁物理信号，供 WebGL 相机 FOV、场景纵深穿梭、体积光流与后期辉光同步读取。
 */
export const warpSignal = {
  /** 当前跃迁能量包络 [0, 1]：0 为静息，1 为空间穿梭峰值 */
  energy: 0,
  /** 当前空间运动阶段：-1 加速俯冲离开旧场景，0 静息，+1 从景深减速驶入新场景 */
  stage: 0 as -1 | 0 | 1,
  /** 跃迁方向 */
  direction: "in" as WarpDirection,
  /** 目标场景主色（用于让三维体积光流与目标实验室色彩自然融合） */
  accent: "#E8C48E",
  /** 目标场景辅助色 */
  secondaryAccent: "#7B78FF",
};

type WarpState = {
  phase: WarpPhase;
  direction: WarpDirection;
  code: string;
  label: string;
  accent: string;
  secondaryAccent: string;
  startWarp: (payload: {
    code: string;
    label: string;
    accent: string;
    secondaryAccent: string;
    direction: WarpDirection;
  }) => void;
  setPhase: (phase: WarpPhase) => void;
};

/**
 * 空间融合跃迁状态机：管理离场俯冲（in）→ 峰值交接（hold）→ 景深着陆（out）与 HUD 联动状态。
 */
export const useWarpStore = create<WarpState>((set) => ({
  phase: "idle",
  direction: "in",
  code: "",
  label: "",
  accent: "#E8C48E",
  secondaryAccent: "#7B78FF",
  startWarp: ({ code, label, accent, secondaryAccent, direction }) => {
    warpSignal.direction = direction;
    warpSignal.accent = accent;
    warpSignal.secondaryAccent = secondaryAccent;
    warpSignal.stage = -1;
    set({ phase: "in", direction, code, label, accent, secondaryAccent });
  },
  setPhase: (phase) => {
    if (phase === "in") warpSignal.stage = -1;
    else if (phase === "out") warpSignal.stage = 1;
    else if (phase === "idle") {
      warpSignal.stage = 0;
      warpSignal.energy = 0;
    }
    set({ phase });
  },
}));
