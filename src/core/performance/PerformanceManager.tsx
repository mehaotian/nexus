import { useEffect } from "react";
import { initialTier } from "./tier";
import { motionIsReduced, useNexusStore } from "../store/useNexusStore";
import type { QualityTier } from "../../types/nexus";

/**
 * 采样帧率并按启动硬件档位锁定渲染分辨率与后处理管线：
 * 避免运行中因短暂帧率波动反复升降画质导致 DPR/EffectComposer/几何体销毁重建而闪屏。
 */
export function PerformanceManager() {
  const qualityMode = useNexusStore((state) => state.qualityMode);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const applySystem = () => useNexusStore.getState().setSystemReduced(media.matches);
    applySystem();
    media.addEventListener("change", applySystem);

    const onVisibility = () => useNexusStore.getState().setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    onVisibility();

    return () => {
      media.removeEventListener("change", applySystem);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    const tier: QualityTier = qualityMode === "auto" ? initialTier() : qualityMode;
    useNexusStore.getState().setResolvedTier(tier);

    let raf = 0;
    const sample = (now: number) => {
      frames += 1;
      if (now - last >= 500) {
        const fps = Math.round((frames * 1000) / (now - last));
        useNexusStore.getState().setFps(fps);
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(sample);
    };

    raf = requestAnimationFrame(sample);
    return () => cancelAnimationFrame(raf);
  }, [qualityMode]);

  return null;
}

/**
 * 给界面读取当前减少动效的结果。
 */
export function useReducedMotion(): boolean {
  const motionMode = useNexusStore((state) => state.motionMode);
  const systemReduced = useNexusStore((state) => state.systemReduced);
  return motionIsReduced(motionMode, systemReduced);
}
