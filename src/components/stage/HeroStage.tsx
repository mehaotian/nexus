import { useEffect, useState } from "react";
import { useNexusStore } from "../../core/store/useNexusStore";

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
        <p className="kicker">WELCOME TO NEXUS / 001</p>
        <h1>
          <span>EXPLORE THE</span>
          <span>UNSEEN DIMENSION.</span>
        </h1>
        <p className="lede">A living playground of light, matter, motion and imagination.</p>
      </div>

      <div className="hero-status">
        <p>
          <i className="status-dot" />
          SYSTEM {paused ? "PAUSED" : "ONLINE"}
        </p>
        <p>{clock}</p>
        <p>{tier.toUpperCase()} · {fps} FPS</p>
      </div>

      <div className="hero-hint">
        <p>CANVAS ONLINE</p>
        <p>SCROLL TO EXPLORE · KEYS 1–6</p>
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
