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
  MeshStandardMaterial,
  OctahedronGeometry,
  Path,
  PlaneGeometry,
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
  createGeometryEnvMap,
  createHyperTorusMaterial,
  createHyperTorusWireMaterial,
  createLaserScanMaterial,
  createLiquidCoreMaterial,
  makeHdrColor,
} from "./geometryShaders";

type GeometryMode = 0 | 1 | 2;

type QuantumNodeDescriptor = {
  layerIndex: 0 | 1 | 2 | 3;
  localPos: Vector3;
  phase: number;
};

const TOWER_LAYERS = 44;
const SCAN_MIN_Y = -2.55;
const SCAN_MAX_Y = 2.55;

const COLOR_VIOLET = new Color("#b884ff");
const COLOR_CYAN = new Color("#38f8d4");
const COLOR_INDIGO = new Color("#5a7bff");
const COLOR_HDR_SCAN = new Color(1.15, 2.35, 2.25);

/**
 * 提取多面体几何体中去重后的空间顶点列表，用于在量子晶格节点上精确挂接发光量子节点。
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
 * 构建带精密倒角的六边形建筑环形模块几何体，供分形星轨塔 44 层实例化演化。
 */
function createChamferedHexRingGeometry(
  outerRadius: number,
  innerRadius: number,
  depth: number,
  bevel: number,
): ExtrudeGeometry {
  const shape = new Shape();
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    const x = Math.cos(angle) * outerRadius;
    const y = Math.sin(angle) * outerRadius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hole = new Path();
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    const x = Math.cos(angle) * innerRadius;
    const y = Math.sin(angle) * innerRadius;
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
 * 生成外围刻度星环上的精密径向刻度线段集合，包含主刻度与次刻度层次。
 */
function createStarTickSegments(radius: number, tickCount: number, majorEvery: number): BufferGeometry {
  const positions = new Float32Array(tickCount * 2 * 3);
  for (let i = 0; i < tickCount; i += 1) {
    const angle = (i / tickCount) * Math.PI * 2;
    const isMajor = i % majorEvery === 0;
    const inner = radius - (isMajor ? 0.16 : 0.075);
    const outer = radius + (isMajor ? 0.09 : 0.04);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const base = i * 6;
    positions[base] = cos * inner;
    positions[base + 1] = 0;
    positions[base + 2] = sin * inner;
    positions[base + 3] = cos * outer;
    positions[base + 4] = 0;
    positions[base + 5] = sin * outer;
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  return geo;
}

/**
 * 04 几何生成器主场景：包含超维环面结、量子晶格核与分形星轨塔三种参数化拓扑，以及全息激光扫描仪与外围刻度星环。
 */
export default function GeometryScene() {
  const { gl, invalidate } = useThree();
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const labModeRaw = useNexusStore((state) => state.labModes.geometry);
  const labPulse = useNexusStore((state) => state.labPulse);
  const reduced = useReducedMotion();

  const mode = (Math.max(0, Math.min(2, Math.round(labModeRaw))) as GeometryMode);

  // 场景核心节点引用
  const sculptureRootRef = useRef<Group | null>(null);
  const torusGroupRef = useRef<Group | null>(null);
  const latticeLayer0Ref = useRef<LineSegments | null>(null);
  const latticeLayer1Ref = useRef<LineSegments | null>(null);
  const latticeLayer2Ref = useRef<LineSegments | null>(null);
  const latticeLayer3Ref = useRef<LineSegments | null>(null);
  const quantumNodesRef = useRef<InstancedMesh | null>(null);
  const towerBodyRef = useRef<InstancedMesh | null>(null);
  const towerRimRef = useRef<InstancedMesh | null>(null);
  const towerSpineRef = useRef<Mesh | null>(null);
  const scanPlaneRef = useRef<Mesh | null>(null);
  const starRingARef = useRef<Group | null>(null);
  const starRingBRef = useRef<Group | null>(null);

  // 实时交互与相位重构动画状态
  const elapsedRef = useRef<number>(0);
  const prevPulseRef = useRef<number>(labPulse);
  const pointerSmoothRef = useRef<Vector2>(new Vector2(0, 0));
  const phaseCurrentRef = useRef<number>(0);
  const phaseTargetRef = useRef<number>(0);
  const scanProgressRef = useRef<number>(0.15);
  const scanBurstRef = useRef<number>(0);

  // 帧内复用临时数学对象，杜绝 GC 抖动
  const scratch = useMemo(
    () => ({
      matrix: new Matrix4(),
      pos: new Vector3(),
      scale: new Vector3(),
      euler: new Euler(),
      quat: new Quaternion(),
      color: new Color(),
      layerQuats: [new Quaternion(), new Quaternion(), new Quaternion(), new Quaternion()],
      layerScales: [1, 1, 1, 1] as [number, number, number, number],
    }),
    [],
  );

  const envBundle = useMemo(() => createGeometryEnvMap(gl), [gl]);

  // 随画质分级自适应超维环面结细分度
  const torusGeo = useMemo(() => {
    const tubular = tier === "high" ? 240 : tier === "medium" ? 168 : 112;
    const radial = tier === "high" ? 44 : tier === "medium" ? 32 : 22;
    return new TorusKnotGeometry(1.34, 0.36, tubular, radial, 3, 5);
  }, [tier]);

  useEffect(() => {
    return () => {
      torusGeo.dispose();
    };
  }, [torusGeo]);

  // 构建三种模式与全息扫描系统的全部几何体、节点拓扑和自定义着色器材质
  const resources = useMemo(() => {
    const hyperTorusMat = createHyperTorusMaterial();
    const hyperTorusWireMat = createHyperTorusWireMaterial();
    const liquidCoreMat = createLiquidCoreMaterial();
    const laserScanMat = createLaserScanMaterial();

    // 模式 1：四层嵌套柏拉图多面体晶格及其去重顶点量子节点
    const baseIcoOuter = new IcosahedronGeometry(2.18, 1);
    const baseDodec = new DodecahedronGeometry(1.68, 0);
    const baseIcoInner = new IcosahedronGeometry(1.24, 0);
    const baseOcta = new OctahedronGeometry(0.88, 0);

    const latticeEdges0 = new EdgesGeometry(baseIcoOuter);
    const latticeEdges1 = new EdgesGeometry(baseDodec);
    const latticeEdges2 = new EdgesGeometry(baseIcoInner);
    const latticeEdges3 = new EdgesGeometry(baseOcta);

    const quantumNodes: QuantumNodeDescriptor[] = [];
    const layerGeos = [baseIcoOuter, baseDodec, baseIcoInner, baseOcta] as const;
    layerGeos.forEach((geo, idx) => {
      const verts = extractUniqueVertices(geo);
      for (let i = 0; i < verts.length; i += 1) {
        quantumNodes.push({
          layerIndex: idx as 0 | 1 | 2 | 3,
          localPos: verts[i],
          phase: idx * 1.3 + i * 0.41,
        });
      }
      geo.dispose();
    });

    const latticeMat0 = new LineBasicMaterial({
      color: makeHdrColor("#5a8bff", 1.15),
      transparent: true,
      opacity: 0.46,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const latticeMat1 = new LineBasicMaterial({
      color: makeHdrColor("#b884ff", 1.35),
      transparent: true,
      opacity: 0.62,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const latticeMat2 = new LineBasicMaterial({
      color: makeHdrColor("#38f8d4", 1.38),
      transparent: true,
      opacity: 0.72,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const latticeMat3 = new LineBasicMaterial({
      color: makeHdrColor("#d8f6ff", 1.5),
      transparent: true,
      opacity: 0.85,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const liquidCoreGeo = new IcosahedronGeometry(0.62, 4);
    const quantumNodeGeo = new OctahedronGeometry(0.055, 0);
    const quantumNodeMat = new MeshBasicMaterial({
      color: "#ffffff",
      toneMapped: false,
    });

    // 模式 2：44 层分形星轨塔倒角六边形建筑模块与全息发光边环
    const towerSlabGeo = createChamferedHexRingGeometry(1.18, 0.74, 0.048, 0.012);
    const towerRimGeo = createChamferedHexRingGeometry(1.215, 1.16, 0.022, 0.005);
    const towerSpineGeo = new CylinderGeometry(0.11, 0.11, 4.78, 6);

    const towerSlabMat = new MeshStandardMaterial({
      color: "#ffffff",
      metalness: 0.88,
      roughness: 0.2,
      flatShading: true,
      envMap: envBundle.envMap,
      envMapIntensity: 1.55,
    });
    const towerRimMat = new MeshBasicMaterial({
      color: "#ffffff",
      toneMapped: false,
    });
    const towerSpineMat = new MeshBasicMaterial({
      color: makeHdrColor("#4eead4", 1.25),
      transparent: true,
      opacity: 0.34,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // 全息激光扫描平面与外围刻度星环
    const scanPlaneGeo = new PlaneGeometry(6.0, 6.0);
    const starRingAGeo = new TorusGeometry(2.74, 0.01, 10, 128);
    const starRingBGeo = new TorusGeometry(3.06, 0.009, 10, 128);
    const starTicksAGeo = createStarTickSegments(2.74, 72, 6);
    const starTicksBGeo = createStarTickSegments(3.06, 48, 4);
    const hitSphereGeo = new SphereGeometry(2.7, 24, 18);

    const starRingAMat = new MeshBasicMaterial({
      color: makeHdrColor("#38f8d4", 1.15),
      transparent: true,
      opacity: 0.45,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const starRingBMat = new MeshBasicMaterial({
      color: makeHdrColor("#b884ff", 1.18),
      transparent: true,
      opacity: 0.38,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const starTicksAMat = new LineBasicMaterial({
      color: makeHdrColor("#38f8d4", 1.2),
      transparent: true,
      opacity: 0.55,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const starTicksBMat = new LineBasicMaterial({
      color: makeHdrColor("#b884ff", 1.2),
      transparent: true,
      opacity: 0.46,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    return {
      hyperTorusMat,
      hyperTorusWireMat,
      liquidCoreMat,
      laserScanMat,
      latticeEdges0,
      latticeEdges1,
      latticeEdges2,
      latticeEdges3,
      latticeMat0,
      latticeMat1,
      latticeMat2,
      latticeMat3,
      liquidCoreGeo,
      quantumNodeGeo,
      quantumNodeMat,
      quantumNodes,
      towerSlabGeo,
      towerRimGeo,
      towerSpineGeo,
      towerSlabMat,
      towerRimMat,
      towerSpineMat,
      scanPlaneGeo,
      starRingAGeo,
      starRingBGeo,
      starTicksAGeo,
      starTicksBGeo,
      hitSphereGeo,
      starRingAMat,
      starRingBMat,
      starTicksAMat,
      starTicksBMat,
    };
  }, [envBundle]);

  // 卸载时释放所有手动创建的几何、材质与离线环境贴图
  useEffect(() => {
    return () => {
      resources.hyperTorusMat.dispose();
      resources.hyperTorusWireMat.dispose();
      resources.liquidCoreMat.dispose();
      resources.laserScanMat.dispose();
      resources.latticeEdges0.dispose();
      resources.latticeEdges1.dispose();
      resources.latticeEdges2.dispose();
      resources.latticeEdges3.dispose();
      resources.latticeMat0.dispose();
      resources.latticeMat1.dispose();
      resources.latticeMat2.dispose();
      resources.latticeMat3.dispose();
      resources.liquidCoreGeo.dispose();
      resources.quantumNodeGeo.dispose();
      resources.quantumNodeMat.dispose();
      resources.towerSlabGeo.dispose();
      resources.towerRimGeo.dispose();
      resources.towerSpineGeo.dispose();
      resources.towerSlabMat.dispose();
      resources.towerRimMat.dispose();
      resources.towerSpineMat.dispose();
      resources.scanPlaneGeo.dispose();
      resources.starRingAGeo.dispose();
      resources.starRingBGeo.dispose();
      resources.starTicksAGeo.dispose();
      resources.starTicksBGeo.dispose();
      resources.hitSphereGeo.dispose();
      resources.starRingAMat.dispose();
      resources.starRingBMat.dispose();
      resources.starTicksAMat.dispose();
      resources.starTicksBMat.dispose();
      envBundle.target.dispose();
      envBundle.source.dispose();
    };
  }, [resources, envBundle]);

  /**
   * 触发相位重构：推进多维拓扑相位偏移、立刻发射高速高能全息激光扫描波并播放中频提示音。
   */
  const triggerPhaseReconfig = () => {
    phaseTargetRef.current += Math.PI * 0.5;
    scanProgressRef.current = 0;
    scanBurstRef.current = 1.0;
    playTick("mid");
    invalidate();
  };

  // 响应外部 labPulse 按钮（跳过首次挂载值）
  useEffect(() => {
    if (labPulse === prevPulseRef.current) return;
    prevPulseRef.current = labPulse;
    triggerPhaseReconfig();
  }, [labPulse]);

  // 切换几何拓扑模式时预填充实例化初始姿态并激发高能扫描波，防止暂停状态下出现首帧归零
  useEffect(() => {
    scanProgressRef.current = 0;
    scanBurstRef.current = 0.72;

    if (mode === 1 && quantumNodesRef.current) {
      const nodeMesh = quantumNodesRef.current;
      const nodes = resources.quantumNodes;
      for (let i = 0; i < nodes.length; i += 1) {
        const desc = nodes[i];
        scratch.scale.setScalar(1);
        scratch.quat.identity();
        scratch.matrix.compose(desc.localPos, scratch.quat, scratch.scale);
        nodeMesh.setMatrixAt(i, scratch.matrix);
        nodeMesh.setColorAt(i, desc.layerIndex % 2 === 0 ? COLOR_CYAN : COLOR_VIOLET);
      }
      nodeMesh.instanceMatrix.needsUpdate = true;
      if (nodeMesh.instanceColor) nodeMesh.instanceColor.needsUpdate = true;
    }

    if (mode === 2 && towerBodyRef.current && towerRimRef.current) {
      const slabMesh = towerBodyRef.current;
      const rimMesh = towerRimRef.current;
      for (let i = 0; i < TOWER_LAYERS; i += 1) {
        const u = i / (TOWER_LAYERS - 1);
        const y = (u * 2 - 1) * 2.28;
        const envelope = 0.42 + 0.68 * Math.pow(Math.sin(u * Math.PI), 0.52);
        scratch.pos.set(0, y, 0);
        scratch.euler.set(0, (u * 2 - 1) * 2.4, 0);
        scratch.quat.setFromEuler(scratch.euler);
        scratch.scale.set(envelope, 1, envelope);
        scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale);
        slabMesh.setMatrixAt(i, scratch.matrix);
        rimMesh.setMatrixAt(i, scratch.matrix);
        scratch.color.copy(COLOR_VIOLET).lerp(COLOR_CYAN, u);
        slabMesh.setColorAt(i, scratch.color);
        rimMesh.setColorAt(i, scratch.color);
      }
      slabMesh.instanceMatrix.needsUpdate = true;
      rimMesh.instanceMatrix.needsUpdate = true;
      if (slabMesh.instanceColor) slabMesh.instanceColor.needsUpdate = true;
      if (rimMesh.instanceColor) rimMesh.instanceColor.needsUpdate = true;
    }

    invalidate();
  }, [mode, resources, scratch, invalidate]);

  /**
   * 点击几何体激发相位重构与高速激光扫描；过滤超过 6 像素的轨道拖拽操作。
   */
  const handleGeometryClick = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 6) return;
    event.stopPropagation();
    triggerPhaseReconfig();
  };

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useNexusStore.getState();
    const params = store.labParams.geometry;
    const intensity = params.intensity / 100;
    const speed = params.speed / 100;
    const detail = params.detail / 100;
    const currentMode = (Math.max(0, Math.min(2, Math.round(store.labModes.geometry))) as GeometryMode);

    // 指针阻尼平滑跟随，直接弯曲雕塑的空间扭转角与局部谐波偏置
    const pointerLerp = 1 - Math.exp(-dt * 7.5);
    const pointerAmp = reduced ? 0.45 : 1.0;
    pointerSmoothRef.current.x += (state.pointer.x * pointerAmp - pointerSmoothRef.current.x) * pointerLerp;
    pointerSmoothRef.current.y += (state.pointer.y * pointerAmp - pointerSmoothRef.current.y) * pointerLerp;
    const ptrX = pointerSmoothRef.current.x;
    const ptrY = pointerSmoothRef.current.y;

    const motionScale = reduced ? 0.28 : 1.0;
    const rate = (0.28 + speed * 1.65) * motionScale;

    if (!paused) {
      elapsedRef.current += dt * rate;
      phaseCurrentRef.current += (phaseTargetRef.current - phaseCurrentRef.current) * (1 - Math.exp(-dt * 4.8));

      // 全息激光扫描仪周期性自下而上扫过，触发重构脉冲时加速掠过
      const scanSpeed = (0.22 + speed * 0.2 + scanBurstRef.current * 0.92) * (reduced ? 0.45 : 1.0);
      scanProgressRef.current += dt * scanSpeed;
      if (scanProgressRef.current >= 1) {
        scanProgressRef.current %= 1;
        scanBurstRef.current *= 0.25;
      }
      scanBurstRef.current *= Math.exp(-dt * 1.9);
    }

    const t = elapsedRef.current;
    const phase = phaseCurrentRef.current;
    const scanY = SCAN_MIN_Y + scanProgressRef.current * (SCAN_MAX_Y - SCAN_MIN_Y);
    const scanEdgeFade = Math.sin(scanProgressRef.current * Math.PI);
    const scanBoost = scanBurstRef.current;

    // 雕塑整体响应指针倾角，克制而跟手
    if (sculptureRootRef.current) {
      sculptureRootRef.current.rotation.x = ptrY * 0.26;
      sculptureRootRef.current.rotation.z = -ptrX * 0.18;
    }

    // 更新全息激光扫描平面位置与材质
    if (scanPlaneRef.current) {
      scanPlaneRef.current.position.y = scanY;
      resources.laserScanMat.uniforms.uTime.value = t;
      resources.laserScanMat.uniforms.uBoost.value = scanBoost;
      resources.laserScanMat.uniforms.uFade.value = Math.max(0.08, scanEdgeFade);
    }

    // 外围刻度星环缓慢旋转并随指针微倾斜
    if (starRingARef.current) {
      starRingARef.current.rotation.y = t * 0.24 + ptrX * 0.35;
      starRingARef.current.rotation.x = Math.sin(t * 0.35) * 0.08 + ptrY * 0.22;
      starRingARef.current.position.y = scanY * 0.12;
    }
    if (starRingBRef.current) {
      starRingBRef.current.rotation.y = -t * 0.18 - ptrX * 0.25;
      starRingBRef.current.rotation.x = 0.52 + ptrY * 0.18;
      starRingBRef.current.rotation.z = -0.34 + Math.cos(t * 0.28) * 0.06;
    }

    // 模式 0：超维环面结（实体 GLSL 谐波曲面 + 微膨胀全息线框骨架）
    if (currentMode === 0) {
      if (torusGroupRef.current) {
        torusGroupRef.current.rotation.y = t * 0.32 + phase * 0.25;
        torusGroupRef.current.rotation.x = Math.sin(t * 0.42) * 0.18;
      }

      const mats = [resources.hyperTorusMat, resources.hyperTorusWireMat];
      for (let i = 0; i < mats.length; i += 1) {
        const u = mats[i].uniforms;
        u.uTime.value = t;
        u.uIntensity.value = intensity;
        u.uDetail.value = detail;
        u.uPhase.value = phase;
        u.uPointer.value.set(ptrX, ptrY);
        u.uScanY.value = scanY;
        u.uScanBoost.value = scanBoost;
      }
    }

    // 模式 1：量子晶格核（4 层反向嵌套柏拉图晶格 + 液态变形核 + 80 个顶点发光量子节点）
    if (currentMode === 1) {
      const harmonic = 1 + Math.floor(detail * 4);
      const breathAmp = 0.04 + intensity * 0.14;

      const s0 = 1 + Math.sin(t * 1.1 + phase) * breathAmp;
      const s1 = 1 + Math.sin(t * 1.4 + phase + 1.2) * breathAmp * 1.1;
      const s2 = 1 + Math.cos(t * 1.7 + phase + 2.4) * breathAmp * 1.2;
      const s3 = 1 + Math.sin(t * 2.1 + phase + 3.6) * breathAmp * 1.25;
      scratch.layerScales[0] = s0;
      scratch.layerScales[1] = s1;
      scratch.layerScales[2] = s2;
      scratch.layerScales[3] = s3;

      scratch.euler.set(t * 0.16 + ptrY * 0.45, t * 0.24 + phase * 0.3, ptrX * 0.35);
      scratch.layerQuats[0].setFromEuler(scratch.euler);

      scratch.euler.set(-t * 0.28 + ptrX * 0.4, -t * 0.34 - phase * 0.45, t * 0.14);
      scratch.layerQuats[1].setFromEuler(scratch.euler);

      scratch.euler.set(t * 0.42 - ptrY * 0.5, t * 0.48 + phase * 0.6, -t * 0.24 + ptrX * 0.45);
      scratch.layerQuats[2].setFromEuler(scratch.euler);

      scratch.euler.set(-t * 0.62, -t * 0.72 - phase * 0.8, t * 0.46);
      scratch.layerQuats[3].setFromEuler(scratch.euler);

      const layerRefs = [latticeLayer0Ref.current, latticeLayer1Ref.current, latticeLayer2Ref.current, latticeLayer3Ref.current];
      for (let l = 0; l < 4; l += 1) {
        const mesh = layerRefs[l];
        if (mesh) {
          mesh.quaternion.copy(scratch.layerQuats[l]);
          mesh.scale.setScalar(scratch.layerScales[l]);
        }
      }

      // detail 滑块同步调节四层线框晶格的亮度与通透度
      resources.latticeMat0.opacity = 0.22 + detail * 0.42;
      resources.latticeMat1.opacity = 0.34 + detail * 0.46;
      resources.latticeMat2.opacity = 0.44 + detail * 0.46;
      resources.latticeMat3.opacity = 0.55 + detail * 0.4;

      // 更新内部液态变形核着色器
      const coreU = resources.liquidCoreMat.uniforms;
      coreU.uTime.value = t;
      coreU.uIntensity.value = intensity;
      coreU.uDetail.value = detail;
      coreU.uPhase.value = phase;
      coreU.uPointer.value.set(ptrX, ptrY);
      coreU.uScanY.value = scanY;
      coreU.uScanBoost.value = scanBoost;

      // 将 80 个发光量子节点精准锁定在四层多面体的实时旋转顶点上
      const nodeMesh = quantumNodesRef.current;
      if (nodeMesh) {
        const nodes = resources.quantumNodes;
        for (let i = 0; i < nodes.length; i += 1) {
          const desc = nodes[i];
          const lIdx = desc.layerIndex;
          scratch.pos
            .copy(desc.localPos)
            .multiplyScalar(scratch.layerScales[lIdx])
            .applyQuaternion(scratch.layerQuats[lIdx]);

          const scanHit = Math.exp(-Math.abs(scratch.pos.y - scanY) * 6.5);
          const pulse = 0.72 + 0.35 * Math.sin(t * (2.2 + harmonic * 0.4) + desc.phase + phase);
          const nodeScale = (0.75 + detail * 0.55) * pulse + scanHit * (0.75 + scanBoost * 0.65);

          scratch.quat.copy(scratch.layerQuats[lIdx]);
          scratch.scale.setScalar(nodeScale);
          scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale);
          nodeMesh.setMatrixAt(i, scratch.matrix);

          const baseMix = lIdx % 2 === 0 ? COLOR_CYAN : COLOR_VIOLET;
          scratch.color
            .copy(baseMix)
            .multiplyScalar(0.82 + detail * 0.62)
            .lerp(COLOR_HDR_SCAN, Math.min(1, scanHit * (0.85 + scanBoost * 0.65)));
          nodeMesh.setColorAt(i, scratch.color);
        }
        nodeMesh.instanceMatrix.needsUpdate = true;
        if (nodeMesh.instanceColor) nodeMesh.instanceColor.needsUpdate = true;
      }
    }

    // 模式 2：分形星轨塔（44 层 InstancedMesh 实时演化的精密倒角六边形参数化建筑雕塑）
    if (currentMode === 2) {
      const slabMesh = towerBodyRef.current;
      const rimMesh = towerRimRef.current;
      if (slabMesh && rimMesh) {
        const harmonicOrder = 1.5 + Math.floor(detail * 6) * 0.75;
        const twistAmp = 1.4 + intensity * 3.8;
        const waveAmp = 0.35 + intensity * 0.95;

        for (let i = 0; i < TOWER_LAYERS; i += 1) {
          const u = i / (TOWER_LAYERS - 1);
          const centered = u * 2 - 1;
          const y = centered * 2.28;

          // 正弦扭转波 + 螺旋相位 + 指针空间扭曲
          const twist =
            centered * twistAmp +
            Math.sin(u * Math.PI * harmonicOrder + t * 1.35 + phase) * waveAmp +
            ptrX * (0.95 + centered * 1.15);

          // 呼吸缩放波：构造极具未来感的建筑轮廓（沙漏/螺旋花瓣/超双曲塔）
          const envelope = 0.42 + 0.68 * Math.pow(Math.sin(u * Math.PI), 0.52);
          const breathe =
            0.84 +
            0.28 * Math.cos(u * Math.PI * harmonicOrder - t * 1.7 + phase) +
            0.16 * intensity * Math.sin(u * Math.PI * 3.0 + t * 2.1);

          const scanHit = Math.exp(-Math.abs(y - scanY) * 6.0);
          const scaleXZ = Math.max(0.32, envelope * breathe + scanHit * (0.09 + scanBoost * 0.1));
          const scaleY = 0.85 + 0.25 * detail + scanHit * 0.28;

          // 螺旋相位偏心与指针横向弯曲
          const spiralR = (0.06 + intensity * 0.22) * Math.sin(u * Math.PI);
          const spiralAngle = u * Math.PI * 2.5 + t * 0.95 + phase;
          const bendFactor = 1 - centered * centered;
          const posX = Math.cos(spiralAngle) * spiralR + ptrX * bendFactor * 0.42;
          const posZ = Math.sin(spiralAngle) * spiralR - ptrY * bendFactor * 0.34;

          scratch.pos.set(posX, y, posZ);
          scratch.euler.set(ptrY * 0.16 * bendFactor, twist, -ptrX * 0.16 * bendFactor);
          scratch.quat.setFromEuler(scratch.euler);

          // 倒角金属建筑模块主体
          scratch.scale.set(scaleXZ, scaleY, scaleXZ);
          scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale);
          slabMesh.setMatrixAt(i, scratch.matrix);

          scratch.color
            .copy(COLOR_INDIGO)
            .lerp(COLOR_VIOLET, 0.35 + 0.45 * u)
            .lerp(COLOR_CYAN, 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(u * Math.PI * 2 + phase)));
          if (scanHit > 0.05) {
            scratch.color.lerp(COLOR_CYAN, Math.min(0.65, scanHit * 0.65));
          }
          slabMesh.setColorAt(i, scratch.color);

          // 同步的全息发光轮廓边环：激光扫描掠过时瞬时触发 HDR Bloom
          scratch.scale.set(scaleXZ * 1.015, scaleY * 1.05, scaleXZ * 1.015);
          scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale);
          rimMesh.setMatrixAt(i, scratch.matrix);

          const rimGain = 0.52 + detail * 0.72;
          scratch.color
            .copy(COLOR_VIOLET)
            .lerp(COLOR_CYAN, 0.5 + 0.5 * Math.sin(u * Math.PI * 2 - t * 1.2 + phase))
            .multiplyScalar(rimGain)
            .lerp(COLOR_HDR_SCAN, Math.min(1, scanHit * (0.9 + scanBoost * 0.85)));
          rimMesh.setColorAt(i, scratch.color);
        }

        slabMesh.instanceMatrix.needsUpdate = true;
        rimMesh.instanceMatrix.needsUpdate = true;
        if (slabMesh.instanceColor) slabMesh.instanceColor.needsUpdate = true;
        if (rimMesh.instanceColor) rimMesh.instanceColor.needsUpdate = true;
      }

      if (towerSpineRef.current) {
        towerSpineRef.current.rotation.y = -t * 0.65;
        resources.towerSpineMat.opacity = 0.22 + detail * 0.28 + scanBoost * 0.25;
      }
    }
  });

  return (
    <group>
      <LabCameraRig
        position={[0, 0.35, 6.8]}
        minDistance={3.2}
        maxDistance={13}
        autoRotate
        autoRotateSpeed={0.42}
      />

      {/* 建筑与金属雕塑专用多角度光场 */}
      <ambientLight intensity={0.26} />
      <hemisphereLight args={["#d2c6ff", "#101e34", 0.6]} />
      <directionalLight color="#eef5ff" intensity={2.0} position={[5.5, 7, 5]} />
      <directionalLight color="#b884ff" intensity={1.35} position={[-5.5, 3, -4]} />
      <directionalLight color="#38f8d4" intensity={1.2} position={[3, -5, 4.5]} />
      <pointLight color="#b884ff" intensity={3.2} distance={12} position={[0, 1.5, 2.2]} />

      {/* 不可见点击球：点击雕塑激发相位重构与高速扫描，不干扰轨道拖拽 */}
      <mesh geometry={resources.hitSphereGeo} onClick={handleGeometryClick}>
        <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} side={DoubleSide} />
      </mesh>

      {/* 核心参数化拓扑雕塑容器 */}
      <group ref={sculptureRootRef}>
        {/* 模式 0：超维环面结（自定义 GLSL 谐波扭曲曲面 + 外层微膨胀全息线框骨架） */}
        {mode === 0 && (
          <group ref={torusGroupRef}>
            <mesh geometry={torusGeo} material={resources.hyperTorusMat} />
            <mesh geometry={torusGeo} material={resources.hyperTorusWireMat} />
          </group>
        )}

        {/* 模式 1：量子晶格核（4 层反向嵌套柏拉图多面体 + 液态变形核 + 顶点发光量子节点） */}
        {mode === 1 && (
          <group>
            <lineSegments ref={latticeLayer0Ref} geometry={resources.latticeEdges0} material={resources.latticeMat0} />
            <lineSegments ref={latticeLayer1Ref} geometry={resources.latticeEdges1} material={resources.latticeMat1} />
            <lineSegments ref={latticeLayer2Ref} geometry={resources.latticeEdges2} material={resources.latticeMat2} />
            <lineSegments ref={latticeLayer3Ref} geometry={resources.latticeEdges3} material={resources.latticeMat3} />
            <mesh geometry={resources.liquidCoreGeo} material={resources.liquidCoreMat} />
            <instancedMesh
              ref={quantumNodesRef}
              args={[resources.quantumNodeGeo, resources.quantumNodeMat, resources.quantumNodes.length]}
              frustumCulled={false}
            />
          </group>
        )}

        {/* 模式 2：分形星轨塔（44 层精密倒角六边形模块 + 发光边环 + 能量中轴） */}
        {mode === 2 && (
          <group>
            <instancedMesh
              ref={towerBodyRef}
              args={[resources.towerSlabGeo, resources.towerSlabMat, TOWER_LAYERS]}
              frustumCulled={false}
            />
            <instancedMesh
              ref={towerRimRef}
              args={[resources.towerRimGeo, resources.towerRimMat, TOWER_LAYERS]}
              frustumCulled={false}
            />
            <mesh
              ref={towerSpineRef}
              geometry={resources.towerSpineGeo}
              material={resources.towerSpineMat}
            />
          </group>
        )}
      </group>

      {/* 全息激光扫描平面：周期性及重构脉冲时自下而上扫过整个几何体 */}
      <mesh
        ref={scanPlaneRef}
        geometry={resources.scanPlaneGeo}
        material={resources.laserScanMat}
        rotation={[-Math.PI / 2, 0, 0]}
      />

      {/* 外围刻度星环 A（赤道主刻度环） */}
      <group ref={starRingARef}>
        <mesh
          geometry={resources.starRingAGeo}
          material={resources.starRingAMat}
          rotation={[Math.PI / 2, 0, 0]}
        />
        <lineSegments geometry={resources.starTicksAGeo} material={resources.starTicksAMat} />
      </group>

      {/* 外围刻度星环 B（倾斜副星轨环） */}
      <group ref={starRingBRef}>
        <mesh
          geometry={resources.starRingBGeo}
          material={resources.starRingBMat}
          rotation={[Math.PI / 2, 0, 0]}
        />
        <lineSegments geometry={resources.starTicksBGeo} material={resources.starTicksBMat} />
      </group>
    </group>
  );
}
