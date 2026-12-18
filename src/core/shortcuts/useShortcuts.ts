import { useEffect } from "react";
import { LAB_REGISTRY, labByShortcut } from "../../labs/registry";
import type { LabId, LabParams } from "../../types/nexus";
import { playSnapshot, playTick, playWarp, unlockSound } from "../audio/sound";
import { useGalleryStore } from "../gallery/galleryStore";
import { reducedMotionNow, useNexusStore } from "../store/useNexusStore";
import { useWarpStore } from "../store/useWarpStore";

let swapTimer = 0;
let endTimer = 0;

/**
 * 清理尚未完成的跃迁定时器，防止连续快速切换导致状态错位。
 */
function clearWarpTimers(): void {
  if (swapTimer) {
    window.clearTimeout(swapTimer);
    swapTimer = 0;
  }
  if (endTimer) {
    window.clearTimeout(endTimer);
    endTimer = 0;
  }
}

/**
 * 执行带空间全息跃迁过渡的场景切换；减弱动效模式下立即直切。
 */
function runWarpTransition(
  payload: { code: string; label: string; accent: string; direction: "in" | "out" | "switch" },
  commit: () => void,
): void {
  clearWarpTimers();
  playWarp(payload.direction);

  if (reducedMotionNow()) {
    commit();
    useWarpStore.getState().setPhase("idle");
    return;
  }

  const warp = useWarpStore.getState();
  warp.startWarp({ code: payload.code, label: payload.label, accent: payload.accent });

  swapTimer = window.setTimeout(() => {
    commit();
    useWarpStore.getState().setPhase("out");
  }, 190);

  endTimer = window.setTimeout(() => {
    useWarpStore.getState().setPhase("idle");
  }, 470);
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

  runWarpTransition(
    {
      code: "SECTOR 001 // ORBITAL CORE",
      label: "返回主世界空间",
      accent: "#38F8D4",
      direction: "out",
    },
    () => {
      useNexusStore.getState().exitToWorld();
      window.scrollTo({ top: 0, behavior: "auto" });
    },
  );
}

/**
 * 进入一个实验室，并在全息跃迁峰值切换场景与收起浮层。
 */
export function enterLab(id: LabId): void {
  const state = useNexusStore.getState();
  const lab = LAB_REGISTRY[id];
  if (state.viewMode === "lab" && state.activeLab === id) {
    state.setOverlay("none");
    return;
  }

  const direction = state.viewMode === "lab" ? "switch" : "in";
  state.setOverlay("none");

  runWarpTransition(
    {
      code: `${lab.index} ${lab.code}`,
      label: `跃迁至 · ${lab.name}`,
      accent: lab.accent,
      direction,
    },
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
      clearWarpTimers();
    };
  }, []);
}
