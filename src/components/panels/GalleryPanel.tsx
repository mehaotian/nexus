import { type CSSProperties, useEffect, useRef, useState } from "react";
import { playHover, playSnapshot, playTick } from "../../core/audio/sound";
import { downloadSnapshot } from "../../core/gallery/captureCanvas";
import { type GalleryItem, useGalleryStore } from "../../core/gallery/galleryStore";
import {
  EXPORT_SPECS,
  type ExportPreset,
  isUltraExporting,
  renderUltraHdPng,
} from "../../core/gallery/ultraExport";
import { enterLab, restoreLabSnapshot } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { LabId } from "../../types/nexus";
import { OverlayFrame } from "./OverlayFrame";

const EXPORT_PRESETS: readonly ExportPreset[] = ["2k", "4k", "8k"];

type GalleryExportState = {
  labName: string;
  preset: ExportPreset;
  phase: "preparing" | "rendering" | "done" | "error";
  done: number;
  total: number;
  message?: string;
};

/**
 * 把快照时间戳格式化成简洁的本地日期与时间。
 */
function formatStamp(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 等待指定毫秒数，供场景跃迁或首帧稳定时使用。
 */
function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * 等待连续数个动画帧渲染完成，确保参数更新已写入三维画布。
 */
async function waitFrames(count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/**
 * 轮询等待目标实验室场景完成挂载与首帧稳定，以便精准执行 2K/4K/8K 超清渲染。
 */
async function waitForLabSceneReady(labId: LabId, needsSwitch: boolean): Promise<void> {
  const deadline = performance.now() + 2600;
  while (performance.now() < deadline) {
    const state = useNexusStore.getState();
    if (state.viewMode === "lab" && state.activeLab === labId) break;
    await delayMs(60);
  }
  await delayMs(needsSwitch ? 520 : 180);
  await waitFrames(4);
}

/**
 * 作品画廊档案面板：支持预览三维快照、还原参数、下载快照及一键切入场景完成原生 2K / 4K / 8K 超清 PNG 导出。
 */
export function GalleryPanel() {
  const items = useGalleryStore((state) => state.items);
  const removeItem = useGalleryStore((state) => state.removeItem);
  const clearAll = useGalleryStore((state) => state.clearAll);
  const [confirmClear, setConfirmClear] = useState(false);
  const [exportState, setExportState] = useState<GalleryExportState | null>(null);
  const clearTimerRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  /**
   * 针对画廊中的某张作品自动还原其实验场景与完整参数，并在首帧稳定后输出 2K / 4K / 8K 原生无损 PNG。
   */
  const handleCardUltraExport = async (item: GalleryItem, preset: ExportPreset) => {
    if (isUltraExporting()) return;
    if (clearTimerRef.current) {
      window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = 0;
    }

    const spec = EXPORT_SPECS[preset];
    const totalTiles = spec.tiles * spec.tiles;
    const store = useNexusStore.getState();
    const alreadyInLab = store.viewMode === "lab" && store.activeLab === item.labId;

    setExportState({
      labName: item.labName,
      preset,
      phase: "preparing",
      done: 0,
      total: totalTiles,
    });
    playTick("mid");

    if (alreadyInLab) {
      store.setLabMode(item.labId, item.modeIndex);
      store.setLabParam(item.labId, "intensity", item.params.intensity);
      store.setLabParam(item.labId, "speed", item.params.speed);
      store.setLabParam(item.labId, "detail", item.params.detail);
      store.setOverlay("none");
    } else {
      restoreLabSnapshot(item.labId, item.modeIndex, item.params);
    }

    try {
      await waitForLabSceneReady(item.labId, !alreadyInLab);
      setExportState({
        labName: item.labName,
        preset,
        phase: "rendering",
        done: 0,
        total: totalTiles,
      });

      await renderUltraHdPng(preset, `nexus-${item.labId}`, (done, total) => {
        setExportState({
          labName: item.labName,
          preset,
          phase: "rendering",
          done,
          total,
        });
      });

      playSnapshot();
      setExportState({
        labName: item.labName,
        preset,
        phase: "done",
        done: totalTiles,
        total: totalTiles,
      });
      clearTimerRef.current = window.setTimeout(() => setExportState(null), 3200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "超清导出失败";
      setExportState({
        labName: item.labName,
        preset,
        phase: "error",
        done: 0,
        total: totalTiles,
        message: msg,
      });
      clearTimerRef.current = window.setTimeout(() => setExportState(null), 3600);
    }
  };

  const isBusy = exportState?.phase === "preparing" || exportState?.phase === "rendering";

  return (
    <>
      <OverlayFrame id="gallery" kicker="ARCHIVE // 作品档案" title="画廊">
        {items.length === 0 ? (
          <div className="empty-state gallery-empty">
            <p>ARCHIVE EMPTY // 尚未定格作品</p>
            <span>进入任意实验室后，点击「存画廊」或按 S 键即可保存当前画面与完整参数组合，并支持随时导出 2K / 4K / 8K 原生无损大图。</span>
            <button
              type="button"
              className="gallery-cta"
              data-cursor="进入实验"
              onClick={() => enterLab("particle")}
            >
              前往 01 粒子宇宙创作首张作品 ↗
            </button>
          </div>
        ) : (
          <div className="gallery-body">
            <div className="gallery-toolbar">
              <span className="gallery-count">已存档 {items.length} / 24 帧 · 支持还原场景直接渲染 2K / 4K / 8K</span>
              {confirmClear ? (
                <div className="gallery-confirm">
                  <span>确认清空全部快照？</span>
                  <button
                    type="button"
                    className="is-danger"
                    onClick={() => {
                      clearAll();
                      setConfirmClear(false);
                      playTick("low");
                    }}
                  >
                    确认清空
                  </button>
                  <button type="button" onClick={() => setConfirmClear(false)}>
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="gallery-clear-btn"
                  onClick={() => {
                    setConfirmClear(true);
                    playTick("low");
                  }}
                >
                  清空档案
                </button>
              )}
            </div>

            <div className="gallery-grid">
              {items.map((item) => {
                const cardStyle = { "--lab-accent": item.accent } as CSSProperties;
                return (
                  <article key={item.id} className="gallery-card" style={cardStyle} onPointerEnter={playHover}>
                    <div className="gallery-thumb">
                      <img src={item.thumbnail} alt={`${item.labName} · ${item.modeLabel}`} loading="lazy" />
                      <span className="gallery-badge">
                        {item.labIndex} · {item.modeLabel}
                      </span>
                    </div>

                    <div className="gallery-meta">
                      <div className="gallery-title-line">
                        <strong>{item.labName}</strong>
                        <time>{formatStamp(item.createdAt)}</time>
                      </div>
                      <p className="gallery-params">
                        <span>
                          参数 {item.params.intensity} / {item.params.speed} / {item.params.detail}
                        </span>
                      </p>

                      <div className="gallery-card-actions">
                        <button
                          type="button"
                          className="is-restore"
                          data-cursor="还原参数"
                          onClick={() => restoreLabSnapshot(item.labId, item.modeIndex, item.params)}
                        >
                          还原参数 ↗
                        </button>
                        <button
                          type="button"
                          data-cursor="下载快照"
                          onClick={() => {
                            downloadSnapshot(item.thumbnail, `nexus-${item.labId}-${item.createdAt}.jpg`);
                            playTick("mid");
                          }}
                        >
                          下载快照
                        </button>
                        <button
                          type="button"
                          className="is-remove"
                          data-cursor="删除"
                          onClick={() => {
                            removeItem(item.id);
                            playTick("low");
                          }}
                        >
                          删除
                        </button>
                      </div>

                      <div className="gallery-ultra-row" role="group" aria-label={`导出 ${item.labName} 超清无损图像`}>
                        <span className="gallery-ultra-label">导出超清</span>
                        <div className="gallery-ultra-btns">
                          {EXPORT_PRESETS.map((preset) => {
                            const spec = EXPORT_SPECS[preset];
                            return (
                              <button
                                key={preset}
                                type="button"
                                disabled={isBusy}
                                title={`还原场景参数并渲染导出 ${spec.label} (${spec.width}×${spec.height}) PNG`}
                                data-cursor={`导出 ${spec.label}`}
                                onClick={() => void handleCardUltraExport(item, preset)}
                              >
                                {spec.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </OverlayFrame>

      {exportState ? <GalleryExportPill state={exportState} /> : null}
    </>
  );
}

/**
 * 渲染画廊触发原生 2K / 4K / 8K 还原重绘导出时的全局顶部实时进度浮窗。
 */
function GalleryExportPill({ state }: { state: GalleryExportState }) {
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
          {state.phase === "preparing"
            ? `正在还原「${state.labName}」场景参数并校准首帧…`
            : state.phase === "rendering"
              ? `正在分块超清渲染 ${spec.label} (${spec.width}×${spec.height}) · ${state.done} / ${state.total}`
              : state.phase === "done"
                ? `已导出「${state.labName}」${spec.label} 原生无损 PNG (${spec.width}×${spec.height})`
                : state.message ?? "超清导出失败"}
        </span>
      </div>
      {state.phase === "rendering" || state.phase === "preparing" ? (
        <div className="ultra-progress-track">
          <span
            className="ultra-progress-fill"
            style={{ transform: `scaleX(${(state.phase === "preparing" ? 0.08 : ratio).toFixed(4)})` }}
          />
        </div>
      ) : null}
    </div>
  );
}
