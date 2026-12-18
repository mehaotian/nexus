import { useEffect, useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  RingGeometry,
  ShaderMaterial,
  Shape,
  TorusKnotGeometry,
  Vector3,
} from "three";
import { playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { worldScroll } from "../../core/scroll/scrollState";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { QualityTier } from "../../types/nexus";

// 丝绸级吸积微尘盘粒子密度（按画质分档：1600 ~ 2250）
const ACCRETION_COUNTS: Record<QualityTier, number> = {
  high: 2250,
  medium: 1850,
  low: 1600,
};

// 极克制的双段对称天文游标刻度总数
const VERNIER_TICK_COUNT = 24;

type MachinedBladeSpec = {
  id: string;
  innerRadius: number;
  outerRadius: number;
  depth: number;
  startAngle: number;
  arcLength: number;
  inlayOffset: number;
  hasStartPrism?: boolean;
  hasEndPrism?: boolean;
  prismWarm?: boolean;
};

type CometSpec = {
  id: string;
  radius: number;
  width: number;
  startAngle: number;
  arcSpan: number;
  rotation: [number, number, number];
  speed: number;
  phase: number;
};

const DEG = Math.PI / 180;

// 三层非对称精密削切暗钛开放弧片配置（长短错落，彻底摒弃闭合铁环）
const PLANE_A_BLADES: MachinedBladeSpec[] = [
  {
    id: "a1",
    innerRadius: 1.88,
    outerRadius: 2.01,
    depth: 0.026,
    startAngle: 18 * DEG,
    arcLength: 94 * DEG,
    inlayOffset: -0.011,
    hasStartPrism: true,
    hasEndPrism: true,
    prismWarm: true,
  },
  {
    id: "a2",
    innerRadius: 1.9,
    outerRadius: 2.0,
    depth: 0.022,
    startAngle: 204 * DEG,
    arcLength: 48 * DEG,
    inlayOffset: -0.011,
    hasEndPrism: true,
    prismWarm: false,
  },
];

const PLANE_B_BLADES: MachinedBladeSpec[] = [
  {
    id: "b1",
    innerRadius: 2.22,
    outerRadius: 2.34,
    depth: 0.024,
    startAngle: 112 * DEG,
    arcLength: 118 * DEG,
    inlayOffset: -0.011,
    hasStartPrism: true,
    prismWarm: true,
  },
  {
    id: "b2",
    innerRadius: 2.24,
    outerRadius: 2.33,
    depth: 0.02,
    startAngle: 306 * DEG,
    arcLength: 52 * DEG,
    inlayOffset: -0.011,
    hasStartPrism: true,
    prismWarm: false,
  },
];

const PLANE_C_BLADES: MachinedBladeSpec[] = [
  {
    id: "c1",
    innerRadius: 2.58,
    outerRadius: 2.67,
    depth: 0.02,
    startAngle: 242 * DEG,
    arcLength: 78 * DEG,
    inlayOffset: -0.011,
    hasEndPrism: true,
    prismWarm: true,
  },
  {
    id: "c2",
    innerRadius: 2.6,
    outerRadius: 2.67,
    depth: 0.018,
    startAngle: 56 * DEG,
    arcLength: 38 * DEG,
    inlayOffset: -0.011,
    hasStartPrism: true,
    prismWarm: false,
  },
];

// 三条大跨度倾斜渐隐流光彗星轨道丝
const COMET_SPECS: CometSpec[] = [
  {
    id: "comet-inner",
    radius: 2.09,
    width: 0.032,
    startAngle: 0.25,
    arcSpan: 158 * DEG,
    rotation: [0.68, -0.34, 0.42],
    speed: 0.34,
    phase: 0.4,
  },
  {
    id: "comet-mid",
    radius: 2.45,
    width: 0.03,
    startAngle: 2.35,
    arcSpan: 184 * DEG,
    rotation: [-0.54, 0.48, -0.36],
    speed: -0.25,
    phase: 2.1,
  },
  {
    id: "comet-outer",
    radius: 2.82,
    width: 0.028,
    startAngle: 4.1,
    arcSpan: 138 * DEG,
    rotation: [0.32, 0.62, 0.82],
    speed: 0.19,
    phase: 4.3,
  },
];

const CORE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHover;
  uniform float uRipple;
  uniform vec3 uRippleOrigin;
  uniform float uVariant;
  uniform float uMorphFlash;

  attribute vec3 aBary;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vBary;
  varying float vRippleWave;

  // 优雅低频流态起伏场：避免高频碎裂变形，塑造雕塑级黑曜液态玻璃轮廓
  float sculpturalWave(vec3 p, float t) {
    vec3 q = p * 1.55 + vec3(t * 0.28, -t * 0.22, t * 0.19);
    float w1 = sin(q.x + cos(q.y * 1.25 + t * 0.34)) * cos(q.z + sin(q.x * 1.15 - t * 0.26));
    vec3 r = p * 2.65 + vec3(-t * 0.24, t * 0.21, -t * 0.18) + w1 * 0.42;
    float w2 = sin(r.x * 1.1 + r.y * 0.9) * cos(r.z * 1.05 - r.x * 0.7);
    return w1 * 0.65 + w2 * 0.35;
  }

  void main() {
    vec3 pos = position;
    vec3 nrm = normalize(normal);

    float wave = sculpturalWave(pos, uTime);
    float disp = 0.0;

    if (uVariant < 0.5) {
      // 形态 0（液态黑曜）：克制优雅的雕塑级流体呼吸，轮廓饱满富有张力
      disp = wave * (0.068 + uHover * 0.026);
    } else if (uVariant < 1.5) {
      // 形态 1（黄金扭结）：沿扭结流线的丝滑微脉冲，保留精密几何刀锋
      float axial = sin(pos.x * 3.4 + pos.y * 3.0 - uTime * 1.85);
      disp = (wave * 0.018 + axial * 0.014) * (1.0 + uHover * 0.32);
    } else {
      // 形态 2（棱镜星核）：刚性宝石切割体，保持所有棱面笔直锐利
      disp = 0.0;
    }

    // 单击命中的球面光学冲击波涟漪
    float rippleWave = 0.0;
    if (uRipple > 0.001 && uRipple < 1.0) {
      float distFromHit = length(pos - uRippleOrigin);
      float waveFront = uRipple * 3.6;
      float band = exp(-pow((distFromHit - waveFront) * 4.4, 2.0));
      rippleWave = band * (1.0 - uRipple);
      disp += rippleWave * (uVariant > 1.5 ? 0.032 : 0.095);
    }

    // 形态切换时的柔和能量张力
    disp += uMorphFlash * (uVariant > 1.5 ? 0.02 : 0.055) * sin(pos.y * 3.8 + uTime * 6.5);

    vec3 displaced = pos + nrm * disp;
    vec4 worldPosition = modelMatrix * vec4(displaced, 1.0);

    vLocalPos = displaced;
    vWorldPos = worldPosition.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * nrm);
    vBary = aBary;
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
  varying vec3 vBary;
  varying float vRippleWave;

  // 优雅域扭曲流体场：用于雕琢雕塑级黑曜液态浮雕与丝滑金缮熔金裂隙
  float obsidianFlow(vec3 p, float t) {
    vec3 q = p * 1.48 + vec3(t * 0.2, -t * 0.16, t * 0.14);
    vec3 warp = vec3(
      sin(q.y * 1.32 + cos(q.z * 1.18 - t * 0.24)),
      cos(q.z * 1.24 + sin(q.x * 1.28 + t * 0.21)),
      sin(q.x * 1.36 - cos(q.y * 1.16 + t * 0.19))
    );
    vec3 r = p * 1.85 + warp * 0.72 + vec3(-t * 0.14, t * 0.12, -t * 0.13);
    return sin(r.x + cos(r.y * 1.2)) * cos(r.z + sin(r.x * 1.08));
  }

  // 精密流体微凹槽，为抛光黑曜石带来类似吹制黑水晶的柔美光影折弯
  float microFlute(vec3 p, float t) {
    float f1 = sin(p.y * 7.2 + p.x * 3.1 + sin(p.z * 2.8 + t * 0.28) * 1.2);
    float f2 = cos(p.x * 5.8 - p.z * 4.9 + t * 0.22);
    return f1 * 0.56 + f2 * 0.44;
  }

  void main() {
    vec3 smoothN = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);

    // 基于屏幕空间偏导 dFdx/dFdy 计算真实几何面法线
    vec3 dPosX = dFdx(vWorldPos);
    vec3 dPosY = dFdy(vWorldPos);
    vec3 rawFaceN = cross(dPosX, dPosY);
    vec3 faceN = length(rawFaceN) > 1e-6 ? normalize(rawFaceN) : smoothN;
    if (dot(faceN, smoothN) < 0.0) faceN = -faceN;

    float flowA = obsidianFlow(vLocalPos, uTime);
    float flowB = obsidianFlow(vLocalPos * 1.38 + vec3(2.1, -1.4, 1.8), -uTime * 0.64);
    float flute = microFlute(vLocalPos, uTime);

    float isPrism = step(1.5, uVariant);
    float isKnot = step(0.5, uVariant) * (1.0 - isPrism);
    vec3 baseN = normalize(mix(smoothN, faceN, isPrism));

    // 利用无参数曲面偏导（Mikkelsen 屏幕空间法线扰动）施加丝滑雕塑级黑曜浮雕法线
    float reliefHeight = flowA * 0.72 + flute * (isPrism > 0.5 ? 0.025 : 0.16);
    vec3 r1 = cross(dPosY, baseN);
    vec3 r2 = cross(baseN, dPosX);
    float det = dot(dPosX, r1);
    float dHx = dFdx(reliefHeight);
    float dHy = dFdy(reliefHeight);
    vec3 surfGrad = sign(det) * (dHx * r1 + dHy * r2);
    float bumpStrength = isPrism > 0.5 ? 0.015 : (isKnot > 0.5 ? 0.044 : 0.115);
    vec3 N = abs(det) > 1e-7 ? normalize(abs(det) * baseN - bumpStrength * surfGrad) : baseN;

    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    vec3 R = reflect(-V, N);

    // 1. 深邃黑曜石本体：中央大面积稳守 0.008 ~ 0.065 极致漆黑到暗靛蓝，质感厚重如黑钻石
    vec3 obsidianCore = vec3(0.007, 0.009, 0.017);
    vec3 obsidianMid = vec3(0.020, 0.024, 0.052);
    float depthShade = pow(max(1.0 - ndotv, 1e-4), 2.0);
    vec3 color = mix(obsidianCore, obsidianMid, depthShade * 0.85);

    // 克制的深空钴靛紫次表面折射（仅浮现在背光暗面深处）
    vec3 indigoSub = vec3(0.42, 0.40, 1.0);
    float subMask = smoothstep(-0.1, 0.85, -flowA) * pow(max(1.0 - ndotv, 1e-4), 2.5);
    color += indigoSub * subMask * 0.075;

    // 2. 屏幕空间抗锯齿等值线：保证熔融香槟金细脉处处为 1.6px 级锐利金丝，绝不发糊成宽条
    float pxDistA = abs(flowA - 0.12) / max(fwidth(flowA), 0.0012);
    float pxDistB = abs(flowB + 0.18) / max(fwidth(flowB), 0.0012);
    float veinWindowA = smoothstep(0.08, 0.72, flowB);
    float veinWindowB = smoothstep(0.24, 0.84, -flowA);

    float internalDepth = pow(max(ndotv, 1e-4), 0.35);
    float moltenHairA = exp(-pxDistA * pxDistA * 0.24) * veinWindowA;
    float moltenHairB = exp(-pxDistB * pxDistB * 0.30) * veinWindowB * 0.68;
    float moltenCore = clamp(moltenHairA + moltenHairB, 0.0, 1.25) * internalDepth;

    // 裂隙深处极克制的暖琥珀次表面暗晕（紧贴金丝，不污染黑曜主面）
    float moltenAmberHalo = (
      exp(-pxDistA * pxDistA * 0.018) * veinWindowA * 0.14 +
      exp(-pxDistB * pxDistB * 0.022) * veinWindowB * 0.08
    ) * internalDepth;

    vec3 platinumWhite = vec3(0.93, 0.96, 1.0);
    vec3 champagneGold = vec3(0.95, 0.79, 0.54);
    vec3 amberGold = vec3(0.88, 0.61, 0.29);
    vec3 hotChampagne = vec3(1.0, 0.93, 0.80);

    // 3. 虚拟棚拍狭长柔光条反射：精准勾勒流体黑曜凹槽与黑钻棱面，高光克制而锐利
    // (a) 顶部铂白狭长柔光条
    float topRy = (R.y - 0.78) * 12.5;
    float topRx = (R.x + 0.12) * 1.5;
    float topBar = exp(-(topRy * topRy)) *
      smoothstep(-0.32, 0.52, R.z) *
      exp(-(topRx * topRx));
    vec3 LTop = normalize(vec3(-0.18, 0.86, 0.48));
    float specTop = pow(max(dot(N, normalize(LTop + V)), 1e-4), 210.0);
    color += platinumWhite * (topBar * 0.52 + specTop * 0.76);

    // (b) 右翼暖香槟金刀锋柔光条（最锐利高光刀锋略微触发 Bloom）
    float goldRx = (R.x - 0.78) * 12.0;
    float goldRy = (R.y - 0.16) * 3.1;
    float goldBar = exp(-(goldRx * goldRx)) *
      exp(-(goldRy * goldRy)) *
      smoothstep(-0.22, 0.58, R.z);
    vec3 LGold = normalize(vec3(0.76, 0.30, 0.58));
    float specGold = pow(max(dot(N, normalize(LGold + V)), 1e-4), 240.0);
    color += champagneGold * goldBar * 0.58;
    color += hotChampagne * specGold * (1.02 + uHover * 0.24);

    // (c) 左下暗琥珀金微弱反光刀锋
    float amberRx = (R.x + 0.80) * 12.5;
    float amberRy = (R.y + 0.34) * 3.6;
    float amberBar = exp(-(amberRx * amberRx)) *
      exp(-(amberRy * amberRy)) *
      smoothstep(-0.22, 0.55, R.z);
    color += amberGold * amberBar * 0.32;

    // (d) 背面深靛蓝冷光边缘柔光
    float indigoRx = (R.x + 0.64) * 8.5;
    float indigoBar = exp(-(indigoRx * indigoRx)) *
      smoothstep(-0.35, 0.55, R.y) *
      smoothstep(0.15, -0.68, R.z);
    color += indigoSub * indigoBar * 0.24;

    // 熔融香槟金细脉叠加（形态 0/1 展示流态熔金细脉，形态 2 以干净黑钻棱面为主、微弱暗脉点缀）
    float veinBalance = isPrism > 0.5 ? 0.38 : (isKnot > 0.5 ? 0.74 : 1.0);
    color += amberGold * moltenAmberHalo * (0.75 + uHover * 0.3) * veinBalance;
    color += mix(champagneGold, hotChampagne, clamp(moltenCore, 0.0, 1.0)) *
      moltenCore * (1.28 + uHover * 0.36) * veinBalance;

    // 形态 2（棱镜星核）：基于重心坐标导数绘制 1.4px 级香槟金切割棱线刀锋，面内保持极致黑钻镜面
    if (isPrism > 0.5) {
      vec3 dBary = fwidth(vBary);
      vec3 edgeStep = smoothstep(vec3(0.0), dBary * 1.45, vBary);
      float prismEdge = 1.0 - min(min(edgeStep.x, edgeStep.y), edgeStep.z);
      // 棱面间微妙的镜面明暗层次，强化宝石切面立体感
      float facetSheen = pow(max(dot(faceN, normalize(vec3(0.45, 0.68, 0.58))), 1e-4), 3.0) * 0.07;
      color += vec3(0.86, 0.90, 1.0) * facetSheen;
      float edgeGlint = 0.68 + 0.32 * sin(vLocalPos.y * 3.5 + vLocalPos.x * 2.8 + uTime * 1.1);
      color += mix(champagneGold, hotChampagne, 0.38) * prismEdge * edgeGlint * (1.12 + uHover * 0.32);
    }

    // 4. 极窄锐利的菲涅尔铂金-香槟金边缘光（如顶级黑曜宝石的刀锋轮廓）
    float fresnelSharp = pow(max(1.0 - ndotv, 1e-4), 5.4);
    float rimWarmMix = smoothstep(-0.3, 0.65, N.x * 0.8 + N.y * 0.2);
    vec3 rimTint = mix(indigoSub * 0.88, champagneGold, rimWarmMix);
    rimTint = mix(rimTint, platinumWhite, smoothstep(0.32, 0.92, N.y) * 0.72);
    float rimScale = isKnot > 0.5 ? 0.76 : 0.9;
    color += rimTint * fresnelSharp * (rimScale + uHover * 0.32);

    // 5. 单击光学冲击波涟漪（香槟金-铂白焦散环）
    vec3 rippleTint = mix(champagneGold, platinumWhite, 0.45);
    color += rippleTint * vRippleWave * 1.35;

    // 形态切换瞬时暖金光泽呼吸
    color += champagneGold * uMorphFlash * 0.38;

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
    // 极其克制的卡冈图雅光子环日冕，衬托黑曜石锐利边缘而不糊化
    float edge = pow(max(dot(-N, V), 1e-4), 4.4);
    float ring = smoothstep(0.04, 0.78, edge) * (1.0 - edge * 0.68);
    vec3 col = mix(vec3(0.40, 0.39, 0.92), vec3(0.95, 0.79, 0.54), smoothstep(0.12, 0.82, edge));
    float boost = 0.11 + uHover * 0.06 + (uRipple > 0.001 ? (1.0 - uRipple) * 0.14 : 0.0);
    gl_FragColor = vec4(col * 0.92, clamp(ring * boost, 0.0, 0.16));
  }
`;

const COMET_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const COMET_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHover;
  uniform float uRipple;
  uniform float uPhase;

  varying vec2 vUv;

  void main() {
    float u = vUv.x;
    float v = vUv.y;

    // 沿弧长从完全透明 0.0 平滑渐亮至尾端炽白香槟金光头（无生硬起止截断）
    float tailCurve = smoothstep(0.0, 0.34, u) * pow(u, 1.9);
    float headFlare = exp(-pow((1.0 - u) * 15.0, 2.0));
    float tipSoftCut = 1.0 - smoothstep(0.985, 1.0, u);

    // 横截面高斯光学核心，消除一切锯齿与铁丝感
    float crossSoft = exp(-pow((v - 0.5) * 4.4, 2.0));
    float crossCore = exp(-pow((v - 0.5) * 11.5, 2.0));

    // 深空靛紫拖尾 -> 暖琥珀香槟金主体 -> 炽白香槟光头
    vec3 tailIndigo = vec3(0.43, 0.41, 1.0);
    vec3 midAmber = vec3(0.90, 0.64, 0.33);
    vec3 champagne = vec3(0.95, 0.79, 0.54);
    vec3 hotHead = vec3(1.0, 0.96, 0.87);

    vec3 col = mix(tailIndigo, midAmber, smoothstep(0.08, 0.52, u));
    col = mix(col, champagne, smoothstep(0.48, 0.88, u));
    col = mix(col, hotHead, clamp(headFlare * 0.85 + crossCore * u * 0.35, 0.0, 1.0));

    float shimmer = 0.88 + 0.12 * sin(u * 22.0 - uTime * 3.4 + uPhase);
    float rippleBoost = uRipple < 1.0 ? (1.0 - uRipple) * 0.35 : 0.0;
    float hdr = (0.42 + tailCurve * 0.58 + crossCore * 0.32 + headFlare * 1.18) *
      (1.0 + uHover * 0.2 + rippleBoost);

    float alpha = (tailCurve * crossSoft * 0.74 + headFlare * crossSoft * 0.95) * shimmer * tipSoftCut;
    gl_FragColor = vec4(col * hdr, clamp(alpha, 0.0, 0.98));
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
    float angle = aAngle + uTime * aSpeed * (1.0 + uHover * 0.32);

    // 点击核心时向外扩散的吸积盘轻震波
    float shock = 0.0;
    if (uRipple > 0.001 && uRipple < 1.0) {
      float waveR = 1.65 + uRipple * 2.65;
      shock = exp(-pow((aRadius - waveR) * 3.1, 2.0)) * (1.0 - uRipple);
    }

    float r = aRadius + shock * 0.28;
    float y = aHeight + sin(angle * 2.0 + uTime * 0.95) * 0.032 + shock * 0.09;
    vec3 pos = vec3(cos(angle) * r, y, sin(angle) * r);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 1.6);

    // 内缘与外缘柔和羽化，营造丝绸星盘通透纵深
    float radialFade = smoothstep(1.98, 2.38, aRadius) * (1.0 - smoothstep(3.45, 4.15, aRadius));
    float shimmer = 0.62 + 0.38 * sin(aAngle * 5.0 + uTime * 1.6);

    vColor = mix(aColor, vec3(1.0, 0.95, 0.86), shock * 0.62);
    vAlpha = (0.58 * radialFade * shimmer + shock * 0.55);

    // 显著收细粒子直径，呈现卡冈图雅丝绸微尘质感而非大颗圆点
    gl_PointSize = clamp(aSize * uPixelRatio * (74.0 / dist) * (1.0 + shock * 0.55), 0.95, 6.4);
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

    float core = exp(-d * d * 32.0);
    float veil = pow(max(1.0 - d * 2.0, 0.0), 2.8) * 0.32;
    float intensity = core + veil;
    gl_FragColor = vec4(vColor * (0.95 + core * 0.42), clamp(intensity * vAlpha, 0.0, 0.92));
  }
`;

/**
 * 确定性伪随机数生成器，用于生成丝绸级吸积微尘盘分布。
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
 * 构建带精密倒角的 CNC 削切开放弧片几何体（扁平宽幅金属片，非廉价细铁圈）。
 */
function buildMachinedArcBladeGeometry(
  innerRadius: number,
  outerRadius: number,
  depth: number,
  startAngle: number,
  arcLength: number,
  segments = 48,
): ExtrudeGeometry {
  const shape = new Shape();
  const endAngle = startAngle + arcLength;

  shape.moveTo(Math.cos(startAngle) * outerRadius, Math.sin(startAngle) * outerRadius);
  shape.absarc(0, 0, outerRadius, startAngle, endAngle, false);
  shape.lineTo(Math.cos(endAngle) * innerRadius, Math.sin(endAngle) * innerRadius);
  shape.absarc(0, 0, innerRadius, endAngle, startAngle, true);
  shape.closePath();

  const geometry = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: segments,
  });
  geometry.translate(0, 0, -depth * 0.5);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * 构建开放弧片内缘镶嵌的极细暖香槟金微光边带几何体。
 */
function buildInlayArcGeometry(
  radius: number,
  radialWidth: number,
  startAngle: number,
  arcLength: number,
  segments = 48,
): RingGeometry {
  return new RingGeometry(
    radius - radialWidth * 0.5,
    radius + radialWidth * 0.5,
    segments,
    1,
    startAngle,
    arcLength,
  );
}

/**
 * 构建十字正交双翼渐隐流光轨道丝几何体，确保任意倾斜视角下都保持丝滑光学丝带质感。
 */
function buildCometFilamentGeometry(
  radius: number,
  ribbonWidth: number,
  startAngle: number,
  arcSpan: number,
  segments = 96,
): BufferGeometry {
  const vertsPerPlane = (segments + 1) * 2;
  const positions = new Float32Array(vertsPerPlane * 2 * 3);
  const uvs = new Float32Array(vertsPerPlane * 2 * 2);
  const indices: number[] = [];

  for (let plane = 0; plane < 2; plane += 1) {
    const baseVertex = plane * vertsPerPlane;
    for (let i = 0; i <= segments; i += 1) {
      const u = i / segments;
      const angle = startAngle + u * arcSpan;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      // 尾端渐细、头部微舒展的彗星丝带轮廓
      const halfW = ribbonWidth * (0.35 + 0.65 * Math.pow(u, 0.7)) * 0.5;

      const idx0 = baseVertex + i * 2;
      const idx1 = idx0 + 1;

      if (plane === 0) {
        // 平面翼：沿径向展开
        positions[idx0 * 3] = cosA * (radius - halfW);
        positions[idx0 * 3 + 1] = sinA * (radius - halfW);
        positions[idx0 * 3 + 2] = 0;

        positions[idx1 * 3] = cosA * (radius + halfW);
        positions[idx1 * 3 + 1] = sinA * (radius + halfW);
        positions[idx1 * 3 + 2] = 0;
      } else {
        // 正交翼：沿轨道法向展开，避免掠射角时变薄消失
        positions[idx0 * 3] = cosA * radius;
        positions[idx0 * 3 + 1] = sinA * radius;
        positions[idx0 * 3 + 2] = -halfW;

        positions[idx1 * 3] = cosA * radius;
        positions[idx1 * 3 + 1] = sinA * radius;
        positions[idx1 * 3 + 2] = halfW;
      }

      uvs[idx0 * 2] = u;
      uvs[idx0 * 2 + 1] = 0;
      uvs[idx1 * 2] = u;
      uvs[idx1 * 2 + 1] = 1;

      if (i < segments) {
        const a = idx0;
        const b = idx1;
        const c = idx0 + 2;
        const d = idx1 + 2;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * 构建 L3 丝绸级卡冈图雅倾斜吸积微尘盘：按半径由暖香槟金平滑过渡至铂金珍珠白与深空靛紫。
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

  const innerGold = new Color("#F7D69A");
  const midPearl = new Color("#EBF2FF");
  const outerIndigo = new Color("#6C74FF");
  const warmAccent = new Color("#E5A454");
  const temp = new Color();

  for (let i = 0; i < count; i += 1) {
    const angle = rand() * Math.PI * 2;
    // 引入柔和丝带疏密波纹，形成如丝绸般流动的光盘层理
    const baseT = Math.pow(rand(), 0.84);
    const bandPull = Math.sin(baseT * Math.PI * 4.0) * 0.025;
    const radialT = Math.max(0, Math.min(1, baseT + bandPull));

    const radius = 2.02 + radialT * 2.08;
    const thickness = 0.035 + radialT * 0.11;
    const height = (rand() - 0.5) * thickness * (0.55 + 0.45 * Math.sin(angle * 2.0));

    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = height;
    positions[i * 3 + 2] = Math.sin(angle) * radius;

    angles[i] = angle;
    radii[i] = radius;
    heights[i] = height;
    // 开普勒式差速公转：内圈更灵动，外圈如深空丝绒般舒缓
    speeds[i] = 0.14 + (1 - radialT) * 0.28;
    sizes[i] = 0.45 + Math.pow(rand(), 2.8) * 1.15;

    // 沿半径平滑渐变：内缘暖白香槟金 -> 中层铂金珍珠白 -> 外缘深邃靛蓝
    if (radialT < 0.45) {
      temp.copy(innerGold).lerp(midPearl, radialT / 0.45);
    } else {
      temp.copy(midPearl).lerp(outerIndigo, (radialT - 0.45) / 0.55);
    }
    if (rand() < 0.14 && radialT < 0.65) {
      temp.lerp(warmAccent, 0.35);
    }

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
 * 计算开放弧片端点的悬浮微棱镜节点列表。
 */
function collectPrismNodes(blades: MachinedBladeSpec[]): Array<{
  key: string;
  angle: number;
  radius: number;
  warm: boolean;
}> {
  const nodes: Array<{ key: string; angle: number; radius: number; warm: boolean }> = [];
  for (const blade of blades) {
    const midR = (blade.innerRadius + blade.outerRadius) * 0.5;
    if (blade.hasStartPrism) {
      nodes.push({
        key: `${blade.id}-start`,
        angle: blade.startAngle - 0.045,
        radius: midR,
        warm: Boolean(blade.prismWarm),
      });
    }
    if (blade.hasEndPrism) {
      nodes.push({
        key: `${blade.id}-end`,
        angle: blade.startAngle + blade.arcLength + 0.045,
        radius: midR,
        warm: Boolean(blade.prismWarm),
      });
    }
  }
  return nodes;
}

/**
 * 为几何体写入三角形重心坐标属性，供棱镜星核渲染 1.4px 级锐利香槟金倒角棱线。
 */
function attachBarycentricAttribute(geometry: BufferGeometry, isPrism: boolean): BufferGeometry {
  const count = geometry.attributes.position.count;
  const bary = new Float32Array(count * 3);
  if (isPrism) {
    for (let i = 0; i < count; i += 3) {
      bary[i * 3] = 1;
      bary[(i + 1) * 3 + 1] = 1;
      bary[(i + 2) * 3 + 2] = 1;
    }
  } else {
    bary.fill(1);
  }
  geometry.setAttribute("aBary", new BufferAttribute(bary, 3));
  return geometry;
}

/**
 * 首屏中央雕塑级黑曜石光学奇点：
 * L1 抛光黑曜石熔金奇点核（3 种博物馆雕塑形态）
 * L2 非对称精密削切暗钛开放弧片组 + GLSL 渐隐流光彗星丝 + 悬浮微棱镜与游标
 * L3 卡冈图雅丝绸级倾斜吸积微尘盘
 */
export function HeroCore() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const coreVariant = useNexusStore((state) => state.coreVariant);
  const reduced = useReducedMotion();

  const rootRef = useRef<Group>(null);
  const corePivotRef = useRef<Group>(null);
  const coreMeshRef = useRef<Mesh>(null);
  const planeARef = useRef<Group>(null);
  const planeBRef = useRef<Group>(null);
  const planeCRef = useRef<Group>(null);
  const cometRefs = useRef<Array<Group | null>>([]);
  const vernierGroupRef = useRef<Group>(null);
  const vernierTicksRef = useRef<InstancedMesh>(null);

  const hoveredRef = useRef(false);
  const hoverLevelRef = useRef(0);
  const rippleRef = useRef(1);
  const rippleOriginRef = useRef(new Vector3(0, 0, 1.36));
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

  // L1 三种博物馆艺术雕塑形态几何体
  const variantGeometries = useMemo(() => {
    const low = tier === "low";
    const obsidianOrb = attachBarycentricAttribute(new IcosahedronGeometry(1.36, low ? 4 : 6), false);
    const goldKnot = attachBarycentricAttribute(
      new TorusKnotGeometry(0.96, 0.27, low ? 112 : 220, low ? 22 : 36, 2, 3),
      false,
    );
    const prismCore = attachBarycentricAttribute(new IcosahedronGeometry(1.42, 1), true);
    return [obsidianOrb, goldKnot, prismCore] as const;
  }, [tier]);

  // L2A 三层非对称精密削切开放弧片与内缘金线几何体
  const bladeAssets = useMemo(() => {
    const buildGroup = (specs: MachinedBladeSpec[]) =>
      specs.map((spec) => ({
        spec,
        bladeGeo: buildMachinedArcBladeGeometry(
          spec.innerRadius,
          spec.outerRadius,
          spec.depth,
          spec.startAngle,
          spec.arcLength,
          tier === "low" ? 32 : 52,
        ),
        inlayGeo: buildInlayArcGeometry(
          spec.innerRadius + spec.inlayOffset,
          0.0085,
          spec.startAngle + 0.015,
          spec.arcLength - 0.03,
          tier === "low" ? 32 : 52,
        ),
      }));

    return {
      planeA: buildGroup(PLANE_A_BLADES),
      planeB: buildGroup(PLANE_B_BLADES),
      planeC: buildGroup(PLANE_C_BLADES),
    };
  }, [tier]);

  const prismNodes = useMemo(
    () => ({
      planeA: collectPrismNodes(PLANE_A_BLADES),
      planeB: collectPrismNodes(PLANE_B_BLADES),
      planeC: collectPrismNodes(PLANE_C_BLADES),
    }),
    [],
  );

  // L2B 三条自定义 GLSL 渐隐流光彗星轨道丝几何体与材质
  const cometAssets = useMemo(
    () =>
      COMET_SPECS.map((spec) => ({
        spec,
        geometry: buildCometFilamentGeometry(
          spec.radius,
          spec.width,
          spec.startAngle,
          spec.arcSpan,
          tier === "low" ? 64 : 108,
        ),
        material: new ShaderMaterial({
          vertexShader: COMET_VERTEX_SHADER,
          fragmentShader: COMET_FRAGMENT_SHADER,
          uniforms: {
            uTime: { value: 0 },
            uHover: { value: 0 },
            uRipple: { value: 1 },
            uPhase: { value: spec.phase },
          },
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          side: DoubleSide,
          toneMapped: false,
        }),
        headPos: [
          Math.cos(spec.startAngle + spec.arcSpan) * spec.radius,
          Math.sin(spec.startAngle + spec.arcSpan) * spec.radius,
          0,
        ] as [number, number, number],
      })),
    [tier],
  );

  const accretionGeometry = useMemo(() => buildAccretionGeometry(ACCRETION_COUNTS[tier]), [tier]);

  // 拉丝暗黑钛金 PBR 物理材质（充分反射 MainScene 的棚拍 Lightformer 柔光条）
  const titaniumBladeMaterial = useMemo(
    () =>
      new MeshPhysicalMaterial({
        color: "#2b3246",
        metalness: 0.92,
        roughness: 0.27,
        clearcoat: 0.6,
        clearcoatRoughness: 0.16,
        envMapIntensity: 2.15,
      }),
    [],
  );

  const coreMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: CORE_VERTEX_SHADER,
        fragmentShader: CORE_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uHover: { value: 0 },
          uRipple: { value: 1 },
          uRippleOrigin: { value: new Vector3(0, 0, 1.36) },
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

  // 初始化双段对称精密切分游标刻度（仅占局部弧段，克制雅致）
  useEffect(() => {
    const inst = vernierTicksRef.current;
    if (!inst) return;
    const dummy = new Object3D();
    const tickColor = new Color();
    const half = VERNIER_TICK_COUNT / 2;

    for (let i = 0; i < VERNIER_TICK_COUNT; i += 1) {
      const cluster = i < half ? 0 : 1;
      const localIdx = i % half;
      const t = localIdx / (half - 1);
      const baseAngle = cluster === 0 ? -0.45 : Math.PI - 0.45;
      const angle = baseAngle + t * 0.9;
      const isMajor = localIdx === 0 || localIdx === half - 1 || localIdx % 4 === 0;
      const length = isMajor ? 0.14 : 0.068;
      const width = isMajor ? 0.01 : 0.006;
      const radius = 2.48 + length * 0.5;

      dummy.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      dummy.rotation.set(0, -angle, 0);
      dummy.scale.set(length, 0.005, width);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      if (isMajor) tickColor.set("#F2C98A");
      else tickColor.set("#DCE7FA");
      inst.setColorAt(i, tickColor);
    }

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, []);

  // 形态切换时激发暖金相位呼吸、轻弹缩放与光学冲击波
  useEffect(() => {
    if (prevVariantRef.current !== coreVariant) {
      prevVariantRef.current = coreVariant;
      morphFlashRef.current = 1;
      morphScaleRef.current = 0.78;
      rippleRef.current = 0.002;
      rippleOriginRef.current.set(0, 0, 0);
      boostRef.current = Math.min(2.4, boostRef.current + 1.25);
    }
  }, [coreVariant]);

  useEffect(
    () => () => {
      for (const geo of variantGeometries) geo.dispose();
    },
    [variantGeometries],
  );
  useEffect(
    () => () => {
      for (const group of [bladeAssets.planeA, bladeAssets.planeB, bladeAssets.planeC]) {
        for (const item of group) {
          item.bladeGeo.dispose();
          item.inlayGeo.dispose();
        }
      }
    },
    [bladeAssets],
  );
  useEffect(
    () => () => {
      for (const comet of cometAssets) {
        comet.geometry.dispose();
        comet.material.dispose();
      }
    },
    [cometAssets],
  );
  useEffect(() => () => accretionGeometry.dispose(), [accretionGeometry]);
  useEffect(
    () => () => {
      titaniumBladeMaterial.dispose();
      coreMaterial.dispose();
      haloMaterial.dispose();
      accretionMaterial.dispose();
    },
    [titaniumBladeMaterial, coreMaterial, haloMaterial, accretionMaterial],
  );

  // 注册全局拖拽释放、Shift+滚轮聚焦缩放与 R 键复位监听，卸载时彻底清理状态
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

    let shiftWheelBound = false;
    const onWheel = (event: WheelEvent) => {
      const store = useNexusStore.getState();
      if (store.viewMode !== "world" || store.activeOverlay !== "none") return;
      if (!event.shiftKey || worldScroll.progress > 0.35) return;
      event.preventDefault();
      const next = zoomTargetRef.current - event.deltaY * 0.0012;
      zoomTargetRef.current = Math.max(0.76, Math.min(1.42, next));
    };

    const bindShiftWheel = () => {
      if (shiftWheelBound) return;
      shiftWheelBound = true;
      window.addEventListener("wheel", onWheel, { passive: false });
    };

    const unbindShiftWheel = () => {
      if (!shiftWheelBound) return;
      shiftWheelBound = false;
      window.removeEventListener("wheel", onWheel);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Shift") {
        bindShiftWheel();
        return;
      }
      if (event.key.toLowerCase() !== "r") return;
      if (useNexusStore.getState().viewMode !== "world") return;
      zoomTargetRef.current = 1;
      dragOffsetRef.current.x = 0;
      dragOffsetRef.current.y = 0;
      dragVelRef.current.x = 0;
      dragVelRef.current.y = 0;
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Shift") unbindShiftWheel();
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", unbindShiftWheel);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      unbindShiftWheel();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", unbindShiftWheel);
      document.body.style.cursor = "";
      useNexusStore.getState().setFocusedCore(false);
    };
  }, []);

  /**
   * 指针悬停核心：微幅增强熔金内脉与棚拍金属光泽并通知全局聚焦态。
   */
  const handlePointerOver = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    hoveredRef.current = true;
    useNexusStore.getState().setFocusedCore(true);
    boostRef.current = Math.max(boostRef.current, 0.58);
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
   * 单击核心（非拖拽）：从命中点激发光学冲击波涟漪并播放高频提示音。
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
      rippleOriginRef.current.set(0, 0, 1.36);
    }
    boostRef.current = Math.min(2.6, boostRef.current + 1.25);
    playTick("high");
  };

  /**
   * 双击核心：在三种雕塑级奇点形态之间循环切换。
   */
  const handleDoubleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    useNexusStore.getState().cycleCoreVariant();
    playTick("high");
  };

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const motionScale = reduced ? 0.28 : 1;
    const damp = 1 - Math.exp(-8.5 * delta);
    const scrollDamp = 1 - Math.exp(-22 * delta);
    const elapsed = state.clock.elapsedTime * motionScale;

    smoothScrollRef.current += (worldScroll.progress - smoothScrollRef.current) * scrollDamp;
    const p = Math.min(1, Math.max(0, smoothScrollRef.current / 0.52));

    const targetHover = hoveredRef.current ? 1 : 0;
    hoverLevelRef.current += (targetHover - hoverLevelRef.current) * (1 - Math.exp(-8 * delta));
    boostRef.current *= Math.exp(-2.8 * delta);
    morphFlashRef.current *= Math.exp(-4.2 * delta);
    morphScaleRef.current += (1 - morphScaleRef.current) * (1 - Math.exp(-9.5 * delta));

    if (rippleRef.current < 1) {
      rippleRef.current = Math.min(1, rippleRef.current + delta * 1.15);
    }

    // 松手后应用拖拽角速度阻尼，让自由旋转如陀飞轮般自然回稳
    if (!dragActiveRef.current) {
      const inertia = Math.exp(-3.4 * delta);
      dragOffsetRef.current.y += dragVelRef.current.y * delta * 14;
      dragOffsetRef.current.x = Math.max(
        -1.1,
        Math.min(1.1, dragOffsetRef.current.x + dragVelRef.current.x * delta * 14),
      );
      dragVelRef.current.x *= inertia;
      dragVelRef.current.y *= inertia;
      dragOffsetRef.current.x *= Math.exp(-0.45 * delta);
    }

    zoomCurrentRef.current += (zoomTargetRef.current - zoomCurrentRef.current) * (1 - Math.exp(-8 * delta));

    // 随第 0->1 章滚动平滑退向远景上方并彻底隐退，不遮挡后续六大单舱巨幕雕塑
    if (rootRef.current) {
      const visible = p < 0.96;
      rootRef.current.visible = visible;
      if (visible) {
        const floatY = Math.sin(elapsed * 0.95) * (reduced ? 0.025 : 0.075) * (1 - p * 0.7);
        rootRef.current.position.set(0, 0.15 + p * 8.2 + floatY, -p * 14.5);
        const scrollScale = Math.max(0.01, 1 - p * 0.74);
        const hoverScale = 1 + hoverLevelRef.current * 0.04;
        rootRef.current.scale.setScalar(scrollScale * hoverScale * zoomCurrentRef.current);
      }
    }

    // L1 磁吸微倾与左键拖拽自由旋转叠加
    if (corePivotRef.current) {
      const magnet = (0.13 + hoverLevelRef.current * 0.3) * (reduced ? 0.4 : 1);
      const targetRotX = -state.pointer.y * magnet + dragOffsetRef.current.x;
      const targetRotY = state.pointer.x * magnet + dragOffsetRef.current.y;
      corePivotRef.current.rotation.x += (targetRotX - corePivotRef.current.rotation.x) * damp;
      corePivotRef.current.rotation.y += (targetRotY - corePivotRef.current.rotation.y) * damp;
    }

    if (coreMeshRef.current) {
      const spin = (0.19 + hoverLevelRef.current * 0.22 + boostRef.current * 0.58) * motionScale;
      coreMeshRef.current.rotation.y += delta * spin;
      coreMeshRef.current.rotation.x += delta * spin * 0.36;
      coreMeshRef.current.scale.setScalar(morphScaleRef.current);
    }

    // L2A 三层非对称精密暗钛开放弧片如高级制表陀飞轮般错速滑行
    const astrolabeMult = (1 + hoverLevelRef.current * 0.52 + boostRef.current * 1.45) * motionScale;
    if (planeARef.current) {
      planeARef.current.rotation.z += delta * 0.22 * astrolabeMult;
      planeARef.current.rotation.y += delta * 0.08 * astrolabeMult;
    }
    if (planeBRef.current) {
      planeBRef.current.rotation.z -= delta * 0.17 * astrolabeMult;
      planeBRef.current.rotation.x -= delta * 0.07 * astrolabeMult;
    }
    if (planeCRef.current) {
      planeCRef.current.rotation.z += delta * 0.12 * astrolabeMult;
      planeCRef.current.rotation.y -= delta * 0.06 * astrolabeMult;
    }

    // L2B 三条渐隐流光彗星丝沿各自倾角巡航并同步着色器状态
    for (let i = 0; i < cometAssets.length; i += 1) {
      const comet = cometAssets[i];
      const group = cometRefs.current[i];
      if (group) {
        group.rotation.z += delta * comet.spec.speed * astrolabeMult;
      }
      comet.material.uniforms.uTime.value = elapsed;
      comet.material.uniforms.uHover.value = hoverLevelRef.current;
      comet.material.uniforms.uRipple.value = rippleRef.current;
    }

    // L2C 精密切分游标极其缓慢地扫描
    if (vernierGroupRef.current) {
      vernierGroupRef.current.rotation.y -= delta * 0.065 * (1 + boostRef.current * 0.65) * motionScale;
    }

    // 更新核心、日冕与吸积微尘着色器统一变量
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
      {/* L1：雕塑级黑曜石液态玻璃与熔金内脉奇点核 + 克制光子环日冕 */}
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
        <mesh material={haloMaterial} scale={1.18}>
          <icosahedronGeometry args={[1.36, 3]} />
        </mesh>
      </group>

      {/* L2A：三层非对称精密削切拉丝暗黑钛金开放弧片组 + 内缘暖香槟金微光边 + 端点微棱镜 */}
      <group ref={planeARef} rotation={[0.56, 0.24, -0.34]}>
        {bladeAssets.planeA.map(({ spec, bladeGeo, inlayGeo }) => (
          <group key={spec.id}>
            <mesh geometry={bladeGeo} material={titaniumBladeMaterial} />
            <mesh geometry={inlayGeo}>
              <meshBasicMaterial color={[1.12, 0.88, 0.56]} side={DoubleSide} toneMapped={false} />
            </mesh>
          </group>
        ))}
        {prismNodes.planeA.map((node) => (
          <mesh
            key={node.key}
            position={[Math.cos(node.angle) * node.radius, Math.sin(node.angle) * node.radius, 0]}
            rotation={[0, 0, node.angle]}
            scale={[0.52, 1.65, 0.52]}
          >
            <octahedronGeometry args={[0.032, 0]} />
            <meshStandardMaterial
              color={node.warm ? "#F2C98A" : "#DCE7FA"}
              metalness={0.96}
              roughness={0.14}
              emissive={node.warm ? "#E5A454" : "#EDF4FF"}
              emissiveIntensity={0.42}
            />
          </mesh>
        ))}
      </group>

      <group ref={planeBRef} rotation={[-0.72, -0.4, 0.58]}>
        {bladeAssets.planeB.map(({ spec, bladeGeo, inlayGeo }) => (
          <group key={spec.id}>
            <mesh geometry={bladeGeo} material={titaniumBladeMaterial} />
            <mesh geometry={inlayGeo}>
              <meshBasicMaterial color={[1.05, 0.84, 0.54]} side={DoubleSide} toneMapped={false} />
            </mesh>
          </group>
        ))}
        {prismNodes.planeB.map((node) => (
          <mesh
            key={node.key}
            position={[Math.cos(node.angle) * node.radius, Math.sin(node.angle) * node.radius, 0]}
            rotation={[0, 0, node.angle]}
            scale={[0.5, 1.55, 0.5]}
          >
            <octahedronGeometry args={[0.03, 0]} />
            <meshStandardMaterial
              color={node.warm ? "#F2C98A" : "#DCE7FA"}
              metalness={0.96}
              roughness={0.14}
              emissive={node.warm ? "#E5A454" : "#EDF4FF"}
              emissiveIntensity={0.38}
            />
          </mesh>
        ))}
      </group>

      <group ref={planeCRef} rotation={[0.26, -0.54, -0.22]}>
        {bladeAssets.planeC.map(({ spec, bladeGeo, inlayGeo }) => (
          <group key={spec.id}>
            <mesh geometry={bladeGeo} material={titaniumBladeMaterial} />
            <mesh geometry={inlayGeo}>
              <meshBasicMaterial color={[0.98, 0.8, 0.54]} side={DoubleSide} toneMapped={false} />
            </mesh>
          </group>
        ))}
        {prismNodes.planeC.map((node) => (
          <mesh
            key={node.key}
            position={[Math.cos(node.angle) * node.radius, Math.sin(node.angle) * node.radius, 0]}
            rotation={[0, 0, node.angle]}
            scale={[0.48, 1.5, 0.48]}
          >
            <octahedronGeometry args={[0.028, 0]} />
            <meshStandardMaterial
              color={node.warm ? "#F2C98A" : "#DCE7FA"}
              metalness={0.96}
              roughness={0.14}
              emissive={node.warm ? "#E5A454" : "#EDF4FF"}
              emissiveIntensity={0.36}
            />
          </mesh>
        ))}
      </group>

      {/* L2B：三条大跨度倾斜 GLSL 渐隐流光彗星轨道丝与炽白彗星光头 */}
      {cometAssets.map((comet, idx) => (
        <group
          key={comet.spec.id}
          rotation={comet.spec.rotation}
          ref={(el) => {
            cometRefs.current[idx] = el;
          }}
        >
          <mesh geometry={comet.geometry} material={comet.material} />
          <mesh position={comet.headPos} scale={[0.7, 0.7, 0.7]}>
            <octahedronGeometry args={[0.026, 0]} />
            <meshBasicMaterial color={[1.45, 1.28, 0.96]} toneMapped={false} />
          </mesh>
        </group>
      ))}

      {/* L2C：极克制的双段对称精密切分天文游标 */}
      <group ref={vernierGroupRef} rotation={[0.36, 0.14, -0.2]}>
        <instancedMesh ref={vernierTicksRef} args={[undefined, undefined, VERNIER_TICK_COUNT]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial
            transparent
            opacity={0.44}
            blending={AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </instancedMesh>
      </group>

      {/* L3：丝绸级卡冈图雅倾斜吸积微尘盘 */}
      <group rotation={[0.34, 0.12, -0.22]}>
        <points geometry={accretionGeometry} material={accretionMaterial} />
      </group>
    </group>
  );
}
