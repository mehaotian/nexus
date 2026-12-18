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
    name: "PARTICLE LAB",
    summary: "Attract, repel and gather a GPU particle field.",
    accent: "#5BE8CE",
    shortcut: "1",
    milestone: "M3",
    loadScene: () => import("./particle/ParticleScene"),
  },
  {
    id: "fluid",
    index: "02",
    name: "FLUID LAB",
    summary: "Disturb liquid metal, glass and flowing color.",
    accent: "#6F7CFF",
    shortcut: "2",
    milestone: "M4",
    loadScene: () => import("./fluid/FluidScene"),
  },
  {
    id: "physics",
    index: "03",
    name: "PHYSICS LAB",
    summary: "Push, drop and collide real simulated bodies.",
    accent: "#5BE8CE",
    shortcut: "3",
    milestone: "M3",
    loadScene: () => import("./physics/PhysicsScene"),
  },
  {
    id: "geometry",
    index: "04",
    name: "GEOMETRY LAB",
    summary: "Generate, twist and regenerate unique structures.",
    accent: "#B08AFF",
    shortcut: "4",
    milestone: "M3",
    loadScene: () => import("./geometry/GeometryScene"),
  },
  {
    id: "material",
    index: "05",
    name: "MATERIAL LAB",
    summary: "Move one form across glass, metal and ceramic.",
    accent: "#E2ECF5",
    shortcut: "5",
    milestone: "M4",
    loadScene: () => import("./material/MaterialScene"),
  },
  {
    id: "audio",
    index: "06",
    name: "AUDIO LAB",
    summary: "Drive light and form with a living spectrum.",
    accent: "#6F7CFF",
    shortcut: "6",
    milestone: "M4",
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
