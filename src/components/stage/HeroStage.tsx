import { type CSSProperties, useEffect, useRef, useState } from "react";
import { playHover, playTick } from "../../core/audio/sound";
import { enterLab, preloadLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST } from "../../labs/registry";
import type { CoreVariant, LabId } from "../../types/nexus";

const CORE_VARIANTS: readonly {
  id: CoreVariant;
  label: string;
  labId: LabId;
  labMode: number;
  ctaLabel: string;
}[] = [
  { id: 0, label: "黑曜金缮 · 材质", labId: "material", labMode: 2, ctaLabel: "进入 05 材质实验室" },
  { id: 1, label: "超维环面 · 几何", labId: "geometry", labMode: 0, ctaLabel: "进入 04 几何生成器" },
  { id: 2, label: "棱镜晶核 · 物理", labId: "physics", labMode: 0, ctaLabel: "进入 03 物理游乐场" },
];

const SHORT_LAB_NAMES: Record<LabId, string> = {
  particle: "粒子",
  fluid: "流体",
  physics: "物理",
  geometry: "几何",
  material: "材质",
  audio: "声音",
};

/**
 * 首屏电影级非对称空间舞台：中央 75% 完全留白给三维核心雕塑，左下呈现无框编辑级排版与形态切换轨，右侧边缘悬停垂直星轨索引。
 */
export function HeroStage() {
  const coreVariant = useNexusStore((state) => state.coreVariant);
  const hoveredLab = useNexusStore((state) => state.hoveredLab);
  const setCoreVariant = useNexusStore((state) => state.setCoreVariant);
  const setHoveredLab = useNexusStore((state) => state.setHoveredLab);
  const clock = useClock();
  const railRef = useRef<HTMLElement>(null);

  // 向下滚动离开首屏时平滑淡出右侧星轨索引，绝不写入内联 visibility 以免覆盖 .world-stage.is-hidden
  useEffect(() => {
    const syncRail = () => {
      const el = railRef.current;
      if (!el) return;
      const alpha = Math.max(0, Math.min(1, 1 - window.scrollY / 220));
      el.style.setProperty("--rail-alpha", alpha.toFixed(3));
      el.classList.toggle("is-scrolled-out", alpha < 0.02);
    };
    syncRail();
    window.addEventListener("scroll", syncRail, { passive: true });
    return () => window.removeEventListener("scroll", syncRail);
  }, []);

  const trackStyle = { "--active-index": coreVariant } as CSSProperties;
  const currentCore = CORE_VARIANTS[coreVariant];

  return (
    <section className="hero" id="world" aria-label="数字宇宙主舞台">
      <div className="hero-editorial">
        <p className="kicker">
          <span>01 / NEXUS LABS CORE</span>
          <span className="kicker-dot" aria-hidden="true" />
          <span className="kicker-clock">{clock}</span>
        </p>

        <h1 className="hero-headline">
          <span className="hero-title-light">实时三维</span>
          <span className="hero-title-accent">光影实验场</span>
        </h1>

        <p className="lede">六个可交互 WebGL 实验舱：粒子、流体、物理、几何、材质与声音。中央奇点实时呈现精选实验核心。</p>

        <div className="hero-controls">
          <div className="morph-track" role="group" aria-label="精选实验核心形态切换" style={trackStyle}>
            {CORE_VARIANTS.map((item) => {
              const active = coreVariant === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={active ? "morph-tab is-active" : "morph-tab"}
                  aria-pressed={active}
                  data-cursor="切换精选核心"
                  onPointerEnter={() => {
                    playHover();
                    preloadLab(item.labId);
                  }}
                  onClick={() => {
                    setCoreVariant(item.id);
                    playTick("mid");
                  }}
                >
                  {item.label}
                </button>
              );
            })}
            <span className="morph-indicator" aria-hidden="true" />
          </div>

          <button
            type="button"
            className="hero-enter-lab"
            data-cursor="步入实验舱"
            onPointerEnter={() => {
              playHover();
              preloadLab(currentCore.labId);
            }}
            onClick={() => {
              useNexusStore.getState().setLabMode(currentCore.labId, currentCore.labMode);
              enterLab(currentCore.labId);
            }}
          >
            <span>{currentCore.ctaLabel}</span>
            <span aria-hidden="true">↗</span>
          </button>
        </div>
      </div>

      <nav ref={railRef} className="orbital-rail" aria-label="六大实验舱垂直星轨索引">
        {LAB_LIST.map((lab) => {
          const isHot = hoveredLab === lab.id;
          const style = { "--lab-accent": lab.accent } as CSSProperties;
          return (
            <button
              key={lab.id}
              type="button"
              className={isHot ? "orbital-node is-hot" : "orbital-node"}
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
              <span className="orbital-tagline">{lab.tagline}</span>
              <span className="orbital-name">{SHORT_LAB_NAMES[lab.id]}</span>
              <span className="orbital-idx">{lab.index}</span>
              <span className="orbital-needle" aria-hidden="true" />
            </button>
          );
        })}
      </nav>

      <div className="hero-scroll-hint" aria-hidden="true">
        <span className="scroll-line" />
        <span className="scroll-text">向下滚动 · 探索六个实验室</span>
      </div>
    </section>
  );
}

/**
 * 每秒刷新一次本地时间，供首屏时间眉标展示。
 */
function useClock(): string {
  const [clock, setClock] = useState(() => formatClock(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => setClock(formatClock(new Date())), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return clock;
}

/**
 * 将日期对象格式化为两位数的时分秒读数。
 */
function formatClock(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}
