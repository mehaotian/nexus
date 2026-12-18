import { useNexusStore } from "../../core/store/useNexusStore";
import type { MotionMode, QualityMode } from "../../types/nexus";
import { OverlayFrame } from "./OverlayFrame";

const QUALITY: { id: QualityMode; label: string }[] = [
  { id: "auto", label: "自动" },
  { id: "high", label: "高" },
  { id: "medium", label: "中" },
  { id: "low", label: "低" },
];
const MOTION: { id: MotionMode; label: string }[] = [
  { id: "system", label: "跟随系统" },
  { id: "full", label: "完整" },
  { id: "reduce", label: "减弱" },
];
const TIER_LABEL = { high: "高", medium: "中", low: "低" };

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
    <OverlayFrame id="settings" kicker="系统" title="设置">
      <div className="setting-block">
        <div className="setting-label">
          <span>性能</span>
          <span>{TIER_LABEL[resolvedTier]} · {fps} 帧</span>
        </div>
        <div className="segment">
          {QUALITY.map((mode) => (
            <button key={mode.id} type="button" aria-pressed={qualityMode === mode.id} onClick={() => setQualityMode(mode.id)}>
              {mode.label}
            </button>
          ))}
        </div>
      </div>
      <div className="setting-block">
        <div className="setting-label">
          <span>动效</span>
        </div>
        <div className="segment">
          {MOTION.map((mode) => (
            <button key={mode.id} type="button" aria-pressed={motionMode === mode.id} onClick={() => setMotionMode(mode.id)}>
              {mode.label}
            </button>
          ))}
        </div>
      </div>
    </OverlayFrame>
  );
}
