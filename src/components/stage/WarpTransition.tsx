import { type CSSProperties, useEffect } from "react";
import { useWarpStore } from "../../core/store/useWarpStore";

/**
 * 与 WebGL 实时三维空间跃迁完全融合的极简光学 HUD 层：
 * 不盖黑幕、不弹加载框，画面中央 100% 留给正在穿梭的真实三维场景，仅同步全局 HUD 景深渐隐并在顶部滑过一道细若发丝的空间航标。
 */
export function WarpTransition() {
  const phase = useWarpStore((state) => state.phase);
  const silentHud = useWarpStore((state) => state.silentHud);
  const code = useWarpStore((state) => state.code);
  const label = useWarpStore((state) => state.label);
  const accent = useWarpStore((state) => state.accent);

  useEffect(() => {
    const root = document.documentElement;
    if (phase === "idle" || silentHud) {
      delete root.dataset.warp;
    } else {
      root.dataset.warp = phase;
    }
    return () => {
      delete root.dataset.warp;
    };
  }, [phase, silentHud]);

  if (phase === "idle" || silentHud) return null;

  const style = { "--warp-accent": accent } as CSSProperties;

  return (
    <div className={`warp-overlay is-${phase}`} style={style} aria-hidden="true">
      <div className="warp-lens-edge" />
      <div className="warp-beacon">
        <i className="warp-beacon-dot" />
        <span className="warp-beacon-code">{code}</span>
        <span className="warp-beacon-sep" />
        <strong className="warp-beacon-name">{label}</strong>
      </div>
    </div>
  );
}
