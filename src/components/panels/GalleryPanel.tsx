import { type CSSProperties, useState } from "react";
import { playHover, playTick } from "../../core/audio/sound";
import { downloadSnapshot } from "../../core/gallery/captureCanvas";
import { useGalleryStore } from "../../core/gallery/galleryStore";
import { enterLab, restoreLabSnapshot } from "../../core/shortcuts/useShortcuts";
import { OverlayFrame } from "./OverlayFrame";

/**
 * 把快照时间戳格式化成简洁的本地日期与时间。
 */
function formatStamp(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 作品画廊档案面板：支持预览已定格的三维快照、下载高清图、删除管理以及一键还原参数回到对应实验舱。
 */
export function GalleryPanel() {
  const items = useGalleryStore((state) => state.items);
  const removeItem = useGalleryStore((state) => state.removeItem);
  const clearAll = useGalleryStore((state) => state.clearAll);
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <OverlayFrame id="gallery" kicker="ARCHIVE // 实时作品档案" title="画廊">
      {items.length === 0 ? (
        <div className="empty-state gallery-empty">
          <p>ARCHIVE EMPTY // 尚未定格作品</p>
          <span>进入任意实验室后，点击「定格快照」或按 S 键即可保存当前画面与完整参数组合。</span>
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
            <span className="gallery-count">已存档 {items.length} / 24 帧</span>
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
                      <span>参数 {item.params.intensity} / {item.params.speed} / {item.params.detail}</span>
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
                        data-cursor="下载"
                        onClick={() => {
                          downloadSnapshot(item.thumbnail, `nexus-${item.labId}-${item.createdAt}.jpg`);
                          playTick("mid");
                        }}
                      >
                        下载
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
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </OverlayFrame>
  );
}
