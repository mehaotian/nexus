import { Color, MeshPhysicalMaterial, ShaderMaterial, DoubleSide, AdditiveBlending, Vector3 } from "three";

export type OpticalUniforms = {
  uTime: { value: number };
  uIntensity: { value: number };
  uSpeed: { value: number };
  uDetail: { value: number };
  uReduced: { value: number };
  uPulseProgress: { value: number };
  uPulseStrength: { value: number };
  uLightPos0: { value: Vector3 };
  uLightPos1: { value: Vector3 };
  uLightPos2: { value: Vector3 };
  uLightColor0: { value: Color };
  uLightColor1: { value: Color };
  uLightColor2: { value: Color };
};

export type MercuryUniforms = {
  uTime: { value: number };
  uIntensity: { value: number };
  uSpeed: { value: number };
  uDetail: { value: number };
  uReduced: { value: number };
  uPulseProgress: { value: number };
  uPulseStrength: { value: number };
};

export type ScanShellUniforms = {
  uProgress: { value: number };
  uStrength: { value: number };
  uColorA: { value: Color };
  uColorB: { value: Color };
};

const GLSL_NOISE_HELPERS = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

float valueNoise3D(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);

  return mix(nxy0, nxy1, f.z);
}

float fbm3(vec3 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    value += amp * valueNoise3D(p);
    p = p * 2.04 + vec3(17.1, 9.3, 13.7);
    amp *= 0.5;
  }
  return value;
}

vec2 voronoiCrack3D(vec3 p) {
  vec3 n = floor(p);
  vec3 f = fract(p);

  float d1 = 8.0;
  float d2 = 8.0;
  float cellId = 0.0;

  for (int k = -1; k <= 1; k++) {
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec3 g = vec3(float(i), float(j), float(k));
        vec3 o = hash33(n + g);
        vec3 r = g + o - f;
        float d = dot(r, r);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          cellId = o.x;
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
  }
  float edge = sqrt(d2) - sqrt(d1);
  return vec2(edge, cellId);
}

// 模拟暗房内多条程序化柔光灯箱与光带的环境反射采样
vec3 sampleDarkroomEnv(vec3 dir) {
  vec3 d = normalize(dir);
  vec3 col = vec3(0.015, 0.024, 0.048);

  // 顶置冷白柔光条
  float topStrip = smoothstep(0.62, 0.96, d.y) * smoothstep(0.55, 0.06, abs(d.z));
  col += vec3(1.15, 1.32, 1.55) * topStrip * 1.45;

  // 左侧电青光柱
  float leftCyan = smoothstep(0.56, 0.94, -d.x) * smoothstep(0.75, 0.1, abs(d.z + 0.15));
  col += vec3(0.24, 1.35, 1.24) * leftCyan * 1.35;

  // 右侧电蓝/洋红双光带
  float rightBlue = smoothstep(0.55, 0.93, d.x) * smoothstep(0.45, 0.04, abs(d.y - 0.25));
  float rightMagenta = smoothstep(0.52, 0.92, d.x) * smoothstep(0.42, 0.05, abs(d.y + 0.28));
  col += vec3(0.36, 0.68, 1.55) * rightBlue * 1.25;
  col += vec3(1.25, 0.34, 1.38) * rightMagenta * 1.05;

  // 底部微弱蓝青地反光环
  float bottomRing = smoothstep(-0.35, -0.78, d.y) * smoothstep(0.48, 0.08, abs(length(d.xz) - 0.62));
  col += vec3(0.22, 0.58, 1.15) * bottomRing * 0.65;

  // 细腻的高对比度暗房地平线微反射
  float horizon = exp(-abs(d.y) * 9.0);
  col += vec3(0.08, 0.14, 0.28) * horizon;

  return col;
}
`;

const OPTICAL_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uSpeed;
uniform float uDetail;
uniform float uReduced;
uniform float uPulseProgress;
uniform float uPulseStrength;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalPos;
varying vec2 vUv;

void main() {
  vUv = uv;
  float motionScale = mix(1.0, 0.22, uReduced);
  float freq = 2.6 + uDetail * 5.2;
  float phase = uTime * (0.85 + uSpeed * 1.5);

  float waveA = sin(position.x * freq + phase) * cos(position.y * (freq * 0.85) - phase * 0.72);
  float waveB = sin(position.z * (freq * 1.1) + phase * 1.15);
  float disp = (waveA * 0.65 + waveB * 0.35) * (0.018 + uIntensity * 0.036) * motionScale;

  // 光场扫描波经过时的微幅曲面呼吸响应
  float radialDist = length(position);
  float scanRadius = uPulseProgress * 3.8;
  float scanBand = exp(-pow((radialDist - scanRadius) * 3.8, 2.0)) * uPulseStrength;
  disp += scanBand * 0.055 * motionScale;

  vec3 displaced = position + normal * disp;
  vLocalPos = displaced;

  vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const DICHROIC_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uSpeed;
uniform float uDetail;
uniform float uReduced;
uniform float uPulseProgress;
uniform float uPulseStrength;
uniform vec3 uLightPos0;
uniform vec3 uLightPos1;
uniform vec3 uLightPos2;
uniform vec3 uLightColor0;
uniform vec3 uLightColor1;
uniform vec3 uLightColor2;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalPos;
varying vec2 vUv;

${GLSL_NOISE_HELPERS}

// 基于光程差生成冰白、电青、霓虹紫与流光金的薄膜干涉光谱
vec3 thinFilmSpectrum(float opd) {
  vec3 phase = 6.28318 * (opd * vec3(1.0, 1.08, 1.18) + vec3(0.02, 0.30, 0.62));
  vec3 spectral = 0.5 + 0.5 * cos(phase);

  vec3 iceWhite = vec3(0.92, 0.97, 1.05);
  vec3 electricCyan = vec3(0.22, 0.98, 0.88);
  vec3 neonViolet = vec3(0.68, 0.40, 1.05);
  vec3 liquidGold = vec3(1.05, 0.82, 0.44);

  vec3 c1 = mix(electricCyan, neonViolet, spectral.x);
  vec3 c2 = mix(liquidGold, iceWhite, spectral.y);
  return mix(c1, c2, spectral.z * 0.62 + 0.18);
}

// 计算单盏动态轨道灯管的锐利微表面高光与漫射贡献
vec3 evaluateDynamicLight(vec3 N, vec3 V, vec3 worldPos, vec3 lightPos, vec3 lightCol, float rough) {
  vec3 toLight = lightPos - worldPos;
  float dist = length(toLight);
  vec3 L = toLight / max(dist, 0.001);
  vec3 H = normalize(L + V);

  float atten = 1.0 / (1.0 + 0.11 * dist * dist);
  float ndotl = max(dot(N, L), 0.0);
  float ndoth = max(dot(N, H), 0.0);

  float specPower = mix(220.0, 48.0, rough);
  float spec = pow(ndoth, specPower) * (1.8 - rough * 0.9);
  float sheen = pow(ndoth, 18.0) * 0.32;

  return lightCol * atten * (ndotl * 0.22 + sheen + spec * 1.45);
}

void main() {
  float motionScale = mix(1.0, 0.25, uReduced);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 baseN = normalize(vWorldNormal);

  // 通过三维噪声梯度构建可控细腻度的微表面法线扰动
  float microScale = 3.2 + uDetail * 8.5;
  vec3 sampleP = vLocalPos * microScale + vec3(0.0, uTime * (0.18 + uSpeed * 0.35) * motionScale, 0.0);
  float eps = 0.035;
  float nC = fbm3(sampleP);
  float nX = fbm3(sampleP + vec3(eps, 0.0, 0.0)) - nC;
  float nY = fbm3(sampleP + vec3(0.0, eps, 0.0)) - nC;
  float nZ = fbm3(sampleP + vec3(0.0, 0.0, eps)) - nC;
  vec3 N = normalize(baseN + vec3(nX, nY, nZ) * (0.16 + uDetail * 0.38));

  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 3.2);

  // 真实薄膜干涉光程差：受视角余弦、微表面膜厚与主光源方向共同调制
  vec3 primaryDir = normalize(uLightPos0 - vWorldPos);
  float lightBias = dot(N, primaryDir) * 0.32;
  float filmThickness = 0.72 + nC * (0.45 + uDetail * 0.65) + uIntensity * 0.85;
  float opd = filmThickness * sqrt(max(0.06, 1.0 - 0.52 * (1.0 - ndotv * ndotv)))
    + lightBias
    + uTime * (0.08 + uSpeed * 0.16) * motionScale;
  vec3 iridescence = thinFilmSpectrum(opd);

  // RGB 视角色散：三通道采用略微不同的折射率采样暗房环境
  float dispSpread = 0.025 + uIntensity * 0.075;
  vec3 refrR = refract(-V, N, 1.0 / (1.46 - dispSpread));
  vec3 refrG = refract(-V, N, 1.0 / 1.52);
  vec3 refrB = refract(-V, N, 1.0 / (1.58 + dispSpread));
  vec3 reflDir = reflect(-V, N);

  vec3 envRefl = sampleDarkroomEnv(reflDir);
  vec3 envDisp = vec3(
    sampleDarkroomEnv(mix(reflDir, refrR, 0.58)).r,
    sampleDarkroomEnv(mix(reflDir, refrG, 0.58)).g,
    sampleDarkroomEnv(mix(reflDir, refrB, 0.58)).b
  );

  // 组合棱镜折射色散、环境镜面反射与薄膜干涉色层
  vec3 baseGlass = vec3(0.04, 0.07, 0.14) + envDisp * (0.58 + uIntensity * 0.45);
  vec3 color = mix(baseGlass, envRefl * (0.78 + iridescence * 0.65), 0.35 + fresnel * 0.58);
  color += iridescence * (0.28 + fresnel * (0.68 + uIntensity * 0.72));

  // 三盏可见动态光轨光源的实时高光
  float rough = mix(0.28, 0.08, 0.35 + uDetail * 0.65);
  color += evaluateDynamicLight(N, V, vWorldPos, uLightPos0, uLightColor0, rough) * (0.95 + iridescence * 0.55);
  color += evaluateDynamicLight(N, V, vWorldPos, uLightPos1, uLightColor1, rough) * 0.85;
  color += evaluateDynamicLight(N, V, vWorldPos, uLightPos2, uLightColor2, rough * 1.15) * 0.65;

  // 边缘冰白-电青光学菲涅尔辉光（适度超越 0.72 阈值触发全局 Bloom）
  color += mix(vec3(0.45, 0.92, 1.25), iridescence * 1.25, 0.6) * pow(1.0 - ndotv, 4.6) * (0.55 + uIntensity * 0.68);

  // 光场脉冲扫描波：一道锐利的虹彩光带掠过雕塑表面
  float radial = length(vWorldPos);
  float scanFront = uPulseProgress * 4.4;
  float scanLine = exp(-pow((radial - scanFront) * 4.5, 2.0)) * uPulseStrength;
  float scanTrail = exp(-pow((radial - (scanFront - 0.32)) * 2.8, 2.0)) * uPulseStrength * 0.45;
  color += vec3(1.55, 2.15, 2.45) * scanLine + iridescence * 1.65 * scanTrail;

  gl_FragColor = vec4(color, 1.0);
}
`;

const OBSIDIAN_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uSpeed;
uniform float uDetail;
uniform float uReduced;
uniform float uPulseProgress;
uniform float uPulseStrength;
uniform vec3 uLightPos0;
uniform vec3 uLightPos1;
uniform vec3 uLightPos2;
uniform vec3 uLightColor0;
uniform vec3 uLightColor1;
uniform vec3 uLightColor2;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalPos;
varying vec2 vUv;

${GLSL_NOISE_HELPERS}

// 计算黑曜石微晶平面的锐利高光反射
vec3 obsidianLight(vec3 N, vec3 V, vec3 worldPos, vec3 lightPos, vec3 lightCol) {
  vec3 toLight = lightPos - worldPos;
  float dist = length(toLight);
  vec3 L = toLight / max(dist, 0.001);
  vec3 H = normalize(L + V);
  float atten = 1.0 / (1.0 + 0.10 * dist * dist);

  float ndotl = max(dot(N, L), 0.0);
  float ndoth = max(dot(N, H), 0.0);
  float crispSpec = pow(ndoth, 180.0) * 2.1;
  float broadSpec = pow(ndoth, 28.0) * 0.35;
  return lightCol * atten * (ndotl * 0.12 + broadSpec + crispSpec);
}

void main() {
  float motionScale = mix(1.0, 0.25, uReduced);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 baseN = normalize(vWorldNormal);

  // 多尺度 Voronoi 晶界与微平面法线扰动
  float cellFreq = 2.6 + uDetail * 5.8;
  vec3 crystalCoord = vLocalPos * cellFreq;
  vec2 vMain = voronoiCrack3D(crystalCoord);
  vec2 vFine = voronoiCrack3D(crystalCoord * 2.05 + vec3(4.2, -2.7, 3.1));

  // 用微晶格梯度模拟碳黑黑曜石的断口微平面法线
  float eps = 0.04;
  float gx = voronoiCrack3D(crystalCoord + vec3(eps, 0.0, 0.0)).x - vMain.x;
  float gy = voronoiCrack3D(crystalCoord + vec3(0.0, eps, 0.0)).x - vMain.x;
  float gz = voronoiCrack3D(crystalCoord + vec3(0.0, 0.0, eps)).x - vMain.x;
  vec3 facetN = normalize(baseN + vec3(gx, gy, gz) * (0.65 + uDetail * 1.15));

  float ndotv = clamp(dot(facetN, V), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 3.6);

  // 深邃碳黑微晶黑曜石基底
  vec3 envRefl = sampleDarkroomEnv(reflect(-V, facetN));
  vec3 carbonBase = vec3(0.012, 0.016, 0.026) + envRefl * (0.14 + fresnel * 0.56);

  // 叠加动态灯管在微晶切面上的冷锐反射
  carbonBase += obsidianLight(facetN, V, vWorldPos, uLightPos0, uLightColor0) * 0.95;
  carbonBase += obsidianLight(facetN, V, vWorldPos, uLightPos1, uLightColor1) * 0.85;
  carbonBase += obsidianLight(facetN, V, vWorldPos, uLightPos2, uLightColor2) * 0.55;

  // 地下等离子能量裂隙（青色主脉 + 紫色次脉），随强度、细节与主灯管距离涌动
  float flowTime = uTime * (0.9 + uSpeed * 1.9) * motionScale;
  float pulseWave = 0.55 + 0.45 * sin(flowTime * 1.6 + vMain.y * 6.28318 + vLocalPos.y * 2.4);
  float secondaryPulse = 0.5 + 0.5 * cos(flowTime * 2.1 - vLocalPos.x * 3.1 + vFine.y * 6.28318);

  float crackWidth = 0.045 + uIntensity * 0.075;
  float mainFissure = 1.0 - smoothstep(0.008, crackWidth, vMain.x);
  float fineFissure = (1.0 - smoothstep(0.005, crackWidth * 0.72, vFine.x)) * (0.28 + uDetail * 0.72);

  // 主导光管靠近的裂隙区域获得额外能量激发
  float lightProximity = exp(-length(uLightPos0 - vWorldPos) * 0.38);

  // 光场脉冲扫描时裂隙瞬时过载
  float radial = length(vWorldPos);
  float scanFront = uPulseProgress * 4.4;
  float scanLine = exp(-pow((radial - scanFront) * 4.2, 2.0)) * uPulseStrength;

  float energyLevel = (0.35 + uIntensity * 1.45) * (0.72 + lightProximity * 0.95 + scanLine * 2.2);

  vec3 cyanPlasma = vec3(0.18, 1.55, 1.48);
  vec3 violetPlasma = vec3(1.12, 0.36, 1.68);
  vec3 hotCore = vec3(1.65, 2.15, 2.45);

  vec3 fissureColor =
    mix(cyanPlasma, violetPlasma, secondaryPulse * 0.65) * mainFissure * pulseWave * energyLevel
    + mix(violetPlasma, cyanPlasma, pulseWave * 0.5) * fineFissure * energyLevel * 0.72
    + hotCore * pow(mainFissure, 3.0) * (0.45 + uIntensity * 0.9 + scanLine * 1.8);

  // 极轻微的冷蓝微晶边缘高光
  vec3 rimGlow = mix(vec3(0.22, 0.72, 1.15), vec3(0.75, 0.35, 1.25), secondaryPulse) * pow(1.0 - ndotv, 5.0) * (0.32 + uIntensity * 0.45);

  vec3 finalColor = carbonBase + fissureColor + rimGlow + vec3(0.95, 1.85, 2.25) * scanLine * 0.9;
  gl_FragColor = vec4(finalColor, 1.0);
}
`;

const SCAN_SHELL_VERTEX_SHADER = /* glsl */ `
varying vec3 vNormalDir;
varying vec3 vViewDir;
varying vec3 vLocalPos;

void main() {
  vLocalPos = position;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vNormalDir = normalize(mat3(modelMatrix) * normal);
  vViewDir = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const SCAN_SHELL_FRAGMENT_SHADER = /* glsl */ `
uniform float uProgress;
uniform float uStrength;
uniform vec3 uColorA;
uniform vec3 uColorB;

varying vec3 vNormalDir;
varying vec3 vViewDir;
varying vec3 vLocalPos;

void main() {
  float ndotv = abs(dot(normalize(vNormalDir), normalize(vViewDir)));
  float rim = pow(1.0 - ndotv, 2.2);
  float equator = exp(-abs(vLocalPos.y) * 5.2);
  float lattice = 0.72 + 0.28 * sin(vLocalPos.y * 28.0 - uProgress * 18.0);

  float alpha = (rim * 0.78 + equator * 0.55) * lattice * uStrength;
  vec3 col = mix(uColorA, uColorB, rim) * (1.55 + equator * 0.95);
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * 创建 05 材质实验室共用的光学着色器 Uniform 容器。
 */
export function createOpticalUniforms(): OpticalUniforms {
  return {
    uTime: { value: 0 },
    uIntensity: { value: 0.6 },
    uSpeed: { value: 0.52 },
    uDetail: { value: 0.65 },
    uReduced: { value: 0 },
    uPulseProgress: { value: 1 },
    uPulseStrength: { value: 0 },
    uLightPos0: { value: new Vector3(2.8, 1.4, 2.6) },
    uLightPos1: { value: new Vector3(-2.6, -0.9, 2.0) },
    uLightPos2: { value: new Vector3(0.4, 2.9, -1.8) },
    uLightColor0: { value: new Color("#7ef9ff") },
    uLightColor1: { value: new Color("#7a9bff") },
    uLightColor2: { value: new Color("#f078ff") },
  };
}

/**
 * 创建模式 0「二向色棱镜」自定义薄膜干涉与色散光学着色器材质。
 */
export function createDichroicMaterial(uniforms: OpticalUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: OPTICAL_VERTEX_SHADER,
    fragmentShader: DICHROIC_FRAGMENT_SHADER,
    toneMapped: false,
  });
}

/**
 * 创建模式 2「量子黑曜石」自定义微晶黑曜石与地下等离子裂隙着色器材质。
 */
export function createObsidianMaterial(uniforms: OpticalUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: OPTICAL_VERTEX_SHADER,
    fragmentShader: OBSIDIAN_FRAGMENT_SHADER,
    toneMapped: false,
  });
}

/**
 * 创建模式 1「液态水银核」物理铬金材质，注入实时液态表面张力波纹与光场扫描高亮。
 */
export function createLiquidMercuryMaterial(): {
  material: MeshPhysicalMaterial;
  uniforms: MercuryUniforms;
} {
  const uniforms: MercuryUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0.6 },
    uSpeed: { value: 0.52 },
    uDetail: { value: 0.65 },
    uReduced: { value: 0 },
    uPulseProgress: { value: 1 },
    uPulseStrength: { value: 0 },
  };

  const material = new MeshPhysicalMaterial({
    color: new Color("#eef5ff"),
    metalness: 1.0,
    roughness: 0.032,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    reflectivity: 1.0,
    iridescence: 0.24,
    iridescenceIOR: 1.42,
    iridescenceThicknessRange: [140, 420],
    envMapIntensity: 2.15,
  });

  material.customProgramCacheKey = () => "nexus-liquid-mercury-v1";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uIntensity = uniforms.uIntensity;
    shader.uniforms.uSpeed = uniforms.uSpeed;
    shader.uniforms.uDetail = uniforms.uDetail;
    shader.uniforms.uReduced = uniforms.uReduced;
    shader.uniforms.uPulseProgress = uniforms.uPulseProgress;
    shader.uniforms.uPulseStrength = uniforms.uPulseStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform float uIntensity;
        uniform float uSpeed;
        uniform float uDetail;
        uniform float uReduced;
        uniform float uPulseProgress;
        uniform float uPulseStrength;
        varying vec3 vMercuryWorldPos;
        `,
      )
      .replace(
        "#include <beginnormal_vertex>",
        /* glsl */ `
        #include <beginnormal_vertex>
        float mScale = mix(1.0, 0.2, uReduced);
        float mFreq = 3.0 + uDetail * 6.5;
        float mPhase = uTime * (1.1 + uSpeed * 2.1);
        float mAmp = (0.014 + uIntensity * 0.032) * mScale;

        float dX = cos(position.x * mFreq + mPhase) * mFreq * mAmp * 1.65;
        float dY = -sin(position.y * (mFreq * 0.9) - mPhase * 0.85) * mFreq * mAmp * 1.65;
        float dZ = cos(position.z * (mFreq * 1.08) + mPhase * 1.12) * mFreq * mAmp * 1.65;
        objectNormal = normalize(objectNormal + vec3(dX, dY, dZ));
        `,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
        #include <begin_vertex>
        float mWave = sin(position.x * mFreq + mPhase) * cos(position.y * (mFreq * 0.9) - mPhase * 0.85)
          + 0.45 * sin(position.z * (mFreq * 1.08) + mPhase * 1.12);
        float mScanR = uPulseProgress * 3.8;
        float mScanBand = exp(-pow((length(position) - mScanR) * 3.8, 2.0)) * uPulseStrength;
        transformed += normalize(normal) * (mWave * mAmp + mScanBand * 0.05 * mScale);
        `,
      )
      .replace(
        "#include <worldpos_vertex>",
        /* glsl */ `
        #include <worldpos_vertex>
        vMercuryWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform float uPulseProgress;
        uniform float uPulseStrength;
        varying vec3 vMercuryWorldPos;
        `,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `
        #include <emissivemap_fragment>
        float mRadial = length(vMercuryWorldPos);
        float mFront = uPulseProgress * 4.4;
        float mLine = exp(-pow((mRadial - mFront) * 4.6, 2.0)) * uPulseStrength;
        totalEmissiveRadiance += vec3(0.85, 1.85, 2.35) * mLine;
        `,
      );
  };

  return { material, uniforms };
}

/**
 * 创建光场脉冲扫描时的扩张球面光学扫描壳着色器材质。
 */
export function createScanShellMaterial(): {
  material: ShaderMaterial;
  uniforms: ScanShellUniforms;
} {
  const uniforms: ScanShellUniforms = {
    uProgress: { value: 0 },
    uStrength: { value: 0 },
    uColorA: { value: new Color("#4ef8e8") },
    uColorB: { value: new Color("#9f78ff") },
  };

  const material = new ShaderMaterial({
    uniforms,
    vertexShader: SCAN_SHELL_VERTEX_SHADER,
    fragmentShader: SCAN_SHELL_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    toneMapped: false,
  });

  return { material, uniforms };
}
