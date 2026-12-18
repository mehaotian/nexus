import { type CSSProperties, useEffect, useState } from "react";
import { playHover, playTick } from "../../core/audio/sound";
import { enterLab, preloadLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST } from "../../labs/registry";
import type { LabId } from "../../types/nexus";

type ChapterCopy = {
  shortName: string;
  sector: string;
  description: string;
  interactHint: string;
  telemetry: string;
};

const CHAPTER_COPY: Record<LabId, ChapterCopy> = {
  particle: {
    shortName: "粒子",
    sector: "GRAVITY FIELD // GPU SWARM",
    description: "数万颗实时旋度粒子在引力奇点周围编织深空星云。支持切换星云旋涡、引力坍缩与混沌吸引子三种动力学模型。",
    interactHint: "移动指针扰动星云倾角 · 点击右侧星系激发超新星冲击波",
    telemetry: "18,000+ PARTICLES · CURL NOISE",
  },
  fluid: {
    shortName: "流体",
    sector: "NAVIER-STOKES // PING-PONG FBO",
    description: "基于 GPU 双缓冲平流与实时法线高光重构的粘性流体场。滑过画面即刻拉出丝绸般的极光与熔融铬金液态拖尾。",
    interactHint: "移动指针搅动液态丝绸光脊 · 点击右侧液核释放径向波纹",
    telemetry: "512² DUAL FBO · SOBEL SPECULAR",
  },
  physics: {
    shortName: "物理",
    sector: "KINETIC ARENA // RIGID BODIES",
    description: "在悬浮测地线穹顶内实时演算多面体宝石簇的引力牵引、弹性碰撞与冲量爆发，随时感受零重力与轨道漩涡的力学之美。",
    interactHint: "移动指针斥开金属切面宝石 · 点击右侧穹顶引爆力学冲量",
    telemetry: "3D COLLISION · STUDIO IBL",
  },
  geometry: {
    shortName: "几何",
    sector: "PARAMETRIC // TOPOLOGY ENGINE",
    description: "参数化雕琢黑曜熔金超维环面结、陀飞轮多面体量子晶格核与 56 层动态扭转建筑塔，呈现精密制表级几何秩序。",
    interactHint: "移动指针扭转环面空间曲率 · 点击右侧雕塑触发全息扫描",
    telemetry: "MANIFOLD · TOURBILLON · 56-LAYER TOWER",
  },
  material: {
    shortName: "材质",
    sector: "OPTICS STUDIO // THIN-FILM BRDF",
    description: "暗房光学摄影棚下的实时材质实验：从物理薄膜干涉二向色棱镜，到无接缝液态铂金水银，再到火山黑曜熔金金缮。",
    interactHint: "移动指针牵引棚拍高光灯珠 · 点击右侧晶核激发光谱扫掠",
    telemetry: "420–740NM INTERFERENCE · CHROME · KINTSUGI",
  },
  audio: {
    shortName: "声音",
    sector: "RESONANCE HALL // WEBAUDIO SYNTH",
    description: "零外部采样依赖的实时 WebAudio 空间合成器，将低频共振与 64 频段 FFT 能量实时雕琢为双环声学晶刃与液态声波球。",
    interactHint: "移动指针在 36 根声学晶刃间掀起波浪 · 点击右侧音核共振爆发",
    telemetry: "64-BAND FFT · REALTIME SYNTHESIZER",
  },
};

/**
 * 沉浸式「一屏一舱」六大实验室巨幕展厅：
 * 每一屏留出右侧 60% 给可实时鼠标互动与点击爆发的巨型三维雕塑，左侧呈现科幻档案介绍、模式直达与步入按钮，
 * 右侧边缘提供固定星轨章节导航，支持滚轮漫游或一键直达任意实验舱预览屏。
 */
export function DiscoveryIndex() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const hoveredLab = useNexusStore((state) => state.hoveredLab);
  const setHoveredLab = useNexusStore((state) => state.setHoveredLab);
  const [activeChapter, setActiveChapter] = useState(0);

  useEffect(() => {
    const syncChapter = () => {
      const vh = Math.max(1, window.innerHeight);
      const raw = Math.round(window.scrollY / vh);
      setActiveChapter(Math.min(6, Math.max(0, raw)));
    };
    syncChapter();
    window.addEventListener("scroll", syncChapter, { passive: true });
    window.addEventListener("resize", syncChapter);
    return () => {
      window.removeEventListener("scroll", syncChapter);
      window.removeEventListener("resize", syncChapter);
    };
  }, []);

  /**
   * 平滑滚动到指定编号的巨幕实验室展厅屏。
   */
  const scrollToChapter = (labId: LabId) => {
    const el = document.getElementById(`chapter-${labId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      playTick("mid");
    }
  };

  /**
   * 直接预选指定子模式并空间跃迁进入对应实验室。
   */
  const openLabWithMode = (labId: LabId, modeIndex: number) => {
    useNexusStore.getState().setLabMode(labId, modeIndex);
    enterLab(labId);
  };

  return (
    <div className="discovery-chapters" id="discovery" aria-label="六大实验室沉浸式单舱展厅">
      {LAB_LIST.map((lab, idx) => {
        const copy = CHAPTER_COPY[lab.id];
        const isCurrent = activeChapter === idx + 1;
        const isHot = hoveredLab === lab.id;
        const style = {
          "--lab-accent": lab.accent,
          "--lab-accent-2": lab.secondaryAccent,
        } as CSSProperties;

        return (
          <section
            key={lab.id}
            id={`chapter-${lab.id}`}
            className={isCurrent ? "lab-chapter is-current" : "lab-chapter"}
            style={style}
            aria-labelledby={`chapter-title-${lab.id}`}
          >
            <div
              className={isHot ? "chapter-hud is-hot" : "chapter-hud"}
              onPointerEnter={() => {
                setHoveredLab(lab.id);
                preloadLab(lab.id);
              }}
              onPointerLeave={() => {
                if (useNexusStore.getState().hoveredLab === lab.id) setHoveredLab(null);
              }}
            >
              <div className="chapter-kicker">
                <span className="chapter-index-badge">CHAMBER {lab.index}</span>
                <span className="chapter-kicker-sep" aria-hidden="true" />
                <span className="chapter-sector">{copy.sector}</span>
              </div>

              <div className="chapter-title-block">
                <span className="chapter-ghost-no" aria-hidden="true">
                  {lab.index}
                </span>
                <h2 id={`chapter-title-${lab.id}`}>{lab.name}</h2>
                <p className="chapter-tagline">{lab.tagline}</p>
              </div>

              <p className="chapter-desc">{copy.description}</p>

              <div className="chapter-play-hint">
                <i className="chapter-hint-dot" aria-hidden="true" />
                <span>{copy.interactHint}</span>
              </div>

              <div className="chapter-modes" role="group" aria-label={`${lab.name}子模式直达`}>
                {lab.modes.map((modeLabel, modeIdx) => (
                  <button
                    key={modeLabel}
                    type="button"
                    className="chapter-mode-pill"
                    data-cursor={`进入 · ${modeLabel}`}
                    onPointerEnter={() => {
                      playHover();
                      preloadLab(lab.id);
                    }}
                    onClick={() => openLabWithMode(lab.id, modeIdx)}
                  >
                    <span className="chapter-mode-no">0{modeIdx + 1}</span>
                    <span>{modeLabel}</span>
                  </button>
                ))}
              </div>

              <div className="chapter-actions">
                <button
                  type="button"
                  className="chapter-cta"
                  data-cursor={`步入 · ${lab.name}`}
                  onPointerEnter={() => {
                    playHover();
                    preloadLab(lab.id);
                  }}
                  onClick={() => enterLab(lab.id)}
                >
                  <span>步入 {lab.index} {lab.name}</span>
                  <span className="chapter-cta-arrow" aria-hidden="true">
                    ↗
                  </span>
                </button>
                <span className="chapter-telemetry">{copy.telemetry}</span>
              </div>
            </div>
          </section>
        );
      })}

      {/* 滚入六大展厅后浮现的右侧极简星轨章节导航：一目了然当前所在舱室，点击直达任意展厅 */}
      {viewMode === "world" ? (
        <nav
          className={activeChapter >= 1 ? "chapter-rail is-visible" : "chapter-rail"}
          aria-label="六大实验室展厅快速导航"
        >
        {LAB_LIST.map((lab, idx) => {
          const active = activeChapter === idx + 1;
          return (
            <button
              key={lab.id}
              type="button"
              className={active ? "chapter-rail-node is-active" : "chapter-rail-node"}
              data-cursor={`跳转 · ${lab.name}`}
              aria-current={active ? "step" : undefined}
              onPointerEnter={() => {
                playHover();
                preloadLab(lab.id);
              }}
              onClick={() => scrollToChapter(lab.id)}
            >
              <span className="chapter-rail-name">{CHAPTER_COPY[lab.id].shortName}</span>
              <span className="chapter-rail-idx">{lab.index}</span>
              <span className="chapter-rail-bar" aria-hidden="true" />
            </button>
          );
        })}
        </nav>
      ) : null}
    </div>
  );
}
