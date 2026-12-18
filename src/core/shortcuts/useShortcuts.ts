import { useEffect } from "react";
import { labByShortcut } from "../../labs/registry";
import type { LabId } from "../../types/nexus";
import { playTick, unlockSound } from "../audio/sound";
import { useNexusStore } from "../store/useNexusStore";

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
  useNexusStore.getState().exitToWorld();
  window.scrollTo({ top: 0, behavior: "auto" });
  playTick("low");
}

/**
 * 进入一个实验室，并收起当前浮层。
 */
export function enterLab(id: LabId): void {
  useNexusStore.getState().enterLab(id);
  playTick("high");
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
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
