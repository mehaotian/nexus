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

// 全向平滑三维笛卡尔球面谐波驻波（完全消除极坐标 atan 在南北极产生的撕裂漏洞与经线接缝）
float evalStanding(vec3 d, float orderA, float orderB, float t, float detail) {
  float a1 = sin(d.x * orderA + t * 1.9) * cos(d.y * orderA - t * 1.55) * sin(d.z * orderA + t * 1.35);
  float a2 = cos((d.x - d.z) * (orderA * 0.85) - t * 1.7) * sin((d.y + d.x) * (orderA * 0.78) + t * 1.4);
  float standingA = a1 * 0.65 + a2 * 0.45;
  float standingB = sin((d.x * 4.8 + d.y * 3.9 - d.z * 4.4) * (1.0 + detail * 0.72) + t * 2.65)
                  * cos((d.y * 4.2 - d.x * 3.6 + d.z * 3.8) * (1.0 + detail * 0.55) - t * 2.1);
  return standingA * (0.038 + uMid * 0.12) + standingB * (0.015 + uHigh * 0.072);
}

void main() {
  float motionScale = mix(1.0, 0.28, uReduced);
  vec3 dir = normalize(position);

  float orderA = 3.2 + floor(uDetail * 3.5) + uMode * 0.85;
  float orderB = 5.0 + floor(uDetail * 4.0);

  float amp = (0.5 + uIntensity * 0.56) * motionScale;
  float ripple = evalStanding(dir, orderA, orderB, uTime, uDetail);
  float bassBreath = 1.0 + uBass * (0.14 + uIntensity * 0.11) * motionScale + uShock * 0.09 * motionScale;
  float radialDisp = ripple * amp;

  vec3 displaced = position * bassBreath + dir * radialDisp;

  // 正交切空间数值差分重构丝滑法线，并加入零长度保护防止 Metal GPU 生成 NaN
  vec3 upV = abs(dir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(upV, dir));
  vec3 B = normalize(cross(dir, T));
  float eps = 0.032;
  vec3 dT = normalize(dir + T * eps);
  vec3 dB = normalize(dir + B * eps);
  vec3 pT = dT * (length(position) * bassBreath + evalStanding(dT, orderA, orderB, uTime, uDetail) * amp);
  vec3 pB = dB * (length(position) * bassBreath + evalStanding(dB, orderA, orderB, uTime, uDetail) * amp);
  vec3 rawN = cross(pT - displaced, pB - displaced);
  vec3 smoothN = length(rawN) > 1e-5 ? normalize(rawN) : dir;
  if (dot(smoothN, dir) < 0.0) smoothN = -smoothN;

  vDisplacement = radialDisp;
  vCrest = clamp(abs(ripple) * 9.0, 0.0, 1.25);

  vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPos.xyz;
  vNormalDir = normalize(mat3(modelMatrix) * smoothN);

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
  // 所有 pow 底数严格保持 >= 1e-4，杜绝 Apple Silicon Metal 后端 pow(0.0, y) 输出 NaN 污染 Bloom 闪黑
  float fresnel = pow(max(1.0 - ndotv, 1e-4), 3.3);
  float softRim = pow(max(1.0 - ndotv, 1e-4), 1.85);

  // 高饱和纯净声学琉璃色谱：深蓝宝石 -> 暖香槟金 -> 晶透紫玫
  float waveMix = clamp(vDisplacement * 4.8 + 0.5, 0.0, 1.0);
  vec3 bandColor = mix(uColorLow, uColorMid, smoothstep(0.18, 0.64, waveMix));
  bandColor = mix(bandColor, uColorHigh, smoothstep(0.54, 0.94, waveMix + uHigh * 0.28));

  // 深邃黑曜水晶内核：暗部沉净透亮、绝不发灰，仅在谐波波脊与掠射边缘展现浓郁光彩
  vec3 obsidianCore = vec3(0.014, 0.022, 0.052);
  vec3 subsurface = bandColor * (0.14 + uBass * 0.16 + softRim * 0.26);

  // 双棚拍冷暖锐利镜面高光，塑造通透玻璃质感
  vec3 L1 = normalize(vec3(0.46, 0.84, 0.58));
  vec3 L2 = normalize(vec3(-0.68, -0.25, 0.62));
  float spec1 = pow(max(dot(N, normalize(L1 + V)), 1e-4), 76.0);
  float spec2 = pow(max(dot(N, normalize(L2 + V)), 1e-4), 48.0);

  float crestLine = smoothstep(0.68, 1.15, vCrest + uMid * 0.22);
  vec3 rimColor = mix(uColorMid, uColorHigh, 0.45 + 0.35 * sin(uTime * 1.4 + vWorldPos.y * 2.5));

  vec3 finalColor = obsidianCore + subsurface;
  finalColor += bandColor * crestLine * (0.28 + uHigh * 0.32);
  finalColor += rimColor * fresnel * (0.72 + uIntensity * 0.42 + uBass * 0.26 + uShock * 0.35);
  finalColor += vec3(1.18, 1.15, 1.12) * spec1 * 0.78;
  finalColor += uColorLow * spec2 * 0.32;
  finalColor += vec3(1.05, 0.96, 0.84) * (uShock * fresnel * 0.28);

  // 安全上限限幅，既保留精致高光辉光又不触发全屏泛白灰雾
  gl_FragColor = vec4(clamp(finalColor, vec3(0.0), vec3(1.65)), 1.0);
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
    vInstColor = vec3(0.28, 0.52, 1.0);
  #endif

  vec4 localPos = vec4(position, 1.0);
  mat3 normalMat = mat3(modelMatrix);

  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    normalMat = mat3(modelMatrix) * mat3(instanceMatrix);
  #endif

  vec3 rawN = normalMat * normal;
  vWorldNormal = length(rawN) > 1e-5 ? normalize(rawN) : vec3(0.0, 1.0, 0.0);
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
  float topFace = smoothstep(0.65, 0.96, N.y);
  float sideShade = 0.56 + 0.44 * max(dot(N, normalize(vec3(0.38, 0.76, 0.56))), 0.0);

  // 严格保护 pow 底数 >= 1e-4，根绝柱底 vHeightFrac == 0 产生 NaN 导致 Bloom 闪黑
  float energyGrad = pow(max(vHeightFrac, 1e-4), 1.45);
  float edgeHighlight = smoothstep(0.43, 0.5, abs(vLocalPos.x)) + smoothstep(0.43, 0.5, abs(vLocalPos.z));
  float microGroove = 0.93 + 0.07 * sin(vHeightFrac * (26.0 + uDetail * 38.0) - uTime * 3.4);
  // 仅最顶部 9% 点亮精致冠帽辉光，柱身整体保持在 Bloom 阈值以下以维持深空极致通透
  float topCap = smoothstep(0.91, 1.0, vHeightFrac) * 0.72 + topFace * 0.65;

  vec3 baseDark = vec3(0.016, 0.022, 0.044);
  vec3 body = mix(baseDark, vInstColor * sideShade, 0.14 + energyGrad * 0.76) * microGroove;
  body += vInstColor * edgeHighlight * (0.08 + energyGrad * 0.16);
  vec3 crown = mix(vInstColor, vec3(1.04, 0.96, 0.84), 0.34) * topCap * (0.34 + uIntensity * 0.24 + uShock * 0.34);

  gl_FragColor = vec4(clamp(body + crown, vec3(0.0), vec3(1.38)), 1.0);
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
  float energy = clamp(uBands[idx], 0.0, 1.2);
  float motionScale = mix(1.0, 0.3, uReduced);

  float orbitRate = (0.1 + uSpeed * 0.22) * (0.65 + 0.35 * fract(aPhase)) * motionScale;
  float theta = aAngle + uTime * orbitRate;
  float radius = aRadius + sin(uTime * 0.8 + aPhase) * 0.16 * motionScale + energy * 0.28 + uShock * 0.26;

  float lift = energy * (0.95 + uIntensity * 0.85) * motionScale;
  float hover = sin(uTime * (1.2 + uSpeed * 1.3) + aPhase * 3.1) * (0.1 + uDetail * 0.12) * motionScale;
  float y = aBaseY + lift + hover;

  vec3 pos = vec3(cos(theta) * radius, y, sin(theta) * radius);

  // 克制纯净的星尘色温，保持深空通透无灰雾
  float bandNorm = aBandIndex / float(${SPECTRUM_BANDS - 1});
  vec3 cSapphire = vec3(0.28, 0.48, 1.05);
  vec3 cGold = vec3(1.02, 0.82, 0.54);
  vec3 cRose = vec3(0.98, 0.42, 0.96);

  vec3 baseCol = bandNorm < 0.5
    ? mix(cSapphire, cGold, bandNorm * 2.0)
    : mix(cGold, cRose, (bandNorm - 0.5) * 2.0);
  vColor = baseCol * (0.52 + energy * 0.48 + uShock * 0.24);
  vAlpha = clamp(0.22 + energy * 0.44, 0.18, 0.72);

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  float pointSize = aSize * (0.85 + energy * 0.45) * min(uPixelRatio, 2.0) * (14.0 / max(-mvPosition.z, 1.2));
  gl_PointSize = clamp(pointSize, 1.2, 5.5);

  gl_Position = projectionMatrix * mvPosition;
}
`;

const STARDUST_FRAGMENT_SHADER = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 centered = gl_PointCoord - 0.5;
  float dist = length(centered);
  if (dist >= 0.495) discard;

  float radial = max(1.0 - dist * 2.0, 1e-4);
  float halo = radial * radial;
  float core = smoothstep(0.28, 0.02, dist);
  vec3 col = clamp(vColor * (halo * 0.55 + core * 0.78), vec3(0.0), vec3(1.15));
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
    // 顺色相过渡（蓝宝石 → 晶透紫玫 → 暖香槟金），彻底绕开蓝金直插的灰暗中段
    uColorLow: { value: new Color("#2962ff") },
    uColorMid: { value: new Color("#c038f5") },
    uColorHigh: { value: new Color("#f5b041") },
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
 * 创建 64 频段双层环形三维频谱光柱的实例化着色器材质，支持逐柱色温渐变与精致顶端金冠辉光。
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
 * 创建悬浮谐波星尘粒子着色器材质，每颗粒子随各自对应频段的实时能量细腻舞动。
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
