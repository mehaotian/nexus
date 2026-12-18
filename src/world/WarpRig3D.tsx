import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  PerspectiveCamera,
  ShaderMaterial,
} from "three";
import { useWarpStore, warpSignal } from "../core/store/useWarpStore";

const BASE_FOV = 38;
const PEAK_FOV = 58;
const DUST_COUNT = 720;

const DUST_VERTEX_SHADER = /* glsl */ `
  attribute float aScale;
  attribute float aMix;
  attribute float aSpeed;

  uniform float uTime;
  uniform float uEnergy;
  uniform float uDir;
  uniform float uPixelRatio;

  varying float vMix;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    // 在相机前方的三维深空隧道中连续循环流动，越靠近峰值推进越快
    float span = 26.0;
    float travel = uTime * (1.8 + uEnergy * 11.5) * aSpeed * uDir;
    pos.z = -mod(-pos.z + travel, span) - 1.2;

    // 随能量轻微向外径向扩散，确保中央视域始终通透留给真实三维主体
    float radial = max(0.001, length(pos.xy));
    pos.xy += (pos.xy / radial) * (uEnergy * 0.45);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float depthFade = smoothstep(-25.0, -14.0, pos.z) * smoothstep(-1.2, -4.2, pos.z);
    vMix = aMix;
    vAlpha = depthFade * pow(uEnergy, 1.15);

    float size = aScale * (1.0 + uEnergy * 1.45) * uPixelRatio * (18.0 / max(1.6, -mvPos.z));
    gl_PointSize = clamp(size, 1.5, 22.0);
  }
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uAccent;
  uniform vec3 uSecondary;

  varying float vMix;
  varying float vAlpha;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p);
    if (d > 0.5) discard;

    // 柔焦光学散景圆点（无生硬直线、无像素锯齿）
    float soft = exp(-d * d * 18.0);
    float core = exp(-d * d * 52.0);

    vec3 champagne = vec3(0.95, 0.84, 0.66);
    vec3 tint = mix(uAccent, uSecondary, vMix);
    vec3 col = mix(tint, champagne, 0.35 + core * 0.55);

    gl_FragColor = vec4(col * 1.35, (soft * 0.68 + core * 0.45) * vAlpha);
  }
`;

const FLARE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLARE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uEnergy;
  uniform float uTime;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;

  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);

    // 电影级变形宽银幕水平镜头拉丝耀斑（Anamorphic Lens Streak）+ 柔和棱镜光环
    float peak = smoothstep(0.45, 1.0, uEnergy);
    float streakX = exp(-abs(p.y) * (16.0 - peak * 5.0)) * exp(-p.x * p.x * (1.8 - peak * 0.5));
    float coreGlow = exp(-r * r * 5.5) * peak * 0.42;

    float ringR = mix(0.88, 0.42, uEnergy);
    float irisRing = exp(-pow((r - ringR) * 9.5, 2.0)) * uEnergy * 0.24;

    vec3 champagne = vec3(0.96, 0.86, 0.69);
    vec3 prism = mix(uAccent, uSecondary, smoothstep(-0.8, 0.8, p.x));
    vec3 col = mix(prism, champagne, 0.48 + coreGlow * 0.4);

    float alpha = (streakX * peak * 0.52) + coreGlow + irisRing;
    gl_FragColor = vec4(col * (1.15 + peak * 0.65), alpha);
  }
`;

/**
 * 位于 WebGL 主画布内的电影级三维空间融合跃迁引擎：
 * 以真实透视相机克制 FOV 推拉（38°⇄58°）、三维光学散景星尘流与变形宽银幕水平镜头耀斑，
 * 直接包裹正在穿梭的真实三维场景，彻底告别生硬黑幕加载层与块状条纹。
 */
export function WarpRig3D() {
  const { camera, gl } = useThree();
  const rigRef = useRef<Group | null>(null);
  const phaseRef = useRef(useWarpStore.getState().phase);
  const currentAccentRef = useRef(new Color("#E8C48E"));
  const currentSecondaryRef = useRef(new Color("#7B78FF"));
  const targetAccentRef = useRef(new Color("#E8C48E"));
  const targetSecondaryRef = useRef(new Color("#7B78FF"));

  useEffect(() => {
    return useWarpStore.subscribe((state) => {
      phaseRef.current = state.phase;
    });
  }, []);

  // 生成环绕相机前方的 3D 圆柱环带星尘，避开中心轴半径 0.85 以保证三维主体始终清晰
  const dustGeometry = useMemo(() => {
    const positions = new Float32Array(DUST_COUNT * 3);
    const scales = new Float32Array(DUST_COUNT);
    const mixes = new Float32Array(DUST_COUNT);
    const speeds = new Float32Array(DUST_COUNT);

    for (let i = 0; i < DUST_COUNT; i += 1) {
      const angle = (i * 2.3999632) % (Math.PI * 2);
      const radius = 0.95 + Math.pow(Math.random(), 0.65) * 4.4;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = Math.sin(angle) * radius * 0.72;
      positions[i * 3 + 2] = -(1.2 + Math.random() * 25.0);
      scales[i] = 0.7 + Math.random() * 1.9;
      mixes[i] = Math.random();
      speeds[i] = 0.65 + Math.random() * 0.9;
    }

    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(positions, 3));
    geo.setAttribute("aScale", new BufferAttribute(scales, 1));
    geo.setAttribute("aMix", new BufferAttribute(mixes, 1));
    geo.setAttribute("aSpeed", new BufferAttribute(speeds, 1));
    return geo;
  }, []);

  const dustMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: DUST_VERTEX_SHADER,
        fragmentShader: DUST_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uEnergy: { value: 0 },
          uDir: { value: 1 },
          uPixelRatio: { value: Math.min(2, gl.getPixelRatio()) },
          uAccent: { value: new Color("#E8C48E") },
          uSecondary: { value: new Color("#7B78FF") },
        },
      }),
    [gl],
  );

  const flareMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: FLARE_VERTEX_SHADER,
        fragmentShader: FLARE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uEnergy: { value: 0 },
          uAccent: { value: new Color("#E8C48E") },
          uSecondary: { value: new Color("#7B78FF") },
        },
      }),
    [],
  );

  useEffect(() => {
    return () => {
      dustGeometry.dispose();
      dustMaterial.dispose();
      flareMaterial.dispose();
    };
  }, [dustGeometry, dustMaterial, flareMaterial]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const phase = phaseRef.current;

    const targetEnergy = phase === "in" || phase === "hold" ? 1 : 0;
    const rate = phase === "in" ? 11.0 : phase === "hold" ? 14.0 : 4.8;
    warpSignal.energy += (targetEnergy - warpSignal.energy) * (1 - Math.exp(-rate * dt));
    if (phase === "idle" && warpSignal.energy < 0.002) {
      warpSignal.energy = 0;
    }

    const e = warpSignal.energy;

    // 柔和优雅的广角呼吸推拉（38° ⇄ 58°），既有空间速度感又不破坏三维雕塑比例
    if (camera instanceof PerspectiveCamera) {
      const targetFov = BASE_FOV + e * e * (PEAK_FOV - BASE_FOV);
      if (Math.abs(camera.fov - targetFov) > 0.012) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
    }

    if (!rigRef.current) return;
    const active = e > 0.004;
    rigRef.current.visible = active;
    if (!active) return;

    rigRef.current.position.copy(camera.position);
    rigRef.current.quaternion.copy(camera.quaternion);

    targetAccentRef.current.set(warpSignal.accent);
    targetSecondaryRef.current.set(warpSignal.secondaryAccent);
    const colorDamp = 1 - Math.exp(-10 * dt);
    currentAccentRef.current.lerp(targetAccentRef.current, colorDamp);
    currentSecondaryRef.current.lerp(targetSecondaryRef.current, colorDamp);

    const dir = warpSignal.direction === "out" ? -1 : 1;
    dustMaterial.uniforms.uTime.value = state.clock.elapsedTime;
    dustMaterial.uniforms.uEnergy.value = e;
    dustMaterial.uniforms.uDir.value = dir;
    dustMaterial.uniforms.uPixelRatio.value = Math.min(2, gl.getPixelRatio());
    dustMaterial.uniforms.uAccent.value.copy(currentAccentRef.current);
    dustMaterial.uniforms.uSecondary.value.copy(currentSecondaryRef.current);

    flareMaterial.uniforms.uTime.value = state.clock.elapsedTime;
    flareMaterial.uniforms.uEnergy.value = e;
    flareMaterial.uniforms.uAccent.value.copy(currentAccentRef.current);
    flareMaterial.uniforms.uSecondary.value.copy(currentSecondaryRef.current);
  });

  return (
    <group ref={rigRef} visible={false} renderOrder={20}>
      <points geometry={dustGeometry} material={dustMaterial} frustumCulled={false} />
      <mesh position={[0, 0, -2.8]} material={flareMaterial}>
        <planeGeometry args={[6.4, 3.8]} />
      </mesh>
    </group>
  );
}
