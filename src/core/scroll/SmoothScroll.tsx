import Lenis from "lenis";
import { useEffect } from "react";
import { useReducedMotion } from "../performance/PerformanceManager";
import { useNexusStore } from "../store/useNexusStore";

/**
 * 只在主世界滚动时启用平滑滚动。实验室和浮层打开后立刻停掉，避免抢走滚轮。
 */
export function SmoothScroll() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const overlay = useNexusStore((state) => state.activeOverlay);
  const reduced = useReducedMotion();
  const active = viewMode === "world" && overlay === "none" && !reduced;

  useEffect(() => {
    if (!active) return;
    const lenis = new Lenis({ lerp: 0.12, smoothWheel: true, autoRaf: false });
    let raf = 0;
    const loop = (time: number) => {
      lenis.raf(time);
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
