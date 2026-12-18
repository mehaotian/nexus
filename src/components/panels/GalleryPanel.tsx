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
import { LAB_REGISTRY } from "../../labs/registry";
import type { LabId } from "../../types/nexus";
import { OverlayFrame } from "./OverlayFrame";

const EXPORT_PRESETS: readonly ExportPreset[] = ["2k", "4k", "8k"];

type GalleryExportState = {
  labName: string;
  preset: ExportPreset;
  phase: "preparing" | "rendering" | "done" | "error";
  percent: number;
  stageText: string;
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
 * 等待连续数个浏览器动画帧，保证目标实验室完成首次绘制后再执行无缝超清导出。
 */
async function waitFrames(count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/**
 * 确保画廊作品对应的实验室模块已加载并激活，且首帧已完成渲染。
 */
async function prepareLabForExport(item: GalleryItem): Promise<void> {
  const store = useNexusStore.getState();
  const alreadyInLab = store.viewMode === "lab" && store.activeLab === item.labId;

  store.setLabMode(item.labId, item.modeIndex);
  store.setLabParam(item.labId, "intensity", item.params.intensity);
  store.setLabParam(item.labId, "speed", item.params.speed);
  store.setLabParam(item.labId, "detail", item.params.detail);

  if (!alreadyInLab) {
    await LAB_REGISTRY[item.labId].loadScene().catch(() => undefined);
    store.enterLab(item.labId);
  }
  store.setOverlay("none");
  await waitFrames(alreadyInLab ? 4 : 8);
}

/**
 * 作品画廊档案面板：支持预览快照、一键还原参数，以及在点击「下载」时按需选择 原图 / 2K / 4K / 8K 无缝画质。
 */
export function GalleryPanel() {
  const items = useGalleryStore((state) => state.items);
  const removeItem = useGalleryStore((state) => state.removeItem);
  const clearAll = useGalleryStore((state) => state.clearAll);
  const [confirmClear, setConfirmClear] = useState(false);
  const [openDownloadId, setOpenDownloadId] = useState<string | null>(null);
  const [exportState, setExportState] = useState<GalleryExportState | null>(null);
  const clearTimerRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  /**
   * 选择 2K / 4K / 8K 画质下载：无缝恢复该作品对应场景与参数，执行单通道无拼缝超清渲染并导出 PNG。
   */
  const handleQualityDownload = async (item: GalleryItem, preset: ExportPreset) => {
    if (isUltraExporting()) return;
    if (clearTimerRef.current) {
      window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = 0;
    }

    const spec = EXPORT_SPECS[preset];
    setOpenDownloadId(null);
    setExportState({
      labName: item.labName,
      preset,
      phase: "preparing",
      percent: 10,
      stageText: `正在还原「${item.labName}」场景参数…`,
    });
    playTick("mid");

    try {
      await prepareLabForExport(item);
      await renderUltraHdPng(preset, `nexus-${item.labId}`, (percent, stageText) => {
        setExportState({
          labName: item.labName,
          preset,
          phase: "rendering",
          percent,
          stageText,
        });
      });

      playSnapshot();
      setExportState({
        labName: item.labName,
        preset,
        phase: "done",
        percent: 100,
        stageText: `已下载「${item.labName}」${spec.label} 无缝 PNG (${spec.width}×${spec.height})`,
      });
      clearTimerRef.current = window.setTimeout(() => setExportState(null), 3200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "超清导出失败";
      setExportState({
        labName: item.labName,
        preset,
        phase: "error",
        percent: 0,
        stageText: msg,
      });
      clearTimerRef.current = window.setTimeout(() => setExportState(null), 3600);
    }
  };

  /**
   * 下载画廊中保存的即时预览原图。
   */
  const handleQuickDownload = (item: GalleryItem) => {
    setOpenDownloadId(null);
    downloadSnapshot(item.thumbnail, `nexus-${item.labId}-${item.createdAt}.jpg`);
    playTick("mid");
  };

  const isBusy = exportState?.phase === "preparing" || exportState?.phase === "rendering";

  return (
    <>
      <OverlayFrame id="gallery" kicker="ARCHIVE // 作品档案" title="画廊">
        {items.length === 0 ? (
          <div className="empty-state gallery-empty">
            <p>ARCHIVE EMPTY // 尚未定格作品</p>
            <span>进入任意实验室后，点击「快照」或按 S 键保存作品；在画廊下载时可自由选择标准图或 2K / 4K / 8K 无缝超清 PNG。</span>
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
              <span className="gallery-count">已存档 {items.length} / 24 帧 · 点击卡片「下载」可选 2K / 4K / 8K 画质</span>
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
                const menuOpen = openDownloadId === item.id;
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
                          onClick={() => restoreLabSnapshot(item.labId as LabId, item.modeIndex, item.params)}
                        >
                          还原参数 ↗
                        </button>
                        <button
                          type="button"
                          className={menuOpen ? "is-dl-open" : undefined}
                          aria-expanded={menuOpen}
                          disabled={isBusy}
                          data-cursor="选择画质"
                          onClick={() => {
                            setOpenDownloadId(menuOpen ? null : item.id);
                            playTick("low");
                          }}
                        >
                          下载 {menuOpen ? "▴" : "▾"}
                        </button>
                        <button
                          type="button"
                          className="is-remove"
                          data-cursor="删除"
                          onClick={() => {
                            if (menuOpen) setOpenDownloadId(null);
                            removeItem(item.id);
                            playTick("low");
                          }}
                        >
                          删除
                        </button>
                      </div>

                      {menuOpen ? (
                        <div className="gallery-dl-menu" role="menu" aria-label={`选择 ${item.labName} 下载画质`}>
                          <button
                            type="button"
                            role="menuitem"
                            className="gallery-dl-option"
                            onClick={() => handleQuickDownload(item)}
                          >
                            <strong>标准快照</strong>
                            <span>即刻下载 JPG</span>
                          </button>
                          {EXPORT_PRESETS.map((preset) => {
                            const spec = EXPORT_SPECS[preset];
                            return (
                              <button
                                key={preset}
                                type="button"
                                role="menuitem"
                                className="gallery-dl-option"
                                disabled={isBusy}
                                onClick={() => void handleQualityDownload(item, preset)}
                              >
                                <strong>{spec.label} 超清</strong>
                                <span>
                                  {spec.width} × {spec.height} PNG
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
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
 * 渲染画廊单通道超清下载时的顶部进度浮窗。
 */
function GalleryExportPill({ state }: { state: GalleryExportState }) {
  const ratio = Math.min(1, Math.max(0, state.percent / 100));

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
        <span>{state.stageText}</span>
      </div>
      {state.phase === "rendering" || state.phase === "preparing" ? (
        <div className="ultra-progress-track">
          <span className="ultra-progress-fill" style={{ transform: `scaleX(${ratio.toFixed(4)})` }} />
        </div>
      ) : null}
    </div>
  );
}
