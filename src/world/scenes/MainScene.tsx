import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { worldScroll } from "../../core/scroll/scrollState";
import { useNexusStore } from "../../core/store/useNexusStore";
import { DiscoverySculptures } from "./DiscoverySculptures";
import { HeroCore } from "./HeroCore";
import { StarField } from "./StarField";

/**
 * 主世界滚动与指针相机调度器，仅在主世界视图模式下接管相机轨迹。
 */
function WorldCameraRig() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const reduced = useReducedMotion();
  const smoothScrollRef = useRef(0);
  const targetPosRef = useRef(new Vector3(0, 0.1, 7.6));
  const lookTargetRef = useRef(new Vector3(0, 0.08, 0));
  const currentLookRef = useRef(new Vector3(0, 0.08, 0));

  useFrame((state, rawDelta) => {
    if (viewMode !== "world") return;

    const delta = Math.min(rawDelta, 0.05);
    const damp = 1 - Math.exp(-5.5 * delta);
    smoothScrollRef.current += (worldScroll.progress - smoothScrollRef.current) * damp;
    const p = smoothScrollRef.current;

    const parallax = reduced ? 0.12 : 1;
    const pointerX = state.pointer.x * parallax;
    const pointerY = state.pointer.y * parallax;

    // 从首屏奇点观察位 [0, 0.1, 7.6] 丝滑推进/微俯仰至探索通道弧阵视角
    const arcBoost = Math.sin(p * Math.PI) * 0.32;
    targetPosRef.current.set(
      pointerX * (0.42 + p * 0.16),
      0.1 - p * 0.36 + pointerY * 0.26,
      7.6 - p * 0.62 + arcBoost,
    );
    state.camera.position.lerp(targetPosRef.current, damp);

    lookTargetRef.current.set(
      pointerX * 0.18,
      0.1 - p * 0.38 + pointerY * 0.12,
      -p * 1.15,
    );
    currentLookRef.current.lerp(lookTargetRef.current, damp);
    state.camera.lookAt(currentLookRef.current);
  });

  return null;
}

/**
 * NEXUS 主世界三维场景：统一深空照明、滚动相机调度、深空星尘、四层奇点核心与六座实验室雕塑。
 */
export function MainScene() {
  return (
    <group>
      <WorldCameraRig />

      {/* 统一深空舞台照明：冷白主光 + 青色轮廓点光 + 电蓝/量子紫辅光 */}
      <ambientLight color="#8cb0d8" intensity={0.28} />
      <hemisphereLight args={["#a8d4ff", "#140f28", 0.44]} />
      <directionalLight color="#EAF4FF" intensity={1.75} position={[4.5, 6.2, 6.5]} />
      <pointLight color="#38F8D4" intensity={5.2} distance={18} decay={1.6} position={[-3.8, 1.2, 2.8]} />
      <pointLight color="#5D8BFF" intensity={4.4} distance={18} decay={1.6} position={[4.2, -1.4, 2.2]} />
      <pointLight color="#B884FF" intensity={3.6} distance={20} decay={1.6} position={[0.2, 2.8, -4.5]} />

      <StarField />
      <HeroCore />
      <DiscoverySculptures />
    </group>
  );
}
