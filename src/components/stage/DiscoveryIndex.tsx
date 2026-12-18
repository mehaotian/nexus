import { enterLab } from "../../core/shortcuts/useShortcuts";
import { LAB_LIST } from "../../labs/registry";

/**
 * 实验室目录。空间通道里的三维入口会在下一阶段替换这份索引。
 */
export function DiscoveryIndex() {
  return (
    <section className="discovery" id="discovery" aria-labelledby="discovery-title">
      <div className="discovery-head">
        <p className="kicker">02 — DISCOVERY</p>
        <h2 id="discovery-title">SIX LABORATORIES</h2>
      </div>
      <div className="index-list">
        {LAB_LIST.map((lab) => (
          <button key={lab.id} type="button" className="index-row" data-cursor="ENTER" onClick={() => enterLab(lab.id)}>
            <span className="index-no">{lab.index}</span>
            <span className="index-copy">
              <strong>{lab.name}</strong>
              <span>{lab.summary}</span>
            </span>
            <span className="index-key">{lab.shortcut}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
