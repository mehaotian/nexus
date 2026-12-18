/**
 * 流体实验室主膜面顶点着色器：构建微弯曲全息液态幕布，并叠加 C² 边界平滑的三维流体波浪与 28 节点涡旋涟漪起伏。
 */
export const FLUID_MEMBRANE_VERTEX = /* glsl */ `
#define TRAIL_COUNT 28

uniform float uTime;
uniform float uIntensity;
uniform float uSpeed;
uniform float uDetail;
uniform float uReduced;
uniform vec4 uTrails[TRAIL_COUNT];
uniform float uTrailAge[TRAIL_COUNT];

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vViewDir;
varying float vElevation;

void main() {
  vUv = uv;

  float motionScale = mix(1.0, 0.28, uReduced);
  float t = uTime * (0.55 + uSpeed * 1.15) * motionScale;

  // 微弯曲全息液态能量幕布基础弧面
  vec3 displaced = position;
  float curveZ = -(position.x * position.x * 0.016 + position.y * position.y * 0.010);

  // 基础三维流体起伏波浪
  float freq = 0.65 + uDetail * 0.55;
  float waveA = sin(position.x * freq + t * 1.05 + cos(position.y * 0.7 - t * 0.65));
  float waveB = cos(position.y * (freq * 1.15) - t * 0.85 + sin(position.x * 0.55 + t * 0.5));
  float waveC = sin((position.x - position.y) * 0.9 + t * 1.35) * 0.45;
  float baseWave = (waveA * 0.46 + waveB * 0.34 + waveC * 0.22) * (0.07 + uIntensity * 0.16) * motionScale;

  // 28 个交互涡旋节点的实时三维涟漪起伏（三次多项式窗口确保边界严格平滑归零）
  float aspect = 11.5 / 6.8;
  float rawTrailWave = 0.0;
  for (int i = 0; i < TRAIL_COUNT; i++) {
    float age = uTrailAge[i];
    if (age >= 0.999) continue;
    vec2 diff = (uv - uTrails[i].xy) * vec2(aspect, 1.0);
    float d2 = dot(diff, diff);
    if (d2 >= 0.16) continue;
    float bound = 1.0 - d2 / 0.16;
    float smoothWindow = bound * bound * bound;
    float d = sqrt(d2 + 0.00001);
    float life = pow(1.0 - age, 1.45);
    float ripple = sin(d * 34.0 - age * 15.0) * exp(-d * 9.0) * life;
    float crest = exp(-d2 * 52.0) * life * 0.28;
    float velBoost = clamp(length(uTrails[i].zw) * 0.85, 0.3, 1.2);
    rawTrailWave += (ripple * 0.55 + crest) * smoothWindow * velBoost;
  }

  float trailWave = rawTrailWave / (1.0 + abs(rawTrailWave) * 1.15);
  float totalElev = baseWave + trailWave * (0.12 + uIntensity * 0.22);
  displaced.z += curveZ + totalElev;

  vec4 worldPosition = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPosition.xyz;
  vViewDir = normalize(cameraPosition - worldPosition.xyz);
  vElevation = totalElev;

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

/**
 * 流体实验室主膜面片元着色器：C² 无缝 28 节点旋转涡度平流 + 4 层域扭曲 fBM + 解析法线光照 + 三种前沿流体模式。
 */
export const FLUID_MEMBRANE_FRAGMENT = /* glsl */ `
#define TRAIL_COUNT 28

uniform float uTime;
uniform float uIntensity;
uniform float uSpeed;
uniform float uDetail;
uniform float uReduced;
uniform float uMode0;
uniform float uMode1;
uniform float uMode2;
uniform float uPulseGlow;
uniform vec4 uTrails[TRAIL_COUNT];
uniform float uTrailAge[TRAIL_COUNT];

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vViewDir;
varying float vElevation;

const mat2 OCT_ROT = mat2(0.80, 0.60, -0.60, 0.80);

mat2 rot2(float a) {
  float s = sin(a);
  float c = cos(a);
  return mat2(c, -s, s, c);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2(vec2 p) {
  float v = 0.56 * valueNoise(p);
  p = OCT_ROT * p * 2.06 + vec2(1.7, 9.2);
  v += 0.34 * valueNoise(p);
  return v;
}

float fbm3(vec2 p, float detailGain) {
  float v = 0.0;
  float amp = 0.54;
  for (int i = 0; i < 3; i++) {
    v += amp * valueNoise(p);
    p = OCT_ROT * p * (2.04 + detailGain * 0.08) + vec2(3.1, 5.7);
    amp *= mix(0.45, 0.53, detailGain);
  }
  return v;
}

// 生物发光深海焦散细胞网格（仅在深海生物涡模式权重激活时执行）
vec2 voronoiCaustic(vec2 x, float t) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float md1 = 8.0;
  float md2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      o = 0.5 + 0.44 * sin(t * 0.85 + 6.2831 * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md1) {
        md2 = md1;
        md1 = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  return vec2(sqrt(md1), sqrt(md2) - sqrt(md1));
}

void main() {
  float aspect = 11.5 / 6.8;
  float motionScale = mix(1.0, 0.25, uReduced);
  float t = uTime * (0.48 + uSpeed * 1.18) * motionScale;

  // 居中且等比的流体域坐标
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);

  // --- 1. 28 节点多轨迹涡旋平流引擎（三次平滑截断窗口彻底消除圆形接缝） ---
  vec2 advectedP = p;
  vec2 totalRippleGrad = vec2(0.0);
  float rawVortex = 0.0;
  float rawShear = 0.0;
  float rippleSum = 0.0;

  float swirlPower = 0.52 + uIntensity * 1.05;
  const float MAX_D2 = 0.16;

  for (int i = 0; i < TRAIL_COUNT; i++) {
    float age = uTrailAge[i];
    if (age >= 0.999) continue;

    vec2 nodeCenter = (uTrails[i].xy - 0.5) * vec2(aspect, 1.0);
    vec2 vel = uTrails[i].zw;
    vec2 rel = advectedP - nodeCenter;
    float d2 = dot(rel, rel);
    if (d2 >= MAX_D2) continue;

    // C² 紧支集衰减窗：在截断半径处函数值与一二阶导数严格归零，绝无圆弧硬边
    float bound = 1.0 - d2 / MAX_D2;
    float smoothWindow = bound * bound * bound;

    float dist = sqrt(d2 + 0.00001);
    float life = pow(1.0 - age, 1.45) * smoothstep(0.0, 0.03, age + 0.015);
    float speedMag = clamp(length(vel), 0.15, 1.85);

    float radiusSpread = 24.0 / (1.0 + age * 2.2);
    float kernel = exp(-d2 * radiusSpread) * smoothWindow * life;
    float spinSign = (vel.x - vel.y) >= 0.0 ? 1.0 : -1.0;
    float angle = spinSign * kernel * swirlPower * (1.55 + speedMag * 0.85);
    vec2 swirled = rot2(angle) * rel;

    advectedP = nodeCenter + swirled - vel * kernel * 0.12 * swirlPower;

    float wavePhase = dist * 40.0 - age * 16.0;
    float waveEnv = exp(-dist * 10.5) * smoothWindow * life * (0.4 + speedMag * 0.42);
    float ripple = sin(wavePhase) * waveEnv;
    float dRipple = cos(wavePhase) * 40.0 * waveEnv * 0.015;

    rippleSum += ripple;
    totalRippleGrad += (rel / dist) * dRipple;
    rawVortex += kernel * (0.38 + speedMag * 0.36);
    rawShear += exp(-abs(dist - (0.025 + age * 0.11)) * 38.0) * smoothWindow * life * (0.32 + speedMag * 0.42);
  }

  // 柔和饱和压缩，确保多轨迹叠加后依然色彩浓郁、高暗对比鲜明
  float vortexEnergy = 1.0 - exp(-rawVortex * 0.58);
  float shearTear = 1.0 - exp(-rawShear * 0.65);
  rippleSum = rippleSum / (1.0 + abs(rippleSum) * 1.15);

  // --- 2. 四层域扭曲 fBM（活体极光 / 液态铬金翻涌质感） ---
  float warpScale = 2.2 + uDetail * 1.4;
  vec2 domain = advectedP * warpScale;

  // Layer 1 (q)
  vec2 q = vec2(
    fbm2(domain + vec2(t * 0.2, -t * 0.15)),
    fbm2(domain + vec2(5.2 - t * 0.17, 1.3 + t * 0.21))
  );

  // Layer 2 (r)
  float warpAmp = 1.55 + uIntensity * 1.1;
  vec2 r = vec2(
    fbm2(domain + warpAmp * q + vec2(1.7 + t * 0.25, 9.2 - t * 0.19)),
    fbm2(domain + warpAmp * q + vec2(8.3 - t * 0.22, 2.8 + t * 0.24))
  );

  // Layer 3 (s)
  vec2 s = vec2(
    fbm2(domain + (warpAmp * 1.18) * r + vec2(-t * 0.28, t * 0.22)),
    fbm2(domain + (warpAmp * 1.18) * r + vec2(4.6 + t * 0.2, -3.4 - t * 0.25))
  );

  // Layer 4 (f) + 局部解析法线差分
  vec2 finalCoord = domain + (1.45 + uDetail * 0.85) * s + vec2(t * 0.09, -t * 0.07);
  float f = fbm3(finalCoord, uDetail);
  float eps = 0.036;
  float fx = fbm3(finalCoord + vec2(eps, 0.0), uDetail);
  float fy = fbm3(finalCoord + vec2(0.0, eps), uDetail);

  float heightBoost = 1.35 + uIntensity * 1.45;
  vec2 grad = vec2(fx - f, fy - f) / eps;
  grad = grad * (0.48 + uDetail * 0.36) * heightBoost + totalRippleGrad * (0.75 + uIntensity * 0.65);
  vec3 N = normalize(vec3(-grad.x, -grad.y, 1.0));
  vec3 V = normalize(vViewDir);

  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 2.8);
  float ridge = pow(1.0 - abs(f * 2.0 - 1.0), 3.4);
  float qLen = clamp(length(q), 0.0, 1.6);
  float sLen = clamp(length(s), 0.0, 1.6);

  vec3 color = vec3(0.0);

  // --- 3. 模式 0：极光等离子（深空黑曜底色上撕裂出电青 #38F8D4、钴蓝 #4C7BFF 与品红紫 #E056FD） ---
  if (uMode0 > 0.005) {
    vec3 obsidian = vec3(0.009, 0.014, 0.034);
    vec3 aCyan = vec3(0.22, 0.973, 0.831);
    vec3 aCobalt = vec3(0.298, 0.482, 1.0);
    vec3 aMagenta = vec3(0.878, 0.337, 0.992);

    float band = smoothstep(0.36, 0.90, f);
    float ribbon = smoothstep(0.28, 0.98, ridge);

    vec3 colAurora = mix(obsidian, aCobalt * 0.42, band * 0.68);
    colAurora = mix(colAurora, aMagenta * 0.58, smoothstep(0.62, 1.22, sLen) * band * 0.72);
    colAurora += aCyan * pow(ribbon, 1.6) * (0.55 + uIntensity * 0.55) * (0.65 + uDetail * 0.42);
    colAurora += aMagenta * fresnel * (0.32 + uIntensity * 0.34);

    // 交互涡旋撕裂出锐利电青-品红极光等离子丝带
    vec3 tearTint = mix(aCyan, aMagenta, smoothstep(0.25, 0.85, q.x));
    colAurora += tearTint * vortexEnergy * (0.42 + uIntensity * 0.38);
    colAurora += mix(aCyan, vec3(0.95, 1.0, 1.0), 0.32) * shearTear * (0.58 + uIntensity * 0.4);
    colAurora += aCobalt * max(rippleSum, 0.0) * 0.32;

    color += colAurora * uMode0;
  }

  // --- 4. 模式 1：液态铬金（高对比液态水银 + 虚拟双色棚拍高光 + 菲涅尔色散边缘） ---
  if (uMode1 > 0.005) {
    vec3 L1 = normalize(vec3(0.62, 0.68, 0.78));
    vec3 L2 = normalize(vec3(-0.74, -0.35, 0.62));
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);

    vec3 R = reflect(-V, N);
    float studioBandA = smoothstep(0.28, 0.94, sin(R.x * 5.2 + R.y * 2.5 + f * 3.4) * 0.5 + 0.5);
    float studioBandB = smoothstep(0.45, 0.96, cos(R.y * 6.0 - R.x * 2.8 + s.x * 2.8) * 0.5 + 0.5);
    float specKey = pow(max(dot(N, H1), 0.0), mix(30.0, 72.0, uDetail));
    float specSharp = pow(max(dot(N, H1), 0.0), 160.0);
    float specRim = pow(max(dot(N, H2), 0.0), mix(20.0, 48.0, uDetail));

    vec3 chromeDark = vec3(0.015, 0.022, 0.044);
    vec3 chromeMid = vec3(0.30, 0.38, 0.50);
    vec3 studioCool = vec3(0.56, 0.86, 1.0);
    vec3 studioWarm = vec3(0.84, 0.64, 1.0);

    vec3 colChrome = mix(chromeDark, chromeMid, studioBandA * 0.72 + f * 0.2);
    colChrome = mix(colChrome, studioCool * 0.74, studioBandB * 0.45);
    colChrome += studioCool * specKey * (0.68 + uIntensity * 0.5);
    colChrome += vec3(0.98, 0.99, 1.0) * specSharp * (1.1 + uIntensity * 0.72);
    colChrome += studioWarm * specRim * (0.58 + uIntensity * 0.45);

    // 菲涅尔色散虹彩边缘
    vec3 dispersion = 0.5 + 0.5 * cos(6.2831 * (fresnel * 1.15 + qLen * 0.42 + vortexEnergy * 0.45 + vec3(0.0, 0.33, 0.67)));
    colChrome += dispersion * (fresnel * (0.48 + uDetail * 0.62) + shearTear * 0.45);
    colChrome += vec3(0.62, 0.92, 1.0) * vortexEnergy * 0.28;

    color += colChrome * uMode1;
  }

  // --- 5. 模式 2：深海生物涡（深渊蓝黑 + 高荧光青绿与靛蓝细胞焦散涡流） ---
  if (uMode2 > 0.005) {
    vec2 causticCell = voronoiCaustic(advectedP * (3.2 + uDetail * 2.0) + s * 1.35, t);
    float cellWall = exp(-causticCell.y * mix(6.5, 11.0, uDetail));
    float cellCore = smoothstep(0.50, 0.05, causticCell.x);

    vec3 abyssBase = vec3(0.006, 0.018, 0.052);
    vec3 bioTeal = vec3(0.12, 0.98, 0.80);
    vec3 bioEmerald = vec3(0.06, 0.86, 0.64);
    vec3 bioIndigo = vec3(0.22, 0.36, 1.0);

    vec3 colBio = mix(abyssBase, bioIndigo * 0.42, smoothstep(0.32, 0.9, f * 0.7 + sLen * 0.3));
    colBio += mix(bioEmerald, bioTeal, ridge) * cellWall * (0.68 + uIntensity * 0.58);
    colBio += bioIndigo * cellCore * 0.32;
    float bioPulse = 0.72 + 0.28 * sin(t * 2.4 + f * 9.0 + causticCell.x * 6.0);
    colBio += bioTeal * (vortexEnergy * 0.45 + shearTear * 0.55) * bioPulse * (0.7 + uIntensity * 0.45);
    colBio += vec3(0.76, 1.0, 0.95) * pow(cellWall, 3.2) * (0.3 + vortexEnergy * 0.48);

    color += colBio * uMode2;
  }

  // 三维起伏迎光微提亮，强化实体流体厚度感
  color *= (0.94 + clamp(vElevation * 0.8, -0.16, 0.28));

  // 全息幕布柔化圆角边界与外缘细光丝
  vec2 edge = abs(vUv - 0.5) * 2.0;
  vec2 corner = max(edge - vec2(0.86, 0.82), 0.0) / vec2(0.14, 0.18);
  float edgeDist = length(corner);
  float frameMask = 1.0 - smoothstep(0.76, 1.02, edgeDist);
  float rimLine = exp(-pow(edgeDist - 0.88, 2.0) / 0.0022);

  vec3 accentRim =
    vec3(0.22, 0.97, 0.83) * uMode0 +
    vec3(0.72, 0.88, 1.0) * uMode1 +
    vec3(0.14, 0.96, 0.78) * uMode2;

  color += accentRim * rimLine * (0.38 + uPulseGlow * 0.65);
  color += accentRim * uPulseGlow * 0.08;

  gl_FragColor = vec4(color * frameMask, frameMask);
}
`;

/**
 * 流体实验室外圈科技光丝框顶点着色器：与流体幕布共享同一弧面曲率。
 */
export const FLUID_FRAME_VERTEX = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  vec3 p = position;
  p.z -= (p.x * p.x * 0.016 + p.y * p.y * 0.010) - 0.04;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

/**
 * 流体实验室外圈科技光丝框片元着色器：绘制微弱科幻框架光丝与扫描微光。
 */
export const FLUID_FRAME_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uPulseGlow;
uniform vec3 uAccent;

varying vec2 vUv;

void main() {
  vec2 d = abs(vUv - 0.5) * 2.0;
  float borderDist = max(d.x, d.y);
  if (borderDist < 0.975) discard;

  float thinLine = exp(-pow(borderDist - 0.99, 2.0) / 0.000032);
  float scan = 0.55 + 0.45 * sin((vUv.x + vUv.y) * 14.0 - uTime * 1.8);
  float cornerBoost = smoothstep(0.76, 0.99, min(d.x, d.y));
  float alpha = clamp(thinLine * (0.35 + cornerBoost * 0.65) * (0.7 + scan * 0.3 + uPulseGlow * 0.8), 0.0, 1.0);
  if (alpha < 0.01) discard;

  vec3 col = uAccent * (0.95 + cornerBoost * 0.75 + uPulseGlow * 0.9);
  gl_FragColor = vec4(col, alpha * 0.75);
}
`;

/**
 * 流体实验室漂浮微光液滴粒子顶点着色器：增强三维纵深感与视差层次。
 */
export const FLUID_DROPLET_VERTEX = /* glsl */ `
attribute vec4 aDropMeta;

uniform float uTime;
uniform float uSpeed;
uniform float uIntensity;
uniform float uPixelRatio;
uniform float uReduced;
uniform float uPulseGlow;

varying float vSpark;
varying float vHue;

void main() {
  float motionScale = mix(1.0, 0.25, uReduced);
  float t = uTime * (0.45 + uSpeed * 0.85) * motionScale;

  vec3 p = position;
  float phase = aDropMeta.x * 6.2831;
  p.x += sin(t * 0.65 + phase) * 0.24;
  p.y += cos(t * 0.52 + phase * 1.3) * 0.28 + fract(t * 0.045 * aDropMeta.y + aDropMeta.x) * 0.5 - 0.25;
  p.z += sin(t * 0.75 + phase * 0.7) * 0.2;

  vSpark = 0.55 + 0.45 * sin(t * 2.2 + phase * 2.0) + uPulseGlow * 0.5;
  vHue = aDropMeta.z;

  vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPos;

  float baseSize = aDropMeta.w * (1.0 + uIntensity * 0.3 + uPulseGlow * 0.35);
  gl_PointSize = clamp((baseSize * 16.0 * uPixelRatio) / max(-mvPos.z, 1.5), 2.5, 26.0);
}
`;

/**
 * 流体实验室漂浮微光液滴粒子片元着色器：柔和球形液滴高光与模式配色同步。
 */
export const FLUID_DROPLET_FRAGMENT = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;

varying float vSpark;
varying float vHue;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;

  float core = exp(-r * r * 12.0);
  float halo = exp(-r * 3.4) * (1.0 - r);
  vec3 tint = mix(uColorA, uColorB, vHue);
  vec3 col = tint * halo * 1.15 * vSpark + vec3(1.0) * core * 1.05 * vSpark;
  float alpha = clamp((halo * 0.65 + core * 0.85) * 0.72, 0.0, 1.0);
  if (alpha < 0.008) discard;

  gl_FragColor = vec4(col, alpha);
}
`;
