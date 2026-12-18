import { Suspense, lazy, useMemo } from "react";
import type { ComponentType } from "react";
import { useNexusStore } from "../core/store/useNexusStore";
import { LAB_REGISTRY } from "../labs/registry";
import { MainScene } from "./scenes/MainScene";

/**
 * 在同一个 Canvas 里切换主世界和当前实验室，离开的场景会卸载。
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
    <Suspense fallback={<MainScene />}>
      <Scene />
    </Suspense>
  );
}
