import { Environment, Lightformer } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  EdgesGeometry,
  Euler,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Path,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TorusKnotGeometry,
  Vector2,
  Vector3,
} from "three";
import { playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LabCameraRig } from "../shared/LabCameraRig";
import {
  createManifoldDustMaterial,
  createSculptedManifoldMaterial,
  createVaultHeartMaterial,
} from "./geometryShaders";

type GeometryMode = 0 | 1 | 2;

type VertexPin = {
  layerIndex: 0 | 1 | 2;
  localPos: Vector3;
  phase: number;
};

const TOWER_LAYERS = 56;
const COLOR_OBSIDIAN_SLAB = new Color("#151924");
const COLOR_TITANIUM_SLAB = new Color("#262d3f");
const COLOR_CHAMPAGNE_RIM = new Color("#e8c48e");
const COLOR_PLATINUM_RIM = new Color("#dbe7fa");
const COLOR_GOLD_PULSE = new Color(1.75, 1.48, 1.05);

/**
 * 提取多面体去重顶点，用于挂载精密香槟金微棱锥节点。
 */
function extractUniqueVertices(geometry: BufferGeometry): Vector3[] {
  const pos = geometry.getAttribute("position");
  const seen = new Set<string>();
  const vertices: Vector3[] = [];
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 1000)}_${Math.round(y * 1000)}_${Math.round(z * 1000)}`;
    if (!seen.has(key)) {
      seen.add(key);
      vertices.push(new Vector3(x, y, z));
    }
  }
  return vertices;
}

/**
 * 构建带精密倒角的六边形建筑楼板几何体，呈现黑曜石参数化摩天雕塑质感。
 */
function createChamferedHexRing(outerR: number, innerR: number, depth: number, bevel: number): ExtrudeGeometry {
  const shape = new Shape();
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hole = new Path();
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * innerR;
    const y = Math.sin(a) * innerR;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  shape.holes.push(hole);

  const geo = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

/**
 * 沿 (2, 3) 环面结空间曲线采样精密金色微尘粒子，烘托数学流形的优雅空间轨迹。
 */
function buildManifoldDustGeometry(count: number): BufferGeometry {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const t = (i / count) * Math.PI * 2;
    const seed = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    const frac = seed - Math.floor(seed);
    const p = 2;
    const q = 3;
    const r = 1.48 * (0.5 * (2 + Math.cos(q * t)));
    const spread = 0.28 + frac * 0.44;
    const phi = frac * Math.PI * 2;

    positions[i * 3] = r * Math.cos(p * t) + Math.cos(phi) * spread;
    positions[i * 3 + 1] = 1.48 * 0.5 * Math.sin(q * t) + Math.sin(phi) * spread;
    positions[i * 3 + 2] = r * Math.sin(p * t) + Math.cos(phi * 1.7) * spread;
    seeds[i] = frac;
    sizes[i] = 1.1 + frac * 2.1;
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setAttribute("aSeed", new BufferAttribute(seeds, 1));
  geo.setAttribute("aSize", new BufferAttribute(sizes, 1));
  return geo;
}

/**
 * 生成外围建筑级精密游标刻度线段（克制香槟金与暗钛，类似瑞士陀飞轮刻度盘）。
 */
function createCaliperTicks(radius: number, count: number, majorEvery: number): BufferGeometry {
  const positions = new Float32Array(count * 2 * 3);
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    const major = i % majorEvery === 0;
    const r0 = radius - (major ? 0.12 : 0.05);
    const r1 = radius + (major ? 0.05 : 0.02);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const b = i * 6;
    positions[b] = c * r0;
    positions[b + 1] = 0;
    positions[b + 2] = s * r0;
    positions[b + 3] = c * r1;
    positions[b + 4] = 0;
    positions[b + 5] = s * r1;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  return geo;
}

/**
 * 04 几何生成器：博物馆级暗奢建筑参数化动态雕塑。
 * 包含精雕黑曜香槟金超维流形、瑞士陀飞轮式量子晶格核与 56 层黑曜金边参数化星轨塔。
 */
export default function GeometryScene() {
  const { gl, invalidate } = useThree();
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const labModeRaw = useNexusStore((state) => state.labModes.geometry);
  const labPulse = useNexusStore((state) => state.labPulse);
  const reduced = useReducedMotion();

  const mode = Math.max(0, Math.min(2, Math.round(labModeRaw))) as GeometryMode;

  const rootRef = useRef<Group | null>(null);
  const manifoldGroupRef = useRef<Group | null>(null);
  const gyroRingARef = useRef<Mesh | null>(null);
  const gyroRingBRef = useRef<Mesh | null>(null);
  const gyroRingCRef = useRef<Mesh | null>(null);
  const vaultLayer0Ref = useRef<LineSegments | null>(null);
  const vaultLayer1Ref = useRef<LineSegments | null>(null);
  const vaultLayer2Ref = useRef<LineSegments | null>(null);
  const vaultPinsRef = useRef<InstancedMesh | null>(null);
  const towerSlabRef = useRef<InstancedMesh | null>(null);
  const towerRimRef = useRef<InstancedMesh | null>(null);
  const towerCoreRef = useRef<Mesh | null>(null);
  const caliperARef = useRef<Group | null>(null);
  const caliperBRef = useRef<Group | null>(null);

  const elapsedRef = useRef(0);
  const prevPulseRef = useRef(labPulse);
  const pointerSmoothRef = useRef(new Vector2(0, 0));
  const phaseCurRef = useRef(0);
  const phaseTargetRef = useRef(0);
  const waveProgressRef = useRef(1);
  const waveStrengthRef = useRef(0);

  const scratch = useMemo(
    () => ({
      matrix: new Matrix4(),
      pos: new Vector3(),
      scale: new Vector3(),
      euler: new Euler(),
      quat: new Quaternion(),
      color: new Color(),
      layerQuats: [new Quaternion(), new Quaternion(), new Quaternion()],
      layerScales: [1, 1, 1] as [number, number, number],
    }),
    [],
  );

  // 高精细纤细雕塑级 (2,3) 环面流形几何体
  const manifoldGeo = useMemo(() => {
    const tubular = tier === "high" ? 280 : tier === "medium" ? 196 : 128;
    const radial = tier === "high" ? 56 : tier === "medium" ? 38 : 26;
    return new TorusKnotGeometry(1.42, 0.23, tubular, radial, 2, 3);
  }, [tier]);

  useEffect(() => () => manifoldGeo.dispose(), [manifoldGeo]);

  const resources = useMemo(() => {
    const manifoldMat = createSculptedManifoldMaterial();
    const dustGeo = buildManifoldDustGeometry(tier === "low" ? 260 : 520);
    const dustMat = createManifoldDustMaterial();
    const vaultHeartMat = createVaultHeartMaterial();

    // 精密拉丝暗钛与香槟金金属材质（充分反射棚拍 IBL）
    const darkTitaniumMat = new MeshPhysicalMaterial({
      color: "#161b26",
      metalness: 0.94,
      roughness: 0.22,
      clearcoat: 0.55,
      clearcoatRoughness: 0.16,
    });
    const brushedGoldMat = new MeshPhysicalMaterial({
      color: "#e6be82",
      metalness: 0.96,
      roughness: 0.18,
      clearcoat: 0.45,
      clearcoatRoughness: 0.18,
    });

    // 模式 1：三层同心陀飞轮开弧金属环 + 精密柏拉图多面体晶格 + 金色微棱节点
    const gyroArcA = new TorusGeometry(2.14, 0.022, 16, 128, Math.PI * 1.48);
    const gyroArcB = new TorusGeometry(1.76, 0.018, 16, 128, Math.PI * 1.38);
    const gyroArcC = new TorusGeometry(1.36, 0.014, 16, 112, Math.PI * 1.55);

    const icoOuter = new IcosahedronGeometry(1.94, 0);
    const dodecMid = new DodecahedronGeometry(1.48, 0);
    const octaInner = new OctahedronGeometry(1.06, 0);

    const edge0 = new EdgesGeometry(icoOuter);
    const edge1 = new EdgesGeometry(dodecMid);
    const edge2 = new EdgesGeometry(octaInner);

    const pins: VertexPin[] = [];
    ([icoOuter, dodecMid, octaInner] as const).forEach((g, idx) => {
      extractUniqueVertices(g).forEach((v, i) => {
        pins.push({ layerIndex: idx as 0 | 1 | 2, localPos: v, phase: idx * 1.4 + i * 0.37 });
      });
      g.dispose();
    });

    const lineGoldMat = new LineBasicMaterial({
      color: "#e8c48e",
      transparent: true,
      opacity: 0.42,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const linePlatinumMat = new LineBasicMaterial({
      color: "#c6daf6",
      transparent: true,
      opacity: 0.34,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const lineIndigoMat = new LineBasicMaterial({
      color: "#8b88ff",
      transparent: true,
      opacity: 0.46,
      blending: AdditiveBlending,
      depthWrite: false,
    });

    const heartGeo = new SphereGeometry(0.66, 96, 96);
    const pinGeo = new OctahedronGeometry(0.044, 0);
    const pinMat = new MeshBasicMaterial({ color: "#ffffff", toneMapped: false });

    // 模式 2：56 层黑曜石倒角建筑楼板 + 细金边环 + 中央金光脊柱
    const towerSlabGeo = createChamferedHexRing(1.26, 0.72, 0.036, 0.009);
    const towerRimGeo = createChamferedHexRing(1.285, 1.248, 0.014, 0.003);
    const towerCoreGeo = new CylinderGeometry(0.055, 0.055, 4.75, 12);

    const towerSlabMat = new MeshStandardMaterial({
      color: "#ffffff",
      metalness: 0.92,
      roughness: 0.24,
      flatShading: true,
    });
    const towerRimMat = new MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
    const towerCoreMat = new MeshStandardMaterial({
      color: "#e8c48e",
      emissive: "#a67c44",
      emissiveIntensity: 0.55,
      metalness: 0.95,
      roughness: 0.2,
    });

    // 外围极简瑞士游标星轨弧（克制暗钛+香槟金刻度，彻底去除廉价荧光粗圈）
    const caliperArcA = new TorusGeometry(2.84, 0.007, 10, 144, Math.PI * 1.68);
    const caliperArcB = new TorusGeometry(3.16, 0.006, 10, 144, Math.PI * 1.32);
    const caliperTicksA = createCaliperTicks(2.84, 72, 6);
    const caliperTicksB = createCaliperTicks(3.16, 48, 4);
    const hitGeo = new SphereGeometry(2.7, 20, 16);

    const caliperGoldLine = new LineBasicMaterial({
      color: "#e8c48e",
      transparent: true,
      opacity: 0.28,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const caliperSilverLine = new LineBasicMaterial({
      color: "#a4b8d8",
      transparent: true,
      opacity: 0.2,
      blending: AdditiveBlending,
      depthWrite: false,
    });

    return {
      manifoldMat,
      dustGeo,
      dustMat,
      vaultHeartMat,
      darkTitaniumMat,
      brushedGoldMat,
      gyroArcA,
      gyroArcB,
      gyroArcC,
      edge0,
      edge1,
      edge2,
      pins,
      lineGoldMat,
      linePlatinumMat,
      lineIndigoMat,
      heartGeo,
      pinGeo,
      pinMat,
      towerSlabGeo,
      towerRimGeo,
      towerCoreGeo,
      towerSlabMat,
      towerRimMat,
      towerCoreMat,
      caliperArcA,
      caliperArcB,
      caliperTicksA,
      caliperTicksB,
      hitGeo,
      caliperGoldLine,
      caliperSilverLine,
    };
  }, [tier]);

  useEffect(() => {
    return () => {
      resources.manifoldMat.dispose();
      resources.dustGeo.dispose();
      resources.dustMat.dispose();
      resources.vaultHeartMat.dispose();
      resources.darkTitaniumMat.dispose();
      resources.brushedGoldMat.dispose();
      resources.gyroArcA.dispose();
      resources.gyroArcB.dispose();
      resources.gyroArcC.dispose();
      resources.edge0.dispose();
      resources.edge1.dispose();
      resources.edge2.dispose();
      resources.lineGoldMat.dispose();
      resources.linePlatinumMat.dispose();
      resources.lineIndigoMat.dispose();
      resources.heartGeo.dispose();
      resources.pinGeo.dispose();
      resources.pinMat.dispose();
      resources.towerSlabGeo.dispose();
      resources.towerRimGeo.dispose();
      resources.towerCoreGeo.dispose();
      resources.towerSlabMat.dispose();
      resources.towerRimMat.dispose();
      resources.towerCoreMat.dispose();
      resources.caliperArcA.dispose();
      resources.caliperArcB.dispose();
      resources.caliperTicksA.dispose();
      resources.caliperTicksB.dispose();
      resources.hitGeo.dispose();
      resources.caliperGoldLine.dispose();
      resources.caliperSilverLine.dispose();
    };
  }, [resources]);

  /**
   * 触发相位重构：推进空间拓扑相位并沿雕塑纵轴释放一道香槟金高光能量波。
   */
  const triggerReconfig = () => {
    phaseTargetRef.current += Math.PI * 0.5;
    waveProgressRef.current = 0;
    waveStrengthRef.current = 1.0;
    playTick("mid");
    invalidate();
  };

  useEffect(() => {
    if (labPulse === prevPulseRef.current) return;
    prevPulseRef.current = labPulse;
    triggerReconfig();
  }, [labPulse]);

  useEffect(() => {
    waveProgressRef.current = 0;
    waveStrengthRef.current = 0.72;
    invalidate();
  }, [mode, invalidate]);

  /**
   * 点击雕塑激发相位重构，过滤轨道拖拽手势。
   */
  const handleSculptureClick = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 6) return;
    event.stopPropagation();
    triggerReconfig();
  };

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useNexusStore.getState();
    const params = store.labParams.geometry;
    const intensity = params.intensity / 100;
    const speed = params.speed / 100;
    const detail = params.detail / 100;
    const currentMode = Math.max(0, Math.min(2, Math.round(store.labModes.geometry))) as GeometryMode;

    const pLerp = 1 - Math.exp(-dt * 7.0);
    const pAmp = reduced ? 0.35 : 1.0;
    pointerSmoothRef.current.x += (state.pointer.x * pAmp - pointerSmoothRef.current.x) * pLerp;
    pointerSmoothRef.current.y += (state.pointer.y * pAmp - pointerSmoothRef.current.y) * pLerp;
    const ptrX = pointerSmoothRef.current.x;
    const ptrY = pointerSmoothRef.current.y;

    const motionScale = reduced ? 0.28 : 1.0;
    const rate = (0.24 + speed * 1.45) * motionScale;

    if (!paused) {
      elapsedRef.current += dt * rate;
      phaseCurRef.current += (phaseTargetRef.current - phaseCurRef.current) * (1 - Math.exp(-dt * 4.5));
      if (waveProgressRef.current < 1) {
        waveProgressRef.current = Math.min(1, waveProgressRef.current + dt * 1.15);
        waveStrengthRef.current = Math.sin(waveProgressRef.current * Math.PI);
      } else {
        waveStrengthRef.current *= Math.exp(-dt * 4.0);
      }
    }

    const t = elapsedRef.current;
    const phase = phaseCurRef.current;
    const waveY = -2.6 + waveProgressRef.current * 5.2;
    const waveStrength = waveStrengthRef.current;

    if (rootRef.current) {
      rootRef.current.rotation.x = ptrY * 0.22;
      rootRef.current.rotation.z = -ptrX * 0.14;
    }

    if (caliperARef.current) {
      caliperARef.current.rotation.y = t * 0.18 + ptrX * 0.25;
      caliperARef.current.rotation.x = Math.sin(t * 0.28) * 0.1 + ptrY * 0.16;
    }
    if (caliperBRef.current) {
      caliperBRef.current.rotation.y = -t * 0.14 - ptrX * 0.18;
      caliperBRef.current.rotation.x = 0.56 + ptrY * 0.14;
      caliperBRef.current.rotation.z = -0.32;
    }

    // 模式 0：精雕黑曜香槟金超维流形 + 测地金尘
    if (currentMode === 0) {
      if (manifoldGroupRef.current) {
        manifoldGroupRef.current.rotation.y = t * 0.3 + phase * 0.28;
        manifoldGroupRef.current.rotation.x = Math.sin(t * 0.38) * 0.16;
      }
      const mu = resources.manifoldMat.uniforms;
      mu.uTime.value = t;
      mu.uIntensity.value = intensity;
      mu.uDetail.value = detail;
      mu.uPhase.value = phase;
      mu.uPointer.value.set(ptrX, ptrY);
      mu.uWaveY.value = waveY;
      mu.uWaveStrength.value = waveStrength;

      resources.dustMat.uniforms.uTime.value = t;
      resources.dustMat.uniforms.uPixelRatio.value = Math.min(2, gl.getPixelRatio());
      resources.dustMat.uniforms.uBoost.value = waveStrength;
    }

    // 模式 1：精密陀飞轮量子晶格核
    if (currentMode === 1) {
      if (gyroRingARef.current) {
        gyroRingARef.current.rotation.set(t * 0.22 + ptrY * 0.3, t * 0.34 + phase * 0.3, 0.38);
      }
      if (gyroRingBRef.current) {
        gyroRingBRef.current.rotation.set(-t * 0.32 + 0.8, -t * 0.24 - phase * 0.4, ptrX * 0.35);
      }
      if (gyroRingCRef.current) {
        gyroRingCRef.current.rotation.set(t * 0.44 - 0.5, t * 0.48 + phase * 0.5, -t * 0.22);
      }

      const breath = 0.03 + intensity * 0.1;
      scratch.layerScales[0] = 1 + Math.sin(t * 1.1 + phase) * breath;
      scratch.layerScales[1] = 1 + Math.cos(t * 1.45 + phase + 1.1) * breath;
      scratch.layerScales[2] = 1 + Math.sin(t * 1.85 + phase + 2.2) * breath;

      scratch.euler.set(t * 0.15 + ptrY * 0.35, t * 0.22 + phase * 0.25, ptrX * 0.28);
      scratch.layerQuats[0].setFromEuler(scratch.euler);
      scratch.euler.set(-t * 0.26, -t * 0.32 - phase * 0.4, t * 0.16);
      scratch.layerQuats[1].setFromEuler(scratch.euler);
      scratch.euler.set(t * 0.38, t * 0.46 + phase * 0.55, -t * 0.28);
      scratch.layerQuats[2].setFromEuler(scratch.euler);

      const layers = [vaultLayer0Ref.current, vaultLayer1Ref.current, vaultLayer2Ref.current];
      for (let i = 0; i < 3; i += 1) {
        const mesh = layers[i];
        if (mesh) {
          mesh.quaternion.copy(scratch.layerQuats[i]);
          mesh.scale.setScalar(scratch.layerScales[i]);
        }
      }

      resources.lineGoldMat.opacity = 0.24 + detail * 0.36;
      resources.linePlatinumMat.opacity = 0.2 + detail * 0.32;
      resources.lineIndigoMat.opacity = 0.26 + detail * 0.34;

      const hu = resources.vaultHeartMat.uniforms;
      hu.uTime.value = t;
      hu.uIntensity.value = intensity;
      hu.uDetail.value = detail;
      hu.uPhase.value = phase;
      hu.uWaveStrength.value = waveStrength;

      const pinMesh = vaultPinsRef.current;
      if (pinMesh) {
        for (let i = 0; i < resources.pins.length; i += 1) {
          const pin = resources.pins[i];
          const li = pin.layerIndex;
          scratch.pos
            .copy(pin.localPos)
            .multiplyScalar(scratch.layerScales[li])
            .applyQuaternion(scratch.layerQuats[li]);

          const pulse = 0.78 + 0.28 * Math.sin(t * 2.4 + pin.phase + phase);
          const waveHit = Math.exp(-Math.abs(scratch.pos.y - waveY) * 5.2) * waveStrength;
          scratch.quat.copy(scratch.layerQuats[li]);
          scratch.scale.setScalar((0.72 + detail * 0.5) * pulse + waveHit * 0.85);
          scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale);
          pinMesh.setMatrixAt(i, scratch.matrix);

          scratch.color
            .copy(li === 0 ? COLOR_CHAMPAGNE_RIM : COLOR_PLATINUM_RIM)
            .multiplyScalar(0.82 + detail * 0.45)
            .lerp(COLOR_GOLD_PULSE, Math.min(1, waveHit));
          pinMesh.setColorAt(i, scratch.color);
        }
        pinMesh.instanceMatrix.needsUpdate = true;
        if (pinMesh.instanceColor) pinMesh.instanceColor.needsUpdate = true;
      }
    }

    // 模式 2：56 层黑曜石与拉丝香槟金参数化旋转建筑塔
    if (currentMode === 2) {
      const slabMesh = towerSlabRef.current;
      const rimMesh = towerRimRef.current;
      if (slabMesh && rimMesh) {
        const harmonic = 1.5 + Math.floor(detail * 5) * 0.75;
        const twistAmp = 1.35 + intensity * 3.4;
        const waveAmp = 0.26 + intensity * 0.72;

        for (let i = 0; i < TOWER_LAYERS; i += 1) {
          const u = i / (TOWER_LAYERS - 1);
          const c = u * 2 - 1;
          const y = c * 2.34;

          const twist =
            c * twistAmp +
            Math.sin(u * Math.PI * harmonic + t * 1.15 + phase) * waveAmp +
            ptrX * (0.75 + c * 0.9);

          const envelope = 0.36 + 0.72 * Math.pow(Math.sin(u * Math.PI), 0.58);
          const breathe = 0.86 + 0.2 * Math.cos(u * Math.PI * harmonic - t * 1.45 + phase);
          const waveHit = Math.exp(-Math.abs(y - waveY) * 5.0) * waveStrength;

          const scaleXZ = Math.max(0.28, envelope * breathe + waveHit * 0.12);
          const scaleY = 0.85 + detail * 0.24 + waveHit * 0.22;

          const spiralR = (0.04 + intensity * 0.16) * Math.sin(u * Math.PI);
          const spiralA = u * Math.PI * 2.4 + t * 0.8 + phase;
          const bend = 1 - c * c;
          scratch.pos.set(
            Math.cos(spiralA) * spiralR + ptrX * bend * 0.34,
            y,
            Math.sin(spiralA) * spiralR - ptrY * bend * 0.26,
          );
          scratch.euler.set(ptrY * 0.14 * bend, twist, -ptrX * 0.14 * bend);
          scratch.quat.setFromEuler(scratch.euler);

          scratch.scale.set(scaleXZ, scaleY, scaleXZ);
          scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale);
          slabMesh.setMatrixAt(i, scratch.matrix);

          scratch.color
            .copy(COLOR_OBSIDIAN_SLAB)
            .lerp(COLOR_TITANIUM_SLAB, 0.25 + 0.55 * Math.sin(u * Math.PI));
          if (waveHit > 0.05) {
            scratch.color.lerp(COLOR_CHAMPAGNE_RIM, Math.min(0.45, waveHit * 0.45));
          }
          slabMesh.setColorAt(i, scratch.color);

          scratch.scale.set(scaleXZ * 1.008, scaleY * 1.02, scaleXZ * 1.008);
          scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale);
          rimMesh.setMatrixAt(i, scratch.matrix);

          scratch.color
            .copy(COLOR_CHAMPAGNE_RIM)
            .lerp(COLOR_PLATINUM_RIM, 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(u * Math.PI * 2.0 + t)))
            .multiplyScalar(0.65 + detail * 0.48)
            .lerp(COLOR_GOLD_PULSE, Math.min(1, waveHit * 1.15));
          rimMesh.setColorAt(i, scratch.color);
        }

        slabMesh.instanceMatrix.needsUpdate = true;
        rimMesh.instanceMatrix.needsUpdate = true;
        if (slabMesh.instanceColor) slabMesh.instanceColor.needsUpdate = true;
        if (rimMesh.instanceColor) rimMesh.instanceColor.needsUpdate = true;
      }
      if (towerCoreRef.current) {
        towerCoreRef.current.rotation.y = -t * 0.5;
      }
    }
  });

  return (
    <group>
      <LabCameraRig
        position={[0, 0.36, 8.35]}
        minDistance={3.8}
        maxDistance={13.5}
        autoRotate
        autoRotateSpeed={0.34}
      />

      {/* 高对比建筑雕塑棚拍环境光反射（铂白顶灯 + 香槟金侧刀光 + 深靛背光） */}
      <Environment resolution={tier === "low" ? 128 : 256} frames={1} environmentIntensity={1.3}>
        <Lightformer form="rect" intensity={3.2} color="#EEF5FF" position={[0, 6.8, 2.6]} rotation={[Math.PI / 2.3, 0, 0]} scale={[13, 2.4, 1]} />
        <Lightformer form="rect" intensity={4.0} color="#F2CA8C" position={[7.0, 2.2, 4.4]} rotation={[0, -Math.PI / 2.7, 0.18]} scale={[9.5, 1.7, 1]} />
        <Lightformer form="rect" intensity={2.4} color="#E5A85C" position={[-6.4, -2.2, 3.8]} rotation={[0, Math.PI / 2.6, -0.22]} scale={[8, 1.5, 1]} />
        <Lightformer form="ring" intensity={2.1} color="#7672FF" position={[-4.2, 3.0, -7.2]} rotation={[0, 0.45, 0]} scale={6.0} />
      </Environment>

      <ambientLight intensity={0.18} color="#96a8c8" />
      <directionalLight color="#eef5ff" intensity={2.0} position={[5.2, 7.0, 5.5]} />
      <pointLight color="#f0c888" intensity={5.2} distance={15} decay={1.7} position={[4.2, 1.8, 3.2]} />
      <pointLight color="#7b78ff" intensity={3.2} distance={15} decay={1.7} position={[-4.2, -2.0, -3.5]} />

      <mesh geometry={resources.hitGeo} onClick={handleSculptureClick}>
        <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} side={DoubleSide} />
      </mesh>

      <group ref={rootRef}>
        {mode === 0 && (
          <group ref={manifoldGroupRef}>
            <mesh geometry={manifoldGeo} material={resources.manifoldMat} />
            <points geometry={resources.dustGeo} material={resources.dustMat} frustumCulled={false} />
          </group>
        )}

        {mode === 1 && (
          <group>
            <mesh ref={gyroRingARef} geometry={resources.gyroArcA} material={resources.darkTitaniumMat} />
            <mesh ref={gyroRingBRef} geometry={resources.gyroArcB} material={resources.brushedGoldMat} />
            <mesh ref={gyroRingCRef} geometry={resources.gyroArcC} material={resources.darkTitaniumMat} />
            <lineSegments ref={vaultLayer0Ref} geometry={resources.edge0} material={resources.lineGoldMat} />
            <lineSegments ref={vaultLayer1Ref} geometry={resources.edge1} material={resources.linePlatinumMat} />
            <lineSegments ref={vaultLayer2Ref} geometry={resources.edge2} material={resources.lineIndigoMat} />
            <mesh geometry={resources.heartGeo} material={resources.vaultHeartMat} />
            <instancedMesh
              ref={vaultPinsRef}
              args={[resources.pinGeo, resources.pinMat, resources.pins.length]}
              frustumCulled={false}
            />
          </group>
        )}

        {mode === 2 && (
          <group>
            <instancedMesh
              ref={towerSlabRef}
              args={[resources.towerSlabGeo, resources.towerSlabMat, TOWER_LAYERS]}
              frustumCulled={false}
            />
            <instancedMesh
              ref={towerRimRef}
              args={[resources.towerRimGeo, resources.towerRimMat, TOWER_LAYERS]}
              frustumCulled={false}
            />
            <mesh ref={towerCoreRef} geometry={resources.towerCoreGeo} material={resources.towerCoreMat} />
          </group>
        )}
      </group>

      {/* 外围瑞士陀飞轮式极简刻度游标弧 */}
      <group ref={caliperARef}>
        <mesh geometry={resources.caliperArcA} material={resources.brushedGoldMat} rotation={[Math.PI / 2, 0, 0]} />
        <lineSegments geometry={resources.caliperTicksA} material={resources.caliperGoldLine} />
      </group>
      <group ref={caliperBRef}>
        <mesh geometry={resources.caliperArcB} material={resources.darkTitaniumMat} rotation={[Math.PI / 2, 0, 0]} />
        <lineSegments geometry={resources.caliperTicksB} material={resources.caliperSilverLine} />
      </group>
    </group>
  );
}
