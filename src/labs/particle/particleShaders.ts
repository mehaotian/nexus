/**
 * 粒子宇宙主粒子云顶点着色器：在 GPU 端完成三形态实时混合、旋度湍流、指针磁力漩涡与超新星冲击波。
 */
export const PARTICLE_SWARM_VERTEX = /* glsl */ `
attribute vec3 aPosGalaxy;
attribute vec3 aPosSingularity;
attribute vec3 aPosAttractor;
attribute vec3 aAttractorTangent;
attribute vec4 aMeta;

uniform float uTime;
uniform float uMix0;
uniform float uMix1;
uniform float uMix2;
uniform float uTransitionBoost;
uniform vec3 uPointer;
uniform float uPointerActive;
uniform vec3 uPointerVel;
uniform vec3 uShockOrigin;
uniform float uShockRadius;
uniform float uShockStrength;
uniform float uIntensity;
uniform float uSpeed;
uniform float uDetail;
uniform float uPixelRatio;
uniform float uReduced;

varying float vColorKey;
varying float vRole;
varying float vEnergyBoost;
varying float vInteractGlow;
varying float vShockGlow;
varying float vAlphaFade;

mat2 rot2(float a) {
  float s = sin(a);
  float c = cos(a);
  return mat2(c, -s, s, c);
}

vec3 pseudoCurl(vec3 p, float t) {
  float f = 1.15 + uDetail * 1.65;
  vec3 q = p * f;
  float nx = sin(q.y + t * 1.1) * cos(q.z - t * 0.8) - cos(q.z * 1.3 + t * 0.6);
  float ny = sin(q.z - t * 0.9) * cos(q.x + t * 1.2) - cos(q.x * 1.2 - t * 0.7);
  float nz = sin(q.x + t * 1.0) * cos(q.y + t * 0.7) - cos(q.y * 1.4 + t * 0.5);
  return vec3(nx, ny, nz) * 0.35;
}

vec3 tiltGalaxy(vec3 p) {
  p.yz = rot2(0.56) * p.yz;
  p.xy = rot2(-0.16) * p.xy;
  return p;
}

vec3 tiltSingularity(vec3 p) {
  p.yz = rot2(0.36) * p.yz;
  p.xy = rot2(-0.26) * p.xy;
  return p;
}

void main() {
  float colorKey = aMeta.x;
  float baseSize = aMeta.y;
  float phase = aMeta.z;
  float role = aMeta.w;

  float motionScale = mix(1.0, 0.25, uReduced);
  float t = uTime;

  // --- 1. 形态 0：星云旋涡（四旋臂对数螺旋差速公转 + 立体波浪盘面 + 旋度扰动） ---
  vec3 pos0 = aPosGalaxy;
  float galR = length(pos0.xz);
  float galOmega = (0.52 / (0.58 + galR * 0.42)) * (0.55 + uSpeed * 1.35) * motionScale;
  pos0.xz = rot2(-t * galOmega) * pos0.xz;
  pos0.y += sin(t * 0.9 + galR * 1.45 + phase * 6.2831) * (0.06 + uDetail * 0.08) * motionScale;
  pos0 += pseudoCurl(pos0 * 0.48, t * 0.55) * (0.05 + uDetail * 0.22) * (0.45 + uIntensity * 0.75) * motionScale;
  pos0 = tiltGalaxy(pos0);

  // --- 2. 形态 1：引力奇点（光子环 + 倾斜吸积盘 + 相对论双极高能喷流） ---
  vec3 pos1 = aPosSingularity;
  float jetAlpha = 1.0;
  float singularityGlow = 0.0;
  if (role > 0.75) {
    // 相对论高能喷流沿南北两极持续向外喷射并螺旋准直
    float poleSign = pos1.y >= 0.0 ? 1.0 : -1.0;
    float jetFlow = fract(phase + t * (0.34 + uSpeed * 0.62) * motionScale);
    float jetDist = 0.94 + jetFlow * 4.25;
    float beamSpread = 0.045 + pow(jetFlow, 1.35) * 0.42;
    float baseAngle = atan(pos1.z, pos1.x) + jetFlow * 9.5 + t * 2.4 * motionScale;
    pos1 = vec3(
      cos(baseAngle) * beamSpread,
      poleSign * jetDist,
      sin(baseAngle) * beamSpread
    );
    jetAlpha = smoothstep(0.0, 0.14, jetFlow) * (1.0 - smoothstep(0.76, 1.0, jetFlow));
    singularityGlow = (1.0 - jetFlow * 0.5) * 0.95;
  } else {
    float diskR = length(pos1.xz);
    float bhOmega = (1.35 / (0.38 + diskR * 0.65)) * (0.55 + uSpeed * 1.45) * motionScale;
    if (role < 0.25 && abs(pos1.y) > 0.22) {
      // 引力透镜极光弧缓慢呼吸闪烁
      pos1.xy = rot2(t * 0.35 * motionScale) * pos1.xy;
      singularityGlow = 1.1;
    } else {
      pos1.xz = rot2(-t * bhOmega) * pos1.xz;
      singularityGlow = role < 0.25 ? 1.3 : smoothstep(3.8, 1.15, diskR) * 0.85;
    }
    pos1 += pseudoCurl(pos1 * 0.6, t * 0.9) * (0.025 + uDetail * 0.075) * motionScale;
  }
  pos1 = tiltSingularity(pos1);

  // --- 3. 形态 2：混沌吸引子（三维洛伦兹流线丝带 + 能量脉冲持续流动） ---
  vec3 pos2 = aPosAttractor;
  vec3 tangent = normalize(aAttractorTangent + vec3(0.0001));
  vec3 refUp = abs(tangent.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 ribbonBinormal = normalize(cross(tangent, refUp));
  vec3 ribbonNormal = cross(ribbonBinormal, tangent);

  float flowRate = (0.85 + uSpeed * 1.85) * motionScale;
  float ribbonPulse = 0.5 + 0.5 * sin(phase * 38.0 - t * 4.4 * flowRate);
  float helixPhase = phase * 24.0 - t * 3.1 * flowRate;
  float tubeRadius = (0.032 + uDetail * 0.072) * (0.65 + ribbonPulse * 0.7);
  pos2 += (ribbonNormal * cos(helixPhase) + ribbonBinormal * sin(helixPhase)) * tubeRadius;
  pos2 += tangent * sin(phase * 18.0 - t * 3.6 * flowRate) * 0.14 * motionScale;
  pos2.xz = rot2(t * 0.14 * motionScale) * pos2.xz;
  pos2.xy = rot2(sin(t * 0.22 * motionScale) * 0.12) * pos2.xy;

  // --- GPU 端三形态平滑混合 + 切换旋涡爆发 ---
  vec3 pos = pos0 * uMix0 + pos1 * uMix1 + pos2 * uMix2;
  if (uTransitionBoost > 0.001) {
    float morphSwirl = uTransitionBoost * (1.25 - smoothstep(0.0, 5.5, length(pos))) * 1.45;
    pos.xz = rot2(morphSwirl) * pos.xz;
    pos += normalize(pos + vec3(0.001)) * uTransitionBoost * 0.28 * sin(phase * 12.566);
  }

  // --- 交互 1：鼠标 3D 磁力漩涡与排斥光晕 ---
  float interactGlow = 0.0;
  if (uPointerActive > 0.001) {
    vec3 toParticle = pos - uPointer;
    float dist = length(toParticle);
    float radius = 2.0 + uIntensity * 1.45;
    if (dist < radius) {
      float falloff = 1.0 - dist / radius;
      float smoothFalloff = falloff * falloff;
      vec3 dir = toParticle / max(dist, 0.08);
      vec3 swirlTangent = normalize(cross(vec3(0.0, 0.0, 1.0), dir) + vec3(0.001, 0.0, 0.0));

      float radialForce = mix(-0.38, 0.82, smoothstep(0.28, 0.85, falloff));
      float fieldPower = (0.42 + uIntensity * 1.05) * uPointerActive * motionScale;
      pos += dir * radialForce * smoothFalloff * fieldPower;
      pos += swirlTangent * smoothFalloff * 0.88 * fieldPower;
      pos += uPointerVel * smoothFalloff * 0.55 * uPointerActive;
      pos.z += smoothFalloff * 0.34 * fieldPower;

      interactGlow = smoothFalloff * (0.95 + uIntensity * 0.85) * uPointerActive;
    }
  }

  // --- 交互 2：超新星引力冲击波（向外扩张震飞后回弹） ---
  float shockGlow = 0.0;
  if (uShockStrength > 0.001) {
    vec3 fromShock = pos - uShockOrigin;
    float shockDist = length(fromShock);
    float bandWidth = 0.56 + uShockRadius * 0.055;
    float delta = shockDist - uShockRadius;
    float wave = exp(-(delta * delta) / (2.0 * bandWidth * bandWidth)) * uShockStrength;
    vec3 shockDir = fromShock / max(shockDist, 0.08);
    vec3 shockTwist = normalize(cross(vec3(0.0, 1.0, 0.0), shockDir) + vec3(0.001, 0.0, 0.0));
    float pushAmp = (0.82 + uIntensity * 1.0) * motionScale;
    pos += (shockDir * 0.92 + shockTwist * 0.38) * wave * pushAmp;
    shockGlow = wave * (1.25 + uIntensity * 0.65);
  }

  float modeEnergy =
    uMix0 * (role < 0.25 ? 0.95 : (role < 0.75 ? 0.38 : 0.16)) +
    uMix1 * singularityGlow +
    uMix2 * (0.36 + pow(ribbonPulse, 3.0) * 1.25);

  vColorKey = colorKey;
  vRole = role;
  vEnergyBoost = modeEnergy + uTransitionBoost * 0.55;
  vInteractGlow = interactGlow;
  vShockGlow = shockGlow;
  vAlphaFade = mix(1.0, jetAlpha, uMix1 * step(0.75, role));

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  float depthAtten = 58.0 / max(-mvPosition.z, 1.6);
  float roleScale = role < 0.25 ? 1.3 : (role < 0.75 ? 1.05 : 0.92);
  float detailSize = mix(0.86, 1.22, uDetail);
  float boostSize = 1.0 + interactGlow * 0.5 + shockGlow * 0.7 + uTransitionBoost * 0.22;
  gl_PointSize = clamp(baseSize * roleScale * depthAtten * detailSize * boostSize * uPixelRatio, 4.0, 38.0);
}
`;

/**
 * 粒子宇宙主粒子云片元着色器：绘制锐利星核与高饱和青/电蓝/量子紫指数光晕，驱动全局 HDR 选择性泛光。
 */
export const PARTICLE_SWARM_FRAGMENT = /* glsl */ `
uniform float uIntensity;
uniform float uDetail;

varying float vColorKey;
varying float vRole;
varying float vEnergyBoost;
varying float vInteractGlow;
varying float vShockGlow;
varying float vAlphaFade;

void main() {
  vec2 centered = gl_PointCoord - 0.5;
  float r = length(centered) * 2.0;
  if (r > 1.0) discard;

  float sharpness = mix(18.0, 34.0, uDetail);
  float haloFalloff = mix(2.2, 3.5, uDetail);

  float whiteCore = exp(-r * r * sharpness);
  float softHalo = exp(-r * haloFalloff) * (1.0 - r);

  // HDR 科幻星云色板：青 #38F8D4、电蓝 #5A7BFF、量子紫 #B884FF、星核白 #FFFFFF
  vec3 cCyan = vec3(0.22, 0.973, 0.831);
  vec3 cBlue = vec3(0.353, 0.482, 1.0);
  vec3 cViolet = vec3(0.722, 0.518, 1.0);
  vec3 cWhite = vec3(1.0, 1.0, 1.0);

  vec3 baseColor = mix(cCyan, cBlue, smoothstep(0.06, 0.52, vColorKey));
  baseColor = mix(baseColor, cViolet, smoothstep(0.48, 0.92, vColorKey));

  // 核心与光子环高亮偏向电青白，保持鲜明科幻色相
  vec3 coreTint = vRole < 0.25 ? mix(cCyan, cWhite, 0.65) : mix(baseColor, cWhite, 0.48);

  // 鼠标磁力场与冲击波瞬间提亮为青白电浆
  baseColor = mix(baseColor, mix(cCyan, cWhite, 0.35), clamp(vInteractGlow * 0.65, 0.0, 0.85));
  baseColor = mix(baseColor, mix(cCyan, cWhite, 0.48), clamp(vShockGlow * 0.72, 0.0, 0.88));

  float hdrGain = (0.85 + uIntensity * 0.75) * (0.82 + vEnergyBoost * 0.52);
  vec3 fragCol = baseColor * softHalo * hdrGain * 1.45 + coreTint * whiteCore * (0.95 + uIntensity * 0.75 + vEnergyBoost * 0.42);
  fragCol += (cCyan * 0.85 + cWhite * 0.35) * (vInteractGlow * 0.85 + vShockGlow * 1.1) * (softHalo + whiteCore);

  float alpha = clamp((softHalo * 0.58 + whiteCore * 0.92) * vAlphaFade, 0.0, 1.0);
  if (alpha < 0.006) discard;

  gl_FragColor = vec4(fragCol, alpha);
}
`;

/**
 * 超新星引力冲击波 3D 发光冲击环顶点着色器。
 */
export const SHOCKWAVE_RING_VERTEX = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * 超新星引力冲击波 3D 发光冲击环片元着色器：锐利电青细光丝波前 + 轻透量子紫拖尾。
 */
export const SHOCKWAVE_RING_FRAGMENT = /* glsl */ `
uniform float uProgress;
uniform float uStrength;
uniform float uTime;

varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0 || uStrength < 0.005) discard;

  float angle = atan(p.y, p.x);
  float waveR = mix(0.06, 0.94, uProgress);
  float ripple = sin(angle * 6.0 + uTime * 4.5) * 0.0025 + cos(angle * 12.0 - uTime * 3.0) * 0.0015;
  float d = r - (waveR + ripple);

  float leadingEdge = exp(-(d * d) / 0.00012);
  float trailingGlow = exp(-max(-d, 0.0) * 18.0) * step(d, 0.01) * 0.34;
  float innerHarmonic = exp(-pow(r - waveR * 0.78, 2.0) / 0.00038) * 0.2;

  vec3 cWhite = vec3(1.0, 1.0, 1.0);
  vec3 cCyan = vec3(0.22, 0.973, 0.831);
  vec3 cViolet = vec3(0.722, 0.518, 1.0);

  vec3 col = cCyan * (leadingEdge * 1.45 + trailingGlow * 1.35) + cViolet * (trailingGlow * 1.05 + innerHarmonic * 1.15) + cWhite * leadingEdge * 0.55;
  float edgeMask = 1.0 - smoothstep(0.86, 1.0, r);
  float alpha = clamp((leadingEdge * 0.65 + trailingGlow * 0.42 + innerHarmonic * 0.3) * uStrength * edgeMask, 0.0, 0.68);
  if (alpha < 0.005) discard;

  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * 黑洞事件视界光子壳顶点着色器，配合引力奇点模式增强暗核与菲涅尔光子环对比。
 */
export const EVENT_HORIZON_VERTEX = /* glsl */ `
varying vec3 vNormalWorld;
varying vec3 vViewDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  vViewDir = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

/**
 * 黑洞事件视界光子壳片元着色器：纯黑视界内部 + 锐利青蓝紫菲涅尔光子圈。
 */
export const EVENT_HORIZON_FRAGMENT = /* glsl */ `
uniform float uVisibility;
uniform float uIntensity;

varying vec3 vNormalWorld;
varying vec3 vViewDir;

void main() {
  float ndotv = clamp(dot(normalize(vNormalWorld), normalize(vViewDir)), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 4.4);
  float rimSharp = pow(1.0 - ndotv, 10.0);

  vec3 rimColor = mix(vec3(0.35, 0.55, 1.0), vec3(0.22, 0.97, 0.84), rimSharp);
  vec3 coreDark = vec3(0.003, 0.005, 0.012);
  vec3 col = coreDark + rimColor * fresnel * (1.2 + uIntensity * 1.0) + vec3(1.0) * rimSharp * (1.35 + uIntensity * 0.75);

  gl_FragColor = vec4(col, uVisibility);
}
`;
