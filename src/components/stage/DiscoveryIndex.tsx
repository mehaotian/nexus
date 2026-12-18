import type { CSSProperties } from "react";
import { playHover } from "../../core/audio/sound";
import { enterLab, preloadLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST } from "../../labs/registry";

/**
 * 极简美术馆展签式探索通道：左右错落排布并保留中央三维雕塑纵深走廊，悬停双向触发空间共振与极透雾层，点击直达实验舱。
 */
export function DiscoveryIndex() {
  const hoveredLab = useNexusStore((state) => state.hoveredLab);
  const setHoveredLab = useNexusStore((state) => state.setHoveredLab);

  return (
    <section className="discovery" id="discovery" aria-labelledby="discovery-title">
      <div className="discovery-head">
        <p className="kicker">02 / EXHIBITION CHAMBERS</p>
        <div className="discovery-title-row">
          <h2 id="discovery-title">六大实验室</h2>
          <p className="discovery-sub">悬停唤醒空间共振 · 点击步入实时三维实验空间</p>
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
              className={isHot ? "chamber-placard is-hot" : "chamber-placard"}
              style={style}
              data-cursor={`进入 · ${lab.name}`}
              onPointerEnter={() => {
                setHoveredLab(lab.id);
                preloadLab(lab.id);
                playHover();
              }}
              onPointerLeave={() => setHoveredLab(null)}
              onClick={() => enterLab(lab.id)}
            >
              <span className="placard-beam" aria-hidden="true" />
              <div className="placard-top">
                <span className="placard-no">{lab.index}</span>
                <span className="placard-arrow" aria-hidden="true">
                  ↗
                </span>
              </div>

              <div className="placard-body">
                <h3>{lab.name}</h3>
                <p>{lab.tagline}</p>
              </div>

              <div className="placard-tags" aria-label="实验模式">
                {lab.modes.map((mode) => (
                  <span key={mode} className="placard-tag">
                    {mode}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
