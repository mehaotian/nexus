import { useEffect } from "react";
import { useNexusStore } from "../store/useNexusStore";
import { syncWorldScroll, worldScroll } from "./scrollState";
import { updateScrollVeil } from "./transitionSignal";

/**
 * 同步浏览器原生滚动进度到三维场景，避免第三方滚轮劫持在 macOS 触控板与高刷屏上引入额外输入延迟。
 */
export function SmoothScroll() {
  const viewMode = useNexusStore((state) => state.viewMode);

  useEffect(() => {
    if (viewMode !== "world") {
      worldScroll.progress = 0;
      worldScroll.chapter = 0;
      worldScroll.velocity = 0;
      updateScrollVeil(0, false);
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

  return null;
}
