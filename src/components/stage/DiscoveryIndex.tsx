import { useEffect } from "react";
import { playHover, playTick } from "../../core/audio/sound";
import { enterLab, preloadLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST, LAB_REGISTRY } from "../../labs/registry";
import type { LabId } from "../../types/nexus";

/**
 * 第二屏「全屏实景展台 + 底部通栏细线标尺」：
 * - 画面中央 85% 完全留白，由全局 WebGL 画布直接实时运行当前选中的真实实验室引擎（所见即所得，可现场互动）；
 * - 仅在底缘安放博物馆展签式标题、极简细线入口与 1px 通栏六列切换标尺，彻底摒弃卡片与胶囊堆砌。
 */
export function DiscoveryIndex() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const inExhibition = useNexusStore((state) => state.inExhibition);
  const previewLab = useNexusStore((state) => state.previewLab);
  const setPreviewLab = useNexusStore((state) => state.setPreviewLab);

  const activeLab = LAB_REGISTRY[previewLab];

  // 停留在第二屏展厅时支持键盘 ← / → 切换实时实验室、Enter 直接步入
  useEffect(() => {
    if (viewMode !== "world" || !inExhibition) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (useNexusStore.getState().activeOverlay !== "none") return;

      const idx = LAB_LIST.findIndex((item) => item.id === useNexusStore.getState().previewLab);
      if (event.key === "ArrowRight") {
        const next = LAB_LIST[(idx + 1) % LAB_LIST.length];
        preloadLab(next.id);
        setPreviewLab(next.id);
        playTick("mid");
      } else if (event.key === "ArrowLeft") {
        const prev = LAB_LIST[(idx - 1 + LAB_LIST.length) % LAB_LIST.length];
        preloadLab(prev.id);
        setPreviewLab(prev.id);
        playTick("mid");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inExhibition, setPreviewLab, viewMode]);

  /**
   * 点击底部标尺项：专注切换全屏真实实验室，避免重复点击意外触发跳转打断预览。
   */
  const handleSelectSlot = (id: LabId) => {
    if (previewLab === id) return;
    preloadLab(id);
    setPreviewLab(id);
    playTick("mid");
  };

  return (
    <section
      id="discovery"
      className={inExhibition ? "exhibition-stage is-active" : "exhibition-stage"}
      aria-label="六大实验室全屏实景展厅"
    >
      {/* 仅作用于底缘的极克制暗角渐变，保证展签与标尺在任何高亮实景上都清晰可读，不遮挡中央 85% 作品 */}
      <div className="exhibition-scrim" aria-hidden="true" />

      <div className="exhibition-footer">
        <div className="exhibition-head">
          <div className="exhibition-plaque" key={activeLab.id}>
            <span className="exhibition-counter">
              {activeLab.index} / 06
            </span>
            <h2 className="exhibition-title">{activeLab.name}</h2>
            <p className="exhibition-tagline">{activeLab.tagline}</p>
          </div>

          <button
            type="button"
            className="exhibition-enter"
            data-cursor={`进入 · ${activeLab.name}`}
            onPointerEnter={() => {
              playHover();
              preloadLab(activeLab.id);
            }}
            onClick={() => enterLab(activeLab.id)}
          >
            <span>进入实验室</span>
            <span className="exhibition-enter-arrow" aria-hidden="true">
              ↗
            </span>
          </button>
        </div>

        <nav className="exhibition-ruler" aria-label="六个真实实验室切换标尺">
          {LAB_LIST.map((lab) => {
            const isCurrent = lab.id === previewLab;
            return (
              <button
                key={lab.id}
                type="button"
                className={isCurrent ? "exhibit-slot is-active" : "exhibit-slot"}
                aria-pressed={isCurrent}
                data-cursor={isCurrent ? lab.name : `切换 · ${lab.name}`}
                onPointerEnter={() => {
                  preloadLab(lab.id);
                  playHover();
                }}
                onClick={() => handleSelectSlot(lab.id)}
              >
                <span className="exhibit-slot-bar" aria-hidden="true" />
                <span className="exhibit-slot-index">{lab.index}</span>
                <span className="exhibit-slot-name">{lab.name}</span>
              </button>
            );
          })}
        </nav>

        <footer className="site-icp" aria-label="站点备案信息">
          <span className="site-icp-brand">artifind.art</span>
          <span className="site-icp-sep" aria-hidden="true">
            ·
          </span>
          <a
            className="site-icp-link"
            href="https://beian.miit.gov.cn/"
            target="_blank"
            rel="noopener noreferrer"
            data-cursor="工信部备案查询"
          >
            冀ICP备16015192号-3
          </a>
        </footer>
      </div>
    </section>
  );
}
