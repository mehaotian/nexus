export const LAB_IDS = ["particle", "fluid", "physics", "geometry", "material", "audio"] as const;

export type LabId = (typeof LAB_IDS)[number];

export type ViewMode = "world" | "lab";

export type QualityMode = "auto" | "high" | "medium" | "low";

export type QualityTier = "high" | "medium" | "low";

export type MotionMode = "system" | "full" | "reduce";

export type OverlayId = "none" | "labs" | "gallery" | "settings" | "help";

export type CoreVariant = 0 | 1 | 2;

/** 实验室参数总线。渲染器接入前，面板写入这里，场景只读取这里。 */
export type LabParams = {
  intensity: number;
  speed: number;
  detail: number;
};
