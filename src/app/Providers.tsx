import { useEffect, useMemo, type ReactNode } from "react";
import { DomBridge } from "../core/bridge/DomBridge";
import { createSceneTimeline } from "../core/motion/setupTimeline";
import { PerformanceManager } from "../core/performance/PerformanceManager";
import { SmoothScroll } from "../core/scroll/SmoothScroll";
import { useShortcuts } from "../core/shortcuts/useShortcuts";

type ProvidersProps = {
  children: ReactNode;
};

/**
 * 挂上性能、滚动、快捷键和文档桥。场景时间轴在这里创建，留给下一阶段的镜头。
 */
export function Providers({ children }: ProvidersProps) {
  const timeline = useMemo(() => createSceneTimeline(), []);
  useShortcuts();

  useEffect(() => {
    return () => {
      timeline.kill();
    };
  }, [timeline]);

  return (
    <>
      <PerformanceManager />
      <SmoothScroll />
      <DomBridge />
      {children}
    </>
  );
}
