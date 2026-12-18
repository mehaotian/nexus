import { useNexusStore } from "../../core/store/useNexusStore";
import type { MotionMode, QualityMode } from "../../types/nexus";
import { OverlayFrame } from "./OverlayFrame";

const QUALITY: QualityMode[] = ["auto", "high", "medium", "low"];
const MOTION: MotionMode[] = ["system", "full", "reduce"];

/**
 * 全局设置。画质和动效选择会立刻作用于渲染和滚动。
 */
export function SettingsPanel() {
  const qualityMode = useNexusStore((state) => state.qualityMode);
  const resolvedTier = useNexusStore((state) => state.resolvedTier);
  const motionMode = useNexusStore((state) => state.motionMode);
  const fps = useNexusStore((state) => state.fps);
  const setQualityMode = useNexusStore((state) => state.setQualityMode);
  const setMotionMode = useNexusStore((state) => state.setMotionMode);

  return (
    <OverlayFrame id="settings" kicker="SYSTEM" title="SETTINGS">
      <div className="setting-block">
        <div className="setting-label">
          <span>PERFORMANCE</span>
          <span>{resolvedTier.toUpperCase()} · {fps} FPS</span>
        </div>
        <div className="segment">
          {QUALITY.map((mode) => (
            <button key={mode} type="button" aria-pressed={qualityMode === mode} onClick={() => setQualityMode(mode)}>
              {mode.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="setting-block">
        <div className="setting-label">
          <span>MOTION</span>
        </div>
        <div className="segment">
          {MOTION.map((mode) => (
            <button key={mode} type="button" aria-pressed={motionMode === mode} onClick={() => setMotionMode(mode)}>
              {mode.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    </OverlayFrame>
  );
}
