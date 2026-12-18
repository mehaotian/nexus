import { type CSSProperties, useState } from "react";
import { playTick } from "../../core/audio/sound";
import { enterLab, exitToWorld } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST, LAB_REGISTRY } from "../../labs/registry";
import type { LabId } from "../../types/nexus";
import { RangeField } from "../controls/RangeField";

const SHORT_LAB_NAMES: Record<LabId, string> = {
  particle: "粒子",
  fluid: "流体",
  physics: "物理",
  geometry: "几何",
  material: "材质",
  audio: "声音",
};

/**
 * 科幻实验室交互控制台：左上悬浮头标与操作提示、左下六舱微导航瞬移、右下可折叠切角参数控制台。
 */
export function LabOverlay() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const activeLab = useNexusStore((state) => state.activeLab);
  const params = useNexusStore((state) => (activeLab ? state.labParams[activeLab] : null));
  const activeMode = useNexusStore((state) => (activeLab ? state.labModes[activeLab] : 0));
  const setLabParam = useNexusStore((state) => state.setLabParam);
  const setLabMode = useNexusStore((state) => state.setLabMode);
  const triggerLabPulse = useNexusStore((state) => state.triggerLabPulse);
  const resetActive = useNexusStore((state) => state.resetActive);
  const [collapsed, setCollapsed] = useState(false);
  const [pulsing, setPulsing] = useState(false);

  if (viewMode !== "lab" || !activeLab || !params) return null;
  const lab = LAB_REGISTRY[activeLab];
  const themeStyle = {
    "--lab-accent": lab.accent,
    "--lab-accent-2": lab.secondaryAccent,
  } as CSSProperties;

  /**
   * 触发当前实验室的高能脉冲事件并附带短暂视觉回弹反馈。
   */
  const handlePulse = () => {
    triggerLabPulse();
    playTick("high");
    setPulsing(true);
    window.setTimeout(() => setPulsing(false), 320);
  };

  return (
    <section className="lab-overlay" aria-label={lab.name} style={themeStyle}>
      <div className="lab-hud-head">
        <div className="lab-badge">
          <span className="lab-badge-code">
            <i>{lab.index}</i>
            <span>{lab.code}</span>
          </span>
          <h2>{lab.name}</h2>
        </div>
        <p className="lab-hint-bar">
          <i className="lab-hint-dot" aria-hidden="true" />
          <span>{lab.hint}</span>
        </p>
      </div>

      <div className="lab-bottom-row">
        <nav className="lab-rail" aria-label="实验室快速切换">
          {LAB_LIST.map((item) => {
            const current = item.id === activeLab;
            const itemStyle = { "--lab-accent": item.accent } as CSSProperties;
            return (
              <button
                key={item.id}
                type="button"
                className={current ? "lab-rail-btn is-active" : "lab-rail-btn"}
                style={itemStyle}
                aria-current={current ? "page" : undefined}
                data-cursor={item.name}
                onClick={() => {
                  if (!current) enterLab(item.id);
                }}
              >
                <span className="lab-rail-idx">{item.index}</span>
                <span className="lab-rail-name">{SHORT_LAB_NAMES[item.id]}</span>
              </button>
            );
          })}
        </nav>

        <aside className={collapsed ? "lab-panel is-collapsed" : "lab-panel"} aria-label="实验参数控制台">
          <div className="lab-panel-head">
            <span className="lab-panel-title">
              <i className="lab-live-dot" aria-hidden="true" />
              <span>CONSOLE // {lab.milestone}</span>
            </span>
            <button
              type="button"
              className="lab-collapse-btn"
              aria-expanded={!collapsed}
              data-cursor={collapsed ? "展开" : "收起"}
              onClick={() => {
                setCollapsed((prev) => !prev);
                playTick("low");
              }}
            >
              {collapsed ? "展开控制台" : "收起"}
            </button>
          </div>

          {!collapsed ? (
            <div className="lab-panel-body">
              <div className="lab-modes" role="group" aria-label="实验子模式">
                {lab.modes.map((modeLabel, index) => {
                  const selected = activeMode === index;
                  return (
                    <button
                      key={modeLabel}
                      type="button"
                      className={selected ? "lab-mode-btn is-active" : "lab-mode-btn"}
                      aria-pressed={selected}
                      data-cursor="切换模式"
                      onClick={() => {
                        setLabMode(activeLab, index);
                        playTick("mid");
                      }}
                    >
                      <span className="lab-mode-idx">0{index + 1}</span>
                      <span>{modeLabel}</span>
                    </button>
                  );
                })}
              </div>

              <div className="lab-sliders">
                <RangeField
                  label={lab.paramLabels.intensity}
                  value={params.intensity}
                  onChange={(value) => setLabParam(activeLab, "intensity", value)}
                />
                <RangeField
                  label={lab.paramLabels.speed}
                  value={params.speed}
                  onChange={(value) => setLabParam(activeLab, "speed", value)}
                />
                <RangeField
                  label={lab.paramLabels.detail}
                  value={params.detail}
                  onChange={(value) => setLabParam(activeLab, "detail", value)}
                />
              </div>

              <button
                type="button"
                className={pulsing ? "lab-pulse-btn is-pulsing" : "lab-pulse-btn"}
                data-cursor="触发脉冲"
                onClick={handlePulse}
              >
                <span className="lab-pulse-glow" aria-hidden="true" />
                <span className="lab-pulse-icon" aria-hidden="true">◈</span>
                <span>{lab.actionLabel}</span>
              </button>

              <div className="lab-actions">
                <button
                  type="button"
                  data-cursor="重置"
                  onClick={() => {
                    resetActive();
                    playTick("low");
                  }}
                >
                  重置
                </button>
                <button type="button" className="is-exit" data-cursor="返回" onClick={exitToWorld}>
                  返回世界 (ESC)
                </button>
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
