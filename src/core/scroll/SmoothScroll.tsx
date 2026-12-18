import Lenis from "lenis";
import { useEffect } from "react";
import { useReducedMotion } from "../performance/PerformanceManager";
import { useNexusStore } from "../store/useNexusStore";
import { syncWorldScroll, worldScroll } from "./scrollState";

/**
 * 只在主世界滚动时启用平滑滚动，同时把滚动进度同步到三维场景。
 */
export function SmoothScroll() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const overlay = useNexusStore((state) => state.activeOverlay);
  const reduced = useReducedMotion();
  const active = viewMode === "world" && overlay === "none" && !reduced;

  useEffect(() => {
    if (viewMode !== "world") {
      worldScroll.progress = 0;
      worldScroll.velocity = 0;
      return;
    }
    const onScroll = () => syncWorldScroll();
    syncWorldScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [viewMode]);

  useEffect(() => {
    if (!active) return;
    const lenis = new Lenis({ lerp: 0.11, smoothWheel: true, autoRaf: false });
    let raf = 0;
    const loop = (time: number) => {
      lenis.raf(time);
      syncWorldScroll();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      lenis.destroy();
    };
  }, [active]);

  return null;
}
