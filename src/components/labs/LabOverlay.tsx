import { type CSSProperties, useEffect, useRef, useState } from "react";
import { playHover, playSnapshot, playTick } from "../../core/audio/sound";
import { useGalleryStore } from "../../core/gallery/galleryStore";
import {
  EXPORT_SPECS,
  type ExportPreset,
  isUltraExporting,
  renderUltraHdPng,
} from "../../core/gallery/ultraExport";
import { captureLabSnapshot, enterLab, exitToWorld } from "../../core/shortcuts/useShortcuts";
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

const EXPORT_PRESETS: readonly ExportPreset[] = ["2k", "4k", "8k"];

type LabExportState = {
  preset: ExportPreset;
  phase: "rendering" | "done" | "error";
  done: number;
  total: number;
  message?: string;
};

/**
 * 极透磨砂实验室控制台：左上极简实验标头与操作提示，左下六舱微导航，右下可折叠参数与 2K/4K/8K 原生超清导出控制台。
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
  const setOverlay = useNexusStore((state) => state.setOverlay);
  const lastSavedAt = useGalleryStore((state) => state.lastSavedAt);

  const [collapsed, setCollapsed] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 820px)").matches,
  );
  const [pulsing, setPulsing] = useState(false);
  const [shutter, setShutter] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [exportState, setExportState] = useState<LabExportState | null>(null);
  const prevSavedRef = useRef(lastSavedAt);
  const exportTimerRef = useRef<number>(0);

  // 响应点击按钮或按 S 键触发的快照保存，给出快门闪光与轻提示
  useEffect(() => {
    if (lastSavedAt === 0 || lastSavedAt === prevSavedRef.current) return;
    prevSavedRef.current = lastSavedAt;
    setShutter(true);
    setToastVisible(true);
    const shutterTimer = window.setTimeout(() => setShutter(false), 260);
    const toastTimer = window.setTimeout(() => setToastVisible(false), 3200);
    return () => {
      window.clearTimeout(shutterTimer);
      window.clearTimeout(toastTimer);
    };
  }, [lastSavedAt]);

  useEffect(() => {
    return () => {
      if (exportTimerRef.current) window.clearTimeout(exportTimerRef.current);
    };
  }, []);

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

  /**
   * 定格当前三维画面与实验参数并写入画廊档案。
   */
  const handleSnapshot = () => {
    captureLabSnapshot();
  };

  /**
   * 调用原生分块超清导出引擎，将当前实验实时画面输出为 2K / 4K / 8K 无损 PNG。
   */
  const handleUltraExport = async (preset: ExportPreset) => {
    if (isUltraExporting()) return;
    if (exportTimerRef.current) {
      window.clearTimeout(exportTimerRef.current);
      exportTimerRef.current = 0;
    }

    const spec = EXPORT_SPECS[preset];
    const totalTiles = spec.tiles * spec.tiles;
    setToastVisible(false);
    setExportState({ preset, phase: "rendering", done: 0, total: totalTiles });
    playTick("mid");

    try {
      await renderUltraHdPng(preset, `nexus-${activeLab}`, (done, total) => {
        setExportState({ preset, phase: "rendering", done, total });
      });
      playSnapshot();
      setShutter(true);
      window.setTimeout(() => setShutter(false), 260);
      setExportState({ preset, phase: "done", done: totalTiles, total: totalTiles });
      exportTimerRef.current = window.setTimeout(() => setExportState(null), 3200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "超清导出失败";
      setExportState({ preset, phase: "error", done: 0, total: totalTiles, message: msg });
      exportTimerRef.current = window.setTimeout(() => setExportState(null), 3600);
    }
  };

  const isRendering = exportState?.phase === "rendering";

  return (
    <section className="lab-overlay" aria-label={lab.name} style={themeStyle}>
      {shutter ? <div className="shutter-flash" aria-hidden="true" /> : null}

      {exportState ? <LabExportPill state={exportState} /> : null}

      {toastVisible && !exportState ? (
        <div className="snapshot-toast" role="status" aria-live="polite">
          <i className="snapshot-toast-dot" aria-hidden="true" />
          <span>已定格快照并保存参数至画廊</span>
          <button
            type="button"
            onClick={() => {
              setToastVisible(false);
              setOverlay("gallery");
              playTick("mid");
            }}
          >
            打开画廊 ↗
          </button>
        </div>
      ) : null}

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
                onPointerEnter={playHover}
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
              <span>{lab.milestone}</span>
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
                      onPointerEnter={playHover}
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

              <div className="lab-primary-row">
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
                <button
                  type="button"
                  className="lab-snap-btn"
                  data-cursor="存画廊"
                  title="定格快照并存入画廊 (快捷键 S)"
                  onPointerEnter={playHover}
                  onClick={handleSnapshot}
                >
                  <span>◎ 存画廊 (S)</span>
                </button>
              </div>

              <div className="lab-export-block" role="group" aria-label="超清无损 PNG 导出">
                <div className="lab-export-head">
                  <span>超清无损导出</span>
                  <span>原生分块渲染 PNG</span>
                </div>
                <div className="lab-export-group">
                  {EXPORT_PRESETS.map((preset) => {
                    const spec = EXPORT_SPECS[preset];
                    const busy = isRendering && exportState?.preset === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        className={busy ? "lab-export-btn is-busy" : "lab-export-btn"}
                        disabled={isRendering}
                        data-cursor={`导出 ${spec.label}`}
                        title={`导出原生 ${spec.label} 无损 PNG (${spec.width}×${spec.height})`}
                        onPointerEnter={playHover}
                        onClick={() => void handleUltraExport(preset)}
                      >
                        <strong>{spec.label}</strong>
                        <span>
                          {spec.width}×{spec.height}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lab-actions">
                <button
                  type="button"
                  data-cursor="重置"
                  onClick={() => {
                    resetActive();
                    playTick("low");
                  }}
                >
                  重置参数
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

/**
 * 渲染实验室顶部的原生 2K / 4K / 8K 分块渲染实时进度浮窗。
 */
function LabExportPill({ state }: { state: LabExportState }) {
  const spec = EXPORT_SPECS[state.preset];
  const ratio = state.total > 0 ? Math.min(1, state.done / state.total) : 0;

  return (
    <div className="ultra-progress-pill" role="status" aria-live="polite">
      <div className="ultra-progress-row">
        <i
          className={
            state.phase === "error"
              ? "ultra-progress-dot is-error"
              : state.phase === "done"
                ? "ultra-progress-dot is-done"
                : "ultra-progress-dot"
          }
          aria-hidden="true"
        />
        <span>
          {state.phase === "rendering"
            ? `正在分块超清渲染 ${spec.label} (${spec.width}×${spec.height}) · ${state.done} / ${state.total}`
            : state.phase === "done"
              ? `已导出 ${spec.label} 原生无损 PNG (${spec.width}×${spec.height})`
              : state.message ?? "超清导出失败"}
        </span>
      </div>
      {state.phase === "rendering" ? (
        <div className="ultra-progress-track">
          <span
            className="ultra-progress-fill"
            style={{ transform: `scaleX(${ratio.toFixed(4)})` }}
          />
        </div>
      ) : null}
    </div>
  );
}
