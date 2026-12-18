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
  float fresnel = pow(max(1.0 - ndotv, 1e-4), 2.55);
  float softRim = pow(max(1.0 - ndotv, 1e-4), 1.45);

  // 梦幻粉金冰蓝珠光声波色谱：冰晶蓝 -> 樱花珠光粉 -> 暖香槟珍珠金
  float waveMix = clamp(vDisplacement * 4.4 + 0.52, 0.0, 1.0);
  vec3 bandColor = mix(uColorLow, uColorMid, smoothstep(0.14, 0.62, waveMix));
  bandColor = mix(bandColor, uColorHigh, smoothstep(0.56, 0.96, waveMix + uHigh * 0.3));

  // 真实棚拍三维光影：主光受光面通透泛粉光，背光暗部沉入深邃靛紫琉璃阴影，拉开鲜明立体层次
  vec3 L1 = normalize(vec3(0.48, 0.82, 0.62));
  vec3 L2 = normalize(vec3(-0.72, -0.28, 0.56));
  float keyWrap = clamp(dot(N, L1) * 0.55 + 0.45, 0.0, 1.0);
  float backBounce = clamp(dot(N, L2) * 0.5 + 0.5, 0.0, 1.0);

  vec3 deepCrystalShadow = vec3(0.048, 0.036, 0.125);
  vec3 subsurface = bandColor * (0.24 + keyWrap * 0.42 + uBass * 0.24 + softRim * 0.34);
  vec3 bounceGlow = mix(uColorLow, uColorMid, 0.6) * backBounce * 0.18;

  // 液态玻璃湿润双镜面高光 + 虹彩薄膜掠射反光
  float spec1 = pow(max(dot(N, normalize(L1 + V)), 1e-4), 62.0);
  float spec2 = pow(max(dot(N, normalize(L2 + V)), 1e-4), 26.0);
  float broadSheen = pow(max(dot(N, normalize(L1 + V)), 1e-4), 10.0);

  float crestLine = smoothstep(0.62, 1.15, vCrest + uMid * 0.28);
  vec3 rimColor = mix(uColorMid, uColorHigh, 0.45 + 0.35 * sin(uTime * 1.4 + vWorldPos.y * 2.5));

  vec3 col = deepCrystalShadow + subsurface + bounceGlow;
  col += bandColor * broadSheen * 0.24;
  col += mix(bandColor, uColorHigh, 0.35) * crestLine * (0.38 + uHigh * 0.44);
  // 边缘粉金琉璃辉光干净越过 Bloom 阈值，形成柔和通透的粉金光晕而不发灰
  col += rimColor * fresnel * (1.12 + uIntensity * 0.52 + uBass * 0.34 + uShock * 0.48);
  col += vec3(1.52, 1.44, 1.48) * spec1 * 0.92;
  col += mix(uColorLow, uColorMid, 0.5) * spec2 * 0.42;
  col += vec3(1.38, 1.24, 1.12) * (uShock * fresnel * 0.38);

  // 柔膝压缩防爆白，同时保留 1.0~1.95 区间精致 Bloom 光感
  col = col / (1.0 + col * 0.16);
  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(2.05)), 1.0);
}
`;

const PILLAR_VERTEX_SHADER = /* glsl */ `
varying vec3 vInstColor;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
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

  vec4 worldPos = modelMatrix * localPos;
  vWorldPos = worldPos.xyz;
  vec3 rawN = normalMat * normal;
  vWorldNormal = length(rawN) > 1e-5 ? normalize(rawN) : vec3(0.0, 1.0, 0.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const PILLAR_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uDetail;
uniform float uShock;

varying vec3 vInstColor;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vHeightFrac;
varying vec3 vLocalPos;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float topFace = smoothstep(0.65, 0.96, N.y);

  // 真实三维亚克力水晶棱柱光影：主光受光面清透明亮、背光面沉入深邃紫蓝玻璃阴影
  vec3 LKey = normalize(vec3(0.45, 0.78, 0.56));
  vec3 LRim = normalize(vec3(-0.62, 0.32, -0.58));
  float ndotl = max(dot(N, LKey), 0.0);
  float rimLight = max(dot(N, LRim), 0.0);
  float sideShade = 0.28 + 0.72 * ndotl + 0.18 * rimLight;

  // 玻璃视角菲涅尔 + 棱面镜面高光，消除“平淡哑光白膜”感
  float glassFresnel = pow(max(1.0 - abs(dot(N, V)), 1e-4), 2.3);
  float faceSpec = pow(max(dot(N, normalize(LKey + V)), 1e-4), 38.0);

  // 严格保护 pow 底数 >= 1e-4，根绝柱底 vHeightFrac == 0 产生 NaN 导致 Bloom 闪黑
  float energyGrad = pow(max(vHeightFrac, 1e-4), 1.18);
  float edgeHighlight = smoothstep(0.41, 0.5, abs(vLocalPos.x)) + smoothstep(0.41, 0.5, abs(vLocalPos.z));
  float microGroove = 0.94 + 0.06 * sin(vHeightFrac * (26.0 + uDetail * 38.0) - uTime * 3.4);
  // 顶部 22% 柔光充能冠帽 + 顶面光刃，柔和触发紧致 Bloom 粉金光晕而不溢出整屏白墙
  float topCap = smoothstep(0.78, 1.0, vHeightFrac) * 0.85 + topFace * 0.82;

  vec3 baseDark = vec3(0.024, 0.020, 0.056);
  vec3 coreBody = mix(baseDark, vInstColor * sideShade, 0.18 + energyGrad * 0.82) * microGroove;
  // 内部背光透射 + 玻璃边缘高光切线，呈现通透发亮的亚克力水晶光柱
  coreBody += vInstColor * glassFresnel * (0.16 + energyGrad * 0.26);
  coreBody += mix(vInstColor, vec3(1.22, 1.14, 1.24), 0.36) * edgeHighlight * (0.14 + energyGrad * 0.32);
  coreBody += vec3(1.25, 1.18, 1.28) * faceSpec * (0.18 + energyGrad * 0.34);

  vec3 crown = mix(vInstColor, vec3(1.36, 1.18, 1.16), 0.42) * topCap * (0.48 + uIntensity * 0.32 + uShock * 0.46);
  vec3 col = coreBody + crown;
  // 柔膝压缩确保强峰通透发光却绝不死白溢屏
  col = col / (1.0 + col * 0.22);

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(1.92)), 1.0);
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

  float orbitRate = (0.11 + uSpeed * 0.24) * (0.65 + 0.35 * fract(aPhase)) * motionScale;
  float theta = aAngle + uTime * orbitRate;
  float radius = aRadius + sin(uTime * 0.8 + aPhase) * 0.16 * motionScale + energy * 0.3 + uShock * 0.28;

  float lift = energy * (1.05 + uIntensity * 0.92) * motionScale;
  float hover = sin(uTime * (1.2 + uSpeed * 1.3) + aPhase * 3.1) * (0.1 + uDetail * 0.13) * motionScale;
  float y = aBaseY + lift + hover;

  vec3 pos = vec3(cos(theta) * radius, y, sin(theta) * radius);

  // 清澈闪烁星尘：冰晶蓝 -> 樱花珠光粉 -> 暖香槟金
  float bandNorm = aBandIndex / float(${SPECTRUM_BANDS - 1});
  vec3 cSapphire = vec3(0.42, 0.68, 1.38);
  vec3 cSakura = vec3(1.36, 0.62, 1.24);
  vec3 cGold = vec3(1.36, 1.04, 0.72);

  vec3 baseCol = bandNorm < 0.5
    ? mix(cSapphire, cSakura, bandNorm * 2.0)
    : mix(cSakura, cGold, (bandNorm - 0.5) * 2.0);
  float twinkle = 0.72 + 0.28 * sin(uTime * 2.8 + aPhase * 6.283);
  vColor = baseCol * (0.65 + energy * 0.55 + uShock * 0.3) * twinkle;
  vAlpha = clamp(0.32 + energy * 0.52, 0.24, 0.86);

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  float pointSize = aSize * (0.9 + energy * 0.55) * min(uPixelRatio, 2.0) * (15.5 / max(-mvPosition.z, 1.2));
  gl_PointSize = clamp(pointSize, 1.6, 7.2);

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
  float halo = radial * radial * radial;
  float core = smoothstep(0.24, 0.02, dist);
  vec3 col = clamp(vColor * (halo * 0.58 + core * 0.98), vec3(0.0), vec3(1.42));
  gl_FragColor = vec4(col, (halo * 0.65 + core * 0.35) * vAlpha);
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
    // 梦幻通透珠光色带：冰晶蓝宝石 → 樱花珠光粉 → 暖香槟珍珠金
    uColorLow: { value: new Color("#5690ff") },
    uColorMid: { value: new Color("#ff7ce8") },
    uColorHigh: { value: new Color("#ffe0b8") },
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
