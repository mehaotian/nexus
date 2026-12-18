import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  ShaderMaterial,
} from "three";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { worldScroll } from "../../core/scroll/scrollState";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { QualityTier } from "../../types/nexus";

const STAR_COUNTS: Record<QualityTier, number> = {
  high: 2400,
  medium: 1400,
  low: 700,
};

const AURORA_COUNTS: Record<QualityTier, number> = {
  high: 260,
  medium: 150,
  low: 80,
};

const STAR_PALETTE = ["#38F8D4", "#5D8BFF", "#E6F4FF", "#B884FF"] as const;

const STAR_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  uniform float uStretch;
  uniform float uPixelRatio;

  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aDepth;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vStretch;
  varying float vSparkle;

  void main() {
    vec3 pos = position;

    // 缓慢深空漂移与滚动纵深穿梭
    float drift = uTime * (0.04 + aDepth * 0.05);
    pos.x += sin(drift + aPhase) * 0.22 * aDepth;
    pos.y += cos(drift * 0.8 + aPhase * 1.3) * 0.18 * aDepth;

    // 沿 Z 轴推进并在深空区间内无缝回绕
    float zTravel = uScroll * (7.5 + aDepth * 9.5);
    float zSpan = 48.0;
    float zMin = -36.0;
    pos.z = mod(pos.z + zTravel - zMin, zSpan) + zMin;

    // 滚动加速时产生轻微星芒拉伸
    float stretchAmt = clamp(abs(uStretch) * (1.2 + aDepth * 1.8), 0.0, 2.4);
    pos.y -= uStretch * (0.35 + aDepth * 0.75);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 1.2);

    float twinkle = 0.72 + 0.28 * sin(uTime * (1.3 + aDepth * 1.7) + aPhase * 6.2831);
    float nearFade = smoothstep(1.5, 6.5, dist);
    float farFade = 1.0 - smoothstep(28.0, 46.0, dist);

    vColor = aColor;
    vAlpha = twinkle * nearFade * farFade;
    vStretch = stretchAmt;
    vSparkle = step(0.76, fract(aPhase * 13.37));

    float baseSize = aSize * uPixelRatio * (165.0 / dist);
    gl_PointSize = clamp(baseSize * (1.0 + stretchAmt * 0.42), 1.2, 22.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStretch;
  varying float vSparkle;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);

    // 滚动速度快时沿纵向轻微拉长星点形成速度星芒
    vec2 stretched = vec2(uv.x * (1.0 + vStretch * 0.85), uv.y / (1.0 + vStretch * 0.55));
    float d = length(stretched);
    if (d > 0.5) discard;

    float core = exp(-d * d * 24.0);
    float halo = pow(max(1.0 - d * 2.0, 0.0), 2.4) * 0.58;

    // 亮星附加细微十字衍射星芒
    float crossX = exp(-abs(stretched.y) * 28.0) * exp(-abs(stretched.x) * 6.5);
    float crossY = exp(-abs(stretched.x) * 28.0) * exp(-abs(stretched.y) * 6.5);
    float glint = (crossX + crossY) * 0.35 * vSparkle;

    float lum = core * 1.15 + halo + glint;
    vec3 color = mix(vColor, vec3(0.95, 0.99, 1.0), core * 0.55);

    float alpha = clamp(lum * vAlpha, 0.0, 1.0);
    gl_FragColor = vec4(color * (0.95 + core * 0.55), alpha);
  }
`;

const AURORA_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  uniform float uPixelRatio;

  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    float wave = sin(uTime * 0.32 + pos.x * 0.16 + aPhase * 6.2831);
    pos.y += wave * 0.65 - uScroll * 1.4;
    pos.x += cos(uTime * 0.22 + aPhase * 4.0) * 0.45;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 4.0);

    vColor = aColor;
    vAlpha = (0.042 + 0.024 * sin(uTime * 0.55 + aPhase * 9.0)) * smoothstep(6.0, 15.0, dist);

    gl_PointSize = clamp(aSize * uPixelRatio * (440.0 / dist), 28.0, 140.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const AURORA_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float radial = max(1.0 - d * 2.0, 0.0);
    float falloff = radial * radial * radial;
    gl_FragColor = vec4(vColor, clamp(falloff * vAlpha, 0.0, 0.14));
  }
`;

const GRID_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;

  varying vec3 vLocalPos;
  varying float vRadial;

  void main() {
    vec3 pos = position;
    float r = length(pos.xz);

    // 随时间轻柔起伏的引力势场波纹
    float ripple = sin(r * 0.55 - uTime * 0.85) * 0.08 * smoothstep(2.0, 12.0, r);
    pos.y += ripple;

    vLocalPos = pos;
    vRadial = r;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const GRID_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;

  varying vec3 vLocalPos;
  varying float vRadial;

  void main() {
    float innerFade = smoothstep(2.2, 5.2, vRadial);
    float outerFade = 1.0 - smoothstep(14.0, 26.0, vRadial);
    float pulse = 0.55 + 0.45 * sin(vRadial * 0.72 - uTime * 1.15);

    vec3 cyan = vec3(0.22, 0.97, 0.83);
    vec3 blue = vec3(0.36, 0.55, 1.0);
    vec3 violet = vec3(0.72, 0.52, 1.0);

    float grad = clamp((vRadial - 3.0) / 18.0, 0.0, 1.0);
    vec3 color = mix(cyan, blue, grad);
    color = mix(color, violet, smoothstep(0.55, 1.0, grad) * 0.45);

    float alpha = innerFade * outerFade * (0.11 + pulse * 0.12) * (0.85 + uScroll * 0.35);
    gl_FragColor = vec4(color * (0.9 + pulse * 0.35), clamp(alpha, 0.0, 0.35));
  }
`;

/**
 * 确定性伪随机数生成器，保证星场分布稳定且艺术均衡。
 */
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 按配色权重挑选深空星点颜色。
 */
function pickStarColor(rand: () => number, target: Color): void {
  const r = rand();
  if (r < 0.28) target.set(STAR_PALETTE[0]);
  else if (r < 0.54) target.set(STAR_PALETTE[1]);
  else if (r < 0.9) target.set(STAR_PALETTE[2]);
  else target.set(STAR_PALETTE[3]);
}

/**
 * 生成多层次深空星尘几何体，在中心主舞台留出通透视域。
 */
function buildStarGeometry(count: number): BufferGeometry {
  const rand = createSeededRandom(20261218);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const depths = new Float32Array(count);
  const tempColor = new Color();

  for (let i = 0; i < count; i += 1) {
    const isBand = i % 3 === 0;
    const angle = rand() * Math.PI * 2;
    const radius = isBand ? 7.5 + Math.pow(rand(), 0.72) * 26 : 6.0 + Math.pow(rand(), 0.65) * 32;
    const spreadY = isBand ? (rand() - 0.5) * 8.5 : (rand() - 0.5) * 24;

    const x = Math.cos(angle) * radius;
    const tilt = x * 0.24;
    const y = spreadY + tilt * (isBand ? 1 : 0.3);
    const z = -34 + rand() * 45;

    // 避开相机正前方近距离区域，防止巨型星点遮挡核心
    const safeX = Math.abs(x) < 3.6 && Math.abs(y) < 2.8 && z > -2 ? (x < 0 ? -4.2 : 4.2) : x;

    positions[i * 3] = safeX;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    pickStarColor(rand, tempColor);
    colors[i * 3] = tempColor.r;
    colors[i * 3 + 1] = tempColor.g;
    colors[i * 3 + 2] = tempColor.b;

    const magnitude = Math.pow(rand(), 2.6);
    sizes[i] = 0.55 + magnitude * 2.15;
    phases[i] = rand();
    depths[i] = 0.2 + rand() * 0.8;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new BufferAttribute(phases, 1));
  geometry.setAttribute("aDepth", new BufferAttribute(depths, 1));
  return geometry;
}

/**
 * 生成远景极光微粒带几何体，为深空背景增添大气层感。
 */
function buildAuroraGeometry(count: number): BufferGeometry {
  const rand = createSeededRandom(909017);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const tempColor = new Color();

  for (let i = 0; i < count; i += 1) {
    const ribbon = i % 2 === 0 ? 1 : -1;
    const t = rand() * 2 - 1;
    const x = t * 22 + (rand() - 0.5) * 3.5;
    const y = ribbon * (2.6 + Math.sin(t * 2.4) * 2.4) + (rand() - 0.5) * 3.2;
    const z = -14 - rand() * 14;

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    const pick = rand();
    if (pick < 0.42) tempColor.set("#38F8D4");
    else if (pick < 0.78) tempColor.set("#5D8BFF");
    else tempColor.set("#B884FF");

    colors[i * 3] = tempColor.r;
    colors[i * 3 + 1] = tempColor.g;
    colors[i * 3 + 2] = tempColor.b;

    sizes[i] = 2.6 + rand() * 4.4;
    phases[i] = rand();
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new BufferAttribute(phases, 1));
  return geometry;
}

/**
 * 生成底部空间引力弧线网格（同心引力环与径向经线）。
 */
function buildGravityGridGeometry(): BufferGeometry {
  const vertices: number[] = [];
  const rings = 9;
  const segments = 72;

  for (let rIdx = 0; rIdx < rings; rIdx += 1) {
    const radius = 3.2 + rIdx * 2.6;
    const wellY = -2.2 / (1 + radius * 0.24);
    for (let s = 0; s < segments; s += 1) {
      const a0 = (s / segments) * Math.PI * 2;
      const a1 = ((s + 1) / segments) * Math.PI * 2;
      vertices.push(
        Math.cos(a0) * radius,
        wellY,
        Math.sin(a0) * radius,
        Math.cos(a1) * radius,
        wellY,
        Math.sin(a1) * radius,
      );
    }
  }

  const meridians = 24;
  const radialSteps = 18;
  for (let m = 0; m < meridians; m += 1) {
    const angle = (m / meridians) * Math.PI * 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    for (let step = 0; step < radialSteps; step += 1) {
      const r0 = 3.0 + (step / radialSteps) * 21.5;
      const r1 = 3.0 + ((step + 1) / radialSteps) * 21.5;
      const y0 = -2.2 / (1 + r0 * 0.24);
      const y1 = -2.2 / (1 + r1 * 0.24);
      vertices.push(cosA * r0, y0, sinA * r0, cosA * r1, y1, sinA * r1);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(vertices), 3));
  return geometry;
}

/**
 * 深空星际尘埃、远景极光微粒层与底部引力弧线基准场。
 */
export function StarField() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const reduced = useReducedMotion();

  const rootRef = useRef<Group>(null);
  const gridRef = useRef<Group>(null);
  const smoothScrollRef = useRef(0);
  const smoothVelocityRef = useRef(0);

  const starCount = STAR_COUNTS[tier];
  const auroraCount = AURORA_COUNTS[tier];

  const starGeometry = useMemo(() => buildStarGeometry(starCount), [starCount]);
  const auroraGeometry = useMemo(() => buildAuroraGeometry(auroraCount), [auroraCount]);
  const gridGeometry = useMemo(() => buildGravityGridGeometry(), []);

  const starMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: STAR_VERTEX_SHADER,
        fragmentShader: STAR_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uScroll: { value: 0 },
          uStretch: { value: 0 },
          uPixelRatio: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );

  const auroraMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: AURORA_VERTEX_SHADER,
        fragmentShader: AURORA_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uScroll: { value: 0 },
          uPixelRatio: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );

  const gridMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: GRID_VERTEX_SHADER,
        fragmentShader: GRID_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uScroll: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => () => starGeometry.dispose(), [starGeometry]);
  useEffect(() => () => auroraGeometry.dispose(), [auroraGeometry]);
  useEffect(() => () => gridGeometry.dispose(), [gridGeometry]);
  useEffect(
    () => () => {
      starMaterial.dispose();
      auroraMaterial.dispose();
      gridMaterial.dispose();
    },
    [starMaterial, auroraMaterial, gridMaterial],
  );

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const timeScale = reduced ? 0.25 : 1;
    const damp = 1 - Math.exp(-6.5 * delta);
    const velDamp = 1 - Math.exp(-8.5 * delta);

    smoothScrollRef.current += (worldScroll.progress - smoothScrollRef.current) * damp;
    const targetVelocity = reduced ? 0 : worldScroll.velocity * 42;
    smoothVelocityRef.current += (targetVelocity - smoothVelocityRef.current) * velDamp;
    // 滚动停下后自然衰减瞬时速度残余
    worldScroll.velocity *= Math.exp(-10 * delta);

    const elapsed = state.clock.elapsedTime * timeScale;
    const pixelRatio = Math.min(state.gl.getPixelRatio(), 2);

    starMaterial.uniforms.uTime.value = elapsed;
    starMaterial.uniforms.uScroll.value = smoothScrollRef.current;
    starMaterial.uniforms.uStretch.value = smoothVelocityRef.current;
    starMaterial.uniforms.uPixelRatio.value = pixelRatio;

    auroraMaterial.uniforms.uTime.value = elapsed;
    auroraMaterial.uniforms.uScroll.value = smoothScrollRef.current;
    auroraMaterial.uniforms.uPixelRatio.value = pixelRatio;

    gridMaterial.uniforms.uTime.value = elapsed;
    gridMaterial.uniforms.uScroll.value = smoothScrollRef.current;

    if (rootRef.current) {
      const parallaxScale = reduced ? 0.025 : 0.085;
      const targetRotY = -state.pointer.x * parallaxScale + smoothScrollRef.current * 0.14;
      const targetRotX = state.pointer.y * parallaxScale * 0.72;
      rootRef.current.rotation.y += (targetRotY - rootRef.current.rotation.y) * damp;
      rootRef.current.rotation.x += (targetRotX - rootRef.current.rotation.x) * damp;
    }

    if (gridRef.current) {
      gridRef.current.rotation.y = elapsed * 0.032;
      gridRef.current.position.y = -3.65 + smoothScrollRef.current * 0.85;
      gridRef.current.position.z = -3.2 + smoothScrollRef.current * 1.6;
    }
  });

  return (
    <group ref={rootRef}>
      <points geometry={starGeometry} material={starMaterial} frustumCulled={false} />
      <points geometry={auroraGeometry} material={auroraMaterial} frustumCulled={false} />
      <group ref={gridRef} position={[0, -3.65, -3.2]} rotation={[0.14, 0, 0]}>
        <lineSegments geometry={gridGeometry} material={gridMaterial} />
      </group>
    </group>
  );
}
