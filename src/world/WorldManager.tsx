import { Suspense, lazy, useMemo } from "react";
import type { ComponentType } from "react";
import { useNexusStore } from "../core/store/useNexusStore";
import { LAB_REGISTRY } from "../labs/registry";
import { MainScene } from "./scenes/MainScene";

/**
 * 在同一个 Canvas 里切换主世界和当前实验室。
 * 实验室异步加载期间使用空兜底（由星际跃迁层无缝承接），严禁回退渲染 MainScene 导致闪现首页！
 */
export function WorldManager() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const activeLab = useNexusStore((state) => state.activeLab);

  const Scene = useMemo(() => {
    if (viewMode !== "lab" || !activeLab) return null;
    return lazy(LAB_REGISTRY[activeLab].loadScene) as ComponentType;
  }, [activeLab, viewMode]);

  if (!Scene) return <MainScene />;

  return (
    <Suspense fallback={null}>
      <Scene />
    </Suspense>
  );
}
