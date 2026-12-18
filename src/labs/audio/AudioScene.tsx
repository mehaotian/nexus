import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PointLight,
  SphereGeometry,
  TorusGeometry,
} from "three";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LabCameraRig } from "../shared/LabCameraRig";
import {
  createResonanceOrbMaterial,
  createSpectrumPillarMaterial,
  createStardustMaterial,
} from "./audioShaders";
import { SPECTRUM_BANDS, SpaceSynthEngine } from "./spaceSynth";

type WaveRingState = {
  active: boolean;
  progress: number;
  speed: number;
  maxScale: number;
  yOffset: number;
  color: Color;
};

const WAVE_POOL_SIZE = 8;
const FLOOR_Y = -1.18;
const OUTER_RADIUS = 3.18;
const INNER_RADIUS = 2.04;

/**
 * 确定性伪随机数生成器，保证星尘分布在不同画质与重渲染间保持一致美感。
 */
function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * 将 0~1 的频段位置与实时能量映射为通透发光的冰晶蓝 → 樱花珠光粉 → 暖香槟金声光色温。
 * 使用闭合余弦色带绕过蓝金互补灰区，既保留梦幻粉金高光又保持深空极致通透。
 */
function writeSpectrumColor(target: Color, bandNorm: number, energy: number, mode: number, shock: number): void {
  // 梦幻珠光高通透色标：冰晶蓝宝石 / 樱花霓虹粉 / 暖珍珠香槟金
  const cIceBlueR = 0.36;
  const cIceBlueG = 0.66;
  const cIceBlueB = 1.48;

  const cSakuraR = 1.44;
  const cSakuraG = 0.54;
  const cSakuraB = 1.24;

  const cPearlGoldR = 1.44;
  const cPearlGoldG = 1.06;
  const cPearlGoldB = 0.72;

  const safeEnergy = Math.min(1.0, Math.max(0, Number.isFinite(energy) ? energy : 0));
  const safeShock = Math.min(1.0, Math.max(0, Number.isFinite(shock) ? shock : 0));
  const phase = (bandNorm + (mode === 1 ? 0.16 : mode === 2 ? 0.32 : 0) + safeEnergy * 0.16) % 1;
  // 周期平滑波：冰晶蓝(0) → 樱花粉(0.5) → 珍珠金(1) → 樱花粉(0.5) → 冰晶蓝(0)，360° 无缝绕开灰区
  const u = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  let r: number;
  let g: number;
  let b: number;

  if (u < 0.5) {
    const t = u * 2;
    r = cIceBlueR + (cSakuraR - cIceBlueR) * t;
    g = cIceBlueG + (cSakuraG - cIceBlueG) * t;
    b = cIceBlueB + (cSakuraB - cIceBlueB) * t;
  } else {
    const t = (u - 0.5) * 2;
    r = cSakuraR + (cPearlGoldR - cSakuraR) * t;
    g = cSakuraG + (cPearlGoldG - cSakuraG) * t;
    b = cSakuraB + (cPearlGoldB - cSakuraB) * t;
  }

  const boost = 0.44 + safeEnergy * 0.62 + safeShock * 0.28;
  target.setRGB(r * boost, g * boost, b * boost);
}

/**
 * 06 声音空间主场景：WebAudio 实时空间合成引擎、64 频段双层环形频谱阵列、声波共振液态球与谐波星尘。
 */
export default function AudioScene() {
  const { gl } = useThree();
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const soundEnabled = useNexusStore((state) => state.soundEnabled);
  const mode = useNexusStore((state) => state.labModes.audio);
  const params = useNexusStore((state) => state.labParams.audio);
  const labPulse = useNexusStore((state) => state.labPulse);
  const reduced = useReducedMotion();

  const outerRingRef = useRef<InstancedMesh | null>(null);
  const innerRingRef = useRef<InstancedMesh | null>(null);
  const orbRef = useRef<Mesh | null>(null);
  const haloGroupRef = useRef<Group | null>(null);
  const coreLightRef = useRef<PointLight | null>(null);
  const waveMeshRefs = useRef<Array<Mesh | null>>(new Array(WAVE_POOL_SIZE).fill(null));
  const waveMatRefs = useRef<Array<MeshBasicMaterial | null>>(new Array(WAVE_POOL_SIZE).fill(null));
  const cursorBeaconRef = useRef<Mesh | null>(null);

  const synthRef = useRef<SpaceSynthEngine | null>(null);
  const bandsRef = useRef<Float32Array>(new Float32Array(SPECTRUM_BANDS));
  const clockRef = useRef(0);
  const shockRef = useRef(0);
  const lastLabPulseRef = useRef(labPulse);
  const prevSoundEnabledRef = useRef(soundEnabled);
  const beatAccumRef = useRef(0);
  const beatStepRef = useRef(0);
  const ambientTimerRef = useRef(0);
  const pointerSmoothRef = useRef({ x: 0, y: 0 });
  const lastPointerRef = useRef({ x: 0, y: 0 });

  const dummyObj = useMemo(() => new Object3D(), []);
  const tmpColor = useMemo(() => new Color(), []);

  // 预分配 8 个可复用扩散 3D 声波光环状态，零运行期 GC 抖动
  const wavePoolRef = useRef<WaveRingState[]>(
    Array.from({ length: WAVE_POOL_SIZE }, () => ({
      active: false,
      progress: 1,
      speed: 0.72,
      maxScale: 6.4,
      yOffset: FLOOR_Y + 0.12,
      color: new Color("#4cf8e8"),
    })),
  );

  // 初始化 WebAudio 空间合成引擎并在组件卸载时彻底销毁释放节点
  useEffect(() => {
    const engine = new SpaceSynthEngine();
    synthRef.current = engine;
    engine.setPlaybackState(useNexusStore.getState().soundEnabled, useNexusStore.getState().paused);
    return () => {
      engine.dispose();
      synthRef.current = null;
    };
  }, []);

  // 同步声音开关与暂停状态；用户首次打开声音时主动唤醒并回响一声空灵和弦
  useEffect(() => {
    const engine = synthRef.current;
    if (!engine) return;
    engine.setPlaybackState(soundEnabled, paused);

    if (soundEnabled && !prevSoundEnabledRef.current && !paused) {
      engine.ensureAudioReady();
      const state = useNexusStore.getState();
      engine.triggerSpatialChord(
        state.labModes.audio,
        state.labParams.audio.intensity / 100,
        state.labParams.audio.detail / 100,
        pointerSmoothRef.current.x,
        pointerSmoothRef.current.y,
      );
      shockRef.current = Math.min(1.4, shockRef.current + 0.85);
    }
    prevSoundEnabledRef.current = soundEnabled;
  }, [soundEnabled, paused]);

  /**
   * 从对象池释放一道向外扩张的 3D 发光声波光环。
   */
  const spawnSoundwaveRing = useCallback((accentHex: string, maxScale = 6.5, speed = 0.68, yOffset = FLOOR_Y + 0.14) => {
    const pool = wavePoolRef.current;
    let slot = pool.find((item) => !item.active);
    if (!slot) {
      // 池满时复用最接近结束的光环
      slot = pool.reduce((oldest, current) => (current.progress > oldest.progress ? current : oldest), pool[0]);
    }
    slot.active = true;
    slot.progress = 0;
    slot.speed = speed;
    slot.maxScale = maxScale;
    slot.yOffset = yOffset;
    slot.color.set(accentHex);
  }, []);

  /**
   * 触发一次空间和弦与全场景声光共振脉冲（尊重静音状态，视觉声波始终 100% 爆发）。
   */
  const fireSpatialChord = useCallback(
    (px: number, py: number) => {
      const state = useNexusStore.getState();
      const currentMode = state.labModes.audio;
      const intensityNorm = state.labParams.audio.intensity / 100;
      const detailNorm = state.labParams.audio.detail / 100;

      synthRef.current?.triggerSpatialChord(currentMode, intensityNorm, detailNorm, px, py);
      shockRef.current = Math.min(1.5, shockRef.current + 1.0);

      const ringColor = currentMode === 1 ? "#f26ad6" : currentMode === 2 ? "#38f8d4" : "#6c9eff";
      spawnSoundwaveRing(ringColor, 6.8, 0.62, FLOOR_Y + 0.16);
      spawnSoundwaveRing("#56f8e2", 5.2, 0.82, 0.25);
    },
    [spawnSoundwaveRing],
  );

  // 监听右侧控制台「触发空间和弦」按钮（labPulse 递增）
  useEffect(() => {
    if (labPulse !== lastLabPulseRef.current) {
      lastLabPulseRef.current = labPulse;
      fireSpatialChord(pointerSmoothRef.current.x, pointerSmoothRef.current.y);
    }
  }, [labPulse, fireSpatialChord]);

  // 构造几何体（64 柱体几何向上平移 0.5 使柱底精准落在地板平面；600+ 星尘粒子）
  const geometries = useMemo(() => {
    const pillar = new BoxGeometry(1, 1, 1);
    pillar.translate(0, 0.5, 0);

    const orbSegs = tier === "low" ? 64 : 96;
    const orb = new SphereGeometry(1.02, orbSegs, orbSegs);
    const waveRing = new TorusGeometry(1.0, 0.024, 12, 96);

    const starCount = tier === "low" ? 640 : tier === "medium" ? 780 : 960;
    const stardust = new BufferGeometry();
    const positions = new Float32Array(starCount * 3);
    const radii = new Float32Array(starCount);
    const angles = new Float32Array(starCount);
    const baseY = new Float32Array(starCount);
    const bandIndex = new Float32Array(starCount);
    const phases = new Float32Array(starCount);
    const sizes = new Float32Array(starCount);

    for (let i = 0; i < starCount; i += 1) {
      const r1 = seededRandom(i * 3 + 1);
      const r2 = seededRandom(i * 3 + 2);
      const r3 = seededRandom(i * 3 + 3);
      const r4 = seededRandom(i * 5 + 7);
      const r5 = seededRandom(i * 7 + 11);

      const radius = 1.65 + Math.pow(r1, 0.72) * 4.4;
      const angle = r2 * Math.PI * 2;
      const y = FLOOR_Y + 0.15 + r3 * 2.95;

      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;

      radii[i] = radius;
      angles[i] = angle;
      baseY[i] = y;
      bandIndex[i] = i % SPECTRUM_BANDS;
      phases[i] = r4 * Math.PI * 2;
      sizes[i] = 0.95 + r5 * 1.65;
    }

    stardust.setAttribute("position", new BufferAttribute(positions, 3));
    stardust.setAttribute("aRadius", new BufferAttribute(radii, 1));
    stardust.setAttribute("aAngle", new BufferAttribute(angles, 1));
    stardust.setAttribute("aBaseY", new BufferAttribute(baseY, 1));
    stardust.setAttribute("aBandIndex", new BufferAttribute(bandIndex, 1));
    stardust.setAttribute("aPhase", new BufferAttribute(phases, 1));
    stardust.setAttribute("aSize", new BufferAttribute(sizes, 1));

    return { pillar, orb, waveRing, stardust };
  }, [tier]);

  // 创建中央共振液态球、频谱光柱与谐波星尘的自定义 GLSL 材质
  const shaders = useMemo(() => {
    const orb = createResonanceOrbMaterial();
    const pillar = createSpectrumPillarMaterial();
    const stardust = createStardustMaterial(bandsRef.current);
    return {
      orbMaterial: orb.material,
      orbUniforms: orb.uniforms,
      pillarMaterial: pillar.material,
      pillarUniforms: pillar.uniforms,
      stardustMaterial: stardust.material,
      stardustUniforms: stardust.uniforms,
    };
  }, []);

  useEffect(() => {
    return () => {
      geometries.pillar.dispose();
      geometries.orb.dispose();
      geometries.waveRing.dispose();
      geometries.stardust.dispose();
    };
  }, [geometries]);

  useEffect(() => {
    return () => {
      shaders.orbMaterial.dispose();
      shaders.pillarMaterial.dispose();
      shaders.stardustMaterial.dispose();
    };
  }, [shaders]);

  /**
   * 处理三维声音空间内的点击手势，过滤视角旋转拖拽并立即触发空间和弦与声波扩张。
   */
  const handleArenaClick = useCallback(
    (event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();
      if (event.delta > 6) return;
      fireSpatialChord(pointerSmoothRef.current.x, pointerSmoothRef.current.y);
    },
    [fireSpatialChord],
  );

  // 挂载时立即初始化双层 64 频段环形柱阵位置与实例颜色，确保暂停态或首帧渲染即呈现完整建筑阵列
  useEffect(() => {
    const outerMesh = outerRingRef.current;
    const innerMesh = innerRingRef.current;
    if (!outerMesh || !innerMesh) return;
    const initialMode = useNexusStore.getState().labModes.audio;

    for (let i = 0; i < SPECTRUM_BANDS; i += 1) {
      const bandNorm = i / (SPECTRUM_BANDS - 1);
      const angle = (i / SPECTRUM_BANDS) * Math.PI * 2;
      const baseEnergy = 0.25 + 0.18 * Math.sin(bandNorm * Math.PI * 4);

      dummyObj.position.set(Math.cos(angle) * OUTER_RADIUS, FLOOR_Y, Math.sin(angle) * OUTER_RADIUS);
      dummyObj.rotation.set(0, -angle + Math.PI * 0.5, 0);
      dummyObj.scale.set(0.088, 0.35 + baseEnergy * 1.4, 0.145);
      dummyObj.updateMatrix();
      outerMesh.setMatrixAt(i, dummyObj.matrix);
      writeSpectrumColor(tmpColor, bandNorm, baseEnergy, initialMode, 0);
      outerMesh.setColorAt(i, tmpColor);

      const innerAngle = angle + Math.PI / SPECTRUM_BANDS;
      dummyObj.position.set(Math.cos(innerAngle) * INNER_RADIUS, FLOOR_Y, Math.sin(innerAngle) * INNER_RADIUS);
      dummyObj.rotation.set(0, -innerAngle + Math.PI * 0.5, 0);
      dummyObj.scale.set(0.058, 0.22 + baseEnergy * 0.85, 0.095);
      dummyObj.updateMatrix();
      innerMesh.setMatrixAt(i, dummyObj.matrix);
      writeSpectrumColor(tmpColor, 1 - bandNorm, baseEnergy, initialMode, 0);
      innerMesh.setColorAt(i, tmpColor);
    }

    outerMesh.instanceMatrix.needsUpdate = true;
    if (outerMesh.instanceColor) outerMesh.instanceColor.needsUpdate = true;
    innerMesh.instanceMatrix.needsUpdate = true;
    if (innerMesh.instanceColor) innerMesh.instanceColor.needsUpdate = true;
  }, [dummyObj, geometries, tmpColor]);

  useFrame((state, rawDelta) => {
    if (paused) return;
    const dt = Math.min(rawDelta, 0.05);
    const intensityNorm = params.intensity / 100;
    const speedNorm = params.speed / 100;
    const detailNorm = params.detail / 100;
    const motionScale = reduced ? 0.3 : 1.0;

    clockRef.current += dt;
    const t = clockRef.current;

    // 指针阻尼追踪，用于滤波器明亮度与模式 2 和声演奏
    const lerpAlpha = 1 - Math.exp(-dt * 10);
    pointerSmoothRef.current.x += (state.pointer.x - pointerSmoothRef.current.x) * lerpAlpha;
    pointerSmoothRef.current.y += (state.pointer.y - pointerSmoothRef.current.y) * lerpAlpha;
    const px = pointerSmoothRef.current.x;
    const py = pointerSmoothRef.current.y;

    const synth = synthRef.current;
    if (synth) {
      synth.setFilterBrightness(py * 0.5 + 0.5, detailNorm);

      // 模式 0：开启声音时以悠扬间隔自动缓缓推进空间泛音和弦
      if (mode === 0 && soundEnabled) {
        ambientTimerRef.current += dt * (0.7 + speedNorm * 0.8);
        if (ambientTimerRef.current >= 4.8) {
          ambientTimerRef.current = 0;
          synth.triggerSpatialChord(0, intensityNorm * 0.82, detailNorm, px, py);
          spawnSoundwaveRing("#5e95ff", 6.2, 0.48, FLOOR_Y + 0.14);
          shockRef.current = Math.min(0.85, shockRef.current + 0.28);
        }
      } else {
        ambientTimerRef.current = 0;
      }

      // 模式 1：赛博脉冲阵按速度滑块对应的 BPM 触发节奏脉冲与节拍光环
      if (mode === 1) {
        const bpm = 76 + speedNorm * 82;
        const stepDuration = 60 / (bpm * 2); // 八分音符步进
        beatAccumRef.current += dt * (reduced ? 0.45 : 1.0);
        if (beatAccumRef.current >= stepDuration) {
          beatAccumRef.current -= stepDuration;
          const step = beatStepRef.current;
          beatStepRef.current += 1;
          synth.triggerBeatPulse(step, intensityNorm, detailNorm);
          if (step % 4 === 0) {
            spawnSoundwaveRing("#f26ad6", 6.6, 0.92, FLOOR_Y + 0.15);
            shockRef.current = Math.min(1.3, shockRef.current + 0.65);
          }
        }
      } else {
        beatAccumRef.current = 0;
      }

      // 模式 2：和声引力环随指针滑动连续拨动五声泛音与涟漪
      if (mode === 2) {
        const moveDist = Math.hypot(state.pointer.x - lastPointerRef.current.x, state.pointer.y - lastPointerRef.current.y);
        if (moveDist > 0.018) {
          const normX = Math.max(0, Math.min(1, state.pointer.x * 0.5 + 0.5));
          const normY = Math.max(0, Math.min(1, state.pointer.y * 0.5 + 0.5));
          const plucked = synth.triggerHarmonicPluck(normX, normY, intensityNorm, detailNorm);
          if (plucked) {
            spawnSoundwaveRing("#38f8d4", 5.0, 0.95, FLOOR_Y + 0.16);
            shockRef.current = Math.min(1.1, shockRef.current + 0.35);
          }
        }
      }
    }
    lastPointerRef.current.x = state.pointer.x;
    lastPointerRef.current.y = state.pointer.y;

    // 衰减声波冲击强度
    shockRef.current *= Math.exp(-dt * 3.4);
    const shock = shockRef.current;

    // 采集并融合 64 频段实时 FFT + 数学谐波频谱能量
    const metrics = synth
      ? synth.sampleSpectrum(bandsRef.current, {
          dt,
          time: t,
          mode,
          intensity: intensityNorm,
          speed: speedNorm,
          detail: detailNorm,
          pointerX: px,
          pointerY: py,
          reduced,
        })
      : { bass: 0.25, mid: 0.25, high: 0.2, overall: 0.24, fftActive: 0 };

    const bands = bandsRef.current;

    // 更新外环 64 根主三维频谱光柱与内环 64 根谐波镜像光柱（双层同心圆环建筑阵列）
    const outerMesh = outerRingRef.current;
    const innerMesh = innerRingRef.current;
    const ringSpin = t * (0.06 + speedNorm * 0.14) * motionScale;

    if (outerMesh && innerMesh) {
      for (let i = 0; i < SPECTRUM_BANDS; i += 1) {
        const bandNorm = i / (SPECTRUM_BANDS - 1);
        const angle = (i / SPECTRUM_BANDS) * Math.PI * 2 + ringSpin;
        const energy = bands[i];

        // 外环纤细声学晶刃（保持优美律动张力同时防止高频峰值冲出顶边过曝）
        const clampedEnergy = Math.min(1.0, Math.max(0, Number.isFinite(energy) ? energy : 0));
        const outerH = 0.28 + clampedEnergy * (1.92 + intensityNorm * 0.78);
        dummyObj.position.set(Math.cos(angle) * OUTER_RADIUS, FLOOR_Y, Math.sin(angle) * OUTER_RADIUS);
        dummyObj.rotation.set(0, -angle + Math.PI * 0.5, 0);
        dummyObj.scale.set(0.084, outerH, 0.135);
        dummyObj.updateMatrix();
        outerMesh.setMatrixAt(i, dummyObj.matrix);

        writeSpectrumColor(tmpColor, bandNorm, clampedEnergy, mode, shock);
        outerMesh.setColorAt(i, tmpColor);

        // 内环谐波伴刃（交错半步角度并镜像读取对称频段，构成精致双层音乐厅阵列）
        const innerAngle = angle + Math.PI / SPECTRUM_BANDS - ringSpin * 1.5;
        const mirrorIdx = (SPECTRUM_BANDS - 1 - i + 12) % SPECTRUM_BANDS;
        const rawInner = bands[mirrorIdx] * 0.8 + clampedEnergy * 0.2;
        const innerEnergy = Math.min(1.0, Math.max(0, Number.isFinite(rawInner) ? rawInner : 0));
        const innerH = 0.16 + innerEnergy * (1.02 + intensityNorm * 0.46);

        dummyObj.position.set(Math.cos(innerAngle) * INNER_RADIUS, FLOOR_Y, Math.sin(innerAngle) * INNER_RADIUS);
        dummyObj.rotation.set(0, -innerAngle + Math.PI * 0.5, 0);
        dummyObj.scale.set(0.056, innerH, 0.09);
        dummyObj.updateMatrix();
        innerMesh.setMatrixAt(i, dummyObj.matrix);

        writeSpectrumColor(tmpColor, 1 - bandNorm, innerEnergy, mode, shock * 0.6);
        innerMesh.setColorAt(i, tmpColor);
      }

      outerMesh.instanceMatrix.needsUpdate = true;
      if (outerMesh.instanceColor) outerMesh.instanceColor.needsUpdate = true;
      innerMesh.instanceMatrix.needsUpdate = true;
      if (innerMesh.instanceColor) innerMesh.instanceColor.needsUpdate = true;
    }

    // 更新频谱柱共享着色器参数
    shaders.pillarUniforms.uTime.value = t;
    shaders.pillarUniforms.uIntensity.value = intensityNorm;
    shaders.pillarUniforms.uDetail.value = detailNorm;
    shaders.pillarUniforms.uShock.value = shock;

    // 更新中央声波共振液态球与环绕谐振轨道环
    const orbU = shaders.orbUniforms;
    orbU.uTime.value = t * (0.75 + speedNorm * 0.85);
    orbU.uBass.value = metrics.bass;
    orbU.uMid.value = metrics.mid;
    orbU.uHigh.value = metrics.high;
    orbU.uIntensity.value = intensityNorm;
    orbU.uDetail.value = detailNorm;
    orbU.uShock.value = shock;
    orbU.uMode.value = mode;
    orbU.uReduced.value = reduced ? 1 : 0;

    if (orbRef.current) {
      orbRef.current.rotation.y = t * (0.28 + speedNorm * 0.35) * motionScale;
      orbRef.current.rotation.z = Math.sin(t * 0.45) * 0.16 * motionScale;
      orbRef.current.position.y = 0.28 + Math.sin(t * 1.1) * 0.09 * motionScale + metrics.bass * 0.14;
    }

    if (haloGroupRef.current) {
      haloGroupRef.current.rotation.y = -t * (0.35 + speedNorm * 0.4) * motionScale;
      haloGroupRef.current.rotation.x = 0.52 + metrics.mid * 0.32 * motionScale;
      haloGroupRef.current.rotation.z = Math.sin(t * 0.6) * 0.25 * motionScale;
      const haloScale = 1 + metrics.bass * 0.18 + shock * 0.22;
      haloGroupRef.current.scale.setScalar(haloScale);
    }

    if (coreLightRef.current) {
      coreLightRef.current.intensity = 4.6 + metrics.overall * 5.8 + shock * 5.5 + metrics.fftActive * 2.4;
    }

    // 更新 600+ 悬浮谐波星尘粒子 Uniform
    const starU = shaders.stardustUniforms;
    starU.uTime.value = t;
    starU.uIntensity.value = intensityNorm;
    starU.uSpeed.value = speedNorm;
    starU.uDetail.value = detailNorm;
    starU.uShock.value = shock;
    starU.uReduced.value = reduced ? 1 : 0;
    starU.uPixelRatio.value = gl.getPixelRatio();

    // 更新扩散 3D 声波光环池
    const pool = wavePoolRef.current;
    for (let i = 0; i < WAVE_POOL_SIZE; i += 1) {
      const wave = pool[i];
      const mesh = waveMeshRefs.current[i];
      const mat = waveMatRefs.current[i];
      if (!mesh || !mat) continue;

      if (!wave.active) {
        mesh.visible = false;
        continue;
      }

      wave.progress += dt * wave.speed * (reduced ? 0.55 : 1.0);
      if (wave.progress >= 1) {
        wave.active = false;
        mesh.visible = false;
        continue;
      }

      mesh.visible = true;
      const eased = 1 - Math.pow(1 - wave.progress, 2.2);
      const scale = 0.85 + eased * wave.maxScale;
      mesh.scale.set(scale, scale, 1 + (1 - wave.progress) * 1.15);
      mesh.position.y = wave.yOffset + Math.sin(wave.progress * Math.PI) * 0.16;
      mat.color.copy(wave.color).multiplyScalar(1.12);
      mat.opacity = Math.pow(1 - wave.progress, 1.7) * 0.78;
    }

    // 模式 2「和声引力环」指针音高信标：沿环面实时标示当前触发的泛音方位
    if (cursorBeaconRef.current) {
      cursorBeaconRef.current.visible = mode === 2;
      if (mode === 2) {
        const cursorAngle = ((px * 0.5 + 0.5) * Math.PI * 2) + ringSpin;
        const beaconR = (OUTER_RADIUS + INNER_RADIUS) * 0.5;
        cursorBeaconRef.current.position.set(
          Math.cos(cursorAngle) * beaconR,
          FLOOR_Y + 0.35 + (py * 0.5 + 0.5) * 1.65,
          Math.sin(cursorAngle) * beaconR,
        );
        const pulse = 1 + metrics.high * 0.8 + shock * 0.6;
        cursorBeaconRef.current.scale.setScalar(pulse);
      }
    }
  });

  return (
    <group>
      <LabCameraRig
        position={[0, 2.5, 9.0]}
        minDistance={4.6}
        maxDistance={15}
        autoRotate
        autoRotateSpeed={0.26}
      />

      {/* 声光剧场基础照明 */}
      <ambientLight intensity={0.22} color="#7698ff" />
      <directionalLight position={[4, 8, 5]} intensity={0.8} color="#d8e8ff" />
      <pointLight ref={coreLightRef} position={[0, 0.5, 0]} color="#5ce8ff" intensity={6.5} distance={15} decay={1.7} />
      <pointLight position={[-4.5, 2.6, -3.5]} color="#d85cff" intensity={4.2} distance={16} decay={1.8} />

      {/* 透明全场地交互点击层：任意点击声场即可演奏空间和弦并激发声波 */}
      <mesh
        position={[0, FLOOR_Y, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onClick={handleArenaClick}
      >
        <circleGeometry args={[7.8, 48]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* 外环 64 根主三维频谱光柱 */}
      <instancedMesh
        ref={outerRingRef}
        args={[geometries.pillar, shaders.pillarMaterial, SPECTRUM_BANDS]}
        frustumCulled={false}
      />

      {/* 内环 64 根谐波镜像光柱，与外环组成双层同心圆环建筑阵列 */}
      <instancedMesh
        ref={innerRingRef}
        args={[geometries.pillar, shaders.pillarMaterial, SPECTRUM_BANDS]}
        frustumCulled={false}
      />

      {/* 中央声波共振液态球 */}
      <mesh
        ref={orbRef}
        position={[0, 0.28, 0]}
        geometry={geometries.orb}
        material={shaders.orbMaterial}
        onClick={handleArenaClick}
      />

      {/* 中央精密三轨谐振细光环（珍珠香槟金 + 冰晶蓝白 + 樱花珠光粉） */}
      <group ref={haloGroupRef} position={[0, 0.28, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.54, 0.0095, 12, 128]} />
          <meshBasicMaterial color={[1.45, 1.18, 0.86]} toneMapped={false} transparent opacity={0.82} />
        </mesh>
        <mesh rotation={[0.45, Math.PI / 3, 0]}>
          <torusGeometry args={[1.72, 0.0075, 12, 128]} />
          <meshBasicMaterial color={[0.96, 1.14, 1.48]} toneMapped={false} transparent opacity={0.62} />
        </mesh>
        <mesh rotation={[-0.62, -Math.PI / 4, 0.2]}>
          <torusGeometry args={[1.92, 0.006, 12, 128]} />
          <meshBasicMaterial color={[1.46, 0.78, 1.38]} toneMapped={false} transparent opacity={0.54} />
        </mesh>
      </group>

      {/* 扩散 3D 声波光环对象池 */}
      {Array.from({ length: WAVE_POOL_SIZE }, (_, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            waveMeshRefs.current[idx] = el;
          }}
          geometry={geometries.waveRing}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, FLOOR_Y + 0.14, 0]}
          visible={false}
        >
          <meshBasicMaterial
            ref={(el) => {
              waveMatRefs.current[idx] = el;
            }}
            color="#56f8e2"
            transparent
            opacity={0}
            blending={AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      ))}

      {/* 模式 2「和声引力环」指针音高发光信标 */}
      <mesh ref={cursorBeaconRef} visible={false}>
        <sphereGeometry args={[0.11, 20, 20]} />
        <meshBasicMaterial color={[0.58, 1.35, 1.24]} toneMapped={false} />
      </mesh>

      {/* 600+ 悬浮谐波星尘粒子场 */}
      <points geometry={geometries.stardust} material={shaders.stardustMaterial} frustumCulled={false} />

      {/* 声场底座同心声学参考环（香槟金 + 深靛蓝精密细线） */}
      <group position={[0, FLOOR_Y - 0.01, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[INNER_RADIUS - 0.14, INNER_RADIUS - 0.125, 128]} />
          <meshBasicMaterial
            color="#e8c48e"
            transparent
            opacity={0.32}
            side={DoubleSide}
            blending={AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[OUTER_RADIUS + 0.18, OUTER_RADIUS + 0.2, 128]} />
          <meshBasicMaterial
            color="#8aa8ff"
            transparent
            opacity={0.28}
            side={DoubleSide}
            blending={AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[OUTER_RADIUS + 1.25, OUTER_RADIUS + 1.265, 128]} />
          <meshBasicMaterial
            color="#e8c48e"
            transparent
            opacity={0.18}
            side={DoubleSide}
            blending={AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      </group>
    </group>
  );
}
