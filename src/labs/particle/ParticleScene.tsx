import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import { playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { QualityTier } from "../../types/nexus";
import { LabCameraRig } from "../shared/LabCameraRig";
import { buildParticleFormationBuffers } from "./particleFormations";
import {
  EVENT_HORIZON_FRAGMENT,
  EVENT_HORIZON_VERTEX,
  PARTICLE_SWARM_FRAGMENT,
  PARTICLE_SWARM_VERTEX,
  SHOCKWAVE_RING_FRAGMENT,
  SHOCKWAVE_RING_VERTEX,
} from "./particleShaders";

/**
 * 按画质档位返回 GPU 粒子总数，兼顾视觉密度与帧率稳定。
 */
function particleCountForTier(tier: QualityTier): number {
  if (tier === "high") return 16000;
  if (tier === "medium") return 10000;
  return 5000;
}

/**
 * 01 粒子宇宙：万级 GPU 发光粒子星云，支持三形态实时变形、磁力漩涡交互与超新星引力冲击波。
 */
export default function ParticleScene() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const mode = useNexusStore((state) => state.labModes.particle);
  const labPulse = useNexusStore((state) => state.labPulse);
  const reduced = useReducedMotion();
  const { gl, camera } = useThree();

  const particleCount = particleCountForTier(tier);

  const interactionPlaneRef = useRef<Mesh | null>(null);
  const shockRingRef = useRef<Mesh | null>(null);
  const horizonMeshRef = useRef<Mesh | null>(null);

  const timeRef = useRef(0);
  const mixWeightsRef = useRef<[number, number, number]>([
    mode === 0 ? 1 : 0,
    mode === 1 ? 1 : 0,
    mode === 2 ? 1 : 0,
  ]);
  const prevModeRef = useRef(mode);
  const transitionBoostRef = useRef(0);

  const pointerTargetRef = useRef(new Vector3(0, 0, 0));
  const pointerCurrentRef = useRef(new Vector3(0, 0, 0));
  const pointerPrevRef = useRef(new Vector3(0, 0, 0));
  const pointerVelRef = useRef(new Vector3(0, 0, 0));
  const pointerActiveTargetRef = useRef(0);
  const pointerActiveCurrentRef = useRef(0);
  const lastPointerMoveRef = useRef(0);
  const pointerDownClientRef = useRef<{ x: number; y: number } | null>(null);

  const shockOriginRef = useRef(new Vector3(0, 0, 0));
  const shockProgressRef = useRef(1);
  const shockStrengthRef = useRef(0);
  const lastPulseRef = useRef(labPulse);

  const formation = useMemo(() => buildParticleFormationBuffers(particleCount), [particleCount]);

  const swarmMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: PARTICLE_SWARM_VERTEX,
        fragmentShader: PARTICLE_SWARM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uMix0: { value: 1 },
          uMix1: { value: 0 },
          uMix2: { value: 0 },
          uTransitionBoost: { value: 0 },
          uPointer: { value: new Vector3() },
          uPointerActive: { value: 0 },
          uPointerVel: { value: new Vector3() },
          uShockOrigin: { value: new Vector3() },
          uShockRadius: { value: 0 },
          uShockStrength: { value: 0 },
          uIntensity: { value: 0.6 },
          uSpeed: { value: 0.52 },
          uDetail: { value: 0.65 },
          uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
          uReduced: { value: 0 },
        },
      }),
    [gl],
  );

  const shockRingGeometry = useMemo(() => new PlaneGeometry(12.5, 12.5, 1, 1), []);
  const shockRingMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: SHOCKWAVE_RING_VERTEX,
        fragmentShader: SHOCKWAVE_RING_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        uniforms: {
          uProgress: { value: 1 },
          uStrength: { value: 0 },
          uTime: { value: 0 },
        },
      }),
    [],
  );

  const horizonGeometry = useMemo(() => new SphereGeometry(0.84, 36, 36), []);
  const horizonMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: EVENT_HORIZON_VERTEX,
        fragmentShader: EVENT_HORIZON_FRAGMENT,
        transparent: true,
        depthWrite: true,
        uniforms: {
          uVisibility: { value: 0 },
          uIntensity: { value: 0.6 },
        },
      }),
    [],
  );

  const hitPlaneGeometry = useMemo(() => new PlaneGeometry(26, 26, 1, 1), []);

  useEffect(() => {
    return () => {
      formation.geometry.dispose();
    };
  }, [formation]);

  useEffect(() => {
    return () => {
      swarmMaterial.dispose();
      shockRingGeometry.dispose();
      shockRingMaterial.dispose();
      horizonGeometry.dispose();
      horizonMaterial.dispose();
      hitPlaneGeometry.dispose();
    };
  }, [swarmMaterial, shockRingGeometry, shockRingMaterial, horizonGeometry, horizonMaterial, hitPlaneGeometry]);

  /**
   * 在指定三维坐标处触发一次超新星引力冲击波与 3D 发光冲击环。
   */
  const triggerShockwave = (origin: Vector3) => {
    shockOriginRef.current.copy(origin);
    shockProgressRef.current = 0;
    shockStrengthRef.current = 1.0;
    playTick("high");
  };

  useEffect(() => {
    if (prevModeRef.current !== mode) {
      prevModeRef.current = mode;
      transitionBoostRef.current = 1.0;
    }
  }, [mode]);

  useEffect(() => {
    if (labPulse === lastPulseRef.current) return;
    lastPulseRef.current = labPulse;
    triggerShockwave(new Vector3(0, 0, 0));
  }, [labPulse]);

  /**
   * 捕获不可见交互平面上的三维指针位置，驱动磁力漩涡场。
   */
  const handlePointerMove = (event: ThreeEvent<PointerEvent>) => {
    pointerTargetRef.current.copy(event.point);
    pointerActiveTargetRef.current = 1.0;
    lastPointerMoveRef.current = performance.now();
  };

  /**
   * 记录按下坐标，区分镜头拖拽与点击触发冲击波。
   */
  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    pointerDownClientRef.current = { x: event.clientX, y: event.clientY };
    pointerTargetRef.current.copy(event.point);
    pointerActiveTargetRef.current = 1.0;
    lastPointerMoveRef.current = performance.now();
  };

  /**
   * 指针离开画布交互面时平滑淡出磁力漩涡。
   */
  const handlePointerOut = () => {
    pointerActiveTargetRef.current = 0;
  };

  /**
   * 点击画面时释放一道以点击三维点为震源的超新星引力冲击波。
   */
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    const down = pointerDownClientRef.current;
    if (down) {
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      if (moved > 7) return;
    }
    triggerShockwave(event.point);
  };

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);

    // 交互平面与冲击环始终面向当前相机，保证任意环绕角度下都可精准交互
    if (interactionPlaneRef.current) {
      interactionPlaneRef.current.quaternion.copy(camera.quaternion);
    }
    if (shockRingRef.current) {
      shockRingRef.current.position.copy(shockOriginRef.current);
      shockRingRef.current.quaternion.copy(camera.quaternion);
    }

    const store = useNexusStore.getState();
    const params = store.labParams.particle;
    const intensity = params.intensity / 100;
    const speed = params.speed / 100;
    const detail = params.detail / 100;

    if (!paused) {
      timeRef.current += dt * (reduced ? 0.35 : 1.0);
    }

    // 三形态权重实时平滑插值
    const activeMode = store.labModes.particle;
    const weights = mixWeightsRef.current;
    const blendRate = 1.0 - Math.exp(-dt * (reduced ? 4.8 : 3.4));
    for (let i = 0; i < 3; i += 1) {
      const target = i === activeMode ? 1.0 : 0.0;
      weights[i] += (target - weights[i]) * blendRate;
    }
    const weightSum = weights[0] + weights[1] + weights[2] || 1.0;
    const w0 = weights[0] / weightSum;
    const w1 = weights[1] / weightSum;
    const w2 = weights[2] / weightSum;

    transitionBoostRef.current = Math.max(0, transitionBoostRef.current - dt * 1.45);

    // 指针位置与速度平滑滤波
    const pointerLerp = 1.0 - Math.exp(-dt * 14.0);
    pointerPrevRef.current.copy(pointerCurrentRef.current);
    pointerCurrentRef.current.lerp(pointerTargetRef.current, pointerLerp);
    if (dt > 0.0001) {
      pointerVelRef.current
        .copy(pointerCurrentRef.current)
        .sub(pointerPrevRef.current)
        .multiplyScalar(Math.min(0.18 / dt, 4.5))
        .clampLength(0, 2.2);
    }
    if (pointerActiveTargetRef.current > 0 && performance.now() - lastPointerMoveRef.current > 1600) {
      pointerActiveTargetRef.current = 0;
    }
    pointerActiveCurrentRef.current += (pointerActiveTargetRef.current - pointerActiveCurrentRef.current) * (1.0 - Math.exp(-dt * 6.5));

    // 超新星冲击波推进与指数回弹衰减
    if (!paused && shockStrengthRef.current > 0.001) {
      const waveSpeed = reduced ? 0.55 : 0.88;
      shockProgressRef.current = Math.min(1.0, shockProgressRef.current + dt * waveSpeed);
      shockStrengthRef.current = Math.pow(1.0 - shockProgressRef.current, 1.45);
      if (shockProgressRef.current >= 1.0) {
        shockStrengthRef.current = 0;
      }
    }

    const shockRadius = shockProgressRef.current * 9.8;

    // 同步主粒子着色器 uniforms
    const uniforms = swarmMaterial.uniforms;
    uniforms.uTime.value = timeRef.current;
    uniforms.uMix0.value = w0;
    uniforms.uMix1.value = w1;
    uniforms.uMix2.value = w2;
    uniforms.uTransitionBoost.value = transitionBoostRef.current;
    uniforms.uPointer.value.copy(pointerCurrentRef.current);
    uniforms.uPointerActive.value = pointerActiveCurrentRef.current;
    uniforms.uPointerVel.value.copy(pointerVelRef.current);
    uniforms.uShockOrigin.value.copy(shockOriginRef.current);
    uniforms.uShockRadius.value = shockRadius;
    uniforms.uShockStrength.value = shockStrengthRef.current;
    uniforms.uIntensity.value = intensity;
    uniforms.uSpeed.value = speed;
    uniforms.uDetail.value = detail;
    uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
    uniforms.uReduced.value = reduced ? 1 : 0;

    // 同步 3D 冲击波发光环
    shockRingMaterial.uniforms.uProgress.value = shockProgressRef.current;
    shockRingMaterial.uniforms.uStrength.value = shockStrengthRef.current;
    shockRingMaterial.uniforms.uTime.value = timeRef.current;
    if (shockRingRef.current) {
      shockRingRef.current.visible = shockStrengthRef.current > 0.006;
    }

    // 同步引力奇点黑洞视界暗核
    horizonMaterial.uniforms.uVisibility.value = w1;
    horizonMaterial.uniforms.uIntensity.value = intensity;
    if (horizonMeshRef.current) {
      const scale = Math.max(0.001, w1);
      horizonMeshRef.current.visible = w1 > 0.02;
      horizonMeshRef.current.scale.setScalar(scale);
    }
  });

  return (
    <group>
      <LabCameraRig position={[0, 1.4, 8.4]} minDistance={3.5} maxDistance={15} autoRotate autoRotateSpeed={0.32} />

      {/* 万级 GPU 发光粒子星云 */}
      <points geometry={formation.geometry} material={swarmMaterial} frustumCulled={false} />

      {/* 引力奇点事件视界暗核与菲涅尔光子壳 */}
      <mesh ref={horizonMeshRef} geometry={horizonGeometry} material={horizonMaterial} visible={false} />

      {/* 超新星 3D 发光冲击环 */}
      <mesh ref={shockRingRef} geometry={shockRingGeometry} material={shockRingMaterial} visible={false} renderOrder={2} />

      {/* 面向相机的全视野不可见交互面，支持任意角度施展磁力漩涡与触发冲击波 */}
      <mesh
        ref={interactionPlaneRef}
        geometry={hitPlaneGeometry}
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} side={DoubleSide} />
      </mesh>
    </group>
  );
}
