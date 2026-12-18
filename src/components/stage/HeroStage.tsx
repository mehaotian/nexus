import { useEffect, useState } from "react";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { QualityTier } from "../../types/nexus";

const TIER_LABEL: Record<QualityTier, string> = { high: "高", medium: "中", low: "低" };

/**
 * 把画质档位显示成中文。
 */
function tierLabel(tier: QualityTier): string {
  return TIER_LABEL[tier];
}

/**
 * 首屏文案和系统状态。中央留给后续的空间核心，这里不放装饰性假模型。
 */
export function HeroStage() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const fps = useNexusStore((state) => state.fps);
  const paused = useNexusStore((state) => state.paused);
  const clock = useClock();

  return (
    <section className="hero" id="world">
      <div className="hero-copy">
        <p className="kicker">欢迎来到 NEXUS / 001</p>
        <h1>
          <span>探索</span>
          <span>未见之境</span>
        </h1>
        <p className="lede">光、物质、运动与想象，构成一座活的数字游乐场。</p>
      </div>

      <div className="hero-status">
        <p>
          <i className="status-dot" />
          系统{paused ? "已暂停" : "在线"}
        </p>
        <p>{clock}</p>
        <p>{tierLabel(tier)} · {fps} 帧</p>
      </div>

      <div className="hero-hint">
        <p>画布已连接</p>
        <p>向下滚动探索 · 按键 1–6</p>
      </div>
    </section>
  );
}

/**
 * 每秒刷新一次本地时间，显示在首屏状态条上。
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
 * 把时间格式化成两位的时分秒。
 */
function formatClock(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":");
}
