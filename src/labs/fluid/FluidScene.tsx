import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  ClampToEdgeWrapping,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
} from "three";
import { playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { QualityTier } from "../../types/nexus";
import {
  FLUID_DISPLAY_FRAGMENT,
  FLUID_DISPLAY_VERTEX,
  FLUID_DYE_FRAGMENT,
  FLUID_QUAD_VERTEX,
  FLUID_VEL_FRAGMENT,
} from "./fluidShaders";

/**
 * 按画质档位返回 GPU 流体双缓冲帧缓冲分辨率。
 */
function simResolutionForTier(tier: QualityTier): number {
  if (tier === "high") return 512;
  if (tier === "medium") return 384;
  return 256;
}

/**
 * 02 流体实验室：全视口 GPU 双缓冲 Ping-Pong 真实流体平流与法线高光仿真。
 * 鼠标划过直接沿光标运动矢量推动粘性流体拖尾与丝绸卷曲，彻底告别矩形边框与固定漩涡贴图。
 */
export default function FluidScene() {
  const { gl, camera, size } = useThree();
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const labPulse = useNexusStore((state) => state.labPulse);
  const reduced = useReducedMotion();

  const simRes = simResolutionForTier(tier);
  const timeRef = useRef(0);
  const lastPulseRef = useRef(labPulse);
  const initialMode = useNexusStore.getState().labModes.fluid;
  const modeWeightsRef = useRef<[number, number, number]>([
    initialMode === 0 ? 1 : 0,
    initialMode === 1 ? 1 : 0,
    initialMode === 2 ? 1 : 0,
  ]);

  const pointerUvRef = useRef(new Vector2(0.5, 0.5));
  const prevPointerUvRef = useRef(new Vector2(0.5, 0.5));
  const pointerVelRef = useRef(new Vector2(0, 0));
  const pointerActiveRef = useRef(false);
  const pointerMovedRef = useRef(false);

  const pulsePosRef = useRef(new Vector2(0.5, 0.5));
  const pulseStrengthRef = useRef(0);

  // 初始化固定正视相机位置，使全屏流体无缝铺满整个视口
  useEffect(() => {
    camera.position.set(0, 0, 5.0);
    camera.lookAt(0, 0, 0);
    return () => {
      camera.position.set(0, 0, 7.6);
      camera.lookAt(0, 0, 0);
    };
  }, [camera]);

  // 检测浮点渲染缓冲支持情况，安全兼容 Apple Silicon 与软件渲染环境
  const fboType = useMemo(() => {
    const ext = gl.extensions.get("EXT_color_buffer_float") || gl.extensions.get("EXT_color_buffer_half_float");
    return ext ? HalfFloatType : UnsignedByteType;
  }, [gl]);

  // 离屏 Ping-Pong 速度场与颜料场双缓冲（各两份交替读写）
  const sim = useMemo(() => {
    const opts = {
      type: fboType,
      format: RGBAFormat,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      wrapS: ClampToEdgeWrapping,
      wrapT: ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    };

    const velA = new WebGLRenderTarget(simRes, simRes, opts);
    const velB = new WebGLRenderTarget(simRes, simRes, opts);
    const dyeA = new WebGLRenderTarget(simRes, simRes, opts);
    const dyeB = new WebGLRenderTarget(simRes, simRes, opts);

    const quadGeo = new PlaneGeometry(2, 2);
    const orthoCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const velScene = new Scene();
    const dyeScene = new Scene();

    const velMat = new ShaderMaterial({
      vertexShader: FLUID_QUAD_VERTEX,
      fragmentShader: FLUID_VEL_FRAGMENT,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uVel: { value: velA.texture },
        uTexel: { value: new Vector2(1 / simRes, 1 / simRes) },
        uDt: { value: 0.016 },
        uTime: { value: 0 },
        uIntensity: { value: 0.6 },
        uSpeed: { value: 0.52 },
        uDetail: { value: 0.65 },
        uAspect: { value: 16 / 9 },
        uPrevPointer: { value: new Vector2(0.5, 0.5) },
        uPointer: { value: new Vector2(0.5, 0.5) },
        uPointerVel: { value: new Vector2(0, 0) },
        uPointerActive: { value: 0 },
        uPulsePos: { value: new Vector2(0.5, 0.5) },
        uPulseStrength: { value: 0 },
      },
    });

    const dyeMat = new ShaderMaterial({
      vertexShader: FLUID_QUAD_VERTEX,
      fragmentShader: FLUID_DYE_FRAGMENT,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uVel: { value: velB.texture },
        uDye: { value: dyeA.texture },
        uTexel: { value: new Vector2(1 / simRes, 1 / simRes) },
        uDt: { value: 0.016 },
        uTime: { value: 0 },
        uIntensity: { value: 0.6 },
        uSpeed: { value: 0.52 },
        uAspect: { value: 16 / 9 },
        uPrevPointer: { value: new Vector2(0.5, 0.5) },
        uPointer: { value: new Vector2(0.5, 0.5) },
        uPointerVel: { value: new Vector2(0, 0) },
        uPointerActive: { value: 0 },
        uPulsePos: { value: new Vector2(0.5, 0.5) },
        uPulseStrength: { value: 0 },
      },
    });

    velScene.add(new Mesh(quadGeo, velMat));
    dyeScene.add(new Mesh(quadGeo, dyeMat));

    const displayGeo = new PlaneGeometry(1, 1);
    const displayMat = new ShaderMaterial({
      vertexShader: FLUID_DISPLAY_VERTEX,
      fragmentShader: FLUID_DISPLAY_FRAGMENT,
      depthWrite: false,
      uniforms: {
        uDye: { value: dyeA.texture },
        uVel: { value: velA.texture },
        uTexel: { value: new Vector2(1 / simRes, 1 / simRes) },
        uTime: { value: 0 },
        uIntensity: { value: 0.6 },
        uDetail: { value: 0.65 },
        uMode0: { value: 1 },
        uMode1: { value: 0 },
        uMode2: { value: 0 },
      },
    });

    return {
      velRead: velA,
      velWrite: velB,
      dyeRead: dyeA,
      dyeWrite: dyeB,
      quadGeo,
      orthoCam,
      velScene,
      dyeScene,
      velMat,
      dyeMat,
      displayGeo,
      displayMat,
      initialized: false,
    };
  }, [fboType, simRes]);

  useEffect(() => {
    return () => {
      sim.velRead.dispose();
      sim.velWrite.dispose();
      sim.dyeRead.dispose();
      sim.dyeWrite.dispose();
      sim.quadGeo.dispose();
      sim.velMat.dispose();
      sim.dyeMat.dispose();
      sim.displayGeo.dispose();
      sim.displayMat.dispose();
    };
  }, [sim]);

  // 响应右侧控制台「注入高能涡环」按钮，在画面中心激发径向液态涟漪与丝绸绽放
  useEffect(() => {
    if (labPulse === lastPulseRef.current) return;
    lastPulseRef.current = labPulse;
    pulsePosRef.current.set(0.5, 0.5);
    pulseStrengthRef.current = 1.0;
    playTick("mid");
  }, [labPulse]);

  // 根据当前透视相机精确计算满屏尺寸（包含跃迁 FOV 扩大时的安全余量）
  const planeScale = useMemo<[number, number, number]>(() => {
    const fov = camera instanceof PerspectiveCamera ? camera.fov : 38;
    const dist = 5.0;
    const h = 2 * Math.tan((fov * Math.PI) / 360) * dist * 1.12;
    const aspect = Math.max(0.4, size.width / Math.max(1, size.height));
    return [h * aspect, h, 1];
  }, [camera, size.height, size.width]);

  const meshRef = useRef<Mesh | null>(null);

  /**
   * 指针滑过全屏流体：计算真实二维切向速度向量并沿线段连续注入流体动量。
   */
  const handlePointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!event.uv) return;
    const u = event.uv.x;
    const v = event.uv.y;

    if (!pointerActiveRef.current) {
      prevPointerUvRef.current.set(u, v);
      pointerUvRef.current.set(u, v);
      pointerVelRef.current.set(0, 0);
      pointerActiveRef.current = true;
      pointerMovedRef.current = false;
      return;
    }

    const du = u - pointerUvRef.current.x;
    const dv = v - pointerUvRef.current.y;
    if (Math.hypot(du, dv) < 0.0005) return;

    prevPointerUvRef.current.copy(pointerUvRef.current);
    pointerUvRef.current.set(u, v);
    const aspect = Math.max(0.5, size.width / Math.max(1, size.height));
    pointerVelRef.current.set(
      Math.max(-1.6, Math.min(1.6, du * 24.0 * aspect)),
      Math.max(-1.6, Math.min(1.6, dv * 24.0)),
    );
    pointerMovedRef.current = true;
  };

  /**
   * 离开画布时清除指针历史，避免再次进入产生跨屏跳变拖线。
   */
  const handlePointerOut = () => {
    pointerActiveRef.current = false;
    pointerMovedRef.current = false;
    pointerVelRef.current.set(0, 0);
  };

  /**
   * 点击液面激发柔和径向水波与丝绸光晕绽放。
   */
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    if (!event.uv) return;
    pulsePosRef.current.set(event.uv.x, event.uv.y);
    pulseStrengthRef.current = 1.0;
    playTick("mid");
  };

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.033);
    const store = useNexusStore.getState();
    const params = store.labParams.fluid;
    const intensity = params.intensity / 100;
    const speed = params.speed / 100;
    const detail = params.detail / 100;
    const activeMode = store.labModes.fluid;
    const aspect = Math.max(0.5, size.width / Math.max(1, size.height));

    // 动态适配跃迁 FOV 变化，保证流体画面永远铺满全屏零露边
    if (meshRef.current && camera instanceof PerspectiveCamera) {
      const h = 2 * Math.tan((camera.fov * Math.PI) / 360) * 5.0 * 1.14;
      meshRef.current.scale.set(h * aspect, h, 1);
    }

    // 首次渲染前初始化速度场为中性 0.5（零速度）并预热 22 步，让入场第一帧即满屏丝绸流光
    if (!sim.initialized) {
      const prevTarget = gl.getRenderTarget();
      gl.setRenderTarget(sim.velRead);
      gl.setClearColor(0x808080, 1);
      gl.clear(true, false, false);
      gl.setRenderTarget(sim.velWrite);
      gl.clear(true, false, false);
      gl.setRenderTarget(sim.dyeRead);
      gl.setClearColor(0x000000, 1);
      gl.clear(true, false, false);
      gl.setRenderTarget(sim.dyeWrite);
      gl.clear(true, false, false);

      const vu = sim.velMat.uniforms;
      const du = sim.dyeMat.uniforms;
      vu.uIntensity.value = intensity;
      vu.uSpeed.value = speed;
      vu.uDetail.value = detail;
      vu.uAspect.value = aspect;
      vu.uPointerActive.value = 0;
      vu.uPulseStrength.value = 0;
      du.uIntensity.value = intensity;
      du.uSpeed.value = speed;
      du.uAspect.value = aspect;
      du.uPointerActive.value = 0;
      du.uPulseStrength.value = 0;

      for (let w = 0; w < 22; w += 1) {
        timeRef.current += 0.055;
        vu.uVel.value = sim.velRead.texture;
        vu.uDt.value = 0.055;
        vu.uTime.value = timeRef.current;
        gl.setRenderTarget(sim.velWrite);
        gl.render(sim.velScene, sim.orthoCam);
        const tv = sim.velRead;
        sim.velRead = sim.velWrite;
        sim.velWrite = tv;

        du.uVel.value = sim.velRead.texture;
        du.uDye.value = sim.dyeRead.texture;
        du.uDt.value = 0.055;
        du.uTime.value = timeRef.current;
        gl.setRenderTarget(sim.dyeWrite);
        gl.render(sim.dyeScene, sim.orthoCam);
        const td = sim.dyeRead;
        sim.dyeRead = sim.dyeWrite;
        sim.dyeWrite = td;
      }

      gl.setClearColor(0x04060b, 1);
      gl.setRenderTarget(prevTarget);
      sim.initialized = true;
    }

    // 三种奢华液态模式平滑插值
    const weights = modeWeightsRef.current;
    const modeRate = 1 - Math.exp(-dt * 4.8);
    for (let i = 0; i < 3; i += 1) {
      const target = i === activeMode ? 1 : 0;
      weights[i] += (target - weights[i]) * modeRate;
    }
    const wSum = weights[0] + weights[1] + weights[2] || 1;
    const w0 = weights[0] / wSum;
    const w1 = weights[1] / wSum;
    const w2 = weights[2] / wSum;

    if (!paused) {
      const stepDt = dt * (reduced ? 0.38 : 1.0);
      timeRef.current += stepDt;

      const prevTarget = gl.getRenderTarget();
      const activeFlag = pointerMovedRef.current ? 1 : 0;

      // Pass 1: 速度场平流 + Curl 剪切 + 鼠标动量注入
      const vu = sim.velMat.uniforms;
      vu.uVel.value = sim.velRead.texture;
      vu.uDt.value = stepDt;
      vu.uTime.value = timeRef.current;
      vu.uIntensity.value = intensity;
      vu.uSpeed.value = speed;
      vu.uDetail.value = detail;
      vu.uAspect.value = aspect;
      vu.uPrevPointer.value.copy(prevPointerUvRef.current);
      vu.uPointer.value.copy(pointerUvRef.current);
      vu.uPointerVel.value.copy(pointerVelRef.current);
      vu.uPointerActive.value = activeFlag;
      vu.uPulsePos.value.copy(pulsePosRef.current);
      vu.uPulseStrength.value = pulseStrengthRef.current;

      gl.setRenderTarget(sim.velWrite);
      gl.render(sim.velScene, sim.orthoCam);

      // 交换速度场读写缓冲
      const tmpVel = sim.velRead;
      sim.velRead = sim.velWrite;
      sim.velWrite = tmpVel;

      // Pass 2: 颜料与高度场沿最新速度场平流
      const du = sim.dyeMat.uniforms;
      du.uVel.value = sim.velRead.texture;
      du.uDye.value = sim.dyeRead.texture;
      du.uDt.value = stepDt;
      du.uTime.value = timeRef.current;
      du.uIntensity.value = intensity;
      du.uSpeed.value = speed;
      du.uAspect.value = aspect;
      du.uPrevPointer.value.copy(prevPointerUvRef.current);
      du.uPointer.value.copy(pointerUvRef.current);
      du.uPointerVel.value.copy(pointerVelRef.current);
      du.uPointerActive.value = activeFlag;
      du.uPulsePos.value.copy(pulsePosRef.current);
      du.uPulseStrength.value = pulseStrengthRef.current;

      gl.setRenderTarget(sim.dyeWrite);
      gl.render(sim.dyeScene, sim.orthoCam);

      const tmpDye = sim.dyeRead;
      sim.dyeRead = sim.dyeWrite;
      sim.dyeWrite = tmpDye;

      gl.setRenderTarget(prevTarget);

      // 单帧动量注入后重置移动标志并衰减脉冲
      pointerMovedRef.current = false;
      pulseStrengthRef.current *= Math.exp(-dt * 7.5);
      if (pulseStrengthRef.current < 0.005) pulseStrengthRef.current = 0;
    }

    // 同步全屏液态光学显示材质
    const dispU = sim.displayMat.uniforms;
    dispU.uDye.value = sim.dyeRead.texture;
    dispU.uVel.value = sim.velRead.texture;
    dispU.uTime.value = timeRef.current;
    dispU.uIntensity.value = intensity;
    dispU.uDetail.value = detail;
    dispU.uMode0.value = w0;
    dispU.uMode1.value = w1;
    dispU.uMode2.value = w2;
  });

  return (
    <mesh
      ref={meshRef}
      geometry={sim.displayGeo}
      material={sim.displayMat}
      scale={planeScale}
      onPointerMove={handlePointerMove}
      onPointerOut={handlePointerOut}
      onClick={handleClick}
    />
  );
}
