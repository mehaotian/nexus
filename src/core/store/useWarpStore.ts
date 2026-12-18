import { create } from "zustand";

export type WarpPhase = "idle" | "in" | "hold" | "out";
export type WarpDirection = "in" | "out" | "switch";

type WarpState = {
  phase: WarpPhase;
  direction: WarpDirection;
  code: string;
  label: string;
  accent: string;
  startWarp: (payload: { code: string; label: string; accent: string; direction: WarpDirection }) => void;
  setPhase: (phase: WarpPhase) => void;
};

/**
 * 空间跃迁转场状态机：支持加速进入（in）→ 预加载稳态穿梭（hold）→ 减速展开（out）的完整丝滑跃迁。
 */
export const useWarpStore = create<WarpState>((set) => ({
  phase: "idle",
  direction: "in",
  code: "",
  label: "",
  accent: "#E8C48E",
  startWarp: ({ code, label, accent, direction }) => set({ phase: "in", direction, code, label, accent }),
  setPhase: (phase) => set({ phase }),
}));
