import { useEffect, useRef } from "react";
import { syncWorldScroll, worldScroll } from "../../core/scroll/scrollState";
import { useNexusStore } from "../../core/store/useNexusStore";

/**
 * 极简空间深度光丝：在首屏最左边缘保留一根 1px 垂直光丝，步入第二屏全屏实景展厅后自动退隐把画幅彻底让给三维作品。
 */
export function Aperture() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const inExhibition = useNexusStore((state) => state.inExhibition);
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
    <div className={inExhibition ? "aperture is-quiet" : "aperture"} aria-hidden="true">
      <div className="depth-rail">
        <span className="depth-end">00</span>
        <div className="depth-track">
          <span className="depth-fill" ref={fillRef} />
          <span className="depth-dot" ref={dotRef} />
        </div>
        <span className="depth-end">01</span>
      </div>
    </div>
  );
}
