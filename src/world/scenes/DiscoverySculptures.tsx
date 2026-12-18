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
  MeshStandardMaterial,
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
  high: 420,
  medium: 260,
  low: 150,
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
    // 使用时间积分相位 uPhase，彻底避免悬停倍率变化时发生瞬时相位跳变与高速闪烁
    float spin = uPhase * (0.72 + (1.0 - aRadius) * 0.88);
    float theta = aAngle + spin;
    float r = aRadius * (1.0 + uHover * 0.1);
    vec3 pos = vec3(cos(theta) * r, aHeight, sin(theta) * r);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 1.2);

    vColor = aColor * (1.0 + uHover * 0.42);
    vAlpha = 0.72 + 0.28 * sin(uPhase * 2.1 + aAngle * 5.0);

    gl_PointSize = clamp(aSize * uPixelRatio * (108.0 / dist), 1.6, 18.0);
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
    float glow = exp(-d * d * 20.0);
    gl_FragColor = vec4(vColor * 1.18, clamp(glow * vAlpha, 0.0, 1.0));
  }
`;

const FLUID_VERTEX_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying float vWave;

  void main() {
    vec3 p = position;
    vec3 n = normalize(normal);
    float w1 = sin(p.x * 4.5 + uPhase * 1.65) * cos(p.y * 4.2 - uPhase * 1.32);
    float w2 = cos(p.z * 5.2 + uPhase * 1.48 + w1 * 1.2);
    float wave = w1 * 0.58 + w2 * 0.42;
    vec3 displaced = p + n * wave * (0.08 + uHover * 0.042);

    vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * n);
    vWave = wave;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FLUID_FRAGMENT_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying float vWave;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.2);

    vec3 deep = vec3(0.05, 0.11, 0.28);
    vec3 blue = vec3(0.36, 0.55, 1.0);
    vec3 cyan = vec3(0.22, 0.97, 0.83);
    vec3 pearl = vec3(0.88, 0.96, 1.0);

    float shift = 0.5 + 0.5 * sin(vWave * 3.8 + (1.0 - ndotv) * 5.4 + uPhase * 1.1);
    float swirl = 0.5 + 0.5 * sin(vWorldPos.x * 7.5 + cos(vWorldPos.y * 7.0 - uPhase * 1.3) * 2.2);
    vec3 irid = mix(blue, cyan, shift);
    irid = mix(irid, vec3(0.72, 0.52, 1.0), swirl * 0.32);
    vec3 col = mix(deep, irid, 0.42 + fresnel * 0.85);
    col += cyan * pow(swirl, 5.0) * 0.38;
    col += pearl * pow(fresnel, 2.4) * (0.85 + uHover * 0.55);
    col *= 1.0 + uHover * 0.32;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const PRISM_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vLocalPos = position;
    vWorldPos = worldPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const PRISM_FRAGMENT_SHADER = /* glsl */ `
  uniform float uPhase;
  uniform float uHover;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 1.9);

    vec3 L = normalize(vec3(0.6, 0.8, 0.7));
    float spec = pow(max(dot(N, normalize(L + V)), 0.0), 36.0);

    float dispPhase = (1.0 - ndotv) * 7.2 + vLocalPos.y * 4.5 + uPhase * 0.9;
    vec3 spectrum = vec3(
      0.58 + 0.42 * sin(dispPhase),
      0.66 + 0.34 * sin(dispPhase + 2.0),
      0.82 + 0.18 * sin(dispPhase + 4.1)
    );

    vec3 body = mix(vec3(0.14, 0.18, 0.3), vec3(0.88, 0.95, 1.0), 0.32 + fresnel * 0.65);
    vec3 col = body * 0.75 + spectrum * fresnel * (1.05 + uHover * 0.55) + vec3(1.0) * spec * 1.1;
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
 * 01 粒子宇宙雕塑：三旋臂微型星系粒子云与中心奇点核，采用相位积分杜绝悬停闪烁。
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
    const cA = new Color("#38F8D4");
    const cB = new Color("#5A7BFF");
    const cC = new Color("#E6F4FF");
    const temp = new Color();

    for (let i = 0; i < count; i += 1) {
      const arm = i % 3;
      const t = Math.pow(rand(), 0.72);
      const radius = 0.08 + t * 0.64;
      const angle = (arm * Math.PI * 2) / 3 + t * 3.4 + (rand() - 0.5) * 0.55;
      const height = (rand() - 0.5) * (0.14 * (1 - t * 0.65));

      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = height;
      positions[i * 3 + 2] = Math.sin(angle) * radius;

      angles[i] = angle;
      radii[i] = radius;
      heights[i] = height;
      sizes[i] = 0.55 + rand() * 1.1;

      temp.copy(cA).lerp(cB, t);
      if (t < 0.25) temp.lerp(cC, 0.55);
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
    phaseRef.current += delta * speed * (1 + hoverSignal.value * 0.95);

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = hoverSignal.value;
    material.uniforms.uPixelRatio.value = Math.min(state.gl.getPixelRatio(), 2);

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * (0.26 + hoverSignal.value * 0.52) * speed;
    }
  });

  return (
    <group ref={groupRef} rotation={[0.48, 0, 0.22]}>
      <points geometry={geometry} material={material} />
      <mesh>
        <sphereGeometry args={[0.12, 20, 20]} />
        <meshBasicMaterial color={[0.65, 1.75, 1.55]} toneMapped={false} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.66, 0.008, 10, 64]} />
        <meshBasicMaterial color="#38F8D4" transparent opacity={0.4} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * 02 流体实验室雕塑：流动虹彩变形液滴球与伴星微滴。
 */
function FluidSculpture({ tier, reduced, hoverSignal }: SculptureVisualProps) {
  const groupRef = useRef<Group>(null);
  const satARef = useRef<Mesh>(null);
  const satBRef = useRef<Mesh>(null);
  const phaseRef = useRef(0);
  const angleARef = useRef(0);
  const angleBRef = useRef(1.8);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: FLUID_VERTEX_SHADER,
        fragmentShader: FLUID_FRAGMENT_SHADER,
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
    angleARef.current += delta * 1.15 * rate;
    angleBRef.current -= delta * 0.9 * rate;

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = hoverSignal.value;

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * (0.36 + hoverSignal.value * 0.62) * speed;
      groupRef.current.rotation.z = Math.sin(phaseRef.current * 0.7) * 0.16;
    }
    if (satARef.current) {
      const a = angleARef.current;
      satARef.current.position.set(Math.cos(a) * 0.64, Math.sin(a * 1.4) * 0.24, Math.sin(a) * 0.64);
    }
    if (satBRef.current) {
      const b = angleBRef.current;
      satBRef.current.position.set(Math.cos(b) * 0.56, Math.cos(b * 1.3) * 0.32, Math.sin(b) * 0.56);
    }
  });

  return (
    <group ref={groupRef}>
      <mesh material={material}>
        <icosahedronGeometry args={[0.46, tier === "low" ? 2 : 4]} />
      </mesh>
      <mesh ref={satARef}>
        <sphereGeometry args={[0.08, 16, 16]} />
        <meshBasicMaterial color={[0.45, 1.38, 1.55]} toneMapped={false} />
      </mesh>
      <mesh ref={satBRef}>
        <sphereGeometry args={[0.056, 16, 16]} />
        <meshBasicMaterial color={[0.62, 0.92, 1.65]} toneMapped={false} />
      </mesh>
    </group>
  );
}

/**
 * 03 物理游乐场雕塑：弹性碰撞轨道旋转的多面体星簇与约束晶笼。
 */
function PhysicsSculpture({ reduced, hoverSignal }: SculptureVisualProps) {
  const clusterRef = useRef<Group>(null);
  const cageRef = useRef<Mesh>(null);
  const bodiesRef = useRef<Array<Mesh | null>>([]);
  const coreMatRef = useRef<MeshStandardMaterial>(null);
  const phaseRef = useRef(0);

  const orbits = useMemo(
    () => [
      { ax: 0.42, ay: 0.16, az: 0.4, freq: 1.55, phase: 0.0, size: 0.12 },
      { ax: 0.4, ay: -0.32, az: 0.3, freq: 1.85, phase: 1.1, size: 0.105 },
      { ax: 0.32, ay: 0.36, az: 0.38, freq: 1.42, phase: 2.2, size: 0.115 },
      { ax: 0.46, ay: 0.22, az: -0.34, freq: 2.05, phase: 3.3, size: 0.095 },
      { ax: -0.34, ay: 0.34, az: 0.4, freq: 1.68, phase: 4.4, size: 0.115 },
      { ax: 0.38, ay: -0.24, az: -0.42, freq: 1.92, phase: 5.5, size: 0.105 },
    ],
    [],
  );

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = reduced ? 0.25 : 1;
    phaseRef.current += delta * speed * (1 + hoverSignal.value * 0.78);
    const t = phaseRef.current;

    if (clusterRef.current) {
      clusterRef.current.rotation.y += delta * (0.32 + hoverSignal.value * 0.58) * speed;
    }
    if (cageRef.current) {
      cageRef.current.rotation.x -= delta * 0.2 * speed;
      cageRef.current.rotation.y -= delta * 0.16 * speed;
    }
    if (coreMatRef.current) {
      coreMatRef.current.emissiveIntensity = 0.65 + hoverSignal.value * 0.85;
    }

    for (let i = 0; i < orbits.length; i += 1) {
      const body = bodiesRef.current[i];
      if (!body) continue;
      const o = orbits[i];
      const bounce = 0.74 + Math.abs(Math.sin(t * o.freq + o.phase)) * 0.38;
      const a = t * (0.85 + i * 0.12) + o.phase;
      body.position.set(
        Math.cos(a) * o.ax * bounce,
        Math.sin(a * 1.3 + o.phase) * o.ay * bounce,
        Math.sin(a) * o.az * bounce,
      );
      body.rotation.x += delta * (1.1 + i * 0.18) * speed;
      body.rotation.y += delta * (0.85 + i * 0.14) * speed;
    }
  });

  return (
    <group ref={clusterRef}>
      <mesh>
        <dodecahedronGeometry args={[0.2, 0]} />
        <meshStandardMaterial
          ref={coreMatRef}
          color="#4EF2B8"
          metalness={0.85}
          roughness={0.22}
          emissive="#4EF2B8"
          emissiveIntensity={0.65}
        />
      </mesh>
      {orbits.map((o, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            bodiesRef.current[idx] = el;
          }}
        >
          <octahedronGeometry args={[o.size, 0]} />
          <meshStandardMaterial
            color={idx % 2 === 0 ? "#b8f7e0" : "#b89bff"}
            metalness={0.9}
            roughness={0.18}
            emissive={idx % 2 === 0 ? "#4EF2B8" : "#9D7BFF"}
            emissiveIntensity={0.48}
          />
        </mesh>
      ))}
      <mesh ref={cageRef}>
        <icosahedronGeometry args={[0.64, 1]} />
        <meshBasicMaterial color="#4EF2B8" wireframe transparent opacity={0.24} blending={AdditiveBlending} />
      </mesh>
    </group>
  );
}

/**
 * 04 几何生成器雕塑：发光线框嵌套超维环面结。
 */
function GeometrySculpture({ tier, reduced, hoverSignal }: SculptureVisualProps) {
  const innerRef = useRef<Mesh>(null);
  const outerRef = useRef<Mesh>(null);
  const innerMatRef = useRef<MeshStandardMaterial>(null);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = (reduced ? 0.25 : 1) * (1 + hoverSignal.value * 0.9);

    if (innerRef.current) {
      innerRef.current.rotation.y += delta * 0.52 * speed;
      innerRef.current.rotation.x += delta * 0.3 * speed;
    }
    if (outerRef.current) {
      outerRef.current.rotation.y -= delta * 0.35 * speed;
      outerRef.current.rotation.z += delta * 0.24 * speed;
    }
    if (innerMatRef.current) {
      innerMatRef.current.emissiveIntensity = 0.52 + hoverSignal.value * 0.85;
    }
  });

  const low = tier === "low";
  return (
    <group>
      <mesh ref={innerRef}>
        <torusKnotGeometry args={[0.31, 0.09, low ? 56 : 96, low ? 10 : 16, 2, 3]} />
        <meshStandardMaterial
          ref={innerMatRef}
          color="#c7a0ff"
          metalness={0.88}
          roughness={0.2}
          emissive="#B884FF"
          emissiveIntensity={0.52}
        />
      </mesh>
      <mesh ref={outerRef}>
        <torusKnotGeometry args={[0.43, 0.11, low ? 44 : 72, low ? 8 : 12, 3, 2]} />
        <meshBasicMaterial
          color={[0.28, 1.12, 1.02]}
          wireframe
          transparent
          opacity={0.35}
          blending={AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/**
 * 05 材质实验室雕塑：高反光二向色多面棱镜与绕行光点。
 */
function MaterialSculpture({ reduced, hoverSignal }: SculptureVisualProps) {
  const prismRef = useRef<Mesh>(null);
  const orbiterRef = useRef<Group>(null);
  const phaseRef = useRef(0);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: PRISM_VERTEX_SHADER,
        fragmentShader: PRISM_FRAGMENT_SHADER,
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
    const speed = baseSpeed * (1 + hoverSignal.value * 0.85);
    phaseRef.current += delta * baseSpeed * (1 + hoverSignal.value * 0.5);

    material.uniforms.uPhase.value = phaseRef.current;
    material.uniforms.uHover.value = hoverSignal.value;

    if (prismRef.current) {
      prismRef.current.rotation.y += delta * 0.45 * speed;
      prismRef.current.rotation.z = Math.sin(phaseRef.current * 0.8) * 0.14;
    }
    if (orbiterRef.current) {
      orbiterRef.current.rotation.y -= delta * 0.88 * speed;
      orbiterRef.current.rotation.x += delta * 0.42 * speed;
    }
  });

  return (
    <group>
      <mesh ref={prismRef} material={material} scale={[0.8, 1.2, 0.8]}>
        <octahedronGeometry args={[0.46, 0]} />
      </mesh>
      <group ref={orbiterRef}>
        <mesh rotation={[Math.PI / 2, 0.35, 0]}>
          <torusGeometry args={[0.62, 0.007, 10, 64]} />
          <meshBasicMaterial color="#9bb8ff" transparent opacity={0.42} blending={AdditiveBlending} depthWrite={false} />
        </mesh>
        <mesh position={[0.62, 0, 0]}>
          <sphereGeometry args={[0.052, 14, 14]} />
          <meshBasicMaterial color={[1.55, 1.75, 1.9]} toneMapped={false} />
        </mesh>
        <mesh position={[-0.43, 0.36, 0.22]}>
          <sphereGeometry args={[0.045, 14, 14]} />
          <meshBasicMaterial color={[0.45, 1.65, 1.48]} toneMapped={false} />
        </mesh>
        <mesh position={[0.12, -0.42, -0.42]}>
          <sphereGeometry args={[0.045, 14, 14]} />
          <meshBasicMaterial color={[0.92, 0.72, 1.75]} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * 06 声音空间雕塑：律动伸缩的同心频谱光环与环形柱状均衡器。
 */
function AudioSculpture({ reduced, hoverSignal }: SculptureVisualProps) {
  const ringsRef = useRef<Array<Mesh | null>>([]);
  const barsRef = useRef<InstancedMesh>(null);
  const groupRef = useRef<Group>(null);
  const phaseRef = useRef(0);
  const dummy = useMemo(() => new Object3D(), []);

  useEffect(() => {
    const inst = barsRef.current;
    if (!inst) return;
    const c1 = new Color("#6B96FF");
    const c2 = new Color("#F279C8");
    const temp = new Color();
    for (let i = 0; i < 16; i += 1) {
      temp.copy(c1).lerp(c2, (i % 8) / 7);
      inst.setColorAt(i, temp);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, []);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = reduced ? 0.25 : 1;
    phaseRef.current += delta * speed * (1 + hoverSignal.value * 0.65);
    const t = phaseRef.current;

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * (0.32 + hoverSignal.value * 0.56) * speed;
    }

    for (let i = 0; i < 5; i += 1) {
      const ring = ringsRef.current[i];
      if (!ring) continue;
      const pulse = 1 + Math.sin(t * (2.4 + i * 0.4) - i * 0.7) * (0.085 + hoverSignal.value * 0.07);
      ring.scale.setScalar(pulse);
      ring.position.z = Math.sin(t * 1.9 + i * 0.9) * 0.075;
    }

    const inst = barsRef.current;
    if (inst) {
      for (let i = 0; i < 16; i += 1) {
        const angle = (i / 16) * Math.PI * 2;
        const h = 0.14 + (0.5 + 0.5 * Math.sin(t * 3.5 + i * 0.85)) * (0.32 + hoverSignal.value * 0.2);
        const r = 0.4;
        dummy.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
        dummy.rotation.set(0, -angle, 0);
        dummy.scale.set(0.034, h, 0.034);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    }
  });

  const ringRadii = [0.21, 0.32, 0.44, 0.55, 0.66];
  return (
    <group ref={groupRef} rotation={[0.42, 0, -0.15]}>
      {ringRadii.map((radius, idx) => (
        <mesh
          key={radius}
          ref={(el) => {
            ringsRef.current[idx] = el;
          }}
        >
          <torusGeometry args={[radius, 0.013, 12, 64]} />
          <meshBasicMaterial
            color={idx % 2 === 0 ? [0.52, 0.76, 1.55] : [1.45, 0.62, 1.26]}
            toneMapped={false}
          />
        </mesh>
      ))}
      <instancedMesh ref={barsRef} args={[undefined, undefined, 16]}>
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

    // 仅当首屏核心基本滚出后再升起六座雕塑，彻底避免在首屏或半滚动位置与文字叠在一起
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
        // 按视口宽度精准把雕塑收束在左右展签之间的中央留白走廊内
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
      haloRef.current.rotation.z += delta * (0.32 + h * 0.9) * (reduced ? 0.25 : 1);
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

      <mesh ref={haloRef} position={[0, -0.7, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.52, 0.01, 10, 48]} />
        <meshBasicMaterial
          color={lab.accent}
          transparent
          opacity={0.44}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/**
 * 六大实验室空间三维雕塑阵列：居中浮现在探索走廊内，与左右展签严格对齐且互不遮挡。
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
