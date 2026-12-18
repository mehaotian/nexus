import type { ComponentType } from "react";
import type { LabId } from "../types/nexus";

export type LabDefinition = {
  id: LabId;
  index: string;
  name: string;
  summary: string;
  accent: string;
  shortcut: string;
  milestone: string;
  loadScene: () => Promise<{ default: ComponentType }>;
};

export const LAB_LIST: readonly LabDefinition[] = [
  {
    id: "particle",
    index: "01",
    name: "粒子宇宙",
    summary: "吸引、排斥，并把粒子聚成不同形态。",
    accent: "#5BE8CE",
    shortcut: "1",
    milestone: "阶段三",
    loadScene: () => import("./particle/ParticleScene"),
  },
  {
    id: "fluid",
    index: "02",
    name: "流体实验室",
    summary: "扰动液态金属、玻璃与流动的色彩。",
    accent: "#6F7CFF",
    shortcut: "2",
    milestone: "阶段四",
    loadScene: () => import("./fluid/FluidScene"),
  },
  {
    id: "physics",
    index: "03",
    name: "物理游乐场",
    summary: "拖动、下落，看真实的碰撞与回弹。",
    accent: "#5BE8CE",
    shortcut: "3",
    milestone: "阶段三",
    loadScene: () => import("./physics/PhysicsScene"),
  },
  {
    id: "geometry",
    index: "04",
    name: "几何生成器",
    summary: "生成、扭转，再重新生成结构。",
    accent: "#B08AFF",
    shortcut: "4",
    milestone: "阶段三",
    loadScene: () => import("./geometry/GeometryScene"),
  },
  {
    id: "material",
    index: "05",
    name: "材质实验室",
    summary: "在玻璃、金属与陶瓷之间切换质感。",
    accent: "#E2ECF5",
    shortcut: "5",
    milestone: "阶段四",
    loadScene: () => import("./material/MaterialScene"),
  },
  {
    id: "audio",
    index: "06",
    name: "声音空间",
    summary: "用声音驱动光、形态与频谱。",
    accent: "#6F7CFF",
    shortcut: "6",
    milestone: "阶段四",
    loadScene: () => import("./audio/AudioScene"),
  },
];

export const LAB_REGISTRY: Record<LabId, LabDefinition> = LAB_LIST.reduce(
  (map, lab) => {
    map[lab.id] = lab;
    return map;
  },
  {} as Record<LabId, LabDefinition>,
);

/**
 * 按快捷键序号找到实验室。
 */
export function labByShortcut(key: string): LabDefinition | undefined {
  return LAB_LIST.find((lab) => lab.shortcut === key);
}
