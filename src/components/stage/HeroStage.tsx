import { type CSSProperties, useEffect, useRef, useState } from "react";
import { playHover, playSnapshot, playTick } from "../../core/audio/sound";
import {
  EXPORT_SPECS,
  type ExportPreset,
  isUltraExporting,
  renderUltraHdPng,
} from "../../core/gallery/ultraExport";
import { enterLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST } from "../../labs/registry";
import type { CoreVariant, LabId } from "../../types/nexus";

const CORE_VARIANTS: readonly { id: CoreVariant; label: string }[] = [
  { id: 0, label: "液态黑曜" },
  { id: 1, label: "黄金扭结" },
  { id: 2, label: "棱镜星核" },
];

const SHORT_LAB_NAMES: Record<LabId, string> = {
  particle: "粒子",
  fluid: "流体",
  physics: "物理",
  geometry: "几何",
  material: "材质",
  audio: "声音",
};

const EXPORT_PRESETS: readonly ExportPreset[] = ["2k", "4k", "8k"];

type HeroExportStatus = {
  preset: ExportPreset;
  phase: "rendering" | "done" | "error";
  done: number;
  total: number;
  message?: string;
};

/**
 * 首屏电影级非对称空间舞台：中央 75% 完全留白给三维核心雕塑，左下呈现编辑级排版、形态光轨与首页超清导出，右侧边缘悬停垂直星轨索引。
 */
export function HeroStage() {
  const coreVariant = useNexusStore((state) => state.coreVariant);
  const hoveredLab = useNexusStore((state) => state.hoveredLab);
  const setCoreVariant = useNexusStore((state) => state.setCoreVariant);
  const setHoveredLab = useNexusStore((state) => state.setHoveredLab);
  const clock = useClock();

  const [menuOpen, setMenuOpen] = useState(false);
  const [exportStatus, setExportStatus] = useState<HeroExportStatus | null>(null);
  const exportWrapRef = useRef<HTMLDivElement | null>(null);
  const clearTimerRef = useRef<number>(0);

  useEffect(() => {
    if (!menuOpen) return;

    /**
     * 点击超清导出浮层外部时自动收起浮层。
     */
    const onPointerDown = (event: PointerEvent) => {
      if (!exportWrapRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    /**
     * 按下 Esc 键时收起超清导出浮层。
     */
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  /**
   * 调度原生超分辨率分块渲染并下载当前首页三维核心的 2K / 4K / 8K 无损 PNG。
   */
  const handleUltraExport = async (preset: ExportPreset) => {
    if (isUltraExporting()) return;
    if (clearTimerRef.current) {
      window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = 0;
    }

    const spec = EXPORT_SPECS[preset];
    const totalTiles = spec.tiles * spec.tiles;
    setMenuOpen(false);
    setExportStatus({ preset, phase: "rendering", done: 0, total: totalTiles });
    playTick("mid");

    try {
      await renderUltraHdPng(preset, "nexus-core", (done, total) => {
        setExportStatus({ preset, phase: "rendering", done, total });
      });
      playSnapshot();
      setExportStatus({ preset, phase: "done", done: totalTiles, total: totalTiles });
      clearTimerRef.current = window.setTimeout(() => setExportStatus(null), 3200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "超清渲染失败";
      setExportStatus({ preset, phase: "error", done: 0, total: totalTiles, message: msg });
      clearTimerRef.current = window.setTimeout(() => setExportStatus(null), 3600);
    }
  };

  const trackStyle = { "--active-index": coreVariant } as CSSProperties;

  return (
    <section className="hero" id="world" aria-label="数字宇宙主舞台">
      {exportStatus ? <UltraProgressPill status={exportStatus} /> : null}

      <div className="hero-editorial">
        <p className="kicker">
          <span>01 / ORBITAL SINGULARITY</span>
          <span className="kicker-dot" aria-hidden="true" />
          <span className="kicker-clock">{clock}</span>
        </p>

        <h1 className="hero-headline">
          <span className="hero-title-light">探索</span>
          <span className="hero-title-accent">未见之境</span>
        </h1>

        <p className="lede">光、物质、运动与想象构成的实时三维数字宇宙。</p>

        <div className="hero-controls">
          <div className="morph-track" role="group" aria-label="三维核心形态切换" style={trackStyle}>
            {CORE_VARIANTS.map((item) => {
              const active = coreVariant === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={active ? "morph-tab is-active" : "morph-tab"}
                  aria-pressed={active}
                  data-cursor="切换核心"
                  onPointerEnter={playHover}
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

          <div className="hero-export" ref={exportWrapRef}>
            <button
              type="button"
              className={menuOpen ? "hero-export-btn is-open" : "hero-export-btn"}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              disabled={exportStatus?.phase === "rendering"}
              data-cursor="导出超清"
              onPointerEnter={playHover}
              onClick={() => {
                setMenuOpen((prev) => !prev);
                playTick("low");
              }}
            >
              <span className="hero-export-dot" aria-hidden="true" />
              <span>导出超清</span>
            </button>

            {menuOpen ? (
              <div className="hero-export-popover" role="menu" aria-label="选择首页超清导出分辨率">
                <span className="popover-caption">原生无损 PNG</span>
                {EXPORT_PRESETS.map((preset) => {
                  const spec = EXPORT_SPECS[preset];
                  return (
                    <button
                      key={preset}
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      onPointerEnter={playHover}
                      onClick={() => void handleUltraExport(preset)}
                    >
                      <strong>{spec.label}</strong>
                      <span>
                        {spec.width} × {spec.height}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <nav className="orbital-rail" aria-label="六大实验舱垂直星轨索引">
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
 * 渲染顶部极透磨砂超清导出实时进度浮窗。
 */
function UltraProgressPill({ status }: { status: HeroExportStatus }) {
  const spec = EXPORT_SPECS[status.preset];
  const ratio = status.total > 0 ? Math.min(1, status.done / status.total) : 0;

  return (
    <div className="ultra-progress-pill" role="status" aria-live="polite">
      <div className="ultra-progress-row">
        <i
          className={
            status.phase === "error"
              ? "ultra-progress-dot is-error"
              : status.phase === "done"
                ? "ultra-progress-dot is-done"
                : "ultra-progress-dot"
          }
          aria-hidden="true"
        />
        <span>
          {status.phase === "rendering"
            ? `正在分块超清渲染 ${spec.label} (${spec.width}×${spec.height}) · ${status.done} / ${status.total}`
            : status.phase === "done"
              ? `已导出 ${spec.label} 原生无损 PNG (${spec.width}×${spec.height})`
              : status.message ?? "超清导出失败"}
        </span>
      </div>
      {status.phase === "rendering" ? (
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
