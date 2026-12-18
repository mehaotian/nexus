import { create } from "zustand";
import { LAB_IDS, type CoreVariant, type LabId, type LabParams, type MotionMode, type OverlayId, type QualityMode, type QualityTier, type ViewMode } from "../../types/nexus";

type LabParamMap = Record<LabId, LabParams>;
type LabModeMap = Record<LabId, number>;

type NexusState = {
  viewMode: ViewMode;
  activeLab: LabId | null;
  previewLab: LabId;
  inExhibition: boolean;
  hoveredLab: LabId | null;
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
  labModes: LabModeMap;
  labPulse: number;
  enterLab: (id: LabId) => void;
  exitToWorld: () => void;
  setPreviewLab: (id: LabId) => void;
  setInExhibition: (active: boolean) => void;
  setHoveredLab: (id: LabId | null) => void;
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
  cycleCoreVariant: () => void;
  setFocusedCore: (focused: boolean) => void;
  setLabParam: (id: LabId, key: keyof LabParams, value: number) => void;
  setLabMode: (id: LabId, mode: number) => void;
  triggerLabPulse: () => void;
  resetActive: () => void;
};

/**
 * 生成六个实验室共用的初始参数，保证重置后口径一致。
 */
function createLabParams(): LabParamMap {
  return LAB_IDS.reduce((map, id) => {
    map[id] = { intensity: 60, speed: 52, detail: 65 };
    return map;
  }, {} as LabParamMap);
}

/**
 * 生成六个实验室的默认子模式索引。
 */
function createLabModes(): LabModeMap {
  return LAB_IDS.reduce((map, id) => {
    map[id] = 0;
    return map;
  }, {} as LabModeMap);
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
  previewLab: "particle",
  inExhibition: false,
  hoveredLab: null,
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
  labModes: createLabModes(),
  labPulse: 0,
  enterLab: (id) => set({ viewMode: "lab", activeLab: id, previewLab: id, hoveredLab: null, activeOverlay: "none" }),
  exitToWorld: () => set({ viewMode: "world", activeLab: null, inExhibition: false, activeOverlay: "none" }),
  setPreviewLab: (id) => set({ previewLab: id }),
  setInExhibition: (active) => set((state) => (state.inExhibition === active ? state : { inExhibition: active })),
  setHoveredLab: (id) => set({ hoveredLab: id }),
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
  cycleCoreVariant: () => set((state) => ({ coreVariant: ((state.coreVariant + 1) % 3) as CoreVariant })),
  setFocusedCore: (focused) => set({ focusedCore: focused }),
  setLabParam: (id, key, value) =>
    set((state) => ({
      labParams: {
        ...state.labParams,
        [id]: { ...state.labParams[id], [key]: value },
      },
    })),
  setLabMode: (id, mode) =>
    set((state) => ({
      labModes: {
        ...state.labModes,
        [id]: mode,
      },
    })),
  triggerLabPulse: () => set((state) => ({ labPulse: state.labPulse + 1 })),
  resetActive: () =>
    set((state) => {
      if (state.viewMode === "lab" && state.activeLab) {
        return {
          labParams: {
            ...state.labParams,
            [state.activeLab]: { intensity: 60, speed: 52, detail: 65 },
          },
          labModes: {
            ...state.labModes,
            [state.activeLab]: 0,
          },
          labPulse: state.labPulse + 1,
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
