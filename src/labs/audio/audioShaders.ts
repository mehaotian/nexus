import { AdditiveBlending, Color, ShaderMaterial } from "three";
import { SPECTRUM_BANDS } from "./spaceSynth";

export type ResonanceOrbUniforms = {
  uTime: { value: number };
  uBass: { value: number };
  uMid: { value: number };
  uHigh: { value: number };
  uIntensity: { value: number };
  uDetail: { value: number };
  uShock: { value: number };
  uMode: { value: number };
  uReduced: { value: number };
  uColorLow: { value: Color };
  uColorMid: { value: Color };
  uColorHigh: { value: Color };
};

export type SpectrumPillarUniforms = {
  uTime: { value: number };
  uIntensity: { value: number };
  uDetail: { value: number };
  uShock: { value: number };
};

export type StardustUniforms = {
  uTime: { value: number };
  uIntensity: { value: number };
  uSpeed: { value: number };
  uDetail: { value: number };
  uShock: { value: number };
  uReduced: { value: number };
  uPixelRatio: { value: number };
  uBands: { value: Float32Array };
};

const ORB_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uIntensity;
uniform float uDetail;
uniform float uShock;
uniform float uMode;
uniform float uReduced;

varying vec3 vNormalDir;
varying vec3 vWorldPos;
varying float vDisplacement;
varying float vCrest;

void main() {
  float motionScale = mix(1.0, 0.28, uReduced);
  vec3 dir = normalize(position);

  // 球面谐波驻波：低频主导整体呼吸，中高频驱动多阶球面驻波涟漪
  float theta = acos(clamp(dir.y, -1.0, 1.0));
  float phi = atan(dir.z, dir.x);

  float orderA = 3.0 + floor(uDetail * 4.0) + uMode;
  float orderB = 5.0 + floor(uDetail * 5.0);

  float standingA = sin(theta * orderA - uTime * 2.2) * cos(phi * (orderA - 1.0) + uTime * 1.6);
  float standingB = sin((dir.x * 5.5 + dir.y * 4.2 - dir.z * 5.0) * (1.0 + uDetail * 0.9) + uTime * 3.1);
  float ripple = standingA * (0.045 + uMid * 0.17) + standingB * (0.02 + uHigh * 0.11);

  float bassBreath = 1.0 + uBass * (0.18 + uIntensity * 0.14) * motionScale + uShock * 0.16 * motionScale;
  float radialDisp = ripple * (0.55 + uIntensity * 0.65) * motionScale;

  vec3 displaced = position * bassBreath + normal * radialDisp;

  vDisplacement = radialDisp;
  vCrest = clamp(abs(standingA) * 0.65 + abs(standingB) * 0.45, 0.0, 1.4);

  vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPos.xyz;
  vNormalDir = normalize(mat3(modelMatrix) * normalize(normal + dir * (standingA * 0.35 + standingB * 0.22)));

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const ORB_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uIntensity;
uniform float uShock;
uniform vec3 uColorLow;
uniform vec3 uColorMid;
uniform vec3 uColorHigh;

varying vec3 vNormalDir;
varying vec3 vWorldPos;
varying float vDisplacement;
varying float vCrest;

void main() {
  vec3 N = normalize(vNormalDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 2.7);

  // 依据驻波高度与声场频段混合电蓝 -> 青绿 -> 霓虹粉紫液态声波色谱
  float waveMix = clamp(vDisplacement * 4.2 + 0.5, 0.0, 1.0);
  vec3 bandColor = mix(uColorLow, uColorMid, smoothstep(0.15, 0.68, waveMix));
  bandColor = mix(bandColor, uColorHigh, smoothstep(0.55, 0.96, waveMix + uHigh * 0.35));

  // 深邃液态声腔内核 + 顶部环境高光反射
  vec3 lightDir = normalize(vec3(0.4, 0.85, 0.6));
  float spec = pow(max(dot(reflect(-lightDir, N), V), 0.0), 42.0);
  vec3 core = vec3(0.03, 0.06, 0.14) + bandColor * (0.28 + uBass * 0.38 + vCrest * 0.35);

  // 声波驻波亮脊线与强菲涅尔霓虹边缘光（触发全局 Bloom）
  float crestLine = smoothstep(0.72, 1.18, vCrest + uMid * 0.32);
  vec3 rimColor = mix(uColorMid, uColorHigh, 0.45 + 0.35 * sin(uTime * 1.4 + vWorldPos.y * 2.5));
  vec3 emissive =
    rimColor * fresnel * (1.05 + uIntensity * 0.95 + uBass * 0.65 + uShock * 1.4)
    + bandColor * crestLine * (0.55 + uHigh * 0.75)
    + vec3(1.65, 1.54, 1.42) * (spec * 0.72 + uShock * fresnel * 0.95);

  vec3 finalColor = core + emissive;
  gl_FragColor = vec4(finalColor, 1.0);
}
`;

const PILLAR_VERTEX_SHADER = /* glsl */ `
varying vec3 vInstColor;
varying vec3 vWorldNormal;
varying float vHeightFrac;
varying vec3 vLocalPos;

void main() {
  vHeightFrac = clamp(position.y, 0.0, 1.0);
  vLocalPos = position;

  #ifdef USE_INSTANCING_COLOR
    vInstColor = instanceColor;
  #else
    vInstColor = vec3(0.42, 0.68, 1.25);
  #endif

  vec4 localPos = vec4(position, 1.0);
  mat3 normalMat = mat3(modelMatrix);

  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    normalMat = mat3(modelMatrix) * mat3(instanceMatrix);
  #endif

  vWorldNormal = normalize(normalMat * normal);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * localPos;
}
`;

const PILLAR_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uDetail;
uniform float uShock;

varying vec3 vInstColor;
varying vec3 vWorldNormal;
varying float vHeightFrac;
varying vec3 vLocalPos;

void main() {
  vec3 N = normalize(vWorldNormal);
  float topFace = smoothstep(0.6, 0.95, N.y);
  float sideShade = 0.62 + 0.38 * max(dot(N, normalize(vec3(0.35, 0.78, 0.55))), 0.0);

  // 建筑级声学晶刃竖向梯度：深邃黑曜金属底座 → 柔和充能体 → 精致棱边反光与锐利顶端金冠
  float energyGrad = pow(vHeightFrac, 1.25);
  float edgeHighlight = smoothstep(0.42, 0.5, abs(vLocalPos.x)) + smoothstep(0.42, 0.5, abs(vLocalPos.z));
  float microGroove = 0.92 + 0.08 * sin(vHeightFrac * (28.0 + uDetail * 42.0) - uTime * 3.8);
  float topCap = smoothstep(0.88, 1.0, vHeightFrac) + topFace * 0.72;

  vec3 baseDark = vec3(0.025, 0.032, 0.062);
  vec3 body = mix(baseDark, vInstColor * sideShade, 0.16 + energyGrad * 0.84) * microGroove;
  body += vInstColor * edgeHighlight * (0.14 + energyGrad * 0.24);
  vec3 crown = mix(vInstColor, vec3(1.15, 1.04, 0.86), 0.35) * topCap * (0.58 + uIntensity * 0.48 + uShock * 0.78);

  gl_FragColor = vec4(body + crown, 1.0);
}
`;

const STARDUST_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uSpeed;
uniform float uDetail;
uniform float uShock;
uniform float uReduced;
uniform float uPixelRatio;
uniform float uBands[${SPECTRUM_BANDS}];

attribute float aRadius;
attribute float aAngle;
attribute float aBaseY;
attribute float aBandIndex;
attribute float aPhase;
attribute float aSize;

varying vec3 vColor;
varying float vAlpha;

void main() {
  int idx = clamp(int(aBandIndex), 0, ${SPECTRUM_BANDS - 1});
  float energy = uBands[idx];
  float motionScale = mix(1.0, 0.3, uReduced);

  float orbitRate = (0.12 + uSpeed * 0.26) * (0.65 + 0.35 * fract(aPhase)) * motionScale;
  float theta = aAngle + uTime * orbitRate;
  float radius = aRadius + sin(uTime * 0.8 + aPhase) * 0.18 * motionScale + energy * 0.36 + uShock * 0.42;

  float lift = energy * (1.25 + uIntensity * 1.15) * motionScale;
  float hover = sin(uTime * (1.2 + uSpeed * 1.4) + aPhase * 3.1) * (0.12 + uDetail * 0.16) * motionScale;
  float y = aBaseY + lift + hover;

  vec3 pos = vec3(cos(theta) * radius, y, sin(theta) * radius);

  // 随所属频段与实时能量在深海蓝宝石 -> 香槟暖金 -> 紫罗兰玫红间连续着色
  float bandNorm = aBandIndex / float(${SPECTRUM_BANDS - 1});
  vec3 cSapphire = vec3(0.36, 0.56, 1.42);
  vec3 cGold = vec3(1.38, 1.08, 0.68);
  vec3 cRose = vec3(1.36, 0.52, 1.28);

  vec3 baseCol = bandNorm < 0.5
    ? mix(cSapphire, cGold, bandNorm * 2.0)
    : mix(cGold, cRose, (bandNorm - 0.5) * 2.0);
  vColor = baseCol * (0.68 + energy * 0.95 + uShock * 0.65);
  vAlpha = clamp(0.35 + energy * 0.62, 0.25, 1.0);

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  float pointSize = aSize * (0.85 + energy * 0.95 + uShock * 0.45) * uPixelRatio * (18.0 / max(-mvPosition.z, 1.0));
  gl_PointSize = clamp(pointSize, 2.0, 26.0);

  gl_Position = projectionMatrix * mvPosition;
}
`;

const STARDUST_FRAGMENT_SHADER = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 centered = gl_PointCoord - 0.5;
  float dist = length(centered);
  if (dist > 0.5) discard;

  float halo = pow(1.0 - dist * 2.0, 2.0);
  float core = smoothstep(0.26, 0.02, dist);
  vec3 col = vColor * (halo * 0.85 + core * 0.95);
  gl_FragColor = vec4(col, halo * vAlpha);
}
`;

/**
 * 创建中央声波共振液态球着色器材质，由低频呼吸与中高频球面驻波共同驱动。
 */
export function createResonanceOrbMaterial(): {
  material: ShaderMaterial;
  uniforms: ResonanceOrbUniforms;
} {
  const uniforms: ResonanceOrbUniforms = {
    uTime: { value: 0 },
    uBass: { value: 0.2 },
    uMid: { value: 0.2 },
    uHigh: { value: 0.2 },
    uIntensity: { value: 0.6 },
    uDetail: { value: 0.65 },
    uShock: { value: 0 },
    uMode: { value: 0 },
    uReduced: { value: 0 },
    uColorLow: { value: new Color("#5a82ff") },
    uColorMid: { value: new Color("#e8c48e") },
    uColorHigh: { value: new Color("#d878e2") },
  };

  const material = new ShaderMaterial({
    uniforms,
    vertexShader: ORB_VERTEX_SHADER,
    fragmentShader: ORB_FRAGMENT_SHADER,
    toneMapped: false,
  });

  return { material, uniforms };
}

/**
 * 创建 64 频段双层环形三维频谱光柱的实例化着色器材质，支持逐柱 HDR 发光色温与顶端冠帽辉光。
 */
export function createSpectrumPillarMaterial(): {
  material: ShaderMaterial;
  uniforms: SpectrumPillarUniforms;
} {
  const uniforms: SpectrumPillarUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0.6 },
    uDetail: { value: 0.65 },
    uShock: { value: 0 },
  };

  const material = new ShaderMaterial({
    uniforms,
    vertexShader: PILLAR_VERTEX_SHADER,
    fragmentShader: PILLAR_FRAGMENT_SHADER,
    toneMapped: false,
  });

  return { material, uniforms };
}

/**
 * 创建 600+ 悬浮谐波星尘粒子着色器材质，每颗粒子随各自对应频段的实时能量上下舞动。
 */
export function createStardustMaterial(bandArray: Float32Array): {
  material: ShaderMaterial;
  uniforms: StardustUniforms;
} {
  const uniforms: StardustUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0.6 },
    uSpeed: { value: 0.52 },
    uDetail: { value: 0.65 },
    uShock: { value: 0 },
    uReduced: { value: 0 },
    uPixelRatio: { value: 1.5 },
    uBands: { value: bandArray },
  };

  const material = new ShaderMaterial({
    uniforms,
    vertexShader: STARDUST_VERTEX_SHADER,
    fragmentShader: STARDUST_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });

  return { material, uniforms };
}
