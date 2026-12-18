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
  Vector2,
  Vector3,
} from "three";
import { playHover, playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { worldScroll } from "../../core/scroll/scrollState";
import { enterLab, preloadLab } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LAB_LIST, type LabDefinition } from "../../labs/registry";
import type { LabId, QualityTier } from "../../types/nexus";

type ChapterSignal = {
  hover: number;
  pulse: number;
  pointerX: number;
  pointerY: number;
};

type ShowcaseVisualProps = {
  tier: QualityTier;
  reduced: boolean;
  signal: ChapterSignal;
};

const GALAXY_COUNTS: Record<QualityTier, number> = {
  high: 1400,
  medium: 920,
  low: 520,
};

const GALAXY_VERTEX_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;
  uniform float uPulse;
  uniform float uPixelRatio;

  attribute float aAngle;
  attribute float aRadius;
  attribute float aHeight;
  attribute vec3 aColor;
  attribute float aSize;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float spin = uPhase * (0.58 + (1.0 - aRadius / 1.45) * 0.92);
    float theta = aAngle + spin;
    float shockWave = exp(-pow((aRadius - (1.0 - uPulse) * 1.65) * 4.5, 2.0)) * uPulse;
    float r = aRadius * (1.0 + uHover * 0.08 + shockWave * 0.22);
    float y = aHeight + sin(theta * 3.0 + uPhase * 1.4) * 0.04 + shockWave * 0.14;
    vec3 pos = vec3(cos(theta) * r, y, sin(theta) * r);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 1.2);

    vColor = mix(aColor, vec3(1.15, 0.98, 0.76), shockWave * 0.75) * (1.0 + uHover * 0.32);
    vAlpha = 0.65 + 0.35 * sin(uPhase * 2.0 + aAngle * 5.0);

    gl_PointSize = clamp(aSize * uPixelRatio * (112.0 / dist) * (1.0 + shockWave * 0.45), 1.6, 15.0);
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
    gl_FragColor = vec4(vColor * (1.05 + core * 0.38), clamp((core + halo) * vAlpha, 0.0, 1.0));
  }
`;

// 02 流体展厅：巨幕光滑黑曜极光丝绸流体核（响应指针搅动与点击涟漪）
const FLUID_SILK_VERTEX = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;
  uniform float uPulse;
  uniform vec2 uPointer;

  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;
  varying vec3 vLocalPos;

  float silkHeight(vec3 p, float t, vec2 ptr, float pulse) {
    float ptrWave = sin((p.x - ptr.x * 0.8) * 3.6 + (p.y - ptr.y * 0.8) * 3.2 - t * 1.4) * 0.35;
    float w1 = sin(p.x * 2.6 + t * 0.9 + cos(p.y * 2.4 - t * 0.7));
    float w2 = cos(p.z * 2.9 - t * 0.8 + sin(p.x * 2.3 + p.y * 2.1));
    float pulseRing = sin(length(p.xy) * 6.5 - (1.0 - pulse) * 10.0) * pulse * 0.6;
    return (w1 * 0.52 + w2 * 0.38 + ptrWave + pulseRing) * (0.068 + uHover * 0.028);
  }

  void main() {
    float eps = 0.028;
    vec3 n = normalize(normal);
    vec3 upV = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(upV, n));
    vec3 B = normalize(cross(n, T));

    vec3 p0 = position + n * silkHeight(position, uPhase, uPointer, uPulse);
    vec3 pT = position + T * eps + n * silkHeight(position + T * eps, uPhase, uPointer, uPulse);
    vec3 pB = position + B * eps + n * silkHeight(position + B * eps, uPhase, uPointer, uPulse);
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
  uniform float uPulse;
  uniform vec2 uPointer;

  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;
  varying vec3 vLocalPos;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.5);

    vec3 q = vLocalPos * 1.9 + vec3(uPointer * 0.45, 0.0);
    float f1 = sin(q.x + cos(q.y * 1.4 - uPhase * 0.85) * 1.8 + uPhase * 0.52);
    float f2 = cos(q.z * 1.3 + sin(q.x * 1.5 + q.y * 1.2 + uPhase * 0.68) * 1.6);
    float ribbonA = smoothstep(0.12, 0.92, 0.5 + 0.5 * f1);
    float ribbonB = smoothstep(0.22, 0.94, 0.5 + 0.5 * f2);
    float goldCrest = exp(-pow(f1 + f2 * 0.65, 2.0) * 6.0);

    vec3 obsidian = vec3(0.016, 0.025, 0.052);
    vec3 auroraCyan = vec3(0.14, 0.86, 0.78);
    vec3 royalViolet = vec3(0.46, 0.36, 0.96);
    vec3 champagne = vec3(0.95, 0.8, 0.56);

    vec3 col = obsidian;
    col += auroraCyan * ribbonA * 0.38;
    col += royalViolet * ribbonB * 0.34;
    col += champagne * goldCrest * (0.48 + uHover * 0.28 + uPulse * 0.38);

    vec3 L1 = normalize(vec3(0.55 + uPointer.x * 0.55, 0.72 + uPointer.y * 0.45, 0.68));
    vec3 L2 = normalize(vec3(-0.62, -0.35, 0.72));
    float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 48.0);
    float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 28.0);

    col += vec3(0.96, 0.92, 0.84) * spec1 * 0.76;
    col += auroraCyan * spec2 * 0.3;
    col += mix(auroraCyan, champagne, 0.48) * fresnel * (0.56 + uHover * 0.28 + uPulse * 0.32);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// 04 几何展厅：巨幕 CNC 黑曜熔金槽纹 (2,3) 超维环面雕塑 + 竖向金光脉冲扫描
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
  uniform float uPulse;

  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 R = reflect(-V, N);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 3.0);

    float flute = 0.5 + 0.5 * sin(vUv.y * 6.2831853 * 6.0 + vUv.x * 6.2831853 * 2.0 - uPhase * 0.55);
    float goldLine = smoothstep(0.82, 0.97, flute);

    vec3 obsidian = vec3(0.022, 0.028, 0.056);
    vec3 champagne = vec3(0.95, 0.80, 0.55);
    vec3 platinum = vec3(0.92, 0.96, 1.0);
    vec3 indigo = vec3(0.46, 0.44, 0.96);

    float studioTop = smoothstep(0.55, 0.92, R.y);
    vec3 L1 = normalize(vec3(0.55, 0.82, 0.62));
    float spec = pow(max(dot(N, normalize(L1 + V)), 0.0), 64.0);

    // 点击激发自下而上的全息香槟金激光扫描波
    float scanY = mix(-1.6, 1.6, 1.0 - uPulse);
    float scanBand = exp(-pow((vWorldPos.y - scanY) * 5.2, 2.0)) * uPulse;

    vec3 col = obsidian;
    col += platinum * studioTop * 0.52;
    col += champagne * goldLine * (0.98 + uHover * 0.38);
    col += platinum * spec * 1.02;
    col += mix(indigo, champagne, 0.55) * fresnel * (0.68 + uHover * 0.35);
    col += vec3(1.25, 1.02, 0.68) * scanBand * 1.45;

    gl_FragColor = vec4(col, 1.0);
  }
`;

// 05 材质展厅：巨幕物理薄膜干涉二向色珍珠光学晶核（实时响应悬停灯珠位置）
const DICHROIC_PREVIEW_VERTEX = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;
  uniform float uPulse;

  varying vec3 vWorldPos;
  varying vec3 vNormalWorld;

  float relief(vec3 p, float t, float pulse) {
    float w1 = sin(p.x * 2.4 + t * 0.72) * cos(p.y * 2.3 - t * 0.58);
    float w2 = sin((p.y + p.z) * 2.8 + t * 0.84) * 0.48;
    return (w1 + w2) * (0.042 + uHover * 0.02 + pulse * 0.035);
  }

  void main() {
    float eps = 0.026;
    vec3 n = normalize(normal);
    vec3 upV = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(upV, n));
    vec3 B = normalize(cross(n, T));

    vec3 p0 = position + n * relief(position, uPhase, uPulse);
    vec3 pT = position + T * eps + n * relief(position + T * eps, uPhase, uPulse);
    vec3 pB = position + B * eps + n * relief(position + B * eps, uPhase, uPulse);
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
  uniform float uPulse;
  uniform vec3 uLightPos;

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

    float filmPhase = (1.0 - ndotv) * 1.48 + dot(N, vec3(0.3, 0.7, 0.4)) * 0.35 + uPhase * 0.14;
    vec3 irid = thinFilm(filmPhase);

    float topSoftbox = smoothstep(0.55, 0.92, R.y);
    vec3 L = normalize(uLightPos - vWorldPos);
    float spec = pow(max(dot(N, normalize(L + V)), 0.0), 58.0);

    float ringWave = exp(-pow((length(vWorldPos.xy - vec2(1.35, 0.0)) - (1.0 - uPulse) * 2.2) * 4.5, 2.0)) * uPulse;

    vec3 deepCore = vec3(0.032, 0.044, 0.088);
    vec3 col = mix(deepCore, irid * 0.66, 0.16 + fresnel * 0.68);
    col += vec3(0.94, 0.96, 1.0) * (topSoftbox * 0.42 + spec * 0.85);
    col += irid * fresnel * (0.44 + uHover * 0.28);
    col += mix(vec3(0.98, 0.86, 0.66), irid, 0.5) * ringWave * 0.65;

    gl_FragColor = vec4(col, 1.0);
  }
`;

// 06 声音展厅：全向无极点漏洞的平滑三维笛卡尔声波液态球着色器
const AUDIO_ORB_VERTEX = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;
  uniform float uPulse;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying float vWave;

  float harmonicWave(vec3 d, float t, float pulse) {
    float a = sin(d.x * 4.2 + t * 2.0) * cos(d.y * 4.2 - t * 1.6) * sin(d.z * 4.2 + t * 1.4);
    float b = cos((d.x - d.z) * 3.4 - t * 1.8) * sin((d.y + d.x) * 3.1 + t * 1.3);
    return (a * 0.62 + b * 0.38) * (0.068 + uHover * 0.026 + pulse * 0.045);
  }

  void main() {
    vec3 dir = normalize(position);
    float r = length(position);
    float w0 = harmonicWave(dir, uPhase, uPulse);
    vec3 p0 = dir * (r + w0);

    vec3 upV = abs(dir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(upV, dir));
    vec3 B = normalize(cross(dir, T));
    float eps = 0.03;
    vec3 dT = normalize(dir + T * eps);
    vec3 dB = normalize(dir + B * eps);
    vec3 pT = dT * (r + harmonicWave(dT, uPhase, uPulse));
    vec3 pB = dB * (r + harmonicWave(dB, uPhase, uPulse));
    vec3 smoothN = normalize(cross(pT - p0, pB - p0));
    if (dot(smoothN, dir) < 0.0) smoothN = -smoothN;

    vWave = w0 * 11.0;
    vec4 wp = modelMatrix * vec4(p0, 1.0);
    vWorldPos = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * smoothN);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const AUDIO_ORB_FRAGMENT = /* glsl */ `
  uniform float uHover;
  uniform float uPulse;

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

    float m = clamp(vWave * 0.48 + 0.5, 0.0, 1.0);
    vec3 band = m < 0.5 ? mix(cSapphire, cGold, m * 2.0) : mix(cGold, cRose, (m - 0.5) * 2.0);
    vec3 L = normalize(vec3(0.45, 0.8, 0.6));
    float spec = pow(max(dot(N, normalize(L + V)), 0.0), 42.0);

    vec3 col = vec3(0.03, 0.045, 0.1) + band * 0.44;
    col += band * fresnel * (0.95 + uHover * 0.42 + uPulse * 0.55);
    col += vec3(1.4, 1.32, 1.2) * spec * 0.65;
    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * 平滑阶跃函数。
 */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 确定性伪随机数生成器。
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
 * 01 粒子宇宙巨幕互动展品：1400 颗三旋臂螺旋星系云 + 鼠标重力倾斜 + 点击超新星冲击波环。
 */
function ParticleShowcase({ tier, reduced, signal }: ShowcaseVisualProps) {
  const groupRef = useRef<Group>(null);
  const shockRingRef = useRef<Mesh>(null);
  const phaseRef = useRef(0);
  const count = GALAXY_COUNTS[tier];

  const geometry = useMemo(() => {
    const rand = seededRand(202601);
    const positions = new Float32Array(count * 3);
    const angles = new Float32Array(count);
    const radii = new Float32Array(count);
    const heights = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const cGold = new Color("#F4CC8E");
    const cCyan = new Color("#56C8FF");
    const cIndigo = new Color("#7B78FF");
    const temp = new Color();

    for (let i = 0; i < count; i += 1) {
      const arm = i % 3;
      const t = Math.pow(rand(), 0.72);
      const radius = 0.16 + t * 1.48;
      const angle = (arm * Math.PI * 2) / 3 + t * 3.8 + (rand() - 0.5) * 0.56;
      const height = (rand() - 0.5) * (0.28 * (1 - t * 0.65));

      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = height;
      positions[i * 3 + 2] = Math.sin(angle) * radius;

      angles[i] = angle;
      radii[i] = radius;
      heights[i] = height;
      sizes[i] = 0.5 + rand() * 1.05;

      if (t < 0.36) temp.copy(cGold).lerp(cCyan, t / 0.36);
      else temp.copy(cCyan).lerp(cIndigo, (t - 0.36) / 0.64);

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
          uPulse: { value: 0 },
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
    phaseRef.current += delta * speed * (1 + signal.hover * 0.75 + signal.pulse * 1.2);

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = signal.hover;
    material.uniforms.uPulse.value = signal.pulse;
    material.uniforms.uPixelRatio.value = Math.min(state.gl.getPixelRatio(), 2);

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * (0.2 + signal.hover * 0.35) * speed;
      const targetX = 0.56 - signal.pointerY * 0.38;
      const targetZ = 0.24 + signal.pointerX * 0.32;
      groupRef.current.rotation.x += (targetX - groupRef.current.rotation.x) * (1 - Math.exp(-5 * delta));
      groupRef.current.rotation.z += (targetZ - groupRef.current.rotation.z) * (1 - Math.exp(-5 * delta));
    }
    if (shockRingRef.current) {
      const p = signal.pulse;
      shockRingRef.current.visible = p > 0.01;
      shockRingRef.current.scale.setScalar(0.35 + (1 - p) * 1.65);
    }
  });

  return (
    <group ref={groupRef} rotation={[0.56, 0, 0.24]}>
      <points geometry={geometry} material={material} />
      <mesh>
        <sphereGeometry args={[0.18, 28, 28]} />
        <meshBasicMaterial color={[1.6, 1.36, 0.96]} toneMapped={false} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.55, 0.006, 10, 96]} />
        <meshBasicMaterial color="#E8C48E" transparent opacity={0.32} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={shockRingRef} rotation={[Math.PI / 2, 0, 0]} visible={false}>
        <torusGeometry args={[1.0, 0.016, 10, 72]} />
        <meshBasicMaterial color={[1.6, 1.4, 1.0]} toneMapped={false} transparent opacity={0.75} blending={AdditiveBlending} />
      </mesh>
    </group>
  );
}

/**
 * 02 流体实验室巨幕互动展品：大尺度黑曜极光丝绸流体球 + 三道倾斜液态光带，鼠标搅动液面与高光，点击激起波纹。
 */
function FluidShowcase({ tier, reduced, signal }: ShowcaseVisualProps) {
  const groupRef = useRef<Group>(null);
  const ribbonARef = useRef<Mesh>(null);
  const ribbonBRef = useRef<Mesh>(null);
  const ribbonCRef = useRef<Mesh>(null);
  const phaseRef = useRef(0);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: FLUID_SILK_VERTEX,
        fragmentShader: FLUID_SILK_FRAGMENT,
        uniforms: {
          uPhase: { value: 0 },
          uHover: { value: 0 },
          uPulse: { value: 0 },
          uPointer: { value: new Vector2(0, 0) },
        },
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = reduced ? 0.25 : 1;
    const rate = speed * (1 + signal.hover * 0.72 + signal.pulse * 1.1);
    phaseRef.current += delta * rate;

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = signal.hover;
    material.uniforms.uPulse.value = signal.pulse;
    material.uniforms.uPointer.value.set(signal.pointerX, signal.pointerY);

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * (0.24 + signal.hover * 0.32) * speed;
      const targetX = -signal.pointerY * 0.28;
      groupRef.current.rotation.x += (targetX - groupRef.current.rotation.x) * (1 - Math.exp(-5 * delta));
    }
    if (ribbonARef.current) ribbonARef.current.rotation.z += delta * 0.58 * rate;
    if (ribbonBRef.current) ribbonBRef.current.rotation.z -= delta * 0.44 * rate;
    if (ribbonCRef.current) ribbonCRef.current.rotation.z += delta * 0.32 * rate;
  });

  const segs = tier === "low" ? 48 : 88;
  return (
    <group ref={groupRef}>
      <mesh material={material}>
        <sphereGeometry args={[1.08, segs, segs]} />
      </mesh>
      <mesh ref={ribbonARef} rotation={[1.08, 0.36, 0]}>
        <torusGeometry args={[1.44, 0.011, 12, 112, Math.PI * 1.42]} />
        <meshBasicMaterial color={[0.25, 1.35, 1.24]} toneMapped={false} transparent opacity={0.72} />
      </mesh>
      <mesh ref={ribbonBRef} rotation={[-0.86, -0.45, 0.6]}>
        <torusGeometry args={[1.34, 0.008, 12, 112, Math.PI * 1.18]} />
        <meshBasicMaterial color={[1.42, 1.16, 0.78]} toneMapped={false} transparent opacity={0.65} />
      </mesh>
      <mesh ref={ribbonCRef} rotation={[0.42, 0.95, -0.5]}>
        <torusGeometry args={[1.56, 0.006, 12, 112, Math.PI * 0.95]} />
        <meshBasicMaterial color={[0.68, 0.58, 1.55]} toneMapped={false} transparent opacity={0.48} />
      </mesh>
    </group>
  );
}

/**
 * 03 物理游乐场巨幕互动展品：巨型测地线穹顶、黑曜奇点核与 10 颗金属宝石多面体，实时响应鼠标斥力与点击爆发。
 */
function PhysicsShowcase({ reduced, signal }: ShowcaseVisualProps) {
  const clusterRef = useRef<Group>(null);
  const domeRef = useRef<Mesh>(null);
  const bodiesRef = useRef<Array<Mesh | null>>([]);
  const phaseRef = useRef(0);

  const orbits = useMemo(
    () => [
      { ax: 0.96, ay: 0.38, az: 0.92, freq: 1.45, phase: 0.0, size: 0.23, tone: "#1e2638" },
      { ax: 0.88, ay: -0.68, az: 0.74, freq: 1.78, phase: 0.7, size: 0.2, tone: "#cfa86e" },
      { ax: 0.78, ay: 0.76, az: 0.86, freq: 1.38, phase: 1.4, size: 0.22, tone: "#227a68" },
      { ax: 1.04, ay: 0.48, az: -0.78, freq: 1.92, phase: 2.1, size: 0.19, tone: "#d8b47c" },
      { ax: -0.82, ay: 0.72, az: 0.88, freq: 1.62, phase: 2.8, size: 0.21, tone: "#252f44" },
      { ax: 0.86, ay: -0.58, az: -0.92, freq: 1.85, phase: 3.5, size: 0.195, tone: "#207264" },
      { ax: -0.94, ay: -0.44, az: 0.68, freq: 1.52, phase: 4.2, size: 0.185, tone: "#c99f64" },
      { ax: 0.68, ay: 0.88, az: -0.72, freq: 1.74, phase: 4.9, size: 0.18, tone: "#29344c" },
      { ax: -0.76, ay: -0.78, az: -0.8, freq: 1.65, phase: 5.5, size: 0.2, tone: "#24826f" },
      { ax: 1.06, ay: -0.18, az: 0.56, freq: 1.48, phase: 6.0, size: 0.175, tone: "#e2bf88" },
    ],
    [],
  );

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = reduced ? 0.25 : 1;
    phaseRef.current += delta * speed * (1 + signal.hover * 0.65);
    const t = phaseRef.current;

    if (clusterRef.current) {
      clusterRef.current.rotation.y += delta * (0.24 + signal.hover * 0.36) * speed;
      const targetX = -signal.pointerY * 0.24;
      clusterRef.current.rotation.x += (targetX - clusterRef.current.rotation.x) * (1 - Math.exp(-5 * delta));
    }
    if (domeRef.current) {
      domeRef.current.rotation.x -= delta * 0.14 * speed;
      domeRef.current.rotation.y -= delta * 0.11 * speed;
    }

    const px = signal.pointerX * 1.4;
    const py = signal.pointerY * 1.1;
    const burst = signal.pulse * 0.68;

    for (let i = 0; i < orbits.length; i += 1) {
      const body = bodiesRef.current[i];
      if (!body) continue;
      const o = orbits[i];
      const bounce = 0.82 + Math.abs(Math.sin(t * o.freq + o.phase)) * 0.28 + burst;
      const a = t * (0.68 + i * 0.08) + o.phase;
      let bx = Math.cos(a) * o.ax * bounce;
      let by = Math.sin(a * 1.25 + o.phase) * o.ay * bounce;
      const bz = Math.sin(a) * o.az * bounce;

      // 实时指针磁力斥开效果：鼠标靠近宝石簇时物理弹开
      const dx = bx - px;
      const dy = by - py;
      const distSq = dx * dx + dy * dy + 0.18;
      const repel = (0.34 / distSq) * (0.4 + signal.hover * 0.8);
      bx += dx * Math.min(repel, 0.55);
      by += dy * Math.min(repel, 0.55);

      body.position.set(bx, by, bz);
      body.rotation.x += delta * (0.85 + i * 0.12) * speed;
      body.rotation.y += delta * (0.68 + i * 0.1) * speed;
    }
  });

  return (
    <group ref={clusterRef}>
      <mesh>
        <sphereGeometry args={[0.38, 36, 36]} />
        <meshPhysicalMaterial
          color="#101522"
          emissive="#c49452"
          emissiveIntensity={0.48}
          metalness={0.96}
          roughness={0.08}
          clearcoat={1}
        />
      </mesh>
      <mesh rotation={[Math.PI / 2.2, 0.3, 0]}>
        <torusGeometry args={[1.32, 0.008, 10, 96]} />
        <meshBasicMaterial color="#E8C48E" transparent opacity={0.44} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 3.1, -0.45, 0.2]}>
        <torusGeometry args={[1.48, 0.006, 10, 96]} />
        <meshBasicMaterial color="#a4bcd8" transparent opacity={0.28} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      {orbits.map((o, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            bodiesRef.current[idx] = el;
          }}
        >
          <icosahedronGeometry args={[o.size, 0]} />
          <meshPhysicalMaterial color={o.tone} metalness={0.94} roughness={0.14} clearcoat={0.86} flatShading />
        </mesh>
      ))}
      <mesh ref={domeRef}>
        <icosahedronGeometry args={[1.56, 2]} />
        <meshBasicMaterial color="#8ba2d8" wireframe transparent opacity={0.1} blending={AdditiveBlending} />
      </mesh>
    </group>
  );
}

/**
 * 04 几何生成器巨幕互动展品：黑曜 × 熔融香槟金 CNC 槽纹 (2,3) 超维环面结 + 双瑞士游标细金弧，点击触发全息金光扫描。
 */
function GeometryShowcase({ tier, reduced, signal }: ShowcaseVisualProps) {
  const knotRef = useRef<Mesh>(null);
  const caliperARef = useRef<Mesh>(null);
  const caliperBRef = useRef<Mesh>(null);
  const phaseRef = useRef(0);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: GEO_KNOT_VERTEX,
        fragmentShader: GEO_KNOT_FRAGMENT,
        uniforms: {
          uPhase: { value: 0 },
          uHover: { value: 0 },
          uPulse: { value: 0 },
        },
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = (reduced ? 0.25 : 1) * (1 + signal.hover * 0.65);
    phaseRef.current += delta * speed;

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = signal.hover;
    material.uniforms.uPulse.value = signal.pulse;

    if (knotRef.current) {
      knotRef.current.rotation.y += delta * 0.34 * speed;
      const targetX = 0.24 - signal.pointerY * 0.42;
      const targetZ = signal.pointerX * 0.35;
      knotRef.current.rotation.x += (targetX - knotRef.current.rotation.x) * (1 - Math.exp(-5 * delta));
      knotRef.current.rotation.z += (targetZ - knotRef.current.rotation.z) * (1 - Math.exp(-5 * delta));
    }
    if (caliperARef.current) caliperARef.current.rotation.z -= delta * 0.24 * speed;
    if (caliperBRef.current) caliperBRef.current.rotation.z += delta * 0.18 * speed;
  });

  const low = tier === "low";
  return (
    <group>
      <mesh ref={knotRef} material={material}>
        <torusKnotGeometry args={[0.84, 0.155, low ? 112 : 200, low ? 18 : 36, 2, 3]} />
      </mesh>
      <mesh ref={caliperARef} rotation={[1.22, 0.28, 0]}>
        <torusGeometry args={[1.52, 0.008, 10, 112, Math.PI * 1.65]} />
        <meshBasicMaterial color="#E8C48E" transparent opacity={0.55} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={caliperBRef} rotation={[-0.92, -0.35, 0.4]}>
        <torusGeometry args={[1.68, 0.006, 10, 112, Math.PI * 1.3]} />
        <meshBasicMaterial color="#9bb2d8" transparent opacity={0.34} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * 05 材质实验室巨幕互动展品：高细分二向色光学珍珠主球 + 两枚绕行校准珠 + 随鼠标实时滑行的主光源珠。
 */
function MaterialShowcase({ tier, reduced, signal }: ShowcaseVisualProps) {
  const coreRef = useRef<Mesh>(null);
  const orbiterRef = useRef<Group>(null);
  const lightNodeRef = useRef<Group>(null);
  const phaseRef = useRef(0);
  const lightWorldRef = useRef(new Vector3(2.4, 0.8, 1.8));

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: DICHROIC_PREVIEW_VERTEX,
        fragmentShader: DICHROIC_PREVIEW_FRAGMENT,
        uniforms: {
          uPhase: { value: 0 },
          uHover: { value: 0 },
          uPulse: { value: 0 },
          uLightPos: { value: new Vector3(2.4, 0.8, 1.8) },
        },
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const baseSpeed = reduced ? 0.25 : 1;
    const speed = baseSpeed * (1 + signal.hover * 0.6);
    phaseRef.current += delta * baseSpeed * (1 + signal.hover * 0.45);

    // 随鼠标牵引绕球面滑行的实时棚拍主灯珠
    const theta = Math.PI * 0.35 + signal.pointerX * 1.35 + Math.sin(phaseRef.current * 0.4) * 0.2;
    const phi = 0.24 + signal.pointerY * 0.68;
    const r = 1.62;
    const lx = Math.cos(theta) * Math.cos(phi) * r;
    const ly = Math.sin(phi) * r;
    const lz = Math.sin(theta) * Math.cos(phi) * r;

    if (lightNodeRef.current) {
      lightNodeRef.current.position.set(lx, ly, lz);
      lightNodeRef.current.getWorldPosition(lightWorldRef.current);
    }

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = signal.hover;
    material.uniforms.uPulse.value = signal.pulse;
    material.uniforms.uLightPos.value.copy(lightWorldRef.current);

    if (coreRef.current) {
      coreRef.current.rotation.y += delta * 0.28 * speed;
    }
    if (orbiterRef.current) {
      orbiterRef.current.rotation.y -= delta * 0.52 * speed;
      orbiterRef.current.rotation.z = Math.sin(phaseRef.current * 0.55) * 0.14;
    }
  });

  const segs = tier === "low" ? 48 : 88;
  return (
    <group>
      <mesh ref={coreRef} material={material}>
        <sphereGeometry args={[1.02, segs, segs]} />
      </mesh>
      <group ref={lightNodeRef}>
        <mesh>
          <sphereGeometry args={[0.055, 18, 18]} />
          <meshBasicMaterial color={[1.75, 1.65, 1.4]} toneMapped={false} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.13, 0.006, 8, 36]} />
          <meshBasicMaterial color="#E8C48E" toneMapped={false} />
        </mesh>
      </group>
      <group ref={orbiterRef}>
        <group position={[1.45, 0.36, 0.15]}>
          <mesh material={material}>
            <sphereGeometry args={[0.18, 28, 28]} />
          </mesh>
          <mesh rotation={[Math.PI / 2.2, 0.3, 0]}>
            <torusGeometry args={[0.27, 0.008, 8, 48]} />
            <meshBasicMaterial color="#E8C48E" toneMapped={false} />
          </mesh>
        </group>
        <group position={[-1.36, -0.44, 0.48]}>
          <mesh material={material}>
            <sphereGeometry args={[0.135, 28, 28]} />
          </mesh>
          <mesh rotation={[Math.PI / 2.1, -0.4, 0]}>
            <torusGeometry args={[0.21, 0.006, 8, 48]} />
            <meshBasicMaterial color="#C8DEFF" toneMapped={false} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/**
 * 06 声音空间巨幕互动展品：无极点漏洞平滑声波共振球 + 36 根纤细声学晶刃 + 三道发丝谐振光环，鼠标激起环形音浪。
 */
function AudioShowcase({ reduced, signal }: ShowcaseVisualProps) {
  const barsRef = useRef<InstancedMesh>(null);
  const groupRef = useRef<Group>(null);
  const phaseRef = useRef(0);
  const dummy = useMemo(() => new Object3D(), []);
  const BAR_COUNT = 36;

  const orbMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: AUDIO_ORB_VERTEX,
        fragmentShader: AUDIO_ORB_FRAGMENT,
        uniforms: {
          uPhase: { value: 0 },
          uHover: { value: 0 },
          uPulse: { value: 0 },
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
    for (let i = 0; i < BAR_COUNT; i += 1) {
      const t = i / (BAR_COUNT - 1);
      if (t < 0.5) temp.copy(cSapphire).lerp(cGold, t * 2);
      else temp.copy(cGold).lerp(cRose, (t - 0.5) * 2);
      inst.setColorAt(i, temp);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, []);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = reduced ? 0.25 : 1;
    phaseRef.current += delta * speed * (1 + signal.hover * 0.55);
    const t = phaseRef.current;

    orbMaterial.uniforms.uPhase.value = t;
    orbMaterial.uniforms.uHover.value = signal.hover;
    orbMaterial.uniforms.uPulse.value = signal.pulse;

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * (0.24 + signal.hover * 0.35) * speed;
      const targetX = 0.42 - signal.pointerY * 0.25;
      groupRef.current.rotation.x += (targetX - groupRef.current.rotation.x) * (1 - Math.exp(-5 * delta));
    }

    const inst = barsRef.current;
    if (inst) {
      const ptrAngle = Math.atan2(signal.pointerY, signal.pointerX);
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const angle = (i / BAR_COUNT) * Math.PI * 2;
        const angularFocus = Math.pow(0.5 + 0.5 * Math.cos(angle - ptrAngle), 3.0) * (0.35 + signal.hover * 0.65);
        const h =
          0.24 +
          (0.5 + 0.5 * Math.sin(t * 3.1 + i * 0.55)) * 0.58 +
          angularFocus * 0.52 +
          signal.pulse * 0.65;
        const r = 1.24;
        dummy.position.set(Math.cos(angle) * r, -0.45 + h * 0.5, Math.sin(angle) * r);
        dummy.rotation.set(0, -angle, 0);
        dummy.scale.set(0.046, h, 0.068);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={groupRef} rotation={[0.42, 0, -0.1]}>
      <mesh material={orbMaterial} position={[0, 0.08, 0]}>
        <sphereGeometry args={[0.62, 64, 64]} />
      </mesh>
      <mesh position={[0, 0.08, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.84, 0.007, 10, 96]} />
        <meshBasicMaterial color={[1.55, 1.32, 0.92]} toneMapped={false} transparent opacity={0.78} />
      </mesh>
      <mesh position={[0, 0.08, 0]} rotation={[0.5, Math.PI / 3, 0]}>
        <torusGeometry args={[0.96, 0.0055, 10, 96]} />
        <meshBasicMaterial color={[1.18, 1.3, 1.7]} toneMapped={false} transparent opacity={0.58} />
      </mesh>
      <mesh position={[0, 0.08, 0]} rotation={[-0.58, -Math.PI / 4, 0.2]}>
        <torusGeometry args={[1.08, 0.0045, 10, 96]} />
        <meshBasicMaterial color={[1.52, 0.78, 1.48]} toneMapped={false} transparent opacity={0.42} />
      </mesh>
      <instancedMesh ref={barsRef} args={[undefined, undefined, BAR_COUNT]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/**
 * 按实验室编号分发对应的巨幕可交互三维展品。
 */
function renderShowcaseVisual(labId: LabId, props: ShowcaseVisualProps) {
  switch (labId) {
    case "particle":
      return <ParticleShowcase {...props} />;
    case "fluid":
      return <FluidShowcase {...props} />;
    case "physics":
      return <PhysicsShowcase {...props} />;
    case "geometry":
      return <GeometryShowcase {...props} />;
    case "material":
      return <MaterialShowcase {...props} />;
    case "audio":
      return <AudioShowcase {...props} />;
  }
}

type ChapterPodProps = {
  lab: LabDefinition;
  chapterIndex: number; // 1..6
  tier: QualityTier;
  reduced: boolean;
};

/**
 * 单个全屏展厅的三维巨幕展品舞台：
 * - 仅在当前滚动距离自身章节 < 1.18 屏时显现，最多同时渲染 2 座巨幕展品，确保高帧率；
 * - 居于视口右侧黄金视觉焦点，支持悬停互动、单击爆发专属物理/光学反馈、双击直达完整实验室。
 */
function ChapterPod({ lab, chapterIndex, tier, reduced }: ChapterPodProps) {
  const { size } = useThree();
  const podRef = useRef<Group>(null);
  const haloRef = useRef<Mesh>(null);
  const smoothChapterRef = useRef(0);
  const signalRef = useRef<ChapterSignal>({ hover: 0, pulse: 0, pointerX: 0, pointerY: 0 });
  const localHoveredRef = useRef(false);

  /**
   * 悬停巨幕展品：同步全局 hoveredLab 并静默预加载目标实验舱。
   */
  const handleOver = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    localHoveredRef.current = true;
    const store = useNexusStore.getState();
    if (store.hoveredLab !== lab.id) {
      store.setHoveredLab(lab.id);
      preloadLab(lab.id);
      playHover();
    }
    document.body.style.cursor = "pointer";
  };

  /**
   * 离开巨幕展品。
   */
  const handleOut = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    localHoveredRef.current = false;
    const store = useNexusStore.getState();
    if (store.hoveredLab === lab.id) {
      store.setHoveredLab(null);
    }
    document.body.style.cursor = "";
  };

  /**
   * 单击巨幕展品：在首页展厅原地激发交互脉冲与音效，让用户可以现场“玩”每个展品。
   */
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    signalRef.current.pulse = 1;
    playTick("high");
  };

  /**
   * 双击巨幕展品：直接空间跃迁步入完整实验室。
   */
  const handleDoubleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    document.body.style.cursor = "";
    enterLab(lab.id);
  };

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const scrollDamp = 1 - Math.exp(-24 * delta);
    const damp = 1 - Math.exp(-10 * delta);
    smoothChapterRef.current += (worldScroll.chapter - smoothChapterRef.current) * scrollDamp;

    // d = 0 表示精准停在当前实验舱展厅屏；d < 0 表示即将从下方升起；d > 0 表示正向上方远去
    const d = smoothChapterRef.current - chapterIndex;
    const absD = Math.abs(d);
    const visible = absD < 1.16;

    if (podRef.current) {
      podRef.current.visible = visible;
    }
    if (!visible) return;

    const focus = smoothstep(1.12, 0.0, absD);
    const isHovered = localHoveredRef.current || useNexusStore.getState().hoveredLab === lab.id;
    const targetHover = isHovered && focus > 0.35 ? 1 : 0;

    const sig = signalRef.current;
    sig.hover += (targetHover - sig.hover) * damp;
    sig.pulse = Math.max(0, sig.pulse - delta * 1.05);
    sig.pointerX += (state.pointer.x - sig.pointerX) * (1 - Math.exp(-6.5 * delta));
    sig.pointerY += (state.pointer.y - sig.pointerY) * (1 - Math.exp(-6.5 * delta));

    if (podRef.current) {
      const compact = size.width < 900;
      const baseX = compact ? 0 : size.width < 1200 ? 1.18 : 1.48;
      const floatY = Math.sin(state.clock.elapsedTime * (reduced ? 0.3 : 0.95) + chapterIndex) * (reduced ? 0.02 : 0.08);
      const yOffset = d * 5.2 + floatY + (compact ? 0.55 : 0.02);
      const zOffset = -4.6 * (1 - focus) + sig.hover * 0.28;
      const scale = (compact ? 0.72 : 0.96) * (0.48 + 0.52 * focus) * (1 + sig.hover * 0.045);

      podRef.current.position.set(baseX, yOffset, zOffset);
      podRef.current.scale.setScalar(Math.max(0.001, scale));
    }

    if (haloRef.current) {
      haloRef.current.scale.setScalar(1 + sig.hover * 0.12 + sig.pulse * 0.16);
      haloRef.current.rotation.z += delta * (0.24 + sig.hover * 0.65) * (reduced ? 0.25 : 1);
    }
  });

  return (
    <group ref={podRef} visible={false}>
      {/* 大尺寸透明点击与悬停交互球，覆盖整个巨幕雕塑区域 */}
      <mesh
        onPointerOver={handleOver}
        onPointerOut={handleOut}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
      >
        <sphereGeometry args={[1.72, 18, 18]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {renderShowcaseVisual(lab.id, {
        tier,
        reduced,
        signal: signalRef.current,
      })}

      {/* 极简香槟金/铂银全息地台环 */}
      <mesh ref={haloRef} position={[0, -1.68, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.18, 0.006, 10, 96]} />
        <meshBasicMaterial
          color={chapterIndex % 2 === 1 ? "#E8C48E" : "#B8CBE6"}
          transparent
          opacity={0.28}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/**
 * 六大实验室「一屏一舱」巨幕互动三维雕塑舞台阵列。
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
        <ChapterPod key={lab.id} lab={lab} chapterIndex={index + 1} tier={tier} reduced={reduced} />
      ))}
    </group>
  );
}
