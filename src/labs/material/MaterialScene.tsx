import { Environment, Lightformer } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Group,
  Mesh,
  PointLight,
  SphereGeometry,
  TorusGeometry,
  TorusKnotGeometry,
  Vector3,
} from "three";
import { playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LabCameraRig } from "../shared/LabCameraRig";
import {
  createDichroicMaterial,
  createLiquidMercuryMaterial,
  createObsidianMaterial,
  createOpticalUniforms,
  createScanShellMaterial,
} from "./materialShaders";

type SatelliteSpec = {
  radius: number;
  orbitRadius: number;
  tiltX: number;
  tiltZ: number;
  speedMul: number;
  phase: number;
  accent: string;
};

const SATELLITE_SPECS: readonly SatelliteSpec[] = [
  { radius: 0.27, orbitRadius: 2.52, tiltX: 0.34, tiltZ: -0.22, speedMul: 0.62, phase: 0.4, accent: "#54f8e2" },
  { radius: 0.21, orbitRadius: 2.86, tiltX: -0.46, tiltZ: 0.38, speedMul: -0.48, phase: 2.5, accent: "#7c96ff" },
  { radius: 0.24, orbitRadius: 2.68, tiltX: 0.18, tiltZ: 0.56, speedMul: 0.54, phase: 4.5, accent: "#dc74ff" },
];

/**
 * 05 材质实验室主场景：纯程序化光学暗房、三套前沿光学材质、卫星校准球与指针牵引动态光轨舱。
 */
export default function MaterialScene() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const mode = useNexusStore((state) => state.labModes.material);
  const params = useNexusStore((state) => state.labParams.material);
  const labPulse = useNexusStore((state) => state.labPulse);
  const reduced = useReducedMotion();

  const sculptureRef = useRef<Mesh | null>(null);
  const satelliteGroupRefs = useRef<Array<Group | null>>([null, null, null]);
  const primaryPodRef = useRef<Group | null>(null);
  const secondaryPodRef = useRef<Group | null>(null);
  const primaryRailRef = useRef<Group | null>(null);
  const secondaryRailRef = useRef<Group | null>(null);
  const primaryLightRef = useRef<PointLight | null>(null);
  const secondaryLightRef = useRef<PointLight | null>(null);
  const scanShellRef = useRef<Mesh | null>(null);
  const reticleRingRef = useRef<Mesh | null>(null);

  const clockRef = useRef(0);
  const pulseActiveRef = useRef(false);
  const pulseProgressRef = useRef(1);
  const lastLabPulseRef = useRef(labPulse);

  const pointerSmoothRef = useRef({ x: 0.25, y: 0.15 });
  const primaryPosRef = useRef(new Vector3(2.8, 1.1, 2.2));
  const secondaryPosRef = useRef(new Vector3(-2.6, -1.0, 2.3));
  const rimPosRef = useRef(new Vector3(0.0, 2.8, -2.2));
  const tmpTargetDir = useRef(new Vector3());

  // 按性能分级创建雕塑与球体几何体，卸载时自动释放
  const geometries = useMemo(() => {
    const segU = tier === "low" ? 128 : 200;
    const segV = tier === "low" ? 32 : 48;
    const sphereSeg = tier === "low" ? 28 : 48;
    return {
      sculpture: new TorusKnotGeometry(1.18, 0.42, segU, segV, 2, 3),
      satelliteCore: new SphereGeometry(1, sphereSeg, sphereSeg),
      satelliteRing: new TorusGeometry(1.48, 0.032, 12, 48),
      scanShell: new SphereGeometry(1, 36, 36),
    };
  }, [tier]);

  // 创建三套前沿光学材质（二向色棱镜 / 液态水银核 / 量子黑曜石）与扫描壳材质
  const materials = useMemo(() => {
    const opticalUniforms = createOpticalUniforms();
    const dichroic = createDichroicMaterial(opticalUniforms);
    const obsidian = createObsidianMaterial(opticalUniforms);
    const mercury = createLiquidMercuryMaterial();
    const scanShell = createScanShellMaterial();
    return {
      opticalUniforms,
      dichroic,
      obsidian,
      mercuryMaterial: mercury.material,
      mercuryUniforms: mercury.uniforms,
      scanShellMaterial: scanShell.material,
      scanShellUniforms: scanShell.uniforms,
    };
  }, []);

  useEffect(() => {
    return () => {
      geometries.sculpture.dispose();
      geometries.satelliteCore.dispose();
      geometries.satelliteRing.dispose();
      geometries.scanShell.dispose();
    };
  }, [geometries]);

  useEffect(() => {
    return () => {
      materials.dichroic.dispose();
      materials.obsidian.dispose();
      materials.mercuryMaterial.dispose();
      materials.scanShellMaterial.dispose();
    };
  }, [materials]);

  /**
   * 触发一道球面光场扫描脉冲，掠过中心雕塑与三颗卫星校准球。
   */
  const triggerOpticalScan = useCallback(() => {
    pulseActiveRef.current = true;
    pulseProgressRef.current = 0;
    playTick("high");
  }, []);

  // 监听外部控制台「光场脉冲扫描」按钮触发
  useEffect(() => {
    if (labPulse !== lastLabPulseRef.current) {
      lastLabPulseRef.current = labPulse;
      triggerOpticalScan();
    }
  }, [labPulse, triggerOpticalScan]);

  /**
   * 处理雕塑点击事件，过滤拖拽轨道手势，仅在明确点击时触发光场扫描。
   */
  const handleSculptureClick = useCallback(
    (event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();
      if (event.delta > 6) return;
      triggerOpticalScan();
    },
    [triggerOpticalScan],
  );

  // 根据当前模式选择中心雕塑与校准球核心的光学材质
  const activeMaterial =
    mode === 1 ? materials.mercuryMaterial : mode === 2 ? materials.obsidian : materials.dichroic;

  // 随模式更新扫描壳与主光轨色调，强化三种材质的暗房氛围差异
  const modePalette = useMemo(() => {
    if (mode === 1) {
      return {
        primaryTube: new Color(1.9, 2.3, 2.7),
        secondaryTube: new Color(1.05, 1.55, 2.55),
        primaryLight: "#d8f2ff",
        secondaryLight: "#7ba8ff",
        scanA: "#d8f6ff",
        scanB: "#6f9eff",
      };
    }
    if (mode === 2) {
      return {
        primaryTube: new Color(0.55, 2.55, 2.35),
        secondaryTube: new Color(2.15, 0.72, 2.65),
        primaryLight: "#38f8e0",
        secondaryLight: "#c85cff",
        scanA: "#38f8e0",
        scanB: "#c85cff",
      };
    }
    return {
      primaryTube: new Color(1.45, 2.45, 2.65),
      secondaryTube: new Color(1.65, 1.05, 2.55),
      primaryLight: "#7ef9ff",
      secondaryLight: "#a77dff",
      scanA: "#68f8ee",
      scanB: "#c888ff",
    };
  }, [mode]);

  useEffect(() => {
    materials.scanShellUniforms.uColorA.value.set(modePalette.scanA);
    materials.scanShellUniforms.uColorB.value.set(modePalette.scanB);
    materials.opticalUniforms.uLightColor0.value.set(modePalette.primaryLight);
    materials.opticalUniforms.uLightColor1.value.set(modePalette.secondaryLight);
  }, [materials, modePalette]);

  useFrame((state, rawDelta) => {
    if (paused) return;
    const dt = Math.min(rawDelta, 0.05);
    const intensityNorm = params.intensity / 100;
    const speedNorm = params.speed / 100;
    const detailNorm = params.detail / 100;
    const motionScale = reduced ? 0.22 : 1.0;

    clockRef.current += dt * (0.35 + speedNorm * 1.45) * motionScale;
    const t = clockRef.current;

    // 指针阻尼追踪，实时引导主发光灯管沿球面轨道掠过雕塑表面
    const lerpAlpha = 1 - Math.exp(-dt * (reduced ? 3.5 : 8.5));
    pointerSmoothRef.current.x += (state.pointer.x - pointerSmoothRef.current.x) * lerpAlpha;
    pointerSmoothRef.current.y += (state.pointer.y - pointerSmoothRef.current.y) * lerpAlpha;

    const px = pointerSmoothRef.current.x;
    const py = pointerSmoothRef.current.y;

    // 主光轨舱：指针 X 驱动灯管沿主轨道滑动，指针 Y 驱动整条光轨倾角俯仰，灯管严格贴合轨道滑行
    const primaryAzimuth = Math.PI * 0.5 + px * 1.38 + Math.sin(t * 0.35) * 0.22;
    const primaryOrbitR = 3.18;
    if (primaryRailRef.current) {
      primaryRailRef.current.rotation.x = 0.22 - py * 0.74;
      primaryRailRef.current.rotation.z = -0.16 + px * 0.2;
      primaryRailRef.current.rotation.y = Math.sin(t * 0.22) * 0.16;
      primaryRailRef.current.updateMatrixWorld();
    }
    if (primaryPodRef.current) {
      primaryPodRef.current.position.set(
        Math.cos(primaryAzimuth) * primaryOrbitR,
        0,
        Math.sin(primaryAzimuth) * primaryOrbitR,
      );
      primaryPodRef.current.lookAt(0, 0, 0);
      primaryPodRef.current.updateMatrixWorld();
      primaryPodRef.current.getWorldPosition(primaryPosRef.current);
    }

    // 副光轨舱：严格沿第二条倾斜轨道反向巡航，投射双色流动高光
    const secAngle = -t * 0.88 + 1.1;
    const secOrbitR = 3.52;
    if (secondaryRailRef.current) {
      secondaryRailRef.current.rotation.z = 0.68;
      secondaryRailRef.current.rotation.x = -0.34;
      secondaryRailRef.current.rotation.y = Math.sin(t * 0.2) * 0.2;
      secondaryRailRef.current.updateMatrixWorld();
    }
    if (secondaryPodRef.current) {
      secondaryPodRef.current.position.set(
        Math.cos(secAngle) * secOrbitR,
        0,
        Math.sin(secAngle) * secOrbitR,
      );
      secondaryPodRef.current.lookAt(0, 0, 0);
      secondaryPodRef.current.updateMatrixWorld();
      secondaryPodRef.current.getWorldPosition(secondaryPosRef.current);
    }

    // 顶后方第三虚拟补光点缓慢漂移
    rimPosRef.current.set(Math.sin(t * 0.42) * 2.2, 2.85, -2.4 + Math.cos(t * 0.38) * 0.8);

    // 推进光场扫描脉冲波
    let pulseStrength = 0;
    if (pulseActiveRef.current) {
      pulseProgressRef.current += dt * (reduced ? 0.55 : 0.92);
      if (pulseProgressRef.current >= 1) {
        pulseProgressRef.current = 1;
        pulseActiveRef.current = false;
      } else {
        const p = pulseProgressRef.current;
        pulseStrength = Math.sin(p * Math.PI) * (1 - p * 0.28);
      }
    }

    // 同步自定义着色器与物理液态水银材质的所有 Uniform 参数
    const u = materials.opticalUniforms;
    u.uTime.value = t;
    u.uIntensity.value = intensityNorm;
    u.uSpeed.value = speedNorm;
    u.uDetail.value = detailNorm;
    u.uReduced.value = reduced ? 1 : 0;
    u.uPulseProgress.value = pulseProgressRef.current;
    u.uPulseStrength.value = pulseStrength;
    u.uLightPos0.value.copy(primaryPosRef.current);
    u.uLightPos1.value.copy(secondaryPosRef.current);
    u.uLightPos2.value.copy(rimPosRef.current);

    const mu = materials.mercuryUniforms;
    mu.uTime.value = t;
    mu.uIntensity.value = intensityNorm;
    mu.uSpeed.value = speedNorm;
    mu.uDetail.value = detailNorm;
    mu.uReduced.value = reduced ? 1 : 0;
    mu.uPulseProgress.value = pulseProgressRef.current;
    mu.uPulseStrength.value = pulseStrength;

    // 液态水银核实时微调环境贴图旋转与微弱虹彩，映出丝滑流动的暗房灯带
    materials.mercuryMaterial.iridescence = 0.12 + intensityNorm * 0.42;
    materials.mercuryMaterial.roughness = 0.02 + (1 - detailNorm) * 0.045;
    materials.mercuryMaterial.envMapIntensity = 1.85 + intensityNorm * 0.75 + pulseStrength * 0.6;
    materials.mercuryMaterial.envMapRotation.set(
      py * 0.55 + Math.sin(t * 0.24) * 0.12,
      px * 0.95 + t * 0.22,
      0,
    );

    // 中心雕塑缓慢悬浮与自转
    if (sculptureRef.current) {
      sculptureRef.current.rotation.y = t * 0.34 + px * 0.22;
      sculptureRef.current.rotation.x = Math.sin(t * 0.26) * 0.16 - py * 0.14;
      sculptureRef.current.position.y = Math.sin(t * 0.85) * 0.08 * motionScale;
    }

    // 三颗卫星校准球沿各自倾角轨道巡航并保持自转
    for (let i = 0; i < SATELLITE_SPECS.length; i += 1) {
      const group = satelliteGroupRefs.current[i];
      if (!group) continue;
      const spec = SATELLITE_SPECS[i];
      const angle = t * spec.speedMul + spec.phase;
      const r = spec.orbitRadius + Math.sin(t * 1.1 + spec.phase) * 0.06 * motionScale;
      tmpTargetDir.current.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      // 应用固定轨道倾角旋转
      const cosX = Math.cos(spec.tiltX);
      const sinX = Math.sin(spec.tiltX);
      const y1 = tmpTargetDir.current.y * cosX - tmpTargetDir.current.z * sinX;
      const z1 = tmpTargetDir.current.y * sinX + tmpTargetDir.current.z * cosX;
      const cosZ = Math.cos(spec.tiltZ);
      const sinZ = Math.sin(spec.tiltZ);
      const x2 = tmpTargetDir.current.x * cosZ - y1 * sinZ;
      const y2 = tmpTargetDir.current.x * sinZ + y1 * cosZ;
      group.position.set(x2, y2, z1);
      group.rotation.y = t * (0.7 + i * 0.25);
      group.rotation.x = t * 0.35 * (i % 2 === 0 ? 1 : -1);
    }

    // 更新实体动态点光源亮度，与光场脉冲形成联动
    if (primaryLightRef.current) {
      primaryLightRef.current.intensity = 5.5 + intensityNorm * 4.5 + pulseStrength * 6.0;
    }
    if (secondaryLightRef.current) {
      secondaryLightRef.current.intensity = 4.2 + intensityNorm * 3.5 + pulseStrength * 4.0;
    }

    // 更新球面光带扫描壳扩张与淡出
    if (scanShellRef.current) {
      scanShellRef.current.visible = pulseStrength > 0.004;
      const radius = 0.72 + pulseProgressRef.current * 4.05;
      scanShellRef.current.scale.setScalar(radius);
      scanShellRef.current.rotation.y = t * 0.8;
      materials.scanShellUniforms.uProgress.value = pulseProgressRef.current;
      materials.scanShellUniforms.uStrength.value = pulseStrength;
    }

    // 底部光学标尺环随时间和脉冲缓慢旋转
    if (reticleRingRef.current) {
      reticleRingRef.current.rotation.z = -t * 0.14;
      const reticleScale = 1 + pulseStrength * 0.08;
      reticleRingRef.current.scale.setScalar(reticleScale);
    }
  });

  return (
    <group>
      <LabCameraRig
        position={[0, 0.25, 7.0]}
        minDistance={3.4}
        maxDistance={12}
        autoRotate
        autoRotateSpeed={0.34}
      />

      {/* 纯程序化光学暗房环境贴图，零外部网络图片/HDRI 依赖 */}
      <Environment resolution={tier === "low" ? 128 : 256} frames={1}>
        {/* 顶置冷白柔光条 */}
        <Lightformer
          form="rect"
          intensity={3.6}
          color="#edf6ff"
          position={[0, 6.2, 0.8]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[12, 1.9, 1]}
        />
        {/* 左侧电青光柱 */}
        <Lightformer
          form="rect"
          intensity={4.5}
          color="#38f8d4"
          position={[-6.8, 0.4, 1.4]}
          rotation={[0, Math.PI / 2 - 0.18, 0]}
          scale={[1.6, 11.5, 1]}
        />
        {/* 右侧电蓝光带 */}
        <Lightformer
          form="rect"
          intensity={3.9}
          color="#5c8bff"
          position={[6.8, 1.8, 1.2]}
          rotation={[0, -Math.PI / 2 + 0.16, 0]}
          scale={[10, 1.35, 1]}
        />
        {/* 右侧洋红光带 */}
        <Lightformer
          form="rect"
          intensity={3.2}
          color="#e85cff"
          position={[6.4, -1.6, -1.0]}
          rotation={[0, -Math.PI / 2 - 0.14, 0]}
          scale={[9.5, 1.15, 1]}
        />
        {/* 后方冷调轮廓柔光条 */}
        <Lightformer
          form="rect"
          intensity={2.4}
          color="#a8d6ff"
          position={[0, 2.2, -7.0]}
          rotation={[0.2, 0, 0]}
          scale={[11, 1.1, 1]}
        />
        {/* 底部微弱地反光环 */}
        <Lightformer
          form="ring"
          intensity={1.65}
          color="#3e78ff"
          position={[0, -5.8, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={7.6}
        />
      </Environment>

      {/* 暗房基底微光 */}
      <ambientLight intensity={0.18} color="#8ab2ff" />
      <directionalLight position={[0, 6.5, 3.2]} intensity={0.9} color="#e6f2ff" />

      {/* 中央高细分流体扭转光学雕塑 */}
      <mesh
        ref={sculptureRef}
        geometry={geometries.sculpture}
        material={activeMaterial}
        onClick={handleSculptureClick}
      />

      {/* 三颗环绕卫星校准球：自带赤道微调金属环与同步光学材质核 */}
      {SATELLITE_SPECS.map((spec, index) => (
        <group
          key={spec.accent}
          position={[Math.cos(spec.phase) * spec.orbitRadius, 0, Math.sin(spec.phase) * spec.orbitRadius]}
          ref={(el) => {
            satelliteGroupRefs.current[index] = el;
          }}
        >
          <mesh
            geometry={geometries.satelliteCore}
            material={activeMaterial}
            scale={spec.radius}
            onClick={handleSculptureClick}
          />
          <mesh geometry={geometries.satelliteRing} scale={spec.radius} rotation={[Math.PI / 2.2, 0.3, 0]}>
            <meshStandardMaterial color="#25324a" metalness={0.95} roughness={0.22} />
          </mesh>
          <mesh position={[spec.radius * 1.48, 0, 0]}>
            <sphereGeometry args={[0.028, 12, 12]} />
            <meshBasicMaterial color={spec.accent} toneMapped={false} />
          </mesh>
        </group>
      ))}

      {/* 动态光轨舱 1：指针实时牵引的主光轨与可见 HDR 发光灯管 */}
      <group ref={primaryRailRef}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[3.18, 0.011, 10, 120]} />
          <meshStandardMaterial color="#1f2d45" metalness={0.92} roughness={0.25} />
        </mesh>
        <group ref={primaryPodRef} position={[0, 0, 3.18]}>
          {/* 主发光灯管本体（HDR 高亮触发 Bloom） */}
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <capsuleGeometry args={[0.026, 0.62, 10, 20]} />
            <meshBasicMaterial color={modePalette.primaryTube} toneMapped={false} />
          </mesh>
          {/* 灯管两端钛金属反射罩 */}
          <mesh position={[-0.35, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.042, 0.034, 0.1, 16]} />
            <meshStandardMaterial color="#1c273b" metalness={0.95} roughness={0.22} />
          </mesh>
          <mesh position={[0.35, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.034, 0.042, 0.1, 16]} />
            <meshStandardMaterial color="#1c273b" metalness={0.95} roughness={0.22} />
          </mesh>
          <pointLight
            ref={primaryLightRef}
            color={modePalette.primaryLight}
            intensity={8.2}
            distance={13}
            decay={1.8}
          />
        </group>
      </group>

      {/* 动态光轨舱 2：倾斜反向巡航的双色 HDR 灯管 */}
      <group ref={secondaryRailRef} rotation={[-0.34, 0, 0.68]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[3.52, 0.009, 10, 128]} />
          <meshStandardMaterial color="#1b263d" metalness={0.92} roughness={0.28} />
        </mesh>
        <group ref={secondaryPodRef} position={[3.52, 0, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <capsuleGeometry args={[0.038, 0.72, 10, 18]} />
            <meshBasicMaterial color={modePalette.secondaryTube} toneMapped={false} />
          </mesh>
          <mesh position={[-0.4, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.058, 0.048, 0.12, 16]} />
            <meshStandardMaterial color="#1b2438" metalness={0.95} roughness={0.24} />
          </mesh>
          <mesh position={[0.4, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.048, 0.058, 0.12, 16]} />
            <meshStandardMaterial color="#1b2438" metalness={0.95} roughness={0.24} />
          </mesh>
          <pointLight
            ref={secondaryLightRef}
            color={modePalette.secondaryLight}
            intensity={6.4}
            distance={13}
            decay={1.8}
          />
        </group>
      </group>

      {/* 光场脉冲扫描球面光带 */}
      <mesh
        ref={scanShellRef}
        geometry={geometries.scanShell}
        material={materials.scanShellMaterial}
        visible={false}
      />

      {/* 暗房精密光学标尺底座 */}
      <group position={[0, -2.35, 0]}>
        <mesh ref={reticleRingRef} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.18, 2.21, 96]} />
          <meshBasicMaterial
            color="#5898ff"
            transparent
            opacity={0.28}
            side={DoubleSide}
            blending={AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.14, 3.16, 96]} />
          <meshBasicMaterial
            color="#38f8d4"
            transparent
            opacity={0.16}
            side={DoubleSide}
            blending={AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
          <circleGeometry args={[3.5, 64]} />
          <meshStandardMaterial color="#070c18" metalness={0.85} roughness={0.38} transparent opacity={0.52} />
        </mesh>
      </group>
    </group>
  );
}
