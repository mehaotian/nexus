import { create } from "zustand";

export type WarpPhase = "idle" | "in" | "out";

type WarpState = {
  phase: WarpPhase;
  code: string;
  label: string;
  accent: string;
  startWarp: (payload: { code: string; label: string; accent: string }) => void;
  setPhase: (phase: WarpPhase) => void;
};

/**
 * 空间跃迁转场状态机，驱动主世界与六大实验室之间的全息穿越光幕。
 */
export const useWarpStore = create<WarpState>((set) => ({
  phase: "idle",
  code: "",
  label: "",
  accent: "#38F8D4",
  startWarp: ({ code, label, accent }) => set({ phase: "in", code, label, accent }),
  setPhase: (phase) => set({ phase }),
}));
