import { useEffect, useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  Object3D,
  OctahedronGeometry,
  ShaderMaterial,
  TorusKnotGeometry,
  Vector3,
} from "three";
import { playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { worldScroll } from "../../core/scroll/scrollState";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { QualityTier } from "../../types/nexus";

const ACCRETION_COUNTS: Record<QualityTier, number> = {
  high: 1500,
  medium: 1150,
  low: 900,
};

const CORE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHover;
  uniform float uRipple;
  uniform vec3 uRippleOrigin;
  uniform float uVariant;
  uniform float uMorphFlash;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying float vEnergy;
  varying float vRippleWave;

  // 多阶三维三角波能量场，兼具流态平滑感与全平台 WebGL2 兼容性
  float flowField(vec3 p, float t) {
    vec3 q = p * 2.15 + vec3(t * 0.55, -t * 0.42, t * 0.36);
    float w1 = sin(q.x + cos(q.y * 1.4 + t * 0.7)) * cos(q.z + sin(q.x * 1.2 - t * 0.5));
    vec3 r = p * 4.2 + vec3(-t * 0.65, t * 0.52, -t * 0.48) + w1 * 0.65;
    float w2 = sin(r.x + r.y) * cos(r.z - r.x * 0.8);
    return w1 * 0.62 + w2 * 0.38;
  }

  void main() {
    vec3 pos = position;
    vec3 nrm = normalize(normal);

    float field = flowField(pos, uTime);
    float disp = 0.0;

    if (uVariant < 0.5) {
      // 形态 0：液态能量棱镜球
      disp = field * (0.115 + uHover * 0.045);
    } else if (uVariant < 1.5) {
      // 形态 1：高维扭结环面，沿管面脉冲起伏
      float knotPulse = sin(pos.x * 4.8 + pos.y * 4.2 - uTime * 2.6);
      disp = (field * 0.055 + knotPulse * 0.032) * (1.0 + uHover * 0.4);
    } else {
      // 形态 2：锐利分形多面体，棱脊锐化突出
      float ridge = 1.0 - abs(field);
      float shard = pow(max(ridge, 0.0), 2.4) * 0.16;
      disp = shard * (0.85 + uHover * 0.35) - 0.04;
    }

    // 点击扩散球面冲击波涟漪
    float rippleWave = 0.0;
    if (uRipple > 0.001 && uRipple < 1.0) {
      float distFromHit = length(pos - uRippleOrigin);
      float waveFront = uRipple * 3.6;
      float band = exp(-pow((distFromHit - waveFront) * 3.8, 2.0));
      rippleWave = band * (1.0 - uRipple);
      disp += rippleWave * 0.16;
    }

    // 切换形态时的瞬时能量呼吸
    disp += uMorphFlash * 0.09 * sin(pos.y * 5.0 + uTime * 8.0);

    vec3 displaced = pos + nrm * disp;
    vec4 worldPosition = modelMatrix * vec4(displaced, 1.0);

    vLocalPos = displaced;
    vWorldPos = worldPosition.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * nrm);
    vEnergy = field;
    vRippleWave = rippleWave;

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHover;
  uniform float uVariant;
  uniform float uMorphFlash;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying float vEnergy;
  varying float vRippleWave;

  // 像素级三维域扭曲能量流场，确保所有画质档位下等离子脉络都丝滑锐利
  float pixelPlasmaField(vec3 p, float t) {
    vec3 q = p * 2.25 + vec3(t * 0.42, -t * 0.34, t * 0.29);
    vec3 warp = vec3(
      sin(q.y * 1.45 + cos(q.z * 1.25 - t * 0.5)),
      cos(q.z * 1.35 + sin(q.x * 1.4 + t * 0.45)),
      sin(q.x * 1.5 - cos(q.y * 1.3 + t * 0.38))
    );
    vec3 r = p * 3.1 + warp * 0.85 + vec3(-t * 0.35, t * 0.28, -t * 0.31);
    return sin(r.x + cos(r.y * 1.3)) * cos(r.z + sin(r.x * 1.15));
  }

  // 物理感薄膜干涉光谱函数（青 #38F8D4 -> 钴蓝 #5D8BFF -> 量子紫 #B884FF）
  vec3 thinFilmSpectrum(float phase) {
    vec3 cyan = vec3(0.22, 0.97, 0.83);
    vec3 cobalt = vec3(0.36, 0.55, 1.0);
    vec3 violet = vec3(0.72, 0.52, 1.0);
    vec3 ice = vec3(0.90, 0.96, 1.0);

    float s1 = 0.5 + 0.5 * sin(phase);
    float s2 = 0.5 + 0.5 * sin(phase + 2.094);
    vec3 c = mix(cyan, cobalt, s1);
    c = mix(c, violet, s2 * 0.68);
    c = mix(c, ice, pow(max(0.5 + 0.5 * sin(phase * 1.6 - 0.8), 0.0), 4.0) * 0.42);
    return c;
  }

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);

    float pxField = pixelPlasmaField(vLocalPos, uTime);
    float pxField2 = pixelPlasmaField(vLocalPos * 1.55 + vec3(1.7, -0.9, 2.3), -uTime * 0.85);

    // 菲涅尔边缘光与薄膜干涉相位
    float fresnel = pow(1.0 - ndotv, 2.45);
    float rimSharp = pow(1.0 - ndotv, 4.8);
    float filmPhase = (1.0 - ndotv) * 7.2 + pxField * 2.4 + uTime * 0.55 + uVariant * 1.4;
    vec3 filmColor = thinFilmSpectrum(filmPhase);

    // 深邃黑曜石核体，内置微弱次表面深蓝折射层
    float coreDepth = pow(1.0 - ndotv, 1.75);
    vec3 obsidian = mix(vec3(0.014, 0.022, 0.052), vec3(0.048, 0.092, 0.215), coreDepth);
    obsidian += filmColor * max(pxField, 0.0) * 0.085;

    // 丝滑 HDR 等离子能量脉络（像素级计算，高亮度精准激活选择性 Bloom）
    float ridgeA = 1.0 - abs(pxField);
    float ridgeB = 1.0 - abs(pxField2);
    float veinA = pow(max(ridgeA, 0.0), 11.0);
    float veinB = pow(max(ridgeB, 0.0), 13.0);
    float softGlow = pow(max(ridgeA, 0.0), 3.2) * 0.22;

    float facetBoost = uVariant > 1.5 ? 1.38 : 1.0;
    float veins = (veinA * 1.05 + veinB * 0.78) * facetBoost;

    vec3 veinColor = mix(vec3(0.22, 0.97, 0.83), vec3(0.36, 0.58, 1.0), 0.5 + 0.5 * sin(pxField2 * 3.0 + uTime));
    if (uVariant > 0.5 && uVariant < 1.5) {
      veinColor = mix(vec3(0.36, 0.55, 1.0), vec3(0.76, 0.54, 1.0), 0.5 + 0.5 * cos(vLocalPos.z * 3.6 - uTime));
    } else if (uVariant > 1.5) {
      veinColor = mix(vec3(0.22, 0.97, 0.83), vec3(0.88, 0.96, 1.0), veinA);
    }

    // 双光源锐利镜面高光，塑造液态黑曜石棱镜的光学反射
    vec3 lightA = normalize(vec3(0.55, 0.74, 0.82));
    vec3 lightB = normalize(vec3(-0.72, 0.22, 0.65));
    float specA = pow(max(dot(N, normalize(lightA + V)), 0.0), 76.0);
    float specB = pow(max(dot(N, normalize(lightB + V)), 0.0), 48.0);

    vec3 color = obsidian;
    // 环面扭结形态保留更深邃的黑曜石管道立体对比，避免自交叠处过曝
    float knotBalance = (uVariant > 0.5 && uVariant < 1.5) ? 0.68 : 1.0;
    color += filmColor * fresnel * (1.22 + uHover * 0.52) * knotBalance;
    color += vec3(0.78, 0.98, 1.0) * rimSharp * (0.85 + uHover * 0.45) * knotBalance;
    color += veinColor * softGlow * (0.72 + uHover * 0.32) * knotBalance;
    color += veinColor * veins * (1.42 + uHover * 0.52) * knotBalance;
    color += vec3(0.92, 0.98, 1.0) * specA * 0.78;
    color += vec3(0.22, 0.97, 0.83) * specB * 0.38;

    // 冲击波涟漪与形态切换闪光
    vec3 rippleTint = mix(vec3(0.22, 0.97, 0.83), vec3(0.94, 0.99, 1.0), 0.55);
    color += rippleTint * vRippleWave * 1.85;
    color += filmColor * uMorphFlash * 0.78;

    // 轻度引用 vEnergy 保持顶点与片段契约完整
    color += filmColor * max(vEnergy, 0.0) * 0.02;

    gl_FragColor = vec4(color, 1.0);
  }
`;

const HALO_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const HALO_FRAGMENT_SHADER = /* glsl */ `
  uniform float uHover;
  uniform float uRipple;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    // BackSide 球壳在边缘形成柔和的大气辉光日冕
    float edge = pow(max(dot(-N, V), 0.0), 2.8);
    float ring = smoothstep(0.0, 0.85, edge) * (1.0 - edge * 0.55);
    vec3 col = mix(vec3(0.22, 0.97, 0.83), vec3(0.46, 0.56, 1.0), edge);
    float boost = 0.24 + uHover * 0.14 + (uRipple > 0.001 ? (1.0 - uRipple) * 0.25 : 0.0);
    gl_FragColor = vec4(col * 1.15, clamp(ring * boost, 0.0, 0.55));
  }
`;

const ACCRETION_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uRipple;
  uniform float uHover;
  uniform float uPixelRatio;

  attribute float aAngle;
  attribute float aRadius;
  attribute float aHeight;
  attribute float aSpeed;
  attribute float aSize;
  attribute vec3 aColor;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float angle = aAngle + uTime * aSpeed * (1.0 + uHover * 0.35);

    // 点击核心时向外扩散的吸积盘轻震波
    float shock = 0.0;
    if (uRipple > 0.001 && uRipple < 1.0) {
      float waveR = 1.6 + uRipple * 2.5;
      shock = exp(-pow((aRadius - waveR) * 2.8, 2.0)) * (1.0 - uRipple);
    }

    float r = aRadius + shock * 0.34;
    float y = aHeight + sin(angle * 3.0 + uTime * 1.4) * 0.045 + shock * 0.12;
    vec3 pos = vec3(cos(angle) * r, y, sin(angle) * r);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 1.5);

    vColor = mix(aColor, vec3(0.95, 0.99, 1.0), shock * 0.65);
    vAlpha = (0.58 + 0.32 * sin(aAngle * 4.0 + uTime * 2.1) + shock * 0.65);

    gl_PointSize = clamp(aSize * uPixelRatio * (112.0 / dist) * (1.0 + shock * 0.65), 1.3, 15.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const ACCRETION_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float glow = exp(-d * d * 20.0);
    gl_FragColor = vec4(vColor * (1.1 + glow * 0.5), clamp(glow * vAlpha, 0.0, 1.0));
  }
`;

/**
 * 确定性随机数，用于生成对称和谐的吸积盘粒子分布。
 */
function createRingRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 生成 L3 全息扫描弧段线段几何体。
 */
function buildScanArcGeometry(): BufferGeometry {
  const vertices: number[] = [];
  const arcs: Array<{ radius: number; start: number; span: number; segments: number }> = [
    { radius: 2.42, start: 0.15, span: 1.35, segments: 36 },
    { radius: 2.42, start: 2.35, span: 1.15, segments: 32 },
    { radius: 2.42, start: 4.35, span: 1.25, segments: 34 },
    { radius: 2.66, start: 0.9, span: 0.95, segments: 26 },
    { radius: 2.66, start: 3.15, span: 1.05, segments: 28 },
    { radius: 2.66, start: 5.2, span: 0.72, segments: 22 },
  ];

  for (const arc of arcs) {
    for (let i = 0; i < arc.segments; i += 1) {
      const a0 = arc.start + (i / arc.segments) * arc.span;
      const a1 = arc.start + ((i + 1) / arc.segments) * arc.span;
      vertices.push(
        Math.cos(a0) * arc.radius,
        0,
        Math.sin(a0) * arc.radius,
        Math.cos(a1) * arc.radius,
        0,
        Math.sin(a1) * arc.radius,
      );
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(vertices), 3));
  return geometry;
}

/**
 * 生成 L4 轨道粒子吸积盘几何体。
 */
function buildAccretionGeometry(count: number): BufferGeometry {
  const rand = createRingRandom(773142);
  const positions = new Float32Array(count * 3);
  const angles = new Float32Array(count);
  const radii = new Float32Array(count);
  const heights = new Float32Array(count);
  const speeds = new Float32Array(count);
  const sizes = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const temp = new Color();

  for (let i = 0; i < count; i += 1) {
    const angle = rand() * Math.PI * 2;
    const radialT = Math.pow(rand(), 0.78);
    const radius = 2.08 + radialT * 1.62;
    const thickness = 0.08 + (1 - radialT) * 0.14;
    const height = (rand() - 0.5) * thickness;

    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = height;
    positions[i * 3 + 2] = Math.sin(angle) * radius;

    angles[i] = angle;
    radii[i] = radius;
    heights[i] = height;
    // 开普勒式差速旋转：内圈更快，外圈更舒缓
    speeds[i] = 0.22 + (1 - radialT) * 0.36;
    sizes[i] = 0.5 + Math.pow(rand(), 2.0) * 1.45;

    const cPick = rand();
    if (cPick < 0.42) temp.set("#38F8D4");
    else if (cPick < 0.74) temp.set("#5D8BFF");
    else if (cPick < 0.9) temp.set("#E6F4FF");
    else temp.set("#B884FF");

    colors[i * 3] = temp.r;
    colors[i * 3 + 1] = temp.g;
    colors[i * 3 + 2] = temp.b;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aAngle", new BufferAttribute(angles, 1));
  geometry.setAttribute("aRadius", new BufferAttribute(radii, 1));
  geometry.setAttribute("aHeight", new BufferAttribute(heights, 1));
  geometry.setAttribute("aSpeed", new BufferAttribute(speeds, 1));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  return geometry;
}

/**
 * 首屏中央四层科幻奇点核心：液态能量棱镜核 + 双层钛金陀螺环 + 全息刻度环 + 轨道粒子星环。
 */
export function HeroCore() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const coreVariant = useNexusStore((state) => state.coreVariant);
  const reduced = useReducedMotion();

  const rootRef = useRef<Group>(null);
  const corePivotRef = useRef<Group>(null);
  const coreMeshRef = useRef<Mesh>(null);
  const ringARef = useRef<Group>(null);
  const ringBRef = useRef<Group>(null);
  const calibrationRef = useRef<Group>(null);
  const ticksRef = useRef<InstancedMesh>(null);

  const hoveredRef = useRef(false);
  const hoverLevelRef = useRef(0);
  const rippleRef = useRef(1);
  const rippleOriginRef = useRef(new Vector3(0, 0, 1.38));
  const boostRef = useRef(0);
  const morphFlashRef = useRef(0);
  const morphScaleRef = useRef(1);
  const prevVariantRef = useRef(coreVariant);
  const smoothScrollRef = useRef(0);
  // 左键热区拖拽惯性旋转与 Shift+滚轮缩放状态
  const dragActiveRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, lastX: 0, lastY: 0 });
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const dragVelRef = useRef({ x: 0, y: 0 });
  const zoomTargetRef = useRef(1);
  const zoomCurrentRef = useRef(1);

  // L1 三种极具辨识度的核心形态几何体
  const variantGeometries = useMemo(() => {
    const low = tier === "low";
    const sphere = new IcosahedronGeometry(1.38, low ? 3 : 5);
    const knot = new TorusKnotGeometry(0.94, 0.25, low ? 96 : 196, low ? 18 : 32, 2, 3);
    const crystal = new OctahedronGeometry(1.5, low ? 1 : 2);
    return [sphere, knot, crystal] as const;
  }, [tier]);

  const scanArcGeometry = useMemo(() => buildScanArcGeometry(), []);
  const accretionGeometry = useMemo(() => buildAccretionGeometry(ACCRETION_COUNTS[tier]), [tier]);

  const coreMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: CORE_VERTEX_SHADER,
        fragmentShader: CORE_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uHover: { value: 0 },
          uRipple: { value: 1 },
          uRippleOrigin: { value: new Vector3(0, 0, 1.38) },
          uVariant: { value: 0 },
          uMorphFlash: { value: 0 },
        },
        toneMapped: false,
      }),
    [],
  );

  const haloMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: HALO_VERTEX_SHADER,
        fragmentShader: HALO_FRAGMENT_SHADER,
        uniforms: {
          uHover: { value: 0 },
          uRipple: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: BackSide,
        toneMapped: false,
      }),
    [],
  );

  const accretionMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: ACCRETION_VERTEX_SHADER,
        fragmentShader: ACCRETION_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uRipple: { value: 1 },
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

  // 初始化 L3 72 道精密圆周刻度矩阵与分层色相
  useEffect(() => {
    const inst = ticksRef.current;
    if (!inst) return;
    const dummy = new Object3D();
    const tickColor = new Color();
    const count = 72;

    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const isCardinal = i % 18 === 0;
      const isMajor = i % 6 === 0;
      const length = isCardinal ? 0.24 : isMajor ? 0.16 : 0.085;
      const width = isCardinal ? 0.022 : isMajor ? 0.014 : 0.009;
      const radius = 2.54 + length * 0.5;

      dummy.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      dummy.rotation.set(0, -angle, 0);
      dummy.scale.set(length, 0.008, width);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      if (isCardinal) tickColor.set("#E6F4FF");
      else if (isMajor) tickColor.set("#38F8D4");
      else tickColor.set("#5D8BFF");
      inst.setColorAt(i, tickColor);
    }

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, []);

  // 形态切换时激发相位闪光、轻弹缩放与冲击波
  useEffect(() => {
    if (prevVariantRef.current !== coreVariant) {
      prevVariantRef.current = coreVariant;
      morphFlashRef.current = 1;
      morphScaleRef.current = 0.74;
      rippleRef.current = 0.002;
      rippleOriginRef.current.set(0, 0, 0);
      boostRef.current = Math.min(2.6, boostRef.current + 1.4);
    }
  }, [coreVariant]);

  useEffect(
    () => () => {
      for (const geo of variantGeometries) geo.dispose();
    },
    [variantGeometries],
  );
  useEffect(() => () => scanArcGeometry.dispose(), [scanArcGeometry]);
  useEffect(() => () => accretionGeometry.dispose(), [accretionGeometry]);
  useEffect(
    () => () => {
      coreMaterial.dispose();
      haloMaterial.dispose();
      accretionMaterial.dispose();
    },
    [coreMaterial, haloMaterial, accretionMaterial],
  );

  // 卸载时清理核心聚焦态与指针样式，并注册全局拖拽释放与 Shift+滚轮核心缩放监听
  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      if (!dragActiveRef.current) return;
      const dx = event.clientX - dragStartRef.current.lastX;
      const dy = event.clientY - dragStartRef.current.lastY;
      dragStartRef.current.lastX = event.clientX;
      dragStartRef.current.lastY = event.clientY;
      if (Math.hypot(event.clientX - dragStartRef.current.x, event.clientY - dragStartRef.current.y) > 5) {
        dragMovedRef.current = true;
      }
      dragOffsetRef.current.y += dx * 0.009;
      dragOffsetRef.current.x = Math.max(-1.1, Math.min(1.1, dragOffsetRef.current.x + dy * 0.008));
      dragVelRef.current.y = dx * 0.012;
      dragVelRef.current.x = dy * 0.01;
    };

    const onPointerUp = () => {
      if (!dragActiveRef.current) return;
      dragActiveRef.current = false;
      document.body.style.cursor = hoveredRef.current ? "grab" : "";
    };

    const onWheel = (event: WheelEvent) => {
      const store = useNexusStore.getState();
      if (store.viewMode !== "world" || store.activeOverlay !== "none") return;
      if (!event.shiftKey || worldScroll.progress > 0.35) return;
      event.preventDefault();
      const next = zoomTargetRef.current - event.deltaY * 0.0012;
      zoomTargetRef.current = Math.max(0.76, Math.min(1.42, next));
    };

    const onKeyReset = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "r") return;
      if (useNexusStore.getState().viewMode !== "world") return;
      zoomTargetRef.current = 1;
      dragOffsetRef.current.x = 0;
      dragOffsetRef.current.y = 0;
      dragVelRef.current.x = 0;
      dragVelRef.current.y = 0;
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyReset);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyReset);
      document.body.style.cursor = "";
      useNexusStore.getState().setFocusedCore(false);
    };
  }, []);

  /**
   * 指针悬停核心：激活边缘辉光并通知全局聚焦态。
   */
  const handlePointerOver = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    hoveredRef.current = true;
    useNexusStore.getState().setFocusedCore(true);
    boostRef.current = Math.max(boostRef.current, 0.65);
    document.body.style.cursor = dragActiveRef.current ? "grabbing" : "grab";
  };

  /**
   * 指针离开核心：平滑回落聚焦态。
   */
  const handlePointerOut = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    hoveredRef.current = false;
    useNexusStore.getState().setFocusedCore(false);
    if (!dragActiveRef.current) document.body.style.cursor = "";
  };

  /**
   * 在核心热区按下左键：开启自由拖拽旋转，不干扰外围页面滚动。
   */
  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    dragActiveRef.current = true;
    dragMovedRef.current = false;
    dragStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
    };
    document.body.style.cursor = "grabbing";
  };

  /**
   * 单击核心（非拖拽）：从命中点激发能量冲击波涟漪并播放高频提示音。
   */
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (dragMovedRef.current) {
      dragMovedRef.current = false;
      return;
    }
    rippleRef.current = 0.002;
    if (coreMeshRef.current) {
      rippleOriginRef.current.copy(event.point);
      coreMeshRef.current.worldToLocal(rippleOriginRef.current);
    } else {
      rippleOriginRef.current.set(0, 0, 1.38);
    }
    boostRef.current = Math.min(2.8, boostRef.current + 1.35);
    playTick("high");
  };

  /**
   * 双击核心：在三种奇点形态之间循环切换。
   */
  const handleDoubleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    useNexusStore.getState().cycleCoreVariant();
    playTick("high");
  };

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const motionScale = reduced ? 0.28 : 1;
    const damp = 1 - Math.exp(-6.2 * delta);
    const elapsed = state.clock.elapsedTime * motionScale;

    smoothScrollRef.current += (worldScroll.progress - smoothScrollRef.current) * damp;
    const p = smoothScrollRef.current;

    const targetHover = hoveredRef.current ? 1 : 0;
    hoverLevelRef.current += (targetHover - hoverLevelRef.current) * (1 - Math.exp(-8 * delta));
    boostRef.current *= Math.exp(-2.8 * delta);
    morphFlashRef.current *= Math.exp(-4.2 * delta);
    morphScaleRef.current += (1 - morphScaleRef.current) * (1 - Math.exp(-9.5 * delta));

    if (rippleRef.current < 1) {
      rippleRef.current = Math.min(1, rippleRef.current + delta * 1.18);
    }

    // 松手后应用拖拽角速度阻尼，让自由旋转自然回稳
    if (!dragActiveRef.current) {
      const inertia = Math.exp(-3.4 * delta);
      dragOffsetRef.current.y += dragVelRef.current.y * delta * 14;
      dragOffsetRef.current.x = Math.max(
        -1.1,
        Math.min(1.1, dragOffsetRef.current.x + dragVelRef.current.x * delta * 14),
      );
      dragVelRef.current.x *= inertia;
      dragVelRef.current.y *= inertia;
      // 缓慢平滑回正俯仰角
      dragOffsetRef.current.x *= Math.exp(-0.45 * delta);
    }

    zoomCurrentRef.current += (zoomTargetRef.current - zoomCurrentRef.current) * (1 - Math.exp(-8 * delta));

    // 随滚动进度平滑退向远景上方并缩小，为探索通道雕塑让出中央舞台
    if (rootRef.current) {
      const floatY = Math.sin(elapsed * 1.15) * (reduced ? 0.03 : 0.09) * (1 - p * 0.7);
      rootRef.current.position.set(0, 0.15 + p * 7.8 + floatY, -p * 13.5);
      const scrollScale = 1 - p * 0.66;
      const hoverScale = 1 + hoverLevelRef.current * 0.045;
      rootRef.current.scale.setScalar(scrollScale * hoverScale * zoomCurrentRef.current);
    }

    // L1 磁吸倾斜与左键拖拽自由旋转叠加
    if (corePivotRef.current) {
      const magnet = (0.14 + hoverLevelRef.current * 0.34) * (reduced ? 0.4 : 1);
      const targetRotX = -state.pointer.y * magnet + dragOffsetRef.current.x;
      const targetRotY = state.pointer.x * magnet + dragOffsetRef.current.y;
      corePivotRef.current.rotation.x += (targetRotX - corePivotRef.current.rotation.x) * damp;
      corePivotRef.current.rotation.y += (targetRotY - corePivotRef.current.rotation.y) * damp;
    }

    if (coreMeshRef.current) {
      const spin = (0.24 + hoverLevelRef.current * 0.25 + boostRef.current * 0.65) * motionScale;
      coreMeshRef.current.rotation.y += delta * spin;
      coreMeshRef.current.rotation.x += delta * spin * 0.42;
      coreMeshRef.current.scale.setScalar(morphScaleRef.current);
    }

    // L2 双层精密钛金陀螺环反向匀速陀螺旋转 + 交互加速
    const gyroMult = (1 + hoverLevelRef.current * 0.65 + boostRef.current * 1.6) * motionScale;
    if (ringARef.current) {
      ringARef.current.rotation.z += delta * 0.34 * gyroMult;
      ringARef.current.rotation.y += delta * 0.18 * gyroMult;
    }
    if (ringBRef.current) {
      ringBRef.current.rotation.z -= delta * 0.28 * gyroMult;
      ringBRef.current.rotation.x -= delta * 0.16 * gyroMult;
    }

    // L3 全息刻度环缓慢扫描
    if (calibrationRef.current) {
      calibrationRef.current.rotation.y -= delta * 0.11 * (1 + boostRef.current * 0.8) * motionScale;
    }

    // 更新着色器统一变量
    coreMaterial.uniforms.uTime.value = elapsed;
    coreMaterial.uniforms.uHover.value = hoverLevelRef.current;
    coreMaterial.uniforms.uRipple.value = rippleRef.current;
    coreMaterial.uniforms.uRippleOrigin.value.copy(rippleOriginRef.current);
    coreMaterial.uniforms.uVariant.value = coreVariant;
    coreMaterial.uniforms.uMorphFlash.value = morphFlashRef.current;

    haloMaterial.uniforms.uHover.value = hoverLevelRef.current;
    haloMaterial.uniforms.uRipple.value = rippleRef.current;

    accretionMaterial.uniforms.uTime.value = elapsed;
    accretionMaterial.uniforms.uRipple.value = rippleRef.current;
    accretionMaterial.uniforms.uHover.value = hoverLevelRef.current;
    accretionMaterial.uniforms.uPixelRatio.value = Math.min(state.gl.getPixelRatio(), 2);
  });

  const activeGeometry = variantGeometries[coreVariant];

  return (
    <group ref={rootRef} position={[0, 0.15, 0]}>
      {/* L1：自定义 GLSL 液态能量棱镜核 + 外日冕辉光壳 */}
      <group ref={corePivotRef}>
        <mesh
          ref={coreMeshRef}
          geometry={activeGeometry}
          material={coreMaterial}
          onPointerOver={handlePointerOver}
          onPointerOut={handlePointerOut}
          onPointerDown={handlePointerDown}
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
        />
        <mesh material={haloMaterial} scale={1.24}>
          <icosahedronGeometry args={[1.38, 3]} />
        </mesh>
      </group>

      {/* L2：双层精密钛金陀螺环 */}
      <group ref={ringARef} rotation={[0.58, 0.24, 0.32]}>
        <mesh>
          <torusGeometry args={[1.92, 0.032, 20, 96]} />
          <meshStandardMaterial color="#8fa8c8" metalness={0.92} roughness={0.22} />
        </mesh>
        <mesh>
          <torusGeometry args={[1.86, 0.009, 12, 96]} />
          <meshBasicMaterial color={[0.32, 1.55, 1.32]} toneMapped={false} />
        </mesh>
        {[0, 1, 2, 3].map((idx) => {
          const a = (idx * Math.PI) / 2;
          return (
            <mesh key={idx} position={[Math.cos(a) * 1.92, Math.sin(a) * 1.92, 0]} rotation={[0, 0, a]}>
              <boxGeometry args={[0.11, 0.055, 0.068]} />
              <meshStandardMaterial
                color="#b8d0ee"
                metalness={0.95}
                roughness={0.18}
                emissive="#38F8D4"
                emissiveIntensity={0.55}
              />
            </mesh>
          );
        })}
      </group>

      <group ref={ringBRef} rotation={[-0.78, -0.45, 0.64]}>
        <mesh>
          <torusGeometry args={[2.22, 0.026, 18, 108]} />
          <meshStandardMaterial color="#6e86b0" metalness={0.94} roughness={0.2} />
        </mesh>
        <mesh>
          <torusGeometry args={[2.27, 0.008, 12, 108]} />
          <meshBasicMaterial color={[0.52, 0.88, 1.72]} toneMapped={false} />
        </mesh>
        {[0, 1, 2, 3].map((idx) => {
          const a = (idx * Math.PI) / 2 + Math.PI / 4;
          return (
            <mesh key={idx} position={[Math.cos(a) * 2.22, Math.sin(a) * 2.22, 0]}>
              <octahedronGeometry args={[0.052, 0]} />
              <meshBasicMaterial color={[0.85, 0.68, 1.65]} toneMapped={false} />
            </mesh>
          );
        })}
      </group>

      {/* L3：全息轨道刻度环（72 道精密圆周刻度 + 扫描弧段） */}
      <group ref={calibrationRef} rotation={[0.38, 0, -0.18]}>
        <instancedMesh ref={ticksRef} args={[undefined, undefined, 72]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial transparent opacity={0.78} blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
        </instancedMesh>
        <lineSegments geometry={scanArcGeometry}>
          <lineBasicMaterial
            color="#5be8ce"
            transparent
            opacity={0.48}
            blending={AdditiveBlending}
            depthWrite={false}
          />
        </lineSegments>
      </group>

      {/* L4：倾斜赤道面轨道粒子星环 */}
      <group rotation={[0.34, 0.12, -0.22]}>
        <points geometry={accretionGeometry} material={accretionMaterial} />
      </group>
    </group>
  );
}
