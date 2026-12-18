import { create } from "zustand";

export type WarpPhase = "idle" | "in" | "hold" | "out";
export type WarpDirection = "in" | "out" | "switch";

/**
 * 零 React 重渲染的 60fps 实时三维空间跃迁物理信号，供 WebGL 相机 FOV、场景纵深穿梭、散景星尘与后期辉光同步读取。
 */
export const warpSignal = {
  /** 当前跃迁能量包络 [0, 1]：0 为静息，1 为空间穿梭峰值 */
  energy: 0,
  /** 当前空间运动阶段：-1 加速俯冲离开旧场景，0 静息，+1 从景深减速驶入新场景 */
  stage: 0 as -1 | 0 | 1,
  /** 跃迁方向 */
  direction: "in" as WarpDirection,
  /** 目标场景主色（用于让三维星尘与耀斑和目标场景色彩自然融合） */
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
  /** 开屏首次入场着陆时为 true，只驱动三维相机着陆而不弹出实验舱切换航标 */
  silentHud: boolean;
  startWarp: (payload: {
    code: string;
    label: string;
    accent: string;
    secondaryAccent: string;
    direction: WarpDirection;
  }) => void;
  startBootArrival: () => void;
  setPhase: (phase: WarpPhase) => void;
};

/**
 * 空间融合跃迁状态机：管理实验舱穿梭（in → hold → out）与首页首次三维着陆入场（out）。
 */
export const useWarpStore = create<WarpState>((set) => ({
  phase: "idle",
  direction: "in",
  code: "",
  label: "",
  accent: "#E8C48E",
  secondaryAccent: "#7B78FF",
  silentHud: false,
  startWarp: ({ code, label, accent, secondaryAccent, direction }) => {
    warpSignal.direction = direction;
    warpSignal.accent = accent;
    warpSignal.secondaryAccent = secondaryAccent;
    warpSignal.stage = -1;
    set({ phase: "in", direction, code, label, accent, secondaryAccent, silentHud: false });
  },
  startBootArrival: () => {
    warpSignal.direction = "in";
    warpSignal.accent = "#E8C48E";
    warpSignal.secondaryAccent = "#7B78FF";
    warpSignal.stage = 1;
    warpSignal.energy = 0.86;
    set({
      phase: "out",
      direction: "in",
      code: "",
      label: "",
      accent: "#E8C48E",
      secondaryAccent: "#7B78FF",
      silentHud: true,
    });
  },
  setPhase: (phase) => {
    if (phase === "in") warpSignal.stage = -1;
    else if (phase === "out") warpSignal.stage = 1;
    else if (phase === "idle") {
      warpSignal.stage = 0;
      warpSignal.energy = 0;
    }
    set((state) => ({ phase, silentHud: phase === "idle" ? false : state.silentHud }));
  },
}));
