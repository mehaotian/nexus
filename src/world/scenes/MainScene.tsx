import { useRef } from "react";
import { Environment, Lightformer } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { syncWorldScroll, worldScroll } from "../../core/scroll/scrollState";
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

    // 在 WebGL 渲染帧起始处直接同步当帧滚动位置，消除 DOM 与 3D 之间的跨帧滞后
    syncWorldScroll();

    const delta = Math.min(rawDelta, 0.05);
    const scrollDamp = 1 - Math.exp(-18 * delta);
    const cameraDamp = 1 - Math.exp(-11 * delta);
    smoothScrollRef.current += (worldScroll.chapter - smoothScrollRef.current) * scrollDamp;
    const ch = smoothScrollRef.current;
    const inChapters = Math.min(1, ch);

    const parallax = reduced ? 0.12 : 1;
    const pointerX = state.pointer.x * parallax;
    const pointerY = state.pointer.y * parallax;

    // 电影级星际长廊机位：每跨过一个实验舱产生细腻的航向微倾与深空景深呼吸，同时保证当前巨幕展品稳居焦点
    const swayX = Math.sin(ch * 1.15) * 0.24 * inChapters;
    const breatheZ = Math.sin(ch * Math.PI) * 0.26;
    targetPosRef.current.set(
      swayX + pointerX * 0.42,
      0.1 + pointerY * 0.24,
      7.6 - inChapters * 0.45 + breatheZ,
    );
    state.camera.position.lerp(targetPosRef.current, cameraDamp);

    lookTargetRef.current.set(
      swayX * 0.35 + pointerX * 0.16,
      0.06 + pointerY * 0.1,
      0,
    );
    currentLookRef.current.lerp(lookTargetRef.current, cameraDamp);
    state.camera.lookAt(currentLookRef.current);
  });

  return null;
}

/**
 * 程序化棚拍级 IBL 环境反射：通过冷白、暖香槟金与深空靛紫柔光条，为黑曜石与拉丝暗黑钛金雕塑提供真实金属反光。
 */
function StudioEnvironment() {
  return (
    <Environment resolution={128} frames={1} environmentIntensity={1.25}>
      {/* 顶部铂金冰白长条柔光箱：塑造拉丝暗钛弧片顶部掠射与倒角冷白光泽 */}
      <Lightformer
        form="rect"
        intensity={3.0}
        color="#EDF4FF"
        position={[0, 7.0, 3.2]}
        rotation={[Math.PI / 2.35, 0, 0]}
        scale={[14.0, 2.6, 1]}
      />
      {/* 右前侧暖香槟金刀锋柔光条：在暗钛开放弧片上拉出高级奢华金色金属高光 */}
      <Lightformer
        form="rect"
        intensity={3.8}
        color="#F2C98A"
        position={[7.2, 2.0, 4.8]}
        rotation={[0, -Math.PI / 2.75, 0.2]}
        scale={[9.0, 1.8, 1]}
      />
      {/* 左下侧琥珀金反光板：为金属弧片底面与侧面提供柔和暖金回弹 */}
      <Lightformer
        form="rect"
        intensity={2.6}
        color="#E5A454"
        position={[-6.8, -2.4, 4.2]}
        rotation={[0, Math.PI / 2.55, -0.26]}
        scale={[8.2, 1.6, 1]}
      />
      {/* 正前方柔和铂白补光环：确保面向相机的拉丝暗钛表面保有清晰细腻的金属质感 */}
      <Lightformer
        form="ring"
        intensity={1.35}
        color="#DCE7FA"
        position={[0.4, 0.8, 8.2]}
        rotation={[0, Math.PI, 0]}
        scale={6.4}
      />
      {/* 后左方深空钴靛紫环形轮廓光：形成高级冷暖层次对比 */}
      <Lightformer
        form="ring"
        intensity={2.2}
        color="#6D68FF"
        position={[-4.6, 3.4, -7.8]}
        rotation={[0, 0.48, 0]}
        scale={6.2}
      />
      {/* 远顶铂白点缀柔光：补足多面体棱镜顶部细节光泽 */}
      <Lightformer
        form="circle"
        intensity={1.8}
        color="#DCE8FF"
        position={[2.4, 6.0, -5.2]}
        rotation={[Math.PI / 2.8, 0, 0]}
        scale={4.0}
      />
    </Environment>
  );
}

/**
 * NEXUS 主世界三维场景：程序化高端棚拍环境反射、电影级冷暖舞台照明、深空星野、黑曜石奇点核心与实验室雕塑。
 */
export function MainScene() {
  return (
    <group>
      <WorldCameraRig />
      <StudioEnvironment />

      {/* 克制高对比舞台照明：低环境光稳住黑曜石暗部，配合铂白主光、暖香槟金轮廓光与深靛背光 */}
      <ambientLight color="#8f9ab8" intensity={0.18} />
      <hemisphereLight args={["#DCE8FF", "#0E0B1A", 0.32]} />
      <directionalLight color="#EDF4FF" intensity={1.95} position={[4.8, 6.5, 6.2]} />
      <pointLight color="#F2C98A" intensity={5.6} distance={18} decay={1.65} position={[4.4, 1.6, 3.0]} />
      <pointLight color="#E5A454" intensity={3.2} distance={16} decay={1.7} position={[-4.2, -1.8, 2.4]} />
      <pointLight color="#6D68FF" intensity={3.9} distance={20} decay={1.65} position={[-1.4, 2.6, -5.2]} />

      <StarField />
      <HeroCore />
      <DiscoverySculptures />
    </group>
  );
}
