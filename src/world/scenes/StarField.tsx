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
  high: 2200,
  medium: 1350,
  low: 720,
};

const NEBULA_COUNTS: Record<QualityTier, number> = {
  high: 140,
  medium: 90,
  low: 48,
};

// 深邃高端星野配色：铂金冰白为主，克制点缀暖香槟金与深空靛紫
const STAR_PALETTE = ["#EDF4FF", "#D5E1F8", "#F2C98A", "#E5B472", "#7C7AFF"] as const;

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

    // 极其缓慢优雅的深空微漂移
    float drift = uTime * (0.025 + aDepth * 0.032);
    pos.x += sin(drift + aPhase * 6.2831) * 0.16 * aDepth;
    pos.y += cos(drift * 0.8 + aPhase * 7.5) * 0.12 * aDepth;

    // 沿 Z 轴平滑纵深穿梭并在区间内无缝回绕
    float zTravel = uScroll * (7.2 + aDepth * 9.0);
    float zSpan = 52.0;
    float zMin = -40.0;
    pos.z = mod(pos.z + zTravel - zMin, zSpan) + zMin;

    // 滚动加速时的细腻星芒微拉伸
    float stretchAmt = clamp(abs(uStretch) * (0.95 + aDepth * 1.45), 0.0, 2.0);
    pos.y -= uStretch * (0.28 + aDepth * 0.62);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 1.5);

    float twinkle = 0.68 + 0.32 * sin(uTime * (0.85 + aDepth * 1.15) + aPhase * 6.2831);
    float nearFade = smoothstep(2.2, 8.0, dist);
    float farFade = 1.0 - smoothstep(30.0, 50.0, dist);

    // 中心视域柔和降权，让中央黑曜石雕塑拥有纯粹呼吸留白
    float centerDist = length(pos.xy);
    float stageClear = smoothstep(2.4, 7.2, centerDist);

    vColor = aColor;
    vAlpha = twinkle * nearFade * farFade * (0.32 + 0.68 * stageClear);
    vStretch = stretchAmt;
    vSparkle = step(0.88, fract(aPhase * 17.31));

    float baseSize = aSize * uPixelRatio * (118.0 / dist);
    gl_PointSize = clamp(baseSize * (1.0 + stretchAmt * 0.35), 0.9, 8.2);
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

    // 滚动时沿纵向形成细腻星轨感
    vec2 stretched = vec2(uv.x * (1.0 + vStretch * 0.78), uv.y / (1.0 + vStretch * 0.48));
    float d = length(stretched);
    if (d > 0.5) discard;

    // 锐利针尖星核 + 极柔和微晕
    float core = exp(-d * d * 42.0);
    float halo = pow(max(1.0 - d * 2.0, 0.0), 3.4) * 0.34;

    // 极少数远景亮星附加细微十字光学星芒
    float crossX = exp(-abs(stretched.y) * 38.0) * exp(-abs(stretched.x) * 8.0);
    float crossY = exp(-abs(stretched.x) * 38.0) * exp(-abs(stretched.y) * 8.0);
    float glint = (crossX + crossY) * 0.28 * vSparkle;

    float lum = core * 1.05 + halo + glint;
    vec3 color = mix(vColor, vec3(0.97, 0.98, 1.0), core * 0.48);

    float alpha = clamp(lum * vAlpha, 0.0, 0.92);
    gl_FragColor = vec4(color * (0.82 + core * 0.38), alpha);
  }
`;

const NEBULA_VERTEX_SHADER = /* glsl */ `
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
    float wave = sin(uTime * 0.18 + pos.x * 0.12 + aPhase * 6.2831);
    pos.y += wave * 0.48 - uScroll * 1.1;
    pos.x += cos(uTime * 0.14 + aPhase * 4.5) * 0.35;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 6.0);

    vColor = aColor;
    vAlpha = (0.022 + 0.012 * sin(uTime * 0.38 + aPhase * 8.0)) * smoothstep(9.0, 20.0, dist);

    gl_PointSize = clamp(aSize * uPixelRatio * (520.0 / dist), 36.0, 170.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const NEBULA_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float radial = max(1.0 - d * 2.0, 0.0);
    float falloff = radial * radial * radial * radial;
    gl_FragColor = vec4(vColor, clamp(falloff * vAlpha, 0.0, 0.065));
  }
`;

const MERIDIAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;

  varying float vRadial;
  varying float vAzimuth;

  void main() {
    vec3 pos = position;
    float r = length(pos.xz);

    // 极微弱的远景空间经纬呼吸起伏
    float wave = sin(r * 0.35 - uTime * 0.42) * 0.045 * smoothstep(5.0, 18.0, r);
    pos.y += wave;

    vRadial = r;
    vAzimuth = atan(pos.z, pos.x);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const MERIDIAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;

  varying float vRadial;
  varying float vAzimuth;

  void main() {
    float innerFade = smoothstep(5.8, 10.5, vRadial);
    float outerFade = 1.0 - smoothstep(18.0, 30.0, vRadial);
    float sweep = 0.65 + 0.35 * sin(vRadial * 0.45 - uTime * 0.65 + vAzimuth * 0.5);

    // 克制的暗香槟金向深空钴靛过渡，绝不抢夺主体雕塑视线
    vec3 antiqueGold = vec3(0.78, 0.63, 0.42);
    vec3 deepIndigo = vec3(0.36, 0.38, 0.78);

    float grad = clamp((vRadial - 6.5) / 19.0, 0.0, 1.0);
    vec3 color = mix(antiqueGold, deepIndigo, smoothstep(0.15, 0.9, grad));

    float alpha = innerFade * outerFade * (0.045 + sweep * 0.042) * (0.88 + uScroll * 0.25);
    gl_FragColor = vec4(color * 0.85, clamp(alpha, 0.0, 0.11));
  }
`;

/**
 * 确定性伪随机数生成器，确保星野构图稳定且疏密自然。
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
 * 按高级冷暖权重挑选星点色相：铂金冰白占主导，暖香槟金与深空靛紫克制呼应。
 */
function pickStarColor(rand: () => number, target: Color): void {
  const r = rand();
  if (r < 0.42) target.set(STAR_PALETTE[0]);
  else if (r < 0.64) target.set(STAR_PALETTE[1]);
  else if (r < 0.79) target.set(STAR_PALETTE[2]);
  else if (r < 0.88) target.set(STAR_PALETTE[3]);
  else target.set(STAR_PALETTE[4]);
}

/**
 * 生成深邃纯净的多层次星野几何体，保留中央雕塑四周的电影级负空间。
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
    const isGalacticPlane = i % 3 === 0;
    const angle = rand() * Math.PI * 2;
    const radius = isGalacticPlane ? 8.5 + Math.pow(rand(), 0.7) * 28 : 7.0 + Math.pow(rand(), 0.62) * 34;
    const spreadY = isGalacticPlane ? (rand() - 0.5) * 7.5 : (rand() - 0.5) * 26;

    const x = Math.cos(angle) * radius;
    const tilt = x * 0.22;
    const y = spreadY + tilt * (isGalacticPlane ? 1 : 0.28);
    const z = -38 + rand() * 48;

    // 避免星点出现在近景中央核心正前方
    const safeX = Math.abs(x) < 4.8 && Math.abs(y) < 3.8 && z > -5 ? (x < 0 ? -5.4 : 5.4) : x;

    positions[i * 3] = safeX;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    pickStarColor(rand, tempColor);
    colors[i * 3] = tempColor.r;
    colors[i * 3 + 1] = tempColor.g;
    colors[i * 3 + 2] = tempColor.b;

    // 90% 为极细微尘星，仅少量远景主星具有较高星等
    const magnitude = Math.pow(rand(), 3.4);
    sizes[i] = 0.42 + magnitude * 1.45;
    phases[i] = rand();
    depths[i] = 0.18 + rand() * 0.82;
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
 * 生成远景深空星云微光薄雾（仅使用极克制的深靛紫与暗琥珀金，衬托 #04060B 宇宙纵深）。
 */
function buildNebulaGeometry(count: number): BufferGeometry {
  const rand = createSeededRandom(909017);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const tempColor = new Color();

  for (let i = 0; i < count; i += 1) {
    const band = i % 2 === 0 ? 1 : -1;
    const t = rand() * 2 - 1;
    const x = t * 26 + (rand() - 0.5) * 4.5;
    const y = band * (4.2 + Math.sin(t * 1.9) * 2.6) + (rand() - 0.5) * 3.8;
    const z = -19 - rand() * 16;

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    const pick = rand();
    if (pick < 0.68) tempColor.set("#49489E");
    else if (pick < 0.88) tempColor.set("#6D68FF");
    else tempColor.set("#A68252");

    colors[i * 3] = tempColor.r;
    colors[i * 3 + 1] = tempColor.g;
    colors[i * 3 + 2] = tempColor.b;

    sizes[i] = 3.2 + rand() * 4.8;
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
 * 生成远景极克制的断续空间经纬微弧，摒弃厚重闭合网格，保持深空通透秩序感。
 */
function buildCelestialMeridianGeometry(): BufferGeometry {
  const vertices: number[] = [];

  // 5 圈非对称断续大半径经纬弧（留出大片留白）
  const arcBands: Array<{ radius: number; arcs: Array<[number, number]> }> = [
    { radius: 7.4, arcs: [[0.25, 1.35], [3.35, 4.55]] },
    { radius: 11.2, arcs: [[1.1, 2.55], [4.2, 5.45]] },
    { radius: 15.6, arcs: [[0.0, 1.2], [2.45, 3.75], [4.95, 5.9]] },
    { radius: 20.5, arcs: [[0.7, 2.1], [3.6, 5.05]] },
    { radius: 25.8, arcs: [[1.6, 2.9], [4.8, 6.05]] },
  ];

  for (const band of arcBands) {
    const wellY = -1.6 / (1 + band.radius * 0.22);
    for (const [start, end] of band.arcs) {
      const segments = 28;
      for (let i = 0; i < segments; i += 1) {
        const a0 = start + (i / segments) * (end - start);
        const a1 = start + ((i + 1) / segments) * (end - start);
        vertices.push(
          Math.cos(a0) * band.radius,
          wellY,
          Math.sin(a0) * band.radius,
          Math.cos(a1) * band.radius,
          wellY,
          Math.sin(a1) * band.radius,
        );
      }
    }
  }

  // 8 道稀疏远景径向星图刻线（仅分布于远端空间区间）
  const rays = 8;
  const steps = 10;
  for (let m = 0; m < rays; m += 1) {
    const angle = (m / rays) * Math.PI * 2 + 0.32;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const rStart = m % 2 === 0 ? 8.2 : 11.5;
    const rEnd = m % 2 === 0 ? 24.0 : 27.5;
    for (let step = 0; step < steps; step += 1) {
      const r0 = rStart + (step / steps) * (rEnd - rStart);
      const r1 = rStart + ((step + 1) / steps) * (rEnd - rStart);
      const y0 = -1.6 / (1 + r0 * 0.22);
      const y1 = -1.6 / (1 + r1 * 0.22);
      vertices.push(cosA * r0, y0, sinA * r0, cosA * r1, y1, sinA * r1);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(vertices), 3));
  return geometry;
}

/**
 * 深邃宇宙背景层：纯净铂白/暖金/淡靛细密星野、远景深空星云薄雾与极克制的空间经纬微弧。
 */
export function StarField() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const reduced = useReducedMotion();

  const rootRef = useRef<Group>(null);
  const meridianRef = useRef<Group>(null);
  const smoothScrollRef = useRef(0);
  const smoothVelocityRef = useRef(0);

  const starCount = STAR_COUNTS[tier];
  const nebulaCount = NEBULA_COUNTS[tier];

  const starGeometry = useMemo(() => buildStarGeometry(starCount), [starCount]);
  const nebulaGeometry = useMemo(() => buildNebulaGeometry(nebulaCount), [nebulaCount]);
  const meridianGeometry = useMemo(() => buildCelestialMeridianGeometry(), []);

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

  const nebulaMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: NEBULA_VERTEX_SHADER,
        fragmentShader: NEBULA_FRAGMENT_SHADER,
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

  const meridianMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: MERIDIAN_VERTEX_SHADER,
        fragmentShader: MERIDIAN_FRAGMENT_SHADER,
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
  useEffect(() => () => nebulaGeometry.dispose(), [nebulaGeometry]);
  useEffect(() => () => meridianGeometry.dispose(), [meridianGeometry]);
  useEffect(
    () => () => {
      starMaterial.dispose();
      nebulaMaterial.dispose();
      meridianMaterial.dispose();
    },
    [starMaterial, nebulaMaterial, meridianMaterial],
  );

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const timeScale = reduced ? 0.25 : 1;
    const damp = 1 - Math.exp(-8 * delta);
    const scrollDamp = 1 - Math.exp(-16 * delta);
    const velDamp = 1 - Math.exp(-10 * delta);

    smoothScrollRef.current += (worldScroll.progress - smoothScrollRef.current) * scrollDamp;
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

    nebulaMaterial.uniforms.uTime.value = elapsed;
    nebulaMaterial.uniforms.uScroll.value = smoothScrollRef.current;
    nebulaMaterial.uniforms.uPixelRatio.value = pixelRatio;

    meridianMaterial.uniforms.uTime.value = elapsed;
    meridianMaterial.uniforms.uScroll.value = smoothScrollRef.current;

    if (rootRef.current) {
      const parallaxScale = reduced ? 0.025 : 0.075;
      const targetRotY = -state.pointer.x * parallaxScale + smoothScrollRef.current * 0.12;
      const targetRotX = state.pointer.y * parallaxScale * 0.68;
      rootRef.current.rotation.y += (targetRotY - rootRef.current.rotation.y) * damp;
      rootRef.current.rotation.x += (targetRotX - rootRef.current.rotation.x) * damp;
    }

    if (meridianRef.current) {
      meridianRef.current.rotation.y = elapsed * 0.018;
      meridianRef.current.position.y = -4.25 + smoothScrollRef.current * 0.78;
      meridianRef.current.position.z = -5.4 + smoothScrollRef.current * 1.4;
    }
  });

  return (
    <group ref={rootRef}>
      <points geometry={starGeometry} material={starMaterial} frustumCulled={false} />
      <points geometry={nebulaGeometry} material={nebulaMaterial} frustumCulled={false} />
      <group ref={meridianRef} position={[0, -4.25, -5.4]} rotation={[0.16, 0, 0]}>
        <lineSegments geometry={meridianGeometry} material={meridianMaterial} />
      </group>
    </group>
  );
}
