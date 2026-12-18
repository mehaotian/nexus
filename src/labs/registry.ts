import type { ComponentType } from "react";
import type { LabId } from "../types/nexus";

export type LabDefinition = {
  id: LabId;
  index: string;
  code: string;
  name: string;
  tagline: string;
  summary: string;
  accent: string;
  secondaryAccent: string;
  shortcut: string;
  milestone: string;
  modes: readonly [string, string, string];
  paramLabels: {
    intensity: string;
    speed: string;
    detail: string;
  };
  actionLabel: string;
  hint: string;
  loadScene: () => Promise<{ default: ComponentType }>;
};

export const LAB_LIST: readonly LabDefinition[] = [
  {
    id: "particle",
    index: "01",
    code: "NX-01 // SWARM",
    name: "粒子宇宙",
    tagline: "万级 GPU 旋度粒子场",
    summary: "实时引力奇点、星系旋臂与洛伦兹混沌轨迹，随指针引力场实时坍缩与爆发。",
    accent: "#38F8D4",
    secondaryAccent: "#5A7BFF",
    shortcut: "1",
    milestone: "场域引擎",
    modes: ["星云旋涡", "引力奇点", "混沌吸引子"],
    paramLabels: { intensity: "引力场强", speed: "轨道流速", detail: "星团密度" },
    actionLabel: "释放引力波",
    hint: "移动指针施展磁力场 · 点击释放超新星冲击 · 拖拽环绕观察",
    loadScene: () => import("./particle/ParticleScene"),
  },
  {
    id: "fluid",
    index: "02",
    code: "NX-02 // VORTEX",
    name: "流体实验室",
    tagline: "交互式等离子与液态金属流场",
    summary: "基于多阶域扭曲与实时涡度平流的流体膜面，划过即撕裂虹彩等离子与液态铬金。",
    accent: "#5D8BFF",
    secondaryAccent: "#38F8D4",
    shortcut: "2",
    milestone: "流体着色",
    modes: ["极光等离子", "液态铬金", "深海生物涡"],
    paramLabels: { intensity: "涡旋强度", speed: "平流速率", detail: "湍流精细" },
    actionLabel: "注入高能涡环",
    hint: "在画面上滑动搅动流场 · 点击中心激发涡旋冲击波",
    loadScene: () => import("./fluid/FluidScene"),
  },
  {
    id: "physics",
    index: "03",
    code: "NX-03 // KINETIC",
    name: "物理游乐场",
    tagline: "实时三维刚体碰撞与力场沙盒",
    summary: "数十枚金属与能量晶体在约束穹顶内弹性碰撞，支持零重力、中心黑洞与电磁弹射。",
    accent: "#4EF2B8",
    secondaryAccent: "#9D7BFF",
    shortcut: "3",
    milestone: "动力学内核",
    modes: ["中心引力井", "零重力漂浮", "轨道漩涡"],
    paramLabels: { intensity: "力场强度", speed: "时间倍率", detail: "弹性回弹" },
    actionLabel: "发射冲击脉冲",
    hint: "移动指针形成斥力核心 · 点击空间爆裂震荡 · 拖拽旋转穹顶",
    loadScene: () => import("./physics/PhysicsScene"),
  },
  {
    id: "geometry",
    index: "04",
    code: "NX-04 // HYPERFORM",
    name: "几何生成器",
    tagline: "参数化超维拓扑与全息建筑晶格",
    summary: "实时演化的超公式曲面、陀螺极小曲面与多维星环，叠加扫描全息线框与能量节点。",
    accent: "#B884FF",
    secondaryAccent: "#38F8D4",
    shortcut: "4",
    milestone: "拓扑引擎",
    modes: ["超维环面结", "量子晶格核", "分形星轨塔"],
    paramLabels: { intensity: "拓扑畸变", speed: "相位旋转", detail: "谐波阶数" },
    actionLabel: "相位重构",
    hint: "拖拽自由环绕 · 移动指针扭曲空间曲率 · 点击激发全息扫描",
    loadScene: () => import("./geometry/GeometryScene"),
  },
  {
    id: "material",
    index: "05",
    code: "NX-05 // OPTICS",
    name: "材质实验室",
    tagline: "薄膜干涉与动态光轨光学实验",
    summary: "实时物理级菲涅尔虹彩、色散玻璃与液态水银雕塑，交互光轨环绕折射光谱。",
    accent: "#E6F4FF",
    secondaryAccent: "#6F7CFF",
    shortcut: "5",
    milestone: "光学管线",
    modes: ["二向色棱镜", "液态水银核", "量子黑曜石"],
    paramLabels: { intensity: "色散虹彩", speed: "光轨转速", detail: "微表面纹理" },
    actionLabel: "光场脉冲扫描",
    hint: "移动指针实时引导主光源 · 拖拽检视表面反射与薄膜干涉",
    loadScene: () => import("./material/MaterialScene"),
  },
  {
    id: "audio",
    index: "06",
    code: "NX-06 // RESONANCE",
    name: "声音空间",
    tagline: "实时 WebAudio 合成器与频谱雕塑",
    summary: "内置空间泛音合成引擎与实时 FFT 频谱分析，将每一道声波直接雕塑为三维光环与粒子脉冲。",
    accent: "#6B96FF",
    secondaryAccent: "#F279C8",
    shortcut: "6",
    milestone: "声光共振",
    modes: ["深空泛音场", "赛博脉冲阵", "和声引力环"],
    paramLabels: { intensity: "声场增益", speed: "律动频率", detail: "谐波深度" },
    actionLabel: "触发空间和弦",
    hint: "点击画面或按钮演奏空间和弦 · 指针 X/Y 实时调制滤波与音高",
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

const resolvedSceneCache: Partial<Record<LabId, ComponentType>> = {};
const inflightSceneLoads: Partial<Record<LabId, Promise<ComponentType>>> = {};

/**
 * 同步读取已完成预加载的实验室组件；若已缓存则可直接同步渲染，杜绝切舱时的 Suspense 空帧闪烁。
 */
export function getLoadedLabScene(id: LabId): ComponentType | null {
  return resolvedSceneCache[id] ?? null;
}

/**
 * 异步预加载并缓存目标实验室组件，支持悬停预热与跃迁同步等待。
 */
export function loadLabScene(id: LabId): Promise<ComponentType> {
  const cached = resolvedSceneCache[id];
  if (cached) return Promise.resolve(cached);

  const pending = inflightSceneLoads[id];
  if (pending) return pending;

  const task = LAB_REGISTRY[id]
    .loadScene()
    .then((mod) => {
      resolvedSceneCache[id] = mod.default;
      delete inflightSceneLoads[id];
      return mod.default;
    })
    .catch((err) => {
      delete inflightSceneLoads[id];
      throw err;
    });

  inflightSceneLoads[id] = task;
  return task;
}

/**
 * 按快捷键序号找到实验室。
 */
export function labByShortcut(key: string): LabDefinition | undefined {
  return LAB_LIST.find((lab) => lab.shortcut === key);
}
