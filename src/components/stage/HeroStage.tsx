import { type CSSProperties, useEffect, useState } from "react";
import { playTick } from "../../core/audio/sound";
import { enterLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST } from "../../labs/registry";
import type { CoreVariant, LabId } from "../../types/nexus";

const CORE_VARIANTS: readonly { id: CoreVariant; index: string; label: string }[] = [
  { id: 0, index: "01", label: "液态棱镜" },
  { id: 1, index: "02", label: "环面扭结" },
  { id: 2, index: "03", label: "分形多面体" },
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
 * 首屏空间交互舞台：中央 70% 完全留空给三维棱镜核心，左下角放置标题与核心形态切换器，右下角放置六大实验舱快捷跃迁微舱条。
 */
export function HeroStage() {
  const coreVariant = useNexusStore((state) => state.coreVariant);
  const hoveredLab = useNexusStore((state) => state.hoveredLab);
  const setCoreVariant = useNexusStore((state) => state.setCoreVariant);
  const setHoveredLab = useNexusStore((state) => state.setHoveredLab);
  const clock = useClock();

  return (
    <section className="hero" id="world" aria-label="数字宇宙主舞台">
      <div className="hero-bottom">
        <div className="hero-left">
          <div className="hero-copy">
            <p className="kicker">
              <span>NEXUS // SECTOR 001</span>
              <span className="kicker-clock">{clock}</span>
            </p>
            <h1>
              <span>探索</span>
              <span className="hero-title-accent">未见之境</span>
            </h1>
            <p className="lede">光、物质、运动与想象构成的实时三维数字宇宙。</p>
          </div>

          <div className="core-control-row">
            <div className="core-switcher" role="group" aria-label="三维核心形态切换">
              {CORE_VARIANTS.map((item) => {
                const active = coreVariant === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={active ? "core-btn is-active" : "core-btn"}
                    aria-pressed={active}
                    data-cursor="切换核心"
                    onClick={() => {
                      setCoreVariant(item.id);
                      playTick("mid");
                    }}
                  >
                    <span className="core-btn-idx">{item.index}</span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="core-hint">
              <i className="core-hint-pulse" aria-hidden="true" />
              <span>拖拽或点击中央核心交互</span>
            </p>
          </div>
        </div>

        <div className="hero-right">
          <div className="lab-dock" role="navigation" aria-label="六大实验舱快捷跃迁">
            <div className="lab-dock-head">
              <span>WARP MATRIX // 快捷跃迁</span>
              <span>KEY 1–6</span>
            </div>
            <div className="lab-dock-grid">
              {LAB_LIST.map((lab) => {
                const isHot = hoveredLab === lab.id;
                const style = { "--lab-accent": lab.accent } as CSSProperties;
                return (
                  <button
                    key={lab.id}
                    type="button"
                    className={isHot ? "lab-chip is-hot" : "lab-chip"}
                    style={style}
                    data-cursor={`跃迁 · ${lab.name}`}
                    onPointerEnter={() => setHoveredLab(lab.id)}
                    onPointerLeave={() => setHoveredLab(null)}
                    onClick={() => enterLab(lab.id)}
                  >
                    <i className="lab-chip-led" aria-hidden="true" />
                    <span className="lab-chip-idx">{lab.index}</span>
                    <span className="lab-chip-name">{SHORT_LAB_NAMES[lab.id]}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="scroll-cue">↓ 向下滚动展开实验舱矩阵</p>
        </div>
      </div>
    </section>
  );
}

/**
 * 每秒刷新一次本地时间，供首屏遥测角标显示。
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
 * 把时间格式化为两位数的时分秒字符串。
 */
function formatClock(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}
