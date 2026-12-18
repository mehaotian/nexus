import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, PlaneGeometry, ShaderMaterial, Vector4 } from "three";
import { playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { QualityTier } from "../../types/nexus";
import { LabCameraRig } from "../shared/LabCameraRig";
import {
  FLUID_DROPLET_FRAGMENT,
  FLUID_DROPLET_VERTEX,
  FLUID_FRAME_FRAGMENT,
  FLUID_FRAME_VERTEX,
  FLUID_MEMBRANE_FRAGMENT,
  FLUID_MEMBRANE_VERTEX,
} from "./fluidShaders";

const TRAIL_COUNT = 28;
const TRAIL_LIFETIME_SEC = 3.2;

/**
 * 按画质档位返回流体曲面的网格细分数，保证三维波浪与性能平衡。
 */
function membraneSegmentsForTier(tier: QualityTier): [number, number] {
  if (tier === "high") return [128, 80];
  if (tier === "medium") return [96, 60];
  return [64, 40];
}

/**
 * 按画质档位返回漂浮微光液滴粒子的数量。
 */
function dropletCountForTier(tier: QualityTier): number {
  if (tier === "high") return 260;
  if (tier === "medium") return 160;
  return 80;
}

/**
 * 生成环绕流体膜面三维空间的微光漂浮液滴几何体，增强空间纵深感。
 */
function buildFluidDropletsGeometry(count: number): BufferGeometry {
  const positions = new Float32Array(count * 3);
  const meta = new Float32Array(count * 4);

  let state = (20260202 + count) >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    const i4 = i * 4;
    positions[i3] = (rand() - 0.5) * 12.2;
    positions[i3 + 1] = (rand() - 0.5) * 7.2;
    // 分布在流体幕布前后两层空间以形成丰富视差
    positions[i3 + 2] = (rand() > 0.35 ? 1 : -1) * (0.35 + rand() * 1.9);

    meta[i4] = rand();
    meta[i4 + 1] = 0.5 + rand() * 1.0;
    meta[i4 + 2] = rand();
    meta[i4 + 3] = 0.65 + rand() * 1.15;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aDropMeta", new BufferAttribute(meta, 4));
  return geometry;
}

/**
 * 02 流体实验室：实时 28 节点涡旋交互平流与 4 层域扭曲流体幕布，支持极光等离子、液态铬金与深海生物涡。
 */
export default function FluidScene() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const labPulse = useNexusStore((state) => state.labPulse);
  const reduced = useReducedMotion();
  const { gl } = useThree();

  const [segX, segY] = membraneSegmentsForTier(tier);
  const dropletCount = dropletCountForTier(tier);

  const timeRef = useRef(0);
  const initialMode = useNexusStore.getState().labModes.fluid;
  const modeWeightsRef = useRef<[number, number, number]>([
    initialMode === 0 ? 1 : 0,
    initialMode === 1 ? 1 : 0,
    initialMode === 2 ? 1 : 0,
  ]);
  const pulseGlowRef = useRef(0);
  const lastPulseRef = useRef(labPulse);

  // 28 个交互涡旋节点的环形缓冲，原位更新避免逐帧分配对象
  const trailsRef = useRef<Vector4[]>(Array.from({ length: TRAIL_COUNT }, () => new Vector4(0.5, 0.5, 0, 0)));
  const trailAgesRef = useRef<Float32Array>(new Float32Array(TRAIL_COUNT).fill(1.0));
  const trailCursorRef = useRef(0);

  const lastPointerUvRef = useRef<{ u: number; v: number; time: number } | null>(null);
  const pointerDownClientRef = useRef<{ x: number; y: number } | null>(null);

  const membraneGeometry = useMemo(() => new PlaneGeometry(11.5, 6.8, segX, segY), [segX, segY]);
  const frameGeometry = useMemo(() => new PlaneGeometry(11.82, 7.12, 48, 28), []);
  const dropletsGeometry = useMemo(() => buildFluidDropletsGeometry(dropletCount), [dropletCount]);

  const membraneMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: FLUID_MEMBRANE_VERTEX,
        fragmentShader: FLUID_MEMBRANE_FRAGMENT,
        transparent: true,
        side: DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0.6 },
          uSpeed: { value: 0.52 },
          uDetail: { value: 0.65 },
          uReduced: { value: 0 },
          uMode0: { value: 1 },
          uMode1: { value: 0 },
          uMode2: { value: 0 },
          uPulseGlow: { value: 0 },
          uTrails: { value: trailsRef.current },
          uTrailAge: { value: trailAgesRef.current },
        },
      }),
    [],
  );

  const frameMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: FLUID_FRAME_VERTEX,
        fragmentShader: FLUID_FRAME_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uPulseGlow: { value: 0 },
          uAccent: { value: new Color("#38F8D4") },
        },
      }),
    [],
  );

  const dropletsMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: FLUID_DROPLET_VERTEX,
        fragmentShader: FLUID_DROPLET_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uSpeed: { value: 0.52 },
          uIntensity: { value: 0.6 },
          uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
          uReduced: { value: 0 },
          uPulseGlow: { value: 0 },
          uColorA: { value: new Color("#38F8D4") },
          uColorB: { value: new Color("#5D8BFF") },
        },
      }),
    [gl],
  );

  const paletteCache = useMemo(
    () => ({
      m0A: new Color("#38F8D4"),
      m0B: new Color("#E056FD"),
      m1A: new Color("#BCE4FF"),
      m1B: new Color("#D4A6FF"),
      m2A: new Color("#1FFFD5"),
      m2B: new Color("#3D5BFF"),
      outA: new Color(),
      outB: new Color(),
    }),
    [],
  );

  useEffect(() => {
    return () => {
      membraneGeometry.dispose();
    };
  }, [membraneGeometry]);

  useEffect(() => {
    return () => {
      dropletsGeometry.dispose();
    };
  }, [dropletsGeometry]);

  useEffect(() => {
    return () => {
      frameGeometry.dispose();
      membraneMaterial.dispose();
      frameMaterial.dispose();
      dropletsMaterial.dispose();
    };
  }, [frameGeometry, membraneMaterial, frameMaterial, dropletsMaterial]);

  /**
   * 向 28 节点环形缓冲注入单个带速度方向的涡旋节点。
   */
  const injectTrailNode = (u: number, v: number, vx: number, vy: number) => {
    const idx = trailCursorRef.current;
    trailsRef.current[idx].set(u, v, vx, vy);
    trailAgesRef.current[idx] = 0.0;
    trailCursorRef.current = (idx + 1) % TRAIL_COUNT;
  };

  /**
   * 在目标 UV 周围注入 6 个环状切向涡旋冲击波，并播放中频提示音。
   */
  const injectVortexRingImpulse = (centerU: number, centerV: number) => {
    const ringCount = 6;
    const radiusU = 0.048;
    const radiusV = 0.072;
    for (let i = 0; i < ringCount; i += 1) {
      const angle = (i / ringCount) * Math.PI * 2.0;
      const u = Math.min(0.96, Math.max(0.04, centerU + Math.cos(angle) * radiusU));
      const v = Math.min(0.96, Math.max(0.04, centerV + Math.sin(angle) * radiusV));
      // 切向为主、外扩为辅的旋转速度场，形成震撼环形涡流爆发
      const tangentAngle = angle + 1.18;
      const vx = Math.cos(tangentAngle) * 1.65;
      const vy = Math.sin(tangentAngle) * 1.65;
      injectTrailNode(u, v, vx, vy);
    }
    pulseGlowRef.current = 1.0;
    playTick("mid");
  };

  useEffect(() => {
    if (labPulse === lastPulseRef.current) return;
    lastPulseRef.current = labPulse;
    injectVortexRingImpulse(0.5, 0.5);
  }, [labPulse]);

  /**
   * 鼠标滑过流体曲面时，按位移与速度持续注入旋转涡度尾迹节点。
   */
  const handlePointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!event.uv) return;
    const u = event.uv.x;
    const v = event.uv.y;
    const now = performance.now();
    const prev = lastPointerUvRef.current;

    if (!prev) {
      lastPointerUvRef.current = { u, v, time: now };
      injectTrailNode(u, v, 0.4, 0.25);
      return;
    }

    const du = u - prev.u;
    const dv = v - prev.v;
    const dist = Math.hypot(du, dv);
    const dtMs = Math.max(now - prev.time, 8);

    if (dist > 0.0085 || dtMs > 42) {
      const scale = Math.min(18.0 / dtMs, 2.6);
      const vx = Math.max(-2.2, Math.min(2.2, du * 36.0 * scale));
      const vy = Math.max(-2.2, Math.min(2.2, dv * 36.0 * scale));
      injectTrailNode(u, v, vx, vy);
      lastPointerUvRef.current = { u, v, time: now };
    }
  };

  /**
   * 记录按下坐标以便过滤相机拖拽，避免拖拽结束后误触发涡环冲击。
   */
  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    pointerDownClientRef.current = { x: event.clientX, y: event.clientY };
    if (event.uv) {
      lastPointerUvRef.current = { u: event.uv.x, v: event.uv.y, time: performance.now() };
    }
  };

  /**
   * 指针离开流体幕布时重置前序采样点，防止重新进入时产生跳变速度向量。
   */
  const handlePointerOut = () => {
    lastPointerUvRef.current = null;
  };

  /**
   * 点击流体曲面时在点击 UV 处激发 6 节点环形涡旋冲击波。
   */
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    const down = pointerDownClientRef.current;
    if (down) {
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      if (moved > 7) return;
    }
    const u = event.uv ? event.uv.x : 0.5;
    const v = event.uv ? event.uv.y : 0.5;
    injectVortexRingImpulse(u, v);
  };

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const store = useNexusStore.getState();
    const params = store.labParams.fluid;
    const intensity = params.intensity / 100;
    const speed = params.speed / 100;
    const detail = params.detail / 100;
    const activeMode = store.labModes.fluid;

    if (!paused) {
      timeRef.current += dt * (reduced ? 0.32 : 1.0);

      // 推进 28 个涡旋节点寿命衰减，使拖尾丝滑延续数秒后自然消融
      const ageStep = (dt / TRAIL_LIFETIME_SEC) * (0.72 + speed * 0.58) * (reduced ? 0.65 : 1.0);
      const ages = trailAgesRef.current;
      for (let i = 0; i < TRAIL_COUNT; i += 1) {
        if (ages[i] < 1.0) {
          ages[i] = Math.min(1.0, ages[i] + ageStep);
        }
      }

      pulseGlowRef.current = Math.max(0, pulseGlowRef.current - dt * 1.35);
    }

    // 三种前沿流体模式平滑过渡权重
    const weights = modeWeightsRef.current;
    const modeRate = 1.0 - Math.exp(-dt * 4.5);
    for (let i = 0; i < 3; i += 1) {
      const target = i === activeMode ? 1.0 : 0.0;
      weights[i] += (target - weights[i]) * modeRate;
    }
    const sum = weights[0] + weights[1] + weights[2] || 1.0;
    const w0 = weights[0] / sum;
    const w1 = weights[1] / sum;
    const w2 = weights[2] / sum;

    // 同步主流体膜面着色器 uniforms
    const mUniforms = membraneMaterial.uniforms;
    mUniforms.uTime.value = timeRef.current;
    mUniforms.uIntensity.value = intensity;
    mUniforms.uSpeed.value = speed;
    mUniforms.uDetail.value = detail;
    mUniforms.uReduced.value = reduced ? 1 : 0;
    mUniforms.uMode0.value = w0;
    mUniforms.uMode1.value = w1;
    mUniforms.uMode2.value = w2;
    mUniforms.uPulseGlow.value = pulseGlowRef.current;

    // 同步外圈光丝框与漂浮液滴配色
    paletteCache.outA.setRGB(
      paletteCache.m0A.r * w0 + paletteCache.m1A.r * w1 + paletteCache.m2A.r * w2,
      paletteCache.m0A.g * w0 + paletteCache.m1A.g * w1 + paletteCache.m2A.g * w2,
      paletteCache.m0A.b * w0 + paletteCache.m1A.b * w1 + paletteCache.m2A.b * w2,
    );
    paletteCache.outB.setRGB(
      paletteCache.m0B.r * w0 + paletteCache.m1B.r * w1 + paletteCache.m2B.r * w2,
      paletteCache.m0B.g * w0 + paletteCache.m1B.g * w1 + paletteCache.m2B.g * w2,
      paletteCache.m0B.b * w0 + paletteCache.m1B.b * w1 + paletteCache.m2B.b * w2,
    );

    frameMaterial.uniforms.uTime.value = timeRef.current;
    frameMaterial.uniforms.uPulseGlow.value = pulseGlowRef.current;
    frameMaterial.uniforms.uAccent.value.copy(paletteCache.outA);

    dropletsMaterial.uniforms.uTime.value = timeRef.current;
    dropletsMaterial.uniforms.uSpeed.value = speed;
    dropletsMaterial.uniforms.uIntensity.value = intensity;
    dropletsMaterial.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
    dropletsMaterial.uniforms.uReduced.value = reduced ? 1 : 0;
    dropletsMaterial.uniforms.uPulseGlow.value = pulseGlowRef.current;
    dropletsMaterial.uniforms.uColorA.value.copy(paletteCache.outA);
    dropletsMaterial.uniforms.uColorB.value.copy(paletteCache.outB);
  });

  return (
    <group>
      <LabCameraRig position={[0, 0, 5.4]} minDistance={3.2} maxDistance={9.5} autoRotate={false} />

      {/* 高细分微弯曲交互式流体膜面 */}
      <mesh
        geometry={membraneGeometry}
        material={membraneMaterial}
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      />

      {/* 外圈微弱科幻框架光丝 */}
      <mesh geometry={frameGeometry} material={frameMaterial} />

      {/* 漂浮微光流体液滴粒子，增强三维空间纵深 */}
      <points geometry={dropletsGeometry} material={dropletsMaterial} frustumCulled={false} />
    </group>
  );
}
