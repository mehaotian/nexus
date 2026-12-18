import type { CSSProperties } from "react";
import { useWarpStore } from "../../core/store/useWarpStore";

/**
 * 全息空间跃迁转场层：在主世界与六个实验室之间切换时，以中心光环扩张与扫描光幕完成无割裂穿越。
 */
export function WarpTransition() {
  const phase = useWarpStore((state) => state.phase);
  const code = useWarpStore((state) => state.code);
  const label = useWarpStore((state) => state.label);
  const accent = useWarpStore((state) => state.accent);

  if (phase === "idle") return null;

  const style = { "--warp-accent": accent } as CSSProperties;

  return (
    <div className={`warp-overlay is-${phase}`} style={style} aria-hidden="true">
      <div className="warp-flash" />
      <div className="warp-ring warp-ring-outer" />
      <div className="warp-ring warp-ring-inner" />
      <div className="warp-scanline" />
      <div className="warp-readout">
        <span className="warp-code">{code}</span>
        <strong>{label}</strong>
      </div>
    </div>
  );
}
