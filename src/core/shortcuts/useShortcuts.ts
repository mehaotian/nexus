import { useEffect } from "react";
import { LAB_REGISTRY, labByShortcut, loadLabScene } from "../../labs/registry";
import type { LabId, LabParams } from "../../types/nexus";
import { playSnapshot, playTick, playWarp, unlockSound } from "../audio/sound";
import { useGalleryStore } from "../gallery/galleryStore";
import { syncWorldScroll } from "../scroll/scrollState";
import { reducedMotionNow, useNexusStore } from "../store/useNexusStore";
import { type WarpDirection, useWarpStore, warpSignal } from "../store/useWarpStore";

let warpTicket = 0;

/**
 * 悬停任意实验室入口时静默预加载并缓存目标实验舱组件，确保点击切舱时同步零空帧融合。
 */
export function preloadLab(id: LabId): void {
  void loadLabScene(id).catch(() => undefined);
}

/**
 * 等待指定毫秒数。
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * 等待连续数个浏览器动画帧，确保新实验室完成挂载与首帧 WebGL 绘制后再启动着陆减速。
 */
async function waitRenderFrames(count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/**
 * 驱动与 WebGL 实时内容深度融合的三维空间跃迁：
 * 1. in：旧三维场景连同相机真实俯冲推进（FOV 推拉 + 纵深穿梭 + 体积光流涌现），并行预加载目标舱；
 * 2. hold：在光学辉光峰值完成场景无缝交接并等待新场景首帧就绪；
 * 3. out：目标实验室实体从深空景深中平滑减速飞入焦点，光流自然融散。
 */
async function runWarpTransition(
  payload: {
    code: string;
    label: string;
    accent: string;
    secondaryAccent: string;
    direction: WarpDirection;
  },
  preload: (() => Promise<unknown>) | null,
  commit: () => void,
): Promise<void> {
  const ticket = ++warpTicket;
  playWarp(payload.direction);

  if (reducedMotionNow()) {
    if (preload) await preload().catch(() => undefined);
    if (ticket !== warpTicket) return;
    commit();
    useWarpStore.getState().setPhase("idle");
    return;
  }

  useWarpStore.getState().startWarp(payload);

  // 离场俯冲期与目标模块预加载并行，通常在俯冲到达峰值前模块已就绪
  const preloadPromise = preload ? preload().catch(() => undefined) : Promise.resolve();
  await sleep(300);
  if (ticket !== warpTicket) return;

  useWarpStore.getState().setPhase("hold");
  await preloadPromise;
  if (ticket !== warpTicket) return;

  // 在辉光交接峰值切入新场景，并让新场景立刻处于纵深着陆初始位（stage = +1）
  warpSignal.stage = 1;
  commit();
  await waitRenderFrames(2);
  if (ticket !== warpTicket) return;

  useWarpStore.getState().setPhase("out");
  await sleep(520);
  if (ticket !== warpTicket) return;

  useWarpStore.getState().setPhase("idle");
}

/**
 * 切换全屏。浏览器拒绝时静默返回，不打断当前操作。
 */
export function toggleFullscreen(): void {
  if (document.fullscreenElement) {
    void document.exitFullscreen();
    return;
  }
  void document.documentElement.requestFullscreen().catch(() => undefined);
}

/**
 * 回到主世界，并让页面回到入口。
 */
export function exitToWorld(): void {
  const state = useNexusStore.getState();
  if (state.viewMode === "world") {
    state.setOverlay("none");
    window.scrollTo({ top: 0, behavior: reducedMotionNow() ? "auto" : "smooth" });
    playTick("low");
    return;
  }

  void runWarpTransition(
    {
      code: "SECTOR 001 // ORBITAL CORE",
      label: "主世界空间",
      accent: "#E8C48E",
      secondaryAccent: "#7B78FF",
      direction: "out",
    },
    null,
    () => {
      useNexusStore.getState().exitToWorld();
      window.scrollTo({ top: 0, behavior: "auto" });
    },
  );
}

/**
 * 直达沉浸式三维「六大实验室」展厅，不再弹出割裂的列表框。
 */
export function goToLabsHall(): void {
  const state = useNexusStore.getState();
  const scrollToDiscovery = (behavior: ScrollBehavior) => {
    const el = document.getElementById("discovery");
    if (el) {
      el.scrollIntoView({ behavior, block: "start" });
    } else {
      window.scrollTo({ top: window.innerHeight, behavior });
    }
    if (behavior === "auto") syncWorldScroll();
  };

  if (state.viewMode === "world") {
    state.setOverlay("none");
    scrollToDiscovery(reducedMotionNow() ? "auto" : "smooth");
    playTick("mid");
    return;
  }

  state.setOverlay("none");
  void runWarpTransition(
    {
      code: "02 // EXHIBITION STAGE",
      label: "六大实验室",
      accent: "#E8C48E",
      secondaryAccent: "#7B78FF",
      direction: "out",
    },
    null,
    () => {
      useNexusStore.getState().exitToWorld();
      requestAnimationFrame(() => scrollToDiscovery("auto"));
    },
  );
}

/**
 * 进入一个实验室：以真实三维相机空间穿梭融合切入目标实验舱。
 */
export function enterLab(id: LabId): void {
  const state = useNexusStore.getState();
  const lab = LAB_REGISTRY[id];
  if (state.viewMode === "lab" && state.activeLab === id) {
    state.setOverlay("none");
    return;
  }

  const direction: WarpDirection = state.viewMode === "lab" ? "switch" : "in";
  state.setOverlay("none");

  void runWarpTransition(
    {
      code: `${lab.index} ${lab.code}`,
      label: lab.name,
      accent: lab.accent,
      secondaryAccent: lab.secondaryAccent,
      direction,
    },
    () => loadLabScene(id),
    () => {
      useNexusStore.getState().enterLab(id);
    },
  );
}

/**
 * 从画廊作品直接还原对应实验室的子模式与全部参数，并空间穿梭进入。
 */
export function restoreLabSnapshot(id: LabId, modeIndex: number, params: LabParams): void {
  const store = useNexusStore.getState();
  store.setLabMode(id, modeIndex);
  store.setLabParam(id, "intensity", params.intensity);
  store.setLabParam(id, "speed", params.speed);
  store.setLabParam(id, "detail", params.detail);
  enterLab(id);
}

/**
 * 在当前激活的实验室中定格一帧快照并存入画廊。
 */
export function captureLabSnapshot(): boolean {
  const item = useGalleryStore.getState().captureActiveLab();
  if (!item) return false;
  playSnapshot();
  return true;
}

/**
 * 监听全局快捷键。输入框聚焦时不拦截，避免影响以后的文本操作。
 */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;

      const key = event.key.toLowerCase();
      const store = useNexusStore.getState();

      if (event.key === "Escape") {
        if (store.activeOverlay !== "none") store.setOverlay("none");
        else if (store.viewMode === "lab") exitToWorld();
        return;
      }

      if (key === "f") {
        event.preventDefault();
        toggleFullscreen();
        return;
      }
      if (key === "m") {
        if (!store.soundEnabled) unlockSound();
        store.toggleSound();
        playTick("mid");
        return;
      }
      if (key === "r") {
        store.resetActive();
        playTick("low");
        return;
      }
      if (key === "s" && store.viewMode === "lab" && store.activeOverlay === "none") {
        event.preventDefault();
        captureLabSnapshot();
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        store.togglePaused();
        return;
      }
      if (key === "h") {
        store.toggleOverlay("help");
        return;
      }

      const lab = labByShortcut(event.key);
      if (lab) enterLab(lab.id);
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      warpTicket += 1;
    };
  }, []);
}
