import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Mesh,
  Object3D,
  ShaderMaterial,
} from "three";
import { playHover } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { worldScroll } from "../../core/scroll/scrollState";
import { enterLab, preloadLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST, type LabDefinition } from "../../labs/registry";
import type { LabId, QualityTier } from "../../types/nexus";

type HoverSignal = {
  value: number;
};

type SculptureVisualProps = {
  tier: QualityTier;
  reduced: boolean;
  hoverSignal: HoverSignal;
};

const GALAXY_COUNTS: Record<QualityTier, number> = {
  high: 560,
  medium: 360,
  low: 200,
};

const GALAXY_VERTEX_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;
  uniform float uPixelRatio;

  attribute float aAngle;
  attribute float aRadius;
  attribute float aHeight;
  attribute vec3 aColor;
  attribute float aSize;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float spin = uPhase * (0.68 + (1.0 - aRadius) * 0.85);
    float theta = aAngle + spin;
    float r = aRadius * (1.0 + uHover * 0.1);
    vec3 pos = vec3(cos(theta) * r, aHeight, sin(theta) * r);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 1.2);

    vColor = aColor * (1.0 + uHover * 0.38);
    vAlpha = 0.68 + 0.32 * sin(uPhase * 2.0 + aAngle * 5.0);

    gl_PointSize = clamp(aSize * uPixelRatio * (92.0 / dist), 1.4, 12.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const GALAXY_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float core = exp(-d * d * 28.0);
    float halo = pow(max(1.0 - d * 2.0, 0.0), 2.4) * 0.42;
    gl_FragColor = vec4(vColor * (1.08 + core * 0.35), clamp((core + halo) * vAlpha, 0.0, 1.0));
  }
`;

// 02 流体预览：光滑黑曜液态丝绸流体着色器（与真实全屏 GPU 流体实验室色泽与法线高光一致）
const FLUID_SILK_VERTEX = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;

  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;
  varying vec3 vLocalPos;

  float silkHeight(vec3 p, float t) {
    float w1 = sin(p.x * 3.8 + t * 0.95 + cos(p.y * 3.4 - t * 0.72));
    float w2 = cos(p.z * 4.2 - t * 0.85 + sin(p.x * 3.1 + p.y * 2.6));
    return (w1 * 0.58 + w2 * 0.42) * (0.045 + uHover * 0.022);
  }

  void main() {
    float eps = 0.025;
    vec3 n = normalize(normal);
    vec3 upV = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(upV, n));
    vec3 B = normalize(cross(n, T));

    vec3 p0 = position + n * silkHeight(position, uPhase);
    vec3 pT = position + T * eps + n * silkHeight(position + T * eps, uPhase);
    vec3 pB = position + B * eps + n * silkHeight(position + B * eps, uPhase);
    vec3 calcN = normalize(cross(pT - p0, pB - p0));
    if (dot(calcN, n) < 0.0) calcN = -calcN;

    vLocalPos = p0;
    vec4 wp = modelMatrix * vec4(p0, 1.0);
    vWorldPos = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * calcN);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FLUID_SILK_FRAGMENT = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;

  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;
  varying vec3 vLocalPos;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.5);

    // 域扭曲流体丝绸流纹（黑曜基底 + 极光青翡翠 + 皇家靛紫 + 熔融香槟金丝）
    vec3 q = vLocalPos * 2.8;
    float f1 = sin(q.x + cos(q.y * 1.4 - uPhase * 0.85) * 1.8 + uPhase * 0.55);
    float f2 = cos(q.z * 1.3 + sin(q.x * 1.5 + q.y * 1.2 + uPhase * 0.7) * 1.6);
    float ribbonA = smoothstep(0.15, 0.92, 0.5 + 0.5 * f1);
    float ribbonB = smoothstep(0.25, 0.94, 0.5 + 0.5 * f2);
    float goldCrest = exp(-pow(f1 + f2 * 0.65, 2.0) * 6.5);

    vec3 obsidian = vec3(0.018, 0.028, 0.056);
    vec3 auroraCyan = vec3(0.14, 0.86, 0.78);
    vec3 royalViolet = vec3(0.46, 0.36, 0.96);
    vec3 champagne = vec3(0.95, 0.8, 0.56);

    vec3 col = obsidian;
    col += auroraCyan * ribbonA * 0.58;
    col += royalViolet * ribbonB * 0.48;
    col += champagne * goldCrest * (0.62 + uHover * 0.35);

    vec3 L1 = normalize(vec3(0.55, 0.75, 0.68));
    vec3 L2 = normalize(vec3(-0.62, -0.3, 0.72));
    float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 42.0);
    float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 24.0);

    col += vec3(0.98, 0.93, 0.84) * spec1 * 0.92;
    col += auroraCyan * spec2 * 0.4;
    col += mix(auroraCyan, champagne, 0.48) * fresnel * (0.68 + uHover * 0.4);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// 04 几何预览：与真实 04 几何生成器模式 0 一致的黑曜 × 熔融香槟金 CNC 槽纹雕塑着色器
const GEO_KNOT_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GEO_KNOT_FRAGMENT = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;

  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 R = reflect(-V, N);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 3.0);

    // CNC 沿管周螺旋细槽与熔融香槟金细脉
    float flute = 0.5 + 0.5 * sin(vUv.y * 6.2831853 * 6.0 + vUv.x * 6.2831853 * 2.0 - uPhase * 0.6);
    float goldLine = smoothstep(0.82, 0.97, flute);

    vec3 obsidian = vec3(0.025, 0.032, 0.062);
    vec3 champagne = vec3(0.95, 0.80, 0.55);
    vec3 platinum = vec3(0.92, 0.96, 1.0);
    vec3 indigo = vec3(0.46, 0.44, 0.96);

    float studioTop = smoothstep(0.55, 0.92, R.y);
    vec3 L1 = normalize(vec3(0.55, 0.82, 0.62));
    float spec = pow(max(dot(N, normalize(L1 + V)), 0.0), 64.0);

    vec3 col = obsidian;
    col += platinum * studioTop * 0.48;
    col += champagne * goldLine * (0.95 + uHover * 0.42);
    col += platinum * spec * 0.95;
    col += mix(indigo, champagne, 0.55) * fresnel * (0.68 + uHover * 0.35);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// 05 材质预览：与真实 05 材质实验室模式 0 一致的物理薄膜干涉二向色珍珠光学着色器
const DICHROIC_PREVIEW_VERTEX = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;

  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;

  float relief(vec3 p, float t) {
    float w1 = sin(p.x * 3.8 + t * 0.8) * cos(p.y * 3.6 - t * 0.65);
    float w2 = sin((p.y + p.z) * 4.4 + t * 0.9) * 0.48;
    return (w1 + w2) * (0.022 + uHover * 0.014);
  }

  void main() {
    float eps = 0.022;
    vec3 n = normalize(normal);
    vec3 upV = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(upV, n));
    vec3 B = normalize(cross(n, T));

    vec3 p0 = position + n * relief(position, uPhase);
    vec3 pT = position + T * eps + n * relief(position + T * eps, uPhase);
    vec3 pB = position + B * eps + n * relief(position + B * eps, uPhase);
    vec3 calcN = normalize(cross(pT - p0, pB - p0));
    if (dot(calcN, n) < 0.0) calcN = -calcN;

    vec4 wp = modelMatrix * vec4(p0, 1.0);
    vWorldPos = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * calcN);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const DICHROIC_PREVIEW_FRAGMENT = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;

  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;

  vec3 thinFilm(float phase) {
    vec3 a = vec3(0.62, 0.66, 0.78);
    vec3 b = vec3(0.36, 0.34, 0.34);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.08, 0.24, 0.44);
    return clamp(a + b * cos(6.2831853 * (c * phase + d)), 0.0, 1.0);
  }

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 R = reflect(-V, N);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.06 + 0.94 * pow(1.0 - ndotv, 2.8);

    float filmPhase = (1.0 - ndotv) * 1.45 + dot(N, vec3(0.3, 0.7, 0.4)) * 0.35 + uPhase * 0.14;
    vec3 irid = thinFilm(filmPhase);

    float topSoftbox = smoothstep(0.55, 0.92, R.y);
    vec3 L1 = normalize(vec3(0.58, 0.76, 0.62));
    float spec = pow(max(dot(N, normalize(L1 + V)), 0.0), 54.0);

    vec3 deepCore = vec3(0.045, 0.062, 0.115);
    vec3 col = mix(deepCore, irid * 0.85, 0.22 + fresnel * 0.78);
    col += vec3(0.95, 0.97, 1.0) * (topSoftbox * 0.58 + spec * 1.05);
    col += irid * fresnel * (0.48 + uHover * 0.42);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// 06 声音预览：中央平滑共振液态球着色器（蓝宝石 -> 香槟金 -> 紫罗兰玫红）
const AUDIO_ORB_VERTEX = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying float vWave;

  void main() {
    vec3 dir = normalize(position);
    float w = sin(dir.x * 5.0 + uPhase * 2.2) * cos(dir.y * 5.0 - uPhase * 1.8) * sin(dir.z * 4.5 + uPhase * 1.5);
    vec3 p = position + dir * w * (0.028 + uHover * 0.016);
    vWave = w;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normalize(normal + dir * w * 0.35));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const AUDIO_ORB_FRAGMENT = /* glsl */ `
  uniform float uHover;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying float vWave;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.5);

    vec3 cSapphire = vec3(0.35, 0.54, 1.25);
    vec3 cGold = vec3(1.18, 0.94, 0.62);
    vec3 cRose = vec3(1.15, 0.46, 1.12);

    float m = clamp(vWave * 0.8 + 0.5, 0.0, 1.0);
    vec3 band = m < 0.5 ? mix(cSapphire, cGold, m * 2.0) : mix(cGold, cRose, (m - 0.5) * 2.0);
    vec3 col = vec3(0.03, 0.045, 0.1) + band * 0.45 + band * fresnel * (0.95 + uHover * 0.45);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * 平滑阶跃函数，用于控制雕塑随滚动的错峰显现。
 */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 确定性伪随机数，用于粒子星系雕塑的三旋臂排布。
 */
function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 01 粒子宇宙预览：三旋臂深空星云粒子场（香槟金内核 -> 铂白 -> 冰蓝）与发丝星环。
 */
function ParticleSculpture({ tier, reduced, hoverSignal }: SculptureVisualProps) {
  const groupRef = useRef<Group>(null);
  const phaseRef = useRef(0);
  const count = GALAXY_COUNTS[tier];

  const geometry = useMemo(() => {
    const rand = seededRand(10101);
    const positions = new Float32Array(count * 3);
    const angles = new Float32Array(count);
    const radii = new Float32Array(count);
    const heights = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const cGold = new Color("#F2C98A");
    const cCyan = new Color("#56C8FF");
    const cIndigo = new Color("#7B78FF");
    const temp = new Color();

    for (let i = 0; i < count; i += 1) {
      const arm = i % 3;
      const t = Math.pow(rand(), 0.72);
      const radius = 0.08 + t * 0.62;
      const angle = (arm * Math.PI * 2) / 3 + t * 3.6 + (rand() - 0.5) * 0.52;
      const height = (rand() - 0.5) * (0.14 * (1 - t * 0.68));

      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = height;
      positions[i * 3 + 2] = Math.sin(angle) * radius;

      angles[i] = angle;
      radii[i] = radius;
      heights[i] = height;
      sizes[i] = 0.5 + rand() * 0.95;

      if (t < 0.38) temp.copy(cGold).lerp(cCyan, t / 0.38);
      else temp.copy(cCyan).lerp(cIndigo, (t - 0.38) / 0.62);

      colors[i * 3] = temp.r;
      colors[i * 3 + 1] = temp.g;
      colors[i * 3 + 2] = temp.b;
    }

    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(positions, 3));
    geo.setAttribute("aAngle", new BufferAttribute(angles, 1));
    geo.setAttribute("aRadius", new BufferAttribute(radii, 1));
    geo.setAttribute("aHeight", new BufferAttribute(heights, 1));
    geo.setAttribute("aSize", new BufferAttribute(sizes, 1));
    geo.setAttribute("aColor", new BufferAttribute(colors, 3));
    return geo;
  }, [count]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: GALAXY_VERTEX_SHADER,
        fragmentShader: GALAXY_FRAGMENT_SHADER,
        uniforms: {
          uPhase: { value: 0 },
          uHover: { value: 0 },
          uPixelRatio: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = reduced ? 0.25 : 1;
    phaseRef.current += delta * speed * (1 + hoverSignal.value * 0.9);

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = hoverSignal.value;
    material.uniforms.uPixelRatio.value = Math.min(state.gl.getPixelRatio(), 2);

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * (0.24 + hoverSignal.value * 0.48) * speed;
    }
  });

  return (
    <group ref={groupRef} rotation={[0.48, 0, 0.22]}>
      <points geometry={geometry} material={material} />
      <mesh>
        <sphereGeometry args={[0.095, 24, 24]} />
        <meshBasicMaterial color={[1.55, 1.32, 0.95]} toneMapped={false} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.64, 0.005, 10, 72]} />
        <meshBasicMaterial color="#E8C48E" transparent opacity={0.34} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * 02 流体实验室预览：黑曜极光丝绸流体核与两道优雅倾斜液态流带，与真实全屏 GPU 流体风格 1:1 对齐。
 */
function FluidSculpture({ tier, reduced, hoverSignal }: SculptureVisualProps) {
  const groupRef = useRef<Group>(null);
  const ribbonARef = useRef<Mesh>(null);
  const ribbonBRef = useRef<Mesh>(null);
  const phaseRef = useRef(0);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: FLUID_SILK_VERTEX,
        fragmentShader: FLUID_SILK_FRAGMENT,
        uniforms: {
          uPhase: { value: 0 },
          uHover: { value: 0 },
        },
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = reduced ? 0.25 : 1;
    const rate = speed * (1 + hoverSignal.value * 0.8);
    phaseRef.current += delta * rate;

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = hoverSignal.value;

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * (0.28 + hoverSignal.value * 0.5) * speed;
    }
    if (ribbonARef.current) {
      ribbonARef.current.rotation.z += delta * 0.65 * rate;
    }
    if (ribbonBRef.current) {
      ribbonBRef.current.rotation.z -= delta * 0.52 * rate;
    }
  });

  const segs = tier === "low" ? 32 : 56;
  return (
    <group ref={groupRef}>
      <mesh material={material}>
        <sphereGeometry args={[0.45, segs, segs]} />
      </mesh>
      <mesh ref={ribbonARef} rotation={[1.1, 0.35, 0]}>
        <torusGeometry args={[0.6, 0.008, 12, 84, Math.PI * 1.38]} />
        <meshBasicMaterial color={[0.25, 1.35, 1.24]} toneMapped={false} transparent opacity={0.72} />
      </mesh>
      <mesh ref={ribbonBRef} rotation={[-0.85, -0.45, 0.6]}>
        <torusGeometry args={[0.56, 0.006, 12, 84, Math.PI * 1.18]} />
        <meshBasicMaterial color={[1.42, 1.16, 0.78]} toneMapped={false} transparent opacity={0.62} />
      </mesh>
    </group>
  );
}

/**
 * 03 物理游乐场预览：黑曜奇点核、切面金属宝石多面体簇与极细测地线穹顶，与真实物理游乐场 1:1 对齐。
 */
function PhysicsSculpture({ reduced, hoverSignal }: SculptureVisualProps) {
  const clusterRef = useRef<Group>(null);
  const domeRef = useRef<Mesh>(null);
  const bodiesRef = useRef<Array<Mesh | null>>([]);
  const phaseRef = useRef(0);

  const orbits = useMemo(
    () => [
      { ax: 0.42, ay: 0.16, az: 0.4, freq: 1.55, phase: 0.0, size: 0.115, tone: "#1e2638" },
      { ax: 0.38, ay: -0.3, az: 0.3, freq: 1.85, phase: 1.1, size: 0.105, tone: "#cfa86e" },
      { ax: 0.32, ay: 0.34, az: 0.38, freq: 1.42, phase: 2.2, size: 0.11, tone: "#227a68" },
      { ax: 0.44, ay: 0.22, az: -0.34, freq: 2.05, phase: 3.3, size: 0.095, tone: "#d6b078" },
      { ax: -0.34, ay: 0.32, az: 0.38, freq: 1.68, phase: 4.4, size: 0.11, tone: "#252f44" },
      { ax: 0.36, ay: -0.24, az: -0.4, freq: 1.92, phase: 5.5, size: 0.1, tone: "#207264" },
    ],
    [],
  );

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = reduced ? 0.25 : 1;
    phaseRef.current += delta * speed * (1 + hoverSignal.value * 0.75);
    const t = phaseRef.current;

    if (clusterRef.current) {
      clusterRef.current.rotation.y += delta * (0.28 + hoverSignal.value * 0.5) * speed;
    }
    if (domeRef.current) {
      domeRef.current.rotation.x -= delta * 0.15 * speed;
      domeRef.current.rotation.y -= delta * 0.12 * speed;
    }

    for (let i = 0; i < orbits.length; i += 1) {
      const body = bodiesRef.current[i];
      if (!body) continue;
      const o = orbits[i];
      const bounce = 0.78 + Math.abs(Math.sin(t * o.freq + o.phase)) * 0.32;
      const a = t * (0.8 + i * 0.11) + o.phase;
      body.position.set(
        Math.cos(a) * o.ax * bounce,
        Math.sin(a * 1.3 + o.phase) * o.ay * bounce,
        Math.sin(a) * o.az * bounce,
      );
      body.rotation.x += delta * (0.95 + i * 0.15) * speed;
      body.rotation.y += delta * (0.75 + i * 0.12) * speed;
    }
  });

  return (
    <group ref={clusterRef}>
      {/* 镜面黑曜中心奇点核 + 香槟金微光晕 */}
      <mesh>
        <sphereGeometry args={[0.17, 32, 32]} />
        <meshPhysicalMaterial
          color="#101522"
          emissive="#c49452"
          emissiveIntensity={0.45}
          metalness={0.96}
          roughness={0.08}
          clearcoat={1}
        />
      </mesh>
      <mesh rotation={[Math.PI / 2.2, 0.3, 0]}>
        <torusGeometry args={[0.56, 0.006, 10, 72]} />
        <meshBasicMaterial color="#E8C48E" transparent opacity={0.45} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      {orbits.map((o, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            bodiesRef.current[idx] = el;
          }}
        >
          <icosahedronGeometry args={[o.size, 0]} />
          <meshPhysicalMaterial
            color={o.tone}
            metalness={0.94}
            roughness={0.14}
            clearcoat={0.85}
            flatShading
          />
        </mesh>
      ))}
      <mesh ref={domeRef}>
        <icosahedronGeometry args={[0.64, 1]} />
        <meshBasicMaterial color="#8ba2d8" wireframe transparent opacity={0.11} blending={AdditiveBlending} />
      </mesh>
    </group>
  );
}

/**
 * 04 几何生成器预览：黑曜深空 × 熔融香槟金 CNC 槽纹 (2,3) 超维环面结与瑞士游标细金弧，1:1 复刻新版几何舱。
 */
function GeometrySculpture({ tier, reduced, hoverSignal }: SculptureVisualProps) {
  const knotRef = useRef<Mesh>(null);
  const caliperRef = useRef<Mesh>(null);
  const phaseRef = useRef(0);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: GEO_KNOT_VERTEX,
        fragmentShader: GEO_KNOT_FRAGMENT,
        uniforms: {
          uPhase: { value: 0 },
          uHover: { value: 0 },
        },
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = (reduced ? 0.25 : 1) * (1 + hoverSignal.value * 0.85);
    phaseRef.current += delta * speed;

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = hoverSignal.value;

    if (knotRef.current) {
      knotRef.current.rotation.y += delta * 0.42 * speed;
      knotRef.current.rotation.x += delta * 0.22 * speed;
    }
    if (caliperRef.current) {
      caliperRef.current.rotation.z -= delta * 0.28 * speed;
    }
  });

  const low = tier === "low";
  return (
    <group>
      <mesh ref={knotRef} material={material}>
        <torusKnotGeometry args={[0.34, 0.068, low ? 72 : 128, low ? 14 : 24, 2, 3]} />
      </mesh>
      <mesh ref={caliperRef} rotation={[1.22, 0.28, 0]}>
        <torusGeometry args={[0.62, 0.006, 10, 84, Math.PI * 1.65]} />
        <meshBasicMaterial color="#E8C48E" transparent opacity={0.55} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * 05 材质实验室预览：高细分平滑二向色薄膜干涉光学晶核 + 两枚带细环的校准参考珠，1:1 复刻新版材质暗房。
 */
function MaterialSculpture({ tier, reduced, hoverSignal }: SculptureVisualProps) {
  const coreRef = useRef<Mesh>(null);
  const orbiterRef = useRef<Group>(null);
  const phaseRef = useRef(0);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: DICHROIC_PREVIEW_VERTEX,
        fragmentShader: DICHROIC_PREVIEW_FRAGMENT,
        uniforms: {
          uPhase: { value: 0 },
          uHover: { value: 0 },
        },
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const baseSpeed = reduced ? 0.25 : 1;
    const speed = baseSpeed * (1 + hoverSignal.value * 0.8);
    phaseRef.current += delta * baseSpeed * (1 + hoverSignal.value * 0.55);

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = hoverSignal.value;

    if (coreRef.current) {
      coreRef.current.rotation.y += delta * 0.35 * speed;
    }
    if (orbiterRef.current) {
      orbiterRef.current.rotation.y -= delta * 0.65 * speed;
      orbiterRef.current.rotation.z = Math.sin(phaseRef.current * 0.6) * 0.14;
    }
  });

  const segs = tier === "low" ? 32 : 56;
  return (
    <group>
      <mesh ref={coreRef} material={material}>
        <sphereGeometry args={[0.42, segs, segs]} />
      </mesh>
      <group ref={orbiterRef}>
        <group position={[0.6, 0.14, 0]}>
          <mesh material={material}>
            <sphereGeometry args={[0.075, 24, 24]} />
          </mesh>
          <mesh rotation={[Math.PI / 2.2, 0.3, 0]}>
            <torusGeometry args={[0.115, 0.005, 8, 36]} />
            <meshBasicMaterial color="#E8C48E" toneMapped={false} />
          </mesh>
        </group>
        <group position={[-0.56, -0.18, 0.22]}>
          <mesh material={material}>
            <sphereGeometry args={[0.058, 24, 24]} />
          </mesh>
          <mesh rotation={[Math.PI / 2.1, -0.4, 0]}>
            <torusGeometry args={[0.09, 0.004, 8, 36]} />
            <meshBasicMaterial color="#C8DEFF" toneMapped={false} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/**
 * 06 声音空间预览：平滑声波液态共振球 + 28 根纤细建筑级香槟金/蓝宝石/玫紫环形晶刃 + 三道发丝谐振细环。
 */
function AudioSculpture({ reduced, hoverSignal }: SculptureVisualProps) {
  const barsRef = useRef<InstancedMesh>(null);
  const groupRef = useRef<Group>(null);
  const phaseRef = useRef(0);
  const dummy = useMemo(() => new Object3D(), []);

  const orbMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: AUDIO_ORB_VERTEX,
        fragmentShader: AUDIO_ORB_FRAGMENT,
        uniforms: {
          uPhase: { value: 0 },
          uHover: { value: 0 },
        },
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => orbMaterial.dispose(), [orbMaterial]);

  useEffect(() => {
    const inst = barsRef.current;
    if (!inst) return;
    const cSapphire = new Color("#5a82ff");
    const cGold = new Color("#e8c48e");
    const cRose = new Color("#d878e2");
    const temp = new Color();
    const count = 28;
    for (let i = 0; i < count; i += 1) {
      const t = i / (count - 1);
      if (t < 0.5) temp.copy(cSapphire).lerp(cGold, t * 2);
      else temp.copy(cGold).lerp(cRose, (t - 0.5) * 2);
      inst.setColorAt(i, temp);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, []);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = reduced ? 0.25 : 1;
    phaseRef.current += delta * speed * (1 + hoverSignal.value * 0.68);
    const t = phaseRef.current;

    orbMaterial.uniforms.uPhase.value = t;
    orbMaterial.uniforms.uHover.value = hoverSignal.value;

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * (0.3 + hoverSignal.value * 0.52) * speed;
    }

    const inst = barsRef.current;
    if (inst) {
      const count = 28;
      for (let i = 0; i < count; i += 1) {
        const angle = (i / count) * Math.PI * 2;
        const h = 0.1 + (0.5 + 0.5 * Math.sin(t * 3.2 + i * 0.72)) * (0.32 + hoverSignal.value * 0.18);
        const r = 0.48;
        dummy.position.set(Math.cos(angle) * r, -0.18 + h * 0.5, Math.sin(angle) * r);
        dummy.rotation.set(0, -angle, 0);
        dummy.scale.set(0.022, h, 0.032);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={groupRef} rotation={[0.38, 0, -0.1]}>
      <mesh material={orbMaterial} position={[0, 0.04, 0]}>
        <sphereGeometry args={[0.24, 36, 36]} />
      </mesh>
      <mesh position={[0, 0.04, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.33, 0.004, 8, 64]} />
        <meshBasicMaterial color={[1.55, 1.32, 0.92]} toneMapped={false} transparent opacity={0.76} />
      </mesh>
      <mesh position={[0, 0.04, 0]} rotation={[0.5, Math.PI / 3, 0]}>
        <torusGeometry args={[0.37, 0.0035, 8, 64]} />
        <meshBasicMaterial color={[1.18, 1.3, 1.7]} toneMapped={false} transparent opacity={0.56} />
      </mesh>
      <instancedMesh ref={barsRef} args={[undefined, undefined, 28]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/**
 * 按实验室编号分发对应的三维微缩雕塑。
 */
function renderSculptureVisual(labId: LabId, props: SculptureVisualProps) {
  switch (labId) {
    case "particle":
      return <ParticleSculpture {...props} />;
    case "fluid":
      return <FluidSculpture {...props} />;
    case "physics":
      return <PhysicsSculpture {...props} />;
    case "geometry":
      return <GeometrySculpture {...props} />;
    case "material":
      return <MaterialSculpture {...props} />;
    case "audio":
      return <AudioSculpture {...props} />;
  }
}

type SculpturePodProps = {
  lab: LabDefinition;
  index: number;
  tier: QualityTier;
  reduced: boolean;
};

/**
 * 单个实验室雕塑基座：严格在探索通道进入后再显现，位置自适应中央走廊，避免遮挡左右展签文字。
 */
function SculpturePod({ lab, index, tier, reduced }: SculpturePodProps) {
  const { size } = useThree();
  const podRef = useRef<Group>(null);
  const haloRef = useRef<Mesh>(null);
  const hoverSignalRef = useRef<HoverSignal>({ value: 0 });
  const smoothScrollRef = useRef(0);

  const col = index % 2;
  const row = Math.floor(index / 2);

  /**
   * 3D 雕塑悬停：同步写入全局 hoveredLab。
   */
  const handleOver = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    const store = useNexusStore.getState();
    if (store.hoveredLab !== lab.id) {
      store.setHoveredLab(lab.id);
      preloadLab(lab.id);
      playHover();
    }
    document.body.style.cursor = "pointer";
  };

  /**
   * 3D 雕塑移出：仅当自身仍为悬停目标时清空全局 hoveredLab。
   */
  const handleOut = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    const store = useNexusStore.getState();
    if (store.hoveredLab === lab.id) {
      store.setHoveredLab(null);
    }
    document.body.style.cursor = "";
  };

  /**
   * 3D 雕塑点击：通过统一空间跃迁调度进入对应实验室。
   */
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    document.body.style.cursor = "";
    enterLab(lab.id);
  };

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const damp = 1 - Math.exp(-7.5 * delta);
    smoothScrollRef.current += (worldScroll.progress - smoothScrollRef.current) * damp;

    const revealStart = 0.44 + index * 0.04;
    const revealEnd = 0.82 + index * 0.035;
    const reveal = smoothstep(revealStart, revealEnd, smoothScrollRef.current);

    const isHovered = useNexusStore.getState().hoveredLab === lab.id;
    const targetHover = isHovered && reveal > 0.35 ? 1 : 0;
    hoverSignalRef.current.value += (targetHover - hoverSignalRef.current.value) * damp;
    const h = hoverSignalRef.current.value;

    if (podRef.current) {
      const compactStack = size.width < 860;
      const visible = reveal > 0.02 && !compactStack;
      podRef.current.visible = visible;
      if (visible) {
        const narrowDesktop = size.width < 1180;
        const xSpread = narrowDesktop ? 0.54 : 0.88;
        const baseX = (col === 0 ? -1 : 1) * xSpread;
        const rowOffsets = [0.78, -0.44, -1.66] as const;
        const baseY = rowOffsets[row] + (col === 0 ? 0.08 : -0.1);
        const depthArc = row === 1 ? -0.65 : -1.18;
        const baseZ = depthArc + (col === 0 ? 0.06 : -0.06);

        const floatOffset =
          Math.sin(state.clock.elapsedTime * (reduced ? 0.3 : 1.0) + index * 1.15) * (reduced ? 0.015 : 0.055);
        const riseOffset = (1 - reveal) * -1.9;
        const baseScale = narrowDesktop ? 0.58 : 0.72;

        podRef.current.position.set(
          baseX * (1 - h * 0.1),
          baseY + riseOffset + floatOffset + h * 0.09,
          baseZ + h * 0.85,
        );
        const scale = reveal * (baseScale + h * 0.22);
        podRef.current.scale.setScalar(Math.max(0.001, scale));
      }
    }

    if (haloRef.current) {
      haloRef.current.scale.setScalar(1 + h * 0.22);
      haloRef.current.rotation.z += delta * (0.28 + h * 0.8) * (reduced ? 0.25 : 1);
    }
  });

  return (
    <group ref={podRef} visible={false}>
      <mesh onPointerOver={handleOver} onPointerOut={handleOut} onClick={handleClick}>
        <sphereGeometry args={[0.78, 16, 16]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {renderSculptureVisual(lab.id, {
        tier,
        reduced,
        hoverSignal: hoverSignalRef.current,
      })}

      {/* 极克制的发丝级香槟金/铂银展台光环，与整体黑曜美学统一 */}
      <mesh ref={haloRef} position={[0, -0.68, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.48, 0.0055, 10, 64]} />
        <meshBasicMaterial
          color={index % 2 === 0 ? "#E8C48E" : "#B8CBE6"}
          transparent
          opacity={0.3}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/**
 * 六大实验室空间三维雕塑阵列：1:1 微缩呈现升级后的六大真实实验舱，与左右展签严格对齐且互不遮挡。
 */
export function DiscoverySculptures() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const reduced = useReducedMotion();

  useEffect(
    () => () => {
      document.body.style.cursor = "";
    },
    [],
  );

  return (
    <group>
      {LAB_LIST.map((lab, index) => (
        <SculpturePod key={lab.id} lab={lab} index={index} tier={tier} reduced={reduced} />
      ))}
    </group>
  );
}
