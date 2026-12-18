import { useEffect, useRef } from "react";
import { syncWorldScroll, worldScroll } from "../../core/scroll/scrollState";
import { useNexusStore } from "../../core/store/useNexusStore";

/**
 * 极简空间深度光丝：仅在主世界视口最左边缘保留一根 1px 垂直光丝与随滚动滑行的香槟金光点，完全透传交互。
 */
export function Aperture() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const dotRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (viewMode !== "world") return;

    /**
     * 将当前主世界滚动进度直接写入左侧深度光丝 DOM，避免引发多余重绘。
     */
    const updateRail = () => {
      syncWorldScroll();
      const progress = Math.min(1, Math.max(0, worldScroll.progress));
      if (fillRef.current) fillRef.current.style.transform = `scaleY(${progress.toFixed(4)})`;
      if (dotRef.current) dotRef.current.style.top = `${(progress * 100).toFixed(2)}%`;
    };

    updateRail();
    window.addEventListener("scroll", updateRail, { passive: true });
    window.addEventListener("resize", updateRail);
    return () => {
      window.removeEventListener("scroll", updateRail);
      window.removeEventListener("resize", updateRail);
    };
  }, [viewMode]);

  if (viewMode !== "world") return null;

  return (
    <div className="aperture" aria-hidden="true">
      <div className="depth-rail">
        <span className="depth-end">00</span>
        <div className="depth-track">
          <span className="depth-fill" ref={fillRef} />
          <span className="depth-dot" ref={dotRef} />
        </div>
        <span className="depth-end">06</span>
      </div>
    </div>
  );
}
