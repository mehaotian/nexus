import { useEffect } from "react";
import { LAB_REGISTRY, labByShortcut } from "../../labs/registry";
import type { LabId, LabParams } from "../../types/nexus";
import { playSnapshot, playTick, playWarp, unlockSound } from "../audio/sound";
import { useGalleryStore } from "../gallery/galleryStore";
import { reducedMotionNow, useNexusStore } from "../store/useNexusStore";
import { type WarpDirection, useWarpStore } from "../store/useWarpStore";

let warpTicket = 0;

/**
 * 等待指定毫秒数。
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * 等待连续数个浏览器动画帧，确保新实验室的 WebGL 着色器编译与首帧渲染完成后再揭开跃迁光幕。
 */
async function waitRenderFrames(count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/**
 * 执行带真实预加载同步的星际跃迁转场：先加速进入跃迁隧道，待目标场景模块加载并渲染首帧后再丝滑减速揭幕。
 */
async function runWarpTransition(
  payload: { code: string; label: string; accent: string; direction: WarpDirection },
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

  // 跃迁加速阶段与目标实验室代码包预加载并行执行
  const preloadPromise = preload ? preload().catch(() => undefined) : Promise.resolve();
  await sleep(240);
  if (ticket !== warpTicket) return;

  useWarpStore.getState().setPhase("hold");
  await preloadPromise;
  if (ticket !== warpTicket) return;

  // 在完全遮蔽的跃迁峰值切换场景，并等待新场景完成挂载与首帧绘制
  commit();
  await waitRenderFrames(4);
  if (ticket !== warpTicket) return;

  useWarpStore.getState().setPhase("out");
  await sleep(360);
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
      label: "返回主世界空间",
      accent: "#E8C48E",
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
 * 进入一个实验室：预加载对应实验包，在星际跃迁隧道峰值完成切换，绝不闪现首页。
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
      label: `跃迁至 · ${lab.name}`,
      accent: lab.accent,
      direction,
    },
    () => lab.loadScene(),
    () => {
      useNexusStore.getState().enterLab(id);
    },
  );
}

/**
 * 从画廊作品直接还原对应实验室的子模式与全部参数，并跃迁进入。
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
