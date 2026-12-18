import { create } from "zustand";
import { LAB_IDS, type CoreVariant, type LabId, type LabParams, type MotionMode, type OverlayId, type QualityMode, type QualityTier, type ViewMode } from "../../types/nexus";

type LabParamMap = Record<LabId, LabParams>;

type NexusState = {
  viewMode: ViewMode;
  activeLab: LabId | null;
  coreVariant: CoreVariant;
  focusedCore: boolean;
  paused: boolean;
  soundEnabled: boolean;
  qualityMode: QualityMode;
  resolvedTier: QualityTier;
  fps: number;
  activeOverlay: OverlayId;
  motionMode: MotionMode;
  systemReduced: boolean;
  hidden: boolean;
  labParams: LabParamMap;
  enterLab: (id: LabId) => void;
  exitToWorld: () => void;
  setOverlay: (id: OverlayId) => void;
  toggleOverlay: (id: Exclude<OverlayId, "none">) => void;
  togglePaused: () => void;
  toggleSound: () => void;
  setQualityMode: (mode: QualityMode) => void;
  setResolvedTier: (tier: QualityTier) => void;
  setFps: (fps: number) => void;
  setMotionMode: (mode: MotionMode) => void;
  setSystemReduced: (reduced: boolean) => void;
  setHidden: (hidden: boolean) => void;
  setCoreVariant: (variant: CoreVariant) => void;
  setFocusedCore: (focused: boolean) => void;
  setLabParam: (id: LabId, key: keyof LabParams, value: number) => void;
  resetActive: () => void;
};

/**
 * 生成六个实验室共用的初始参数，保证重置后口径一致。
 */
function createLabParams(): LabParamMap {
  return LAB_IDS.reduce((map, id) => {
    map[id] = { intensity: 50, speed: 50, detail: 50 };
    return map;
  }, {} as LabParamMap);
}

/**
 * 合并系统偏好和手动覆盖，得到当前是否减少动效。
 */
export function motionIsReduced(motionMode: MotionMode, systemReduced: boolean): boolean {
  if (motionMode === "reduce") return true;
  if (motionMode === "full") return false;
  return systemReduced;
}

export const useNexusStore = create<NexusState>((set) => ({
  viewMode: "world",
  activeLab: null,
  coreVariant: 0,
  focusedCore: false,
  paused: false,
  soundEnabled: false,
  qualityMode: "auto",
  resolvedTier: "high",
  fps: 60,
  activeOverlay: "none",
  motionMode: "system",
  systemReduced: false,
  hidden: false,
  labParams: createLabParams(),
  enterLab: (id) => set({ viewMode: "lab", activeLab: id, activeOverlay: "none" }),
  exitToWorld: () => set({ viewMode: "world", activeLab: null, activeOverlay: "none" }),
  setOverlay: (id) => set({ activeOverlay: id }),
  toggleOverlay: (id) => set((state) => ({ activeOverlay: state.activeOverlay === id ? "none" : id })),
  togglePaused: () => set((state) => ({ paused: !state.paused })),
  toggleSound: () => set((state) => ({ soundEnabled: !state.soundEnabled })),
  setQualityMode: (mode) => set({ qualityMode: mode }),
  setResolvedTier: (tier) => set({ resolvedTier: tier }),
  setFps: (fps) => set({ fps }),
  setMotionMode: (mode) => set({ motionMode: mode }),
  setSystemReduced: (reduced) => set({ systemReduced: reduced }),
  setHidden: (hidden) => set({ hidden }),
  setCoreVariant: (variant) => set({ coreVariant: variant }),
  setFocusedCore: (focused) => set({ focusedCore: focused }),
  setLabParam: (id, key, value) =>
    set((state) => ({
      labParams: {
        ...state.labParams,
        [id]: { ...state.labParams[id], [key]: value },
      },
    })),
  resetActive: () =>
    set((state) => {
      if (state.viewMode === "lab" && state.activeLab) {
        return {
          labParams: {
            ...state.labParams,
            [state.activeLab]: { intensity: 50, speed: 50, detail: 50 },
          },
        };
      }
      return { coreVariant: 0, focusedCore: false, paused: false };
    }),
}));

/**
 * 读取当前是否应该减少动效，供命令式模块使用。
 */
export function reducedMotionNow(): boolean {
  const state = useNexusStore.getState();
  return motionIsReduced(state.motionMode, state.systemReduced);
}
