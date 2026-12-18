import { enterLab } from "../../core/shortcuts/useShortcuts";
import { LAB_LIST } from "../../labs/registry";
import { OverlayFrame } from "./OverlayFrame";

/**
 * 实验室快速入口。选择后直接进入对应空间。
 */
export function LabsDrawer() {
  return (
    <OverlayFrame id="labs" kicker="INDEX" title="LABS">
      <div className="choice-list">
        {LAB_LIST.map((lab) => (
          <button key={lab.id} type="button" className="choice" onClick={() => enterLab(lab.id)}>
            <span>{lab.index}</span>
            <span>
              <strong>{lab.name}</strong>
              <small>{lab.summary}</small>
            </span>
          </button>
        ))}
      </div>
    </OverlayFrame>
  );
}
