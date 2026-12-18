import { playTick } from "../../core/audio/sound";
import { exitToWorld } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_REGISTRY } from "../../labs/registry";
import { RangeField } from "../controls/RangeField";

/**
 * 实验室工作台。右侧参数写入总线，场景灯光读取同一份数值。
 */
export function LabOverlay() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const activeLab = useNexusStore((state) => state.activeLab);
  const params = useNexusStore((state) => (activeLab ? state.labParams[activeLab] : null));
  const setLabParam = useNexusStore((state) => state.setLabParam);
  const resetActive = useNexusStore((state) => state.resetActive);

  if (viewMode !== "lab" || !activeLab || !params) return null;
  const lab = LAB_REGISTRY[activeLab];

  return (
    <section className="lab-overlay" aria-label={lab.name}>
      <div className="lab-copy">
        <p className="kicker">实验室 {lab.index} · {lab.milestone}</p>
        <h2>{lab.name}</h2>
        <p>{lab.summary}</p>
      </div>
      <aside className="lab-panel">
        <div className="lab-panel-head">
          <span>参数</span>
          <span>实时</span>
        </div>
        <RangeField label="强度" value={params.intensity} onChange={(value) => setLabParam(activeLab, "intensity", value)} />
        <RangeField label="速度" value={params.speed} onChange={(value) => setLabParam(activeLab, "speed", value)} />
        <RangeField label="细节" value={params.detail} onChange={(value) => setLabParam(activeLab, "detail", value)} />
        <div className="lab-actions">
          <button
            type="button"
            onClick={() => {
              resetActive();
              playTick("low");
            }}
          >
            重置
          </button>
          <button type="button" onClick={exitToWorld}>返回世界</button>
        </div>
      </aside>
    </section>
  );
}
