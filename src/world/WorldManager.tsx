import { useFrame } from "@react-three/fiber";
import { Suspense, lazy, useMemo, useRef } from "react";
import type { ComponentType } from "react";
import type { Group } from "three";
import { useNexusStore } from "../core/store/useNexusStore";
import { warpSignal } from "../core/store/useWarpStore";
import { getLoadedLabScene, LAB_REGISTRY } from "../labs/registry";
import { MainScene } from "./scenes/MainScene";

/**
 * 在同一个 WebGL 画布里切换主世界和当前实验室，并将空间动量直接作用在真实三维场景上：
 * - 优先同步取出已预加载的实验室组件，切舱瞬间零 Suspense 空帧；
 * - 离场时当前三维实体顺势旋转推进，着陆时目标实验室实体以连续一致的旋转惯性与纵深平滑滑入焦点。
 */
export function WorldManager() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const activeLab = useNexusStore((state) => state.activeLab);
  const stageRef = useRef<Group | null>(null);

  const syncScene = viewMode === "lab" && activeLab ? getLoadedLabScene(activeLab) : null;

  const lazyScene = useMemo(() => {
    if (viewMode !== "lab" || !activeLab || syncScene) return null;
    return lazy(LAB_REGISTRY[activeLab].loadScene) as ComponentType;
  }, [activeLab, syncScene, viewMode]);

  const Scene = syncScene ?? lazyScene;

  useFrame(() => {
    const group = stageRef.current;
    if (!group) return;

    const e = warpSignal.energy;
    if (e < 0.002 || warpSignal.stage === 0) {
      if (
        group.position.z !== 0 ||
        group.scale.x !== 1 ||
        group.rotation.y !== 0 ||
        group.rotation.z !== 0
      ) {
        group.position.set(0, 0, 0);
        group.scale.setScalar(1);
        group.rotation.set(0, 0, 0);
      }
      return;
    }

    const pullBack = warpSignal.direction === "out";
    if (warpSignal.stage < 0) {
      // 离场推进：幅度克制在镜头前方安全景深内，让旧实体在融化进光斑前始终清晰可见
      const curve = Math.pow(e, 1.4);
      const zShift = pullBack ? -curve * 2.2 : curve * 1.9;
      const scale = pullBack ? Math.max(0.76, 1 - curve * 0.22) : 1 + curve * 0.28;
      const rotY = (pullBack ? -1 : 1) * curve * 0.24;
      const rotZ = (pullBack ? -1 : 1) * curve * 0.06;
      group.position.set(0, 0, zShift);
      group.scale.setScalar(scale);
      group.rotation.set(0, rotY, rotZ);
    } else {
      // 着陆接力：与离场旋转惯性顺向衔接，目标实体从深空柔和减速落位到正中焦点
      const curve = Math.pow(e, 1.35);
      const zShift = pullBack ? curve * 1.8 : -curve * 3.1;
      const scale = pullBack ? 1 + curve * 0.22 : Math.max(0.74, 1 - curve * 0.26);
      const rotY = (pullBack ? 1 : -1) * curve * 0.24;
      const rotZ = (pullBack ? 1 : -1) * curve * 0.05;
      group.position.set(0, 0, zShift);
      group.scale.setScalar(scale);
      group.rotation.set(0, rotY, rotZ);
    }
  });

  return (
    <group ref={stageRef}>
      {!Scene ? (
        <MainScene />
      ) : (
        <Suspense fallback={null}>
          <Scene />
        </Suspense>
      )}
    </group>
  );
}
