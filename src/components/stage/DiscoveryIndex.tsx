import type { CSSProperties } from "react";
import { enterLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST } from "../../labs/registry";

/**
 * 悬浮非对称全息实验舱矩阵：桌面端左右错落悬浮在三维空间雕塑两侧，留出中央纵深视界并实时响应悬停共振。
 */
export function DiscoveryIndex() {
  const hoveredLab = useNexusStore((state) => state.hoveredLab);
  const setHoveredLab = useNexusStore((state) => state.setHoveredLab);

  return (
    <section className="discovery" id="discovery" aria-labelledby="discovery-title">
      <div className="discovery-head">
        <p className="kicker">SECTOR 002 // HOLOGRAPHIC MATRIX</p>
        <div className="discovery-title-row">
          <h2 id="discovery-title">六大实验舱</h2>
          <p className="discovery-sub">悬停触发三维空间共振 · 点击直接跃迁进入实时实验空间</p>
        </div>
      </div>

      <div className="chamber-matrix">
        {LAB_LIST.map((lab) => {
          const isHot = hoveredLab === lab.id;
          const style = {
            "--lab-accent": lab.accent,
            "--lab-accent-2": lab.secondaryAccent,
          } as CSSProperties;

          return (
            <button
              key={lab.id}
              type="button"
              className={isHot ? "chamber-card is-hot" : "chamber-card"}
              style={style}
              data-cursor="跃迁进入"
              onPointerEnter={() => setHoveredLab(lab.id)}
              onPointerLeave={() => setHoveredLab(null)}
              onClick={() => enterLab(lab.id)}
            >
              <span className="chamber-beam" aria-hidden="true" />
              <div className="chamber-top">
                <span className="chamber-no">{lab.index}</span>
                <span className="chamber-code">{lab.code}</span>
                <span className="chamber-key">[{lab.shortcut}]</span>
              </div>

              <div className="chamber-body">
                <h3>{lab.name}</h3>
                <p>{lab.tagline}</p>
              </div>

              <div className="chamber-modes" aria-label="子模式">
                {lab.modes.map((mode) => (
                  <span key={mode} className="chamber-mode-tag">
                    {mode}
                  </span>
                ))}
              </div>

              <div className="chamber-foot">
                <span className="chamber-milestone">{lab.milestone}</span>
                <span className="chamber-enter">进入舱室 ↗</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
