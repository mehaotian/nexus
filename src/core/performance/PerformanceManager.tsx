import { useEffect } from "react";
import { initialTier } from "./tier";
import { motionIsReduced, useNexusStore } from "../store/useNexusStore";
import type { QualityTier } from "../../types/nexus";

/**
 * 采样帧率，并在自动档里用滞回升降画质，避免来回跳动。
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
    let lowStreak = 0;
    let highStreak = 0;
    let tier: QualityTier = qualityMode === "auto" ? initialTier() : qualityMode;
    useNexusStore.getState().setResolvedTier(tier);

    let raf = 0;
    const sample = (now: number) => {
      frames += 1;
      if (now - last >= 500) {
        const fps = Math.round((frames * 1000) / (now - last));
        const store = useNexusStore.getState();
        store.setFps(fps);
        if (store.qualityMode === "auto" && !store.hidden) {
          if (fps < 42) {
            lowStreak += 1;
            highStreak = 0;
          } else if (fps > 56) {
            highStreak += 1;
            lowStreak = 0;
          } else {
            lowStreak = 0;
            highStreak = 0;
          }
          if (lowStreak >= 3 && tier !== "low") {
            tier = tier === "high" ? "medium" : "low";
            lowStreak = 0;
            store.setResolvedTier(tier);
          } else if (highStreak >= 6 && tier !== "high") {
            tier = tier === "low" ? "medium" : "high";
            highStreak = 0;
            store.setResolvedTier(tier);
          }
        } else if (store.qualityMode !== "auto") {
          tier = store.qualityMode;
          store.setResolvedTier(tier);
        }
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
