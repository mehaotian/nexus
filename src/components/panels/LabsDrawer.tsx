import type { CSSProperties } from "react";
import { enterLab, preloadLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST } from "../../labs/registry";
import { OverlayFrame } from "./OverlayFrame";

/**
 * 实验室快捷跃迁抽屉：采用切角全息舱样式，展示代号、短标语与快捷键并同步悬停状态。
 */
export function LabsDrawer() {
  const activeLab = useNexusStore((state) => state.activeLab);
  const setHoveredLab = useNexusStore((state) => state.setHoveredLab);

  return (
    <OverlayFrame id="labs" kicker="ORBITAL INDEX // 目录" title="实验舱矩阵">
      <div className="choice-list">
        {LAB_LIST.map((lab) => {
          const current = activeLab === lab.id;
          const style = {
            "--lab-accent": lab.accent,
            "--lab-accent-2": lab.secondaryAccent,
          } as CSSProperties;

          return (
            <button
              key={lab.id}
              type="button"
              className={current ? "choice is-current" : "choice"}
              style={style}
              data-cursor="跃迁"
              onPointerEnter={() => {
                setHoveredLab(lab.id);
                preloadLab(lab.id);
              }}
              onPointerLeave={() => setHoveredLab(null)}
              onClick={() => enterLab(lab.id)}
            >
              <span className="choice-index">{lab.index}</span>
              <span className="choice-body">
                <span className="choice-code">{lab.code}</span>
                <strong>{lab.name}</strong>
                <small>{lab.tagline}</small>
              </span>
              <kbd className="choice-key">{lab.shortcut}</kbd>
            </button>
          );
        })}
      </div>
    </OverlayFrame>
  );
}
