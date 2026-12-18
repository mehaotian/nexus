import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  EdgesGeometry,
  EquirectangularReflectionMapping,
  IcosahedronGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Plane,
  PMREMGenerator,
  Quaternion,
  Raycaster,
  RGBAFormat,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  UnsignedByteType,
  Vector3,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LabCameraRig } from "../shared/LabCameraRig";
import {
  bodyCountForTier,
  CORE_RADIUS,
  DOME_RADIUS,
  MAX_ENERGY_LINKS,
  RigidBodyWorld,
  type PhysicsMode,
} from "./physicsEngine";

const CORE_OFFSET_QUAT = new Quaternion().setFromAxisAngle(new Vector3(0.58, 0.72, 0.38).normalize(), Math.PI / 4);

const SHELL_PALETTE = [
  new Color("#b8c9de"),
  new Color("#52f0d4"),
  new Color("#a788ff"),
] as const;

const CORE_BASE_PALETTE = [
  new Color(0.24, 0.56, 0.62),
  new Color(0.18, 0.62, 0.54),
  new Color(0.42, 0.28, 0.66),
] as const;

const CORE_FLASH_PALETTE = [
  new Color(1.45, 2.35, 2.25),
  new Color(0.85, 2.55, 2.15),
  new Color(1.85, 1.15, 2.65),
] as const;

/**
 * 在内存中离线合成一张科幻金属棚拍反射环境贴图，让高金属度多面体无需外网 HDR 也能呈现锐利光泽。
 */
function createCyberEnvMap(gl: WebGLRenderer): { envMap: Texture; target: WebGLRenderTarget; source: DataTexture } {
  const width = 64;
  const height = 32;
  const data = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x += 1) {
      const u = x / (width - 1);
      const idx = (y * width + x) * 4;

      // 基础深空暗蓝
      let r = 14;
      let g = 22;
      let b = 40;

      // 顶部银白高光带
      const topStrip = Math.exp(-Math.pow((v - 0.14) * 7.5, 2));
      r += topStrip * 220;
      g += topStrip * 232;
      b += topStrip * 255;

      // 赤道青色霓虹带
      const cyanBand = Math.exp(-Math.pow((v - 0.52) * 8.5, 2)) * (0.55 + 0.45 * Math.cos(u * Math.PI * 2));
      r += cyanBand * 52;
      g += cyanBand * 238;
      b += cyanBand * 218;

      // 另一侧量子紫边缘带
      const violetBand = Math.exp(-Math.pow((v - 0.46) * 7.0, 2)) * (0.55 - 0.45 * Math.cos(u * Math.PI * 2));
      r += violetBand * 165;
      g += violetBand * 98;
      b += violetBand * 255;

      // 底部微弱冷银补光
      const bottomBounce = Math.exp(-Math.pow((v - 0.86) * 6.0, 2));
      r += bottomBounce * 40;
      g += bottomBounce * 68;
      b += bottomBounce * 96;

      data[idx] = Math.min(255, Math.round(r));
      data[idx + 1] = Math.min(255, Math.round(g));
      data[idx + 2] = Math.min(255, Math.round(b));
      data[idx + 3] = 255;
    }
  }

  const source = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType);
  source.mapping = EquirectangularReflectionMapping;
  source.needsUpdate = true;

  const pmrem = new PMREMGenerator(gl);
  const target = pmrem.fromEquirectangular(source);
  pmrem.dispose();

  return { envMap: target.texture, target, source };
}

/**
 * 构建用于穹顶边界和中心核球的菲涅尔边缘光球着色器材质。
 */
function createFresnelAuraMaterial(colorHex: string, power: number, opacity: number, hdrBoost: number): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uColor: { value: new Color(colorHex) },
      uPower: { value: power },
      uOpacity: { value: opacity },
      uBoost: { value: hdrBoost },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalDir = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uOpacity;
      uniform float uBoost;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalDir), normalize(vViewDir))), 0.0, 1.0);
        float rim = pow(1.0 - ndotv, uPower);
        vec3 col = uColor * rim * uBoost;
        gl_FragColor = vec4(col, rim * uOpacity);
      }
    `,
  });
}

/**
 * 03 物理游乐场主场景：实时三维刚体碰撞沙盒、三种物理力场、动态碰撞激光连线、斥力干扰球与动能冲击波。
 */
export default function PhysicsScene() {
  const { gl, camera, invalidate } = useThree();
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const labModeRaw = useNexusStore((state) => state.labModes.physics);
  const labPulse = useNexusStore((state) => state.labPulse);
  const reduced = useReducedMotion();

  const bodyCount = bodyCountForTier(tier);
  const mode = (Math.max(0, Math.min(2, Math.round(labModeRaw))) as PhysicsMode);

  const shellMeshRef = useRef<InstancedMesh | null>(null);
  const coreMeshRef = useRef<InstancedMesh | null>(null);
  const linksMeshRef = useRef<LineSegments | null>(null);
  const domeWireRef = useRef<LineSegments | null>(null);
  const ring1Ref = useRef<Mesh | null>(null);
  const ring2Ref = useRef<Mesh | null>(null);
  const ring3Ref = useRef<Mesh | null>(null);
  const coreInnerRef = useRef<Mesh | null>(null);
  const coreRingRef = useRef<Mesh | null>(null);
  const repulsorGroupRef = useRef<Mesh | null>(null);
  const repulsorHaloRef = useRef<Mesh | null>(null);
  const shockRingARef = useRef<Mesh | null>(null);
  const shockRingBRef = useRef<Mesh | null>(null);

  const worldRef = useRef<RigidBodyWorld | null>(null);
  const prevPulseRef = useRef<number>(labPulse);
  const prevModeRef = useRef<PhysicsMode>(mode);
  const elapsedRef = useRef<number>(0);

  // 指针三维斥力状态（全部预分配以零 GC 运行）
  const pointerActiveRef = useRef<boolean>(false);
  const lastNdcRef = useRef<{ x: number; y: number }>({ x: 999, y: 999 });
  const pointerTargetRef = useRef<Vector3>(new Vector3(0, 0, 0));
  const pointerSmoothRef = useRef<Vector3>(new Vector3(0, 0, 0));
  const pointerPrevRef = useRef<Vector3>(new Vector3(0, 0, 0));
  const pointerVelRef = useRef<Vector3>(new Vector3(0, 0, 0));
  const pointerStrengthRef = useRef<number>(0);

  // 冲击波扩张动画状态
  const shockwaveRef = useRef<{ active: boolean; progress: number; origin: Vector3 }>({
    active: false,
    progress: 1,
    origin: new Vector3(0, 0, 0),
  });

  // 帧内复用临时数学对象
  const scratch = useMemo(
    () => ({
      matrix: new Matrix4(),
      scale: new Vector3(),
      quat: new Quaternion(),
      color: new Color(),
      plane: new Plane(),
      planeNormal: new Vector3(),
      raycaster: new Raycaster(),
      hit: new Vector3(),
      origin: new Vector3(0, 0, 0),
    }),
    [],
  );

  // 合成离线棚拍反射环境贴图
  const envBundle = useMemo(() => createCyberEnvMap(gl), [gl]);

  // 预创建几何体与材质并在卸载时统一销毁
  const resources = useMemo(() => {
    const shellGeo = new IcosahedronGeometry(0.96, 0);
    const coreGeo = new IcosahedronGeometry(1.025, 0);
    const domeBaseGeo = new IcosahedronGeometry(DOME_RADIUS, 2);
    const domeEdgesGeo = new EdgesGeometry(domeBaseGeo);
    domeBaseGeo.dispose();
    const domeShellGeo = new SphereGeometry(DOME_RADIUS + 0.01, 40, 28);
    const hitSphereGeo = new SphereGeometry(DOME_RADIUS * 1.12, 24, 18);
    const latRingGeo = new TorusGeometry(DOME_RADIUS + 0.05, 0.013, 12, 128);
    const coreSphereGeo = new SphereGeometry(CORE_RADIUS * 0.72, 28, 20);
    const coreAuraGeo = new SphereGeometry(CORE_RADIUS * 1.08, 28, 20);
    const coreOrbitGeo = new TorusGeometry(CORE_RADIUS * 1.38, 0.014, 10, 72);
    const repulsorOrbGeo = new OctahedronGeometry(0.24, 1);
    const repulsorHaloGeo = new TorusGeometry(0.46, 0.014, 10, 64);
    const shockRingGeo = new TorusGeometry(1, 0.022, 12, 96);

    const shellMat = new MeshStandardMaterial({
      color: "#ffffff",
      metalness: 0.9,
      roughness: 0.16,
      flatShading: true,
      envMap: envBundle.envMap,
      envMapIntensity: 1.65,
    });

    const coreMat = new MeshBasicMaterial({
      color: "#ffffff",
      wireframe: true,
      transparent: true,
      opacity: 0.78,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const domeWireMat = new LineBasicMaterial({
      color: "#4ef2d4",
      transparent: true,
      opacity: 0.2,
      blending: AdditiveBlending,
      depthWrite: false,
    });

    const domeAuraMat = createFresnelAuraMaterial("#38f8d4", 3.4, 0.28, 1.15);
    const coreAuraMat = createFresnelAuraMaterial("#7c8cff", 2.1, 0.75, 1.75);

    const ringCyanMat = new MeshBasicMaterial({
      color: new Color(0.32, 1.35, 1.18),
      transparent: true,
      opacity: 0.65,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const ringVioletMat = new MeshBasicMaterial({
      color: new Color(0.95, 0.56, 1.55),
      transparent: true,
      opacity: 0.55,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const coreInnerMat = new MeshBasicMaterial({
      color: new Color(0.65, 1.55, 1.75),
      toneMapped: false,
    });

    const repulsorOrbMat = new MeshBasicMaterial({
      color: new Color(0.55, 1.85, 1.65),
      wireframe: true,
      transparent: true,
      opacity: 0.85,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const repulsorHaloMat = new MeshBasicMaterial({
      color: new Color(1.05, 0.72, 1.9),
      transparent: true,
      opacity: 0.75,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const shockMatA = new MeshBasicMaterial({
      color: new Color(0.65, 2.25, 2.05),
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const shockMatB = new MeshBasicMaterial({
      color: new Color(1.45, 0.85, 2.4),
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const linkPositions = new Float32Array(MAX_ENERGY_LINKS * 2 * 3);
    const linkColors = new Float32Array(MAX_ENERGY_LINKS * 2 * 3);
    const linksGeo = new BufferGeometry();
    const posAttr = new BufferAttribute(linkPositions, 3);
    posAttr.setUsage(DynamicDrawUsage);
    const colAttr = new BufferAttribute(linkColors, 3);
    colAttr.setUsage(DynamicDrawUsage);
    linksGeo.setAttribute("position", posAttr);
    linksGeo.setAttribute("color", colAttr);
    linksGeo.setDrawRange(0, 0);

    const linksMat = new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    return {
      shellGeo,
      coreGeo,
      domeEdgesGeo,
      domeShellGeo,
      hitSphereGeo,
      latRingGeo,
      coreSphereGeo,
      coreAuraGeo,
      coreOrbitGeo,
      repulsorOrbGeo,
      repulsorHaloGeo,
      shockRingGeo,
      shellMat,
      coreMat,
      domeWireMat,
      domeAuraMat,
      coreAuraMat,
      ringCyanMat,
      ringVioletMat,
      coreInnerMat,
      repulsorOrbMat,
      repulsorHaloMat,
      shockMatA,
      shockMatB,
      linksGeo,
      linksMat,
      linkPositions,
      linkColors,
    };
  }, [envBundle]);

  // 清理所有手动创建的几何、材质与环境贴图资源
  useEffect(() => {
    return () => {
      resources.shellGeo.dispose();
      resources.coreGeo.dispose();
      resources.domeEdgesGeo.dispose();
      resources.domeShellGeo.dispose();
      resources.hitSphereGeo.dispose();
      resources.latRingGeo.dispose();
      resources.coreSphereGeo.dispose();
      resources.coreAuraGeo.dispose();
      resources.coreOrbitGeo.dispose();
      resources.repulsorOrbGeo.dispose();
      resources.repulsorHaloGeo.dispose();
      resources.shockRingGeo.dispose();
      resources.shellMat.dispose();
      resources.coreMat.dispose();
      resources.domeWireMat.dispose();
      resources.domeAuraMat.dispose();
      resources.coreAuraMat.dispose();
      resources.ringCyanMat.dispose();
      resources.ringVioletMat.dispose();
      resources.coreInnerMat.dispose();
      resources.repulsorOrbMat.dispose();
      resources.repulsorHaloMat.dispose();
      resources.shockMatA.dispose();
      resources.shockMatB.dispose();
      resources.linksGeo.dispose();
      resources.linksMat.dispose();
      envBundle.target.dispose();
      envBundle.source.dispose();
    };
  }, [resources, envBundle]);

  // 按画质档位初始化或重建刚体世界，并同步初始实例颜色
  useEffect(() => {
    const world = new RigidBodyWorld(bodyCount);
    worldRef.current = world;

    const shell = shellMeshRef.current;
    const core = coreMeshRef.current;
    if (shell && core) {
      for (let i = 0; i < world.bodies.length; i += 1) {
        const body = world.bodies[i];
        scratch.scale.setScalar(body.radius);
        scratch.matrix.compose(body.pos, body.quat, scratch.scale);
        shell.setMatrixAt(i, scratch.matrix);
        shell.setColorAt(i, SHELL_PALETTE[body.paletteIndex]);

        scratch.quat.copy(body.quat).multiply(CORE_OFFSET_QUAT);
        scratch.scale.setScalar(body.radius * 0.96);
        scratch.matrix.compose(body.pos, scratch.quat, scratch.scale);
        core.setMatrixAt(i, scratch.matrix);
        core.setColorAt(i, CORE_BASE_PALETTE[body.paletteIndex]);
      }
      shell.instanceMatrix.needsUpdate = true;
      core.instanceMatrix.needsUpdate = true;
      if (shell.instanceColor) shell.instanceColor.needsUpdate = true;
      if (core.instanceColor) core.instanceColor.needsUpdate = true;
    }
  }, [bodyCount, scratch]);

  /**
   * 在指定爆心位置激发径向动能冲击波，启动双扩张能量环并播放高频提示音。
   */
  const fireShockwave = (origin: Vector3) => {
    const world = worldRef.current;
    if (!world) return;
    const intensityNorm = useNexusStore.getState().labParams.physics.intensity / 100;
    world.triggerShockwave(origin, intensityNorm);
    shockwaveRef.current.active = true;
    shockwaveRef.current.progress = 0;
    shockwaveRef.current.origin.copy(origin);
    playTick("high");
    invalidate();
  };

  // 响应外部 labPulse 按钮脉冲（跳过初始挂载值）
  useEffect(() => {
    if (labPulse === prevPulseRef.current) return;
    prevPulseRef.current = labPulse;
    fireShockwave(scratch.origin.set(0, 0, 0));
  }, [labPulse, scratch]);

  // 切换力场模式时给予一次轻柔的动力学唤醒，使力场转换立刻呈现立体效果
  useEffect(() => {
    if (mode === prevModeRef.current) return;
    prevModeRef.current = mode;
    const world = worldRef.current;
    if (!world) return;
    for (let i = 0; i < world.bodies.length; i += 1) {
      const b = world.bodies[i];
      b.flash = Math.max(b.flash, 0.72);
      if (mode === 1) {
        b.vel.multiplyScalar(1.18);
      } else if (mode === 2) {
        const len = Math.hypot(b.pos.x, b.pos.z) + 0.01;
        b.vel.x += (-b.pos.z / len) * 2.1;
        b.vel.z += (b.pos.x / len) * 2.1;
      }
    }
  }, [mode]);

  /**
   * 点击物理空间触发冲击波；若拖拽距离超过 6 像素则视为相机环绕操作而不误触。
   */
  const handleSpaceClick = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 6) return;
    event.stopPropagation();
    const blastOrigin = pointerActiveRef.current
      ? pointerSmoothRef.current.clone()
      : event.point.clone().clampLength(0, DOME_RADIUS * 0.72);
    fireShockwave(blastOrigin);
  };

  useFrame((state, delta) => {
    const world = worldRef.current;
    const shell = shellMeshRef.current;
    const core = coreMeshRef.current;
    if (!world || !shell || !core) return;

    const dt = Math.min(delta, 0.05);
    const store = useNexusStore.getState();
    const params = store.labParams.physics;
    const intensity = params.intensity / 100;
    const speed = params.speed / 100;
    const detail = params.detail / 100;
    const currentMode = (Math.max(0, Math.min(2, Math.round(store.labModes.physics))) as PhysicsMode);

    // 将屏幕指针投影到面向相机的原点平面上，实现不干扰轨道拖拽的三维斥力干扰球
    const px = state.pointer.x;
    const py = state.pointer.y;
    if (
      Math.abs(px - lastNdcRef.current.x) > 0.0005 ||
      Math.abs(py - lastNdcRef.current.y) > 0.0005
    ) {
      if (lastNdcRef.current.x < 100) {
        pointerActiveRef.current = true;
      }
      lastNdcRef.current.x = px;
      lastNdcRef.current.y = py;
    }

    if (pointerActiveRef.current) {
      camera.getWorldDirection(scratch.planeNormal).negate();
      scratch.plane.setFromNormalAndCoplanarPoint(scratch.planeNormal, scratch.origin.set(0, 0, 0));
      scratch.raycaster.setFromCamera(state.pointer, camera);
      if (scratch.raycaster.ray.intersectPlane(scratch.plane, scratch.hit)) {
        const len = scratch.hit.length();
        const maxPointerR = DOME_RADIUS * 0.86;
        if (len > maxPointerR) {
          scratch.hit.multiplyScalar(maxPointerR / len);
        }
        pointerTargetRef.current.copy(scratch.hit);
      }
      const lerpAlpha = 1 - Math.exp(-dt * 18);
      pointerPrevRef.current.copy(pointerSmoothRef.current);
      pointerSmoothRef.current.lerp(pointerTargetRef.current, lerpAlpha);
      if (dt > 0.0001) {
        pointerVelRef.current
          .subVectors(pointerSmoothRef.current, pointerPrevRef.current)
          .divideScalar(dt)
          .clampLength(0, 22);
      }
      pointerStrengthRef.current += (1 - pointerStrengthRef.current) * Math.min(1, dt * 10);
    } else {
      pointerStrengthRef.current *= Math.exp(-dt * 6);
    }

    // 推进物理引擎步进（暂停时冻结动力学与时间）
    if (!paused) {
      elapsedRef.current += dt * (reduced ? 0.35 : 1.0);
      world.step({
        dt,
        mode: currentMode,
        intensity,
        speed,
        detail,
        reduced,
        pointerActive: pointerActiveRef.current,
        pointerPos: pointerSmoothRef.current,
        pointerVel: pointerVelRef.current,
      });
    }

    const t = elapsedRef.current;

    // 同步两套 InstancedMesh：外层金属切面体 + 内层发光能量晶核
    for (let i = 0; i < world.bodies.length; i += 1) {
      const body = world.bodies[i];
      const flash = body.flash;

      // 1) 外层金属切面二十面体
      scratch.scale.setScalar(body.radius);
      scratch.matrix.compose(body.pos, body.quat, scratch.scale);
      shell.setMatrixAt(i, scratch.matrix);

      // 碰撞时外甲也略微泛亮，强化金属受击反馈
      scratch.color.copy(SHELL_PALETTE[body.paletteIndex]);
      if (flash > 0.05) {
        scratch.color.lerp(CORE_FLASH_PALETTE[body.paletteIndex], Math.min(0.45, flash * 0.25));
      }
      shell.setColorAt(i, scratch.color);

      // 2) 发光全息晶格包边：碰撞瞬时触发 HDR 荧光闪烁，突破 0.72 阈值激发全局 Bloom
      const corePulse = 1.0 + Math.sin(t * 3.4 + body.corePhase) * 0.015 + flash * 0.09;
      scratch.quat.copy(body.quat);
      scratch.scale.setScalar(body.radius * corePulse);
      scratch.matrix.compose(body.pos, scratch.quat, scratch.scale);
      core.setMatrixAt(i, scratch.matrix);

      const flashNorm = Math.min(1, flash / 1.15);
      scratch.color
        .copy(CORE_BASE_PALETTE[body.paletteIndex])
        .lerp(CORE_FLASH_PALETTE[body.paletteIndex], flashNorm);
      if (flash > 1.1) {
        scratch.color.multiplyScalar(1 + (flash - 1.1) * 0.65);
      }
      core.setColorAt(i, scratch.color);
    }
    shell.instanceMatrix.needsUpdate = true;
    core.instanceMatrix.needsUpdate = true;
    if (shell.instanceColor) shell.instanceColor.needsUpdate = true;
    if (core.instanceColor) core.instanceColor.needsUpdate = true;

    // 更新动态碰撞能量激光连线
    if (linksMeshRef.current) {
      const linkCount = world.collectEnergyLinks(resources.linkPositions, resources.linkColors, detail);
      resources.linksGeo.setDrawRange(0, linkCount * 2);
      const posAttr = resources.linksGeo.getAttribute("position") as BufferAttribute;
      const colAttr = resources.linksGeo.getAttribute("color") as BufferAttribute;
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }

    // 约束穹顶与三道旋转能量纬环动画
    const ringSpeed = (0.28 + speed * 0.75) * (currentMode === 2 ? 2.1 : 1.0);
    if (domeWireRef.current) {
      domeWireRef.current.rotation.y = t * 0.06;
    }
    if (ring1Ref.current) {
      ring1Ref.current.rotation.set(Math.PI * 0.5 + Math.sin(t * 0.35) * 0.12, t * 0.22 * ringSpeed, 0);
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.set(Math.PI * 0.28, -t * 0.31 * ringSpeed, Math.PI * 0.18);
    }
    if (ring3Ref.current) {
      ring3Ref.current.rotation.set(-Math.PI * 0.32, t * 0.26 * ringSpeed, -Math.PI * 0.24);
    }

    // 中央引力核光球随力场模式实时变换形态与辉光
    if (coreInnerRef.current && coreRingRef.current) {
      const coreScale =
        currentMode === 1
          ? 0.58 + Math.sin(t * 2.2) * 0.03
          : 0.92 + intensity * 0.22 + Math.sin(t * (4.0 + intensity * 3.0)) * 0.06;
      coreInnerRef.current.scale.setScalar(coreScale);
      coreRingRef.current.rotation.set(Math.PI * 0.5 + Math.sin(t * 0.8) * 0.25, t * (1.2 + intensity * 2.4), 0);

      if (currentMode === 0) {
        resources.coreInnerMat.color.setRGB(0.88 + intensity * 0.5, 0.72 + intensity * 0.45, 1.85 + intensity * 0.65);
        resources.coreAuraMat.uniforms.uColor.value.set("#a27cff");
        resources.coreAuraMat.uniforms.uBoost.value = 1.65 + intensity * 0.85;
      } else if (currentMode === 1) {
        resources.coreInnerMat.color.setRGB(0.32, 0.76, 0.78);
        resources.coreAuraMat.uniforms.uColor.value.set("#38f8d4");
        resources.coreAuraMat.uniforms.uBoost.value = 0.72;
      } else {
        resources.coreInnerMat.color.setRGB(0.45, 1.75 + intensity * 0.6, 1.55 + intensity * 0.5);
        resources.coreAuraMat.uniforms.uColor.value.set("#38f8d4");
        resources.coreAuraMat.uniforms.uBoost.value = 1.85 + intensity * 0.9;
      }
    }

    // 更新可见的指针斥力/磁力干扰球
    if (repulsorGroupRef.current && repulsorHaloRef.current) {
      const vis = pointerStrengthRef.current;
      const moveBoost = Math.min(0.65, pointerVelRef.current.length() * 0.045);
      const scale = Math.max(0.001, vis * (0.85 + intensity * 0.35 + moveBoost));
      repulsorGroupRef.current.position.copy(pointerSmoothRef.current);
      repulsorGroupRef.current.scale.setScalar(scale);
      repulsorGroupRef.current.rotation.set(t * 2.4, t * 3.1, t * 1.4);
      repulsorGroupRef.current.visible = vis > 0.03;

      repulsorHaloRef.current.position.copy(pointerSmoothRef.current);
      repulsorHaloRef.current.scale.setScalar(scale * (1.05 + Math.sin(t * 8) * 0.08));
      repulsorHaloRef.current.lookAt(camera.position);
      repulsorHaloRef.current.visible = vis > 0.03;
    }

    // 推进径向冲击波双扩张能量环
    const shock = shockwaveRef.current;
    if (shock.active && shockRingARef.current && shockRingBRef.current) {
      if (!paused) {
        shock.progress += dt * (reduced ? 1.15 : 2.15);
      }
      if (shock.progress >= 1) {
        shock.active = false;
        resources.shockMatA.opacity = 0;
        resources.shockMatB.opacity = 0;
      } else {
        const ease = 1 - Math.pow(1 - shock.progress, 3);
        const fade = Math.pow(1 - shock.progress, 1.6);
        const radius = 0.25 + ease * (DOME_RADIUS * 1.04);

        shockRingARef.current.position.copy(shock.origin);
        shockRingARef.current.scale.setScalar(radius);
        shockRingARef.current.lookAt(camera.position);
        resources.shockMatA.opacity = fade * 0.95;

        shockRingBRef.current.position.copy(shock.origin);
        shockRingBRef.current.scale.setScalar(radius * 0.92);
        shockRingBRef.current.rotation.set(Math.PI * 0.5, t * 2.0, 0);
        resources.shockMatB.opacity = fade * 0.85;
      }
    }
  });

  return (
    <group>
      <LabCameraRig
        position={[0, 1.3, 8.8]}
        minDistance={4.2}
        maxDistance={15}
        autoRotate
        autoRotateSpeed={0.28}
      />

      {/* 多角度金属高光与冷暖氛围光场 */}
      <ambientLight intensity={0.24} />
      <hemisphereLight args={["#b4d4ff", "#1a1033", 0.55]} />
      <directionalLight color="#f0f7ff" intensity={2.1} position={[6, 7.5, 5.5]} />
      <directionalLight color="#38f8d4" intensity={1.25} position={[-6, -3.5, 4.5]} />
      <directionalLight color="#a27cff" intensity={1.1} position={[1.5, -5.5, -6]} />
      <pointLight
        color={mode === 0 ? "#a27cff" : "#4ef2d4"}
        intensity={mode === 1 ? 1.8 : 4.2}
        distance={11}
        position={[0, 0, 0]}
      />

      {/* 不可见点击探测球：支持点击任意空间激发冲击波，同时不阻塞轨道相机拖拽 */}
      <mesh geometry={resources.hitSphereGeo} onClick={handleSpaceClick}>
        <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} side={DoubleSide} />
      </mesh>

      {/* 刚体集群主渲染：外层金属切面体 + 内层 HDR 发光能量晶核 */}
      <instancedMesh
        key={`shell-${bodyCount}`}
        ref={shellMeshRef}
        args={[resources.shellGeo, resources.shellMat, bodyCount]}
        frustumCulled={false}
      />
      <instancedMesh
        key={`core-${bodyCount}`}
        ref={coreMeshRef}
        args={[resources.coreGeo, resources.coreMat, bodyCount]}
        frustumCulled={false}
      />

      {/* 动态碰撞能量激光连线 */}
      <lineSegments
        ref={linksMeshRef}
        geometry={resources.linksGeo}
        material={resources.linksMat}
        frustumCulled={false}
      />

      {/* 半径 3.6 科幻精密测地线约束穹顶 */}
      <lineSegments
        ref={domeWireRef}
        geometry={resources.domeEdgesGeo}
        material={resources.domeWireMat}
      />
      <mesh geometry={resources.domeShellGeo} material={resources.domeAuraMat} />

      {/* 三道旋转能量纬环 */}
      <mesh ref={ring1Ref} geometry={resources.latRingGeo} material={resources.ringCyanMat} />
      <mesh ref={ring2Ref} geometry={resources.latRingGeo} material={resources.ringVioletMat} />
      <mesh ref={ring3Ref} geometry={resources.latRingGeo} material={resources.ringCyanMat} />

      {/* 中央引力核光球与赤道光环 */}
      <group>
        <mesh ref={coreInnerRef} geometry={resources.coreSphereGeo} material={resources.coreInnerMat} />
        <mesh geometry={resources.coreAuraGeo} material={resources.coreAuraMat} />
        <mesh ref={coreRingRef} geometry={resources.coreOrbitGeo} material={resources.ringCyanMat} />
      </group>

      {/* 指针投影三维斥力/磁力干扰球 */}
      <mesh
        ref={repulsorGroupRef}
        geometry={resources.repulsorOrbGeo}
        material={resources.repulsorOrbMat}
        visible={false}
      />
      <mesh
        ref={repulsorHaloRef}
        geometry={resources.repulsorHaloGeo}
        material={resources.repulsorHaloMat}
        visible={false}
      />

      {/* 径向动能冲击波扩张能量环 */}
      <mesh ref={shockRingARef} geometry={resources.shockRingGeo} material={resources.shockMatA} />
      <mesh ref={shockRingBRef} geometry={resources.shockRingGeo} material={resources.shockMatB} />
    </group>
  );
}
