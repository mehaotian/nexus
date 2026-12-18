import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { Vector3 } from "three";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";

type LabCameraRigProps = {
  /** 实验室默认相机位置 */
  position?: [number, number, number];
  /** 最近与最远缩放距离 */
  minDistance?: number;
  maxDistance?: number;
  /** 是否允许缓慢自动环绕 */
  autoRotate?: boolean;
  autoRotateSpeed?: number;
};

/**
 * 实验室共用的阻尼轨道相机。进入实验室时自动归位并启用丝滑拖拽与缩放。
 */
export function LabCameraRig({
  position = [0, 0.2, 6.8],
  minDistance = 3.0,
  maxDistance = 14,
  autoRotate = false,
  autoRotateSpeed = 0.35,
}: LabCameraRigProps) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const paused = useNexusStore((state) => state.paused);
  const viewMode = useNexusStore((state) => state.viewMode);
  const reduced = useReducedMotion();
  const targetVec = useRef(new Vector3(...position));
  const isPreview = viewMode === "world";

  useEffect(() => {
    targetVec.current.set(...position);
    camera.position.set(...position);
    camera.lookAt(0, 0, 0);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
    return () => {
      camera.position.set(0, 0, 7.6);
      camera.lookAt(0, 0, 0);
    };
  }, [camera, position[0], position[1], position[2]]);

  useFrame(() => {
    if (!controlsRef.current || paused) return;
    controlsRef.current.update();
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.06}
      enablePan={false}
      enableZoom={!isPreview}
      minDistance={minDistance}
      maxDistance={maxDistance}
      autoRotate={(isPreview || autoRotate) && !paused && !reduced}
      autoRotateSpeed={isPreview ? 0.42 : autoRotateSpeed}
    />
  );
}
