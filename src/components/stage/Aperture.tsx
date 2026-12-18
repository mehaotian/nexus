import { useEffect, useRef } from "react";
import { syncWorldScroll, worldScroll } from "../../core/scroll/scrollState";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_REGISTRY } from "../../labs/registry";

/**
 * 空间取景准星系统：四角精密坐标标尺与左侧垂直空间深度进度条，完全透传鼠标交互。
 */
export function Aperture() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const activeLab = useNexusStore((state) => state.activeLab);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const sectorRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (viewMode !== "world") return;

    /**
     * 将当前主世界滚动进度直接同步至左侧深度进度条 DOM，避免触发 React 重绘。
     */
    const updateRail = () => {
      syncWorldScroll();
      const progress = Math.min(1, Math.max(0, worldScroll.progress));
      if (fillRef.current) fillRef.current.style.transform = `scaleY(${progress.toFixed(4)})`;
      if (thumbRef.current) thumbRef.current.style.top = `${(progress * 100).toFixed(2)}%`;
      if (sectorRef.current) {
        sectorRef.current.textContent = progress < 0.48 ? "01 核心" : "02 探索";
      }
    };

    updateRail();
    window.addEventListener("scroll", updateRail, { passive: true });
    window.addEventListener("resize", updateRail);
    return () => {
      window.removeEventListener("scroll", updateRail);
      window.removeEventListener("resize", updateRail);
    };
  }, [viewMode]);

  const activeLabInfo = activeLab ? LAB_REGISTRY[activeLab] : null;

  return (
    <div className="aperture" aria-hidden="true">
      <div className="ap-corner tl">
        <span className="ap-ruler-h" />
        <span className="ap-ruler-v" />
        <span className="ap-tag">FOV 40° // ACES</span>
      </div>

      <div className="ap-corner tr">
        <span className="ap-ruler-h" />
        <span className="ap-ruler-v" />
        <span className="ap-tag">{activeLabInfo ? activeLabInfo.code : "ORBITAL-SYNC"}</span>
      </div>

      <div className="ap-corner bl">
        <span className="ap-ruler-h" />
        <span className="ap-ruler-v" />
      </div>

      <div className="ap-corner br">
        <span className="ap-ruler-h" />
        <span className="ap-ruler-v" />
      </div>

      <span className="ap-tick top" />
      <span className="ap-tick bottom" />
      <span className="ap-tick right" />

      {viewMode === "world" ? (
        <div className="depth-rail">
          <span className="depth-end">01</span>
          <div className="depth-track">
            <span className="depth-ticks" />
            <span className="depth-fill" ref={fillRef} />
            <span className="depth-thumb" ref={thumbRef} />
          </div>
          <span className="depth-end">02</span>
          <span className="depth-label" ref={sectorRef}>01 核心</span>
        </div>
      ) : null}
    </div>
  );
}
