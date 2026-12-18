/**
 * 02 流体实验室 GPU Ping-Pong 真实流体平流着色器集合：
 * 包含全屏正交顶点着色器、速度场平流+胶囊线段动量注入着色器、颜料密度场平流着色器、
 * 以及基于高度场 Sobel 法线重构与三套奢华液态光学渲染的显示着色器。
 */

export const FLUID_QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const FLUID_DISPLAY_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * 速度场平流 + 轻微旋度扰动 + 鼠标胶囊线段真实切向动量注入 + 点击径向水波脉冲。
 * 速度编码在 [0, 1]（0.5 为零速）以 100% 兼容 HalfFloat 与 UnsignedByte 帧缓冲。
 */
export const FLUID_VEL_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uVel;
  uniform vec2 uTexel;
  uniform float uDt;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSpeed;
  uniform float uDetail;
  uniform float uAspect;
  uniform vec2 uPrevPointer;
  uniform vec2 uPointer;
  uniform vec2 uPointerVel;
  uniform float uPointerActive;
  uniform vec2 uPulsePos;
  uniform float uPulseStrength;

  varying vec2 vUv;

  vec2 decodeVel(vec2 enc) {
    return (enc - 0.5) * 4.0;
  }

  vec2 encodeVel(vec2 v) {
    return clamp(v * 0.25 + 0.5, 0.0, 1.0);
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  // 计算当前像素到鼠标划过线段的最短距离（纵横比校正，保证拖尾笔触圆润连续）
  float distToSegment(vec2 p, vec2 a, vec2 b, float aspect) {
    vec2 pa = (p - a) * vec2(aspect, 1.0);
    vec2 ba = (b - a) * vec2(aspect, 1.0);
    float denom = max(dot(ba, ba), 1e-6);
    float h = clamp(dot(pa, ba) / denom, 0.0, 1.0);
    return length(pa - ba * h);
  }

  void main() {
    vec2 curVel = decodeVel(texture2D(uVel, vUv).xy);

    // 半拉格朗日向后追踪平流
    float advectStep = uDt * (0.38 + uSpeed * 0.72);
    vec2 prevUv = clamp(vUv - curVel * advectStep * vec2(1.0 / uAspect, 1.0), 0.002, 0.998);
    vec2 vel = decodeVel(texture2D(uVel, prevUv).xy);

    // 粘性扩散（四邻域轻微柔化，营造丝绸般真实液体阻尼）
    vec2 vL = decodeVel(texture2D(uVel, vUv - vec2(uTexel.x, 0.0)).xy);
    vec2 vR = decodeVel(texture2D(uVel, vUv + vec2(uTexel.x, 0.0)).xy);
    vec2 vD = decodeVel(texture2D(uVel, vUv - vec2(0.0, uTexel.y)).xy);
    vec2 vU = decodeVel(texture2D(uVel, vUv + vec2(0.0, uTexel.y)).xy);
    vec2 avg = (vL + vR + vD + vU) * 0.25;
    vel = mix(vel, avg, 0.14);

    // 基于无散度 Curl 噪声的自然流体剪切力（让静止或拖尾后的流体自然卷曲舒展）
    float eps = 0.015;
    float freq = 2.4 + uDetail * 3.0;
    vec2 np = vUv * vec2(uAspect, 1.0) * freq + vec2(uTime * 0.14, -uTime * 0.11);
    float nX = vnoise(np + vec2(eps, 0.0)) - vnoise(np - vec2(eps, 0.0));
    float nY = vnoise(np + vec2(0.0, eps)) - vnoise(np - vec2(0.0, eps));
    vec2 curl = vec2(nY, -nX) / (2.0 * eps);
    vel += curl * uDt * (0.045 + uIntensity * 0.085);

    // 缓慢自驱双流源：无操作时也有优美的深空液态绸带流动
    vec2 srcA = vec2(0.5 + cos(uTime * 0.34) * 0.28, 0.5 + sin(uTime * 0.48) * 0.22);
    vec2 srcB = vec2(0.5 + cos(uTime * 0.29 + 3.14) * 0.26, 0.5 + sin(uTime * 0.41 + 1.8) * 0.24);
    float dA = length((vUv - srcA) * vec2(uAspect, 1.0));
    float dB = length((vUv - srcB) * vec2(uAspect, 1.0));
    vec2 dirA = vec2(-sin(uTime * 0.34) * 0.28 * 0.34, cos(uTime * 0.48) * 0.22 * 0.48);
    vec2 dirB = vec2(-sin(uTime * 0.29 + 3.14) * 0.26 * 0.29, cos(uTime * 0.41 + 1.8) * 0.24 * 0.41);
    vel += normalize(dirA + 1e-4) * exp(-dA * dA * 180.0) * uDt * (0.48 + uSpeed * 0.52);
    vel += normalize(dirB + 1e-4) * exp(-dB * dB * 180.0) * uDt * (0.48 + uSpeed * 0.52);

    // 真实鼠标拖拽流体动量注入：严格沿着光标运动矢量向前推动液体，彻底告别生硬漩涡贴图
    if (uPointerActive > 0.5) {
      float segDist = distToSegment(vUv, uPrevPointer, uPointer, uAspect);
      float brushRadius = 0.042 + uIntensity * 0.046;
      float weight = exp(-(segDist * segDist) / (brushRadius * brushRadius));
      vel += uPointerVel * weight * (0.72 + uIntensity * 0.95);
    }

    // 点击或脉冲按钮：激发柔和的径向液体波纹推进
    if (uPulseStrength > 0.01) {
      vec2 delta = (vUv - uPulsePos) * vec2(uAspect, 1.0);
      float dist = length(delta);
      vec2 radialDir = delta / max(dist, 0.002);
      float ring = exp(-pow((dist - 0.08) * 14.0, 2.0));
      vel += radialDir * ring * uPulseStrength * (1.25 + uIntensity * 0.85);
    }

    // 边壁柔和回弹阻尼，避免流体在屏幕边界堆死
    float edgeMask = smoothstep(0.0, 0.045, vUv.x) * smoothstep(1.0, 0.955, vUv.x)
                   * smoothstep(0.0, 0.045, vUv.y) * smoothstep(1.0, 0.955, vUv.y);
    vel *= mix(0.92, 0.986, edgeMask);
    vel = clamp(vel, vec2(-1.85), vec2(1.85));

    gl_FragColor = vec4(encodeVel(vel), 0.5, 1.0);
  }
`;

/**
 * 流体颜料与表面高度场平流着色器：
 * r/g/b 存储三通道丝绸液体色素浓度，a 存储液面起伏高度用于实时法线高光计算。
 */
export const FLUID_DYE_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uVel;
  uniform sampler2D uDye;
  uniform vec2 uTexel;
  uniform float uDt;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSpeed;
  uniform float uAspect;
  uniform vec2 uPrevPointer;
  uniform vec2 uPointer;
  uniform vec2 uPointerVel;
  uniform float uPointerActive;
  uniform vec2 uPulsePos;
  uniform float uPulseStrength;

  varying vec2 vUv;

  vec2 decodeVel(vec2 enc) {
    return (enc - 0.5) * 4.0;
  }

  float distToSegment(vec2 p, vec2 a, vec2 b, float aspect) {
    vec2 pa = (p - a) * vec2(aspect, 1.0);
    vec2 ba = (b - a) * vec2(aspect, 1.0);
    float denom = max(dot(ba, ba), 1e-6);
    float h = clamp(dot(pa, ba) / denom, 0.0, 1.0);
    return length(pa - ba * h);
  }

  void main() {
    vec2 vel = decodeVel(texture2D(uVel, vUv).xy);
    float advectStep = uDt * (0.42 + uSpeed * 0.78);
    vec2 prevUv = clamp(vUv - vel * advectStep * vec2(1.0 / uAspect, 1.0), 0.002, 0.998);

    vec4 dye = texture2D(uDye, prevUv);

    // 适度粘性弥散使液体锋面保持 3~4 texel 丝绒过渡，彻底消除激波阶梯锯齿
    vec4 dL = texture2D(uDye, prevUv - vec2(uTexel.x, 0.0));
    vec4 dR = texture2D(uDye, prevUv + vec2(uTexel.x, 0.0));
    vec4 dD = texture2D(uDye, prevUv - vec2(0.0, uTexel.y));
    vec4 dU = texture2D(uDye, prevUv + vec2(0.0, uTexel.y));
    dye = mix(dye, (dL + dR + dD + dU) * 0.25, 0.095);

    // 缓慢自然消融，使拖尾保留 4~6 秒的诗意流动感
    float decay = mix(0.9945, 0.9885, uSpeed * 0.45);
    dye *= decay;

    // 三股缓慢游走的自驱微光液源，入场即呈现丰盈流动的高定丝绸流体
    vec2 srcA = vec2(0.5 + cos(uTime * 0.34) * 0.30, 0.5 + sin(uTime * 0.48) * 0.24);
    vec2 srcB = vec2(0.5 + cos(uTime * 0.29 + 2.15) * 0.28, 0.5 + sin(uTime * 0.41 + 1.4) * 0.26);
    vec2 srcC = vec2(0.5 + cos(uTime * 0.23 + 4.3) * 0.24, 0.5 + sin(uTime * 0.37 + 3.2) * 0.20);
    float gA = exp(-dot((vUv - srcA) * vec2(uAspect, 1.0), (vUv - srcA) * vec2(uAspect, 1.0)) * 150.0);
    float gB = exp(-dot((vUv - srcB) * vec2(uAspect, 1.0), (vUv - srcB) * vec2(uAspect, 1.0)) * 150.0);
    float gC = exp(-dot((vUv - srcC) * vec2(uAspect, 1.0), (vUv - srcC) * vec2(uAspect, 1.0)) * 170.0);
    dye.r += (gA * 1.35 + gC * 0.45) * uDt;
    dye.g += (gB * 1.35 + gA * 0.3) * uDt;
    dye.b += (gC * 1.25 + gB * 0.55) * uDt;
    dye.a += (gA + gB + gC * 0.85) * uDt * 1.05;

    // 鼠标划过注入丝滑流光液带（按光标速度动态改变笔触明度与层次）
    if (uPointerActive > 0.5) {
      float segDist = distToSegment(vUv, uPrevPointer, uPointer, uAspect);
      float speedMag = clamp(length(uPointerVel) * 0.85, 0.18, 1.8);
      float radius = 0.024 + uIntensity * 0.032;
      float splat = exp(-(segDist * segDist) / (radius * radius)) * speedMag;

      float phase = uTime * 1.35 + vUv.x * 2.2;
      vec3 ink = vec3(
        0.55 + 0.45 * sin(phase),
        0.55 + 0.45 * sin(phase + 2.094),
        0.55 + 0.45 * sin(phase + 4.188)
      );
      dye.rgb += ink * splat * (0.28 + uIntensity * 0.36);
      dye.a += splat * (0.34 + uIntensity * 0.32);
    }

    // 点击或脉冲按钮注入一朵径向绽放的液态光晕
    if (uPulseStrength > 0.01) {
      vec2 delta = (vUv - uPulsePos) * vec2(uAspect, 1.0);
      float dist = length(delta);
      float ring = exp(-pow((dist - 0.065) * 16.0, 2.0));
      float core = exp(-dist * dist * 160.0);
      float s = (ring * 0.85 + core * 0.5) * uPulseStrength;
      dye.rgb += vec3(0.85, 0.92, 0.78) * s * 0.55;
      dye.a += s * 0.75;
    }

    gl_FragColor = clamp(dye, 0.0, 1.85);
  }
`;

/**
 * 全视口液态光学渲染显示着色器：
 * 利用 Sobel 算子实时计算流体表面法线，叠加双棚拍镜面高光、菲涅尔边缘光与三种奢华液态材质配色。
 */
export const FLUID_DISPLAY_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uDye;
  uniform sampler2D uVel;
  uniform vec2 uTexel;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uDetail;
  uniform float uMode0;
  uniform float uMode1;
  uniform float uMode2;

  varying vec2 vUv;

  float sampleHeight(vec2 uv) {
    vec4 d = texture2D(uDye, uv);
    return smoothstep(0.0, 1.55, d.a * 0.68 + (d.r + d.g + d.b) * 0.24);
  }

  void main() {
    // 5 点平滑读取颜料场，彻底消除低频离散纹路
    vec2 t1 = uTexel * 1.25;
    vec4 dye = texture2D(uDye, vUv) * 0.44
      + (texture2D(uDye, vUv + vec2(t1.x, 0.0))
      + texture2D(uDye, vUv - vec2(t1.x, 0.0))
      + texture2D(uDye, vUv + vec2(0.0, t1.y))
      + texture2D(uDye, vUv - vec2(0.0, t1.y))) * 0.14;
    vec2 vel = (texture2D(uVel, vUv).xy - 0.5) * 4.0;
    float velMag = length(vel);

    // 3x3 全权重 Sobel 算子重构柔滑三维液面法线，彻底消除像素阶梯锯齿
    vec2 s = uTexel * (2.1 + uDetail * 1.1);
    float tl = sampleHeight(vUv + vec2(-s.x,  s.y));
    float tc = sampleHeight(vUv + vec2( 0.0,  s.y));
    float tr = sampleHeight(vUv + vec2( s.x,  s.y));
    float ml = sampleHeight(vUv + vec2(-s.x,  0.0));
    float mr = sampleHeight(vUv + vec2( s.x,  0.0));
    float bl = sampleHeight(vUv + vec2(-s.x, -s.y));
    float bc = sampleHeight(vUv + vec2( 0.0, -s.y));
    float br = sampleHeight(vUv + vec2( s.x, -s.y));

    float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
    float gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);

    float slopeScale = 0.72 + uDetail * 0.95 + uIntensity * 0.45;
    vec3 N = normalize(vec3(-gx * slopeScale, -gy * slopeScale, 1.0));
    vec3 V = vec3(0.0, 0.0, 1.0);

    // 双角度摄影棚高光光源（暖香槟金主光 + 冷铂白逆光）
    vec3 L1 = normalize(vec3(0.55, 0.68, 0.72));
    vec3 L2 = normalize(vec3(-0.62, -0.35, 0.78));
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);

    float spec1 = pow(max(dot(N, H1), 0.0), 22.0 + uDetail * 18.0);
    float spec2 = pow(max(dot(N, H2), 0.0), 14.0 + uDetail * 14.0);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.2);

    float density = clamp(length(dye.rgb) * 0.78 + dye.a * 0.35, 0.0, 1.4);
    float silkMask = smoothstep(0.03, 0.92, density);

    // 模式 0：极光等离子（黑曜深空底 + 青翠极光 + 香槟金丝 + 皇家靛紫）
    vec3 auroraBase = vec3(0.015, 0.024, 0.048);
    vec3 auroraCyan = vec3(0.14, 0.86, 0.78);
    vec3 auroraGold = vec3(0.92, 0.78, 0.56);
    vec3 auroraViolet = vec3(0.46, 0.34, 0.96);
    vec3 col0 = auroraBase
      + auroraCyan * pow(dye.r, 1.1) * 0.78
      + auroraViolet * pow(dye.g, 1.15) * 0.82
      + auroraGold * pow(dye.b, 1.25) * 0.72;
    col0 += vec3(0.96, 0.9, 0.78) * spec1 * (0.55 + silkMask * 0.65);
    col0 += vec3(0.42, 0.88, 1.0) * spec2 * 0.35;
    col0 += mix(auroraCyan, auroraGold, 0.5) * fresnel * (0.28 + velMag * 0.25);

    // 模式 1：液态铬金（抛光熔融水银 + 香槟暗金镜面反射）
    vec3 chromeDark = vec3(0.022, 0.026, 0.038);
    vec3 chromeMid = vec3(0.28, 0.32, 0.42);
    vec3 chromeChampagne = vec3(0.94, 0.81, 0.6);
    vec3 chromePlatinum = vec3(0.92, 0.96, 1.0);
    float envWave = 0.5 + 0.5 * sin(N.x * 5.2 + N.y * 4.4 + uTime * 0.45);
    vec3 col1 = mix(chromeDark, chromeMid, silkMask * 0.78);
    col1 = mix(col1, chromeChampagne * 0.62, smoothstep(0.35, 0.95, envWave) * silkMask * 0.75);
    col1 += chromePlatinum * spec1 * (1.15 + silkMask * 0.65);
    col1 += chromeChampagne * spec2 * (0.82 + silkMask * 0.45);
    col1 += chromePlatinum * fresnel * 0.52;

    // 模式 2：深海生物涡（深渊靛蓝 + 生物荧光翡翠 + 珍珠柔辉）
    vec3 abyssBase = vec3(0.012, 0.022, 0.052);
    vec3 abyssEmerald = vec3(0.1, 0.92, 0.68);
    vec3 abyssSapphire = vec3(0.18, 0.48, 0.98);
    vec3 abyssPearl = vec3(0.84, 0.96, 0.98);
    vec3 col2 = abyssBase
      + abyssSapphire * pow(dye.r + dye.b * 0.4, 1.05) * 0.75
      + abyssEmerald * pow(dye.g, 1.15) * 0.88;
    float caustic = pow(max(0.0, fresnel * 0.85 + spec1 * 0.9), 2.2);
    col2 += abyssPearl * caustic * (0.55 + silkMask * 0.6);
    col2 += abyssEmerald * spec2 * 0.42;

    vec3 finalCol = col0 * uMode0 + col1 * uMode1 + col2 * uMode2;

    // 边缘极轻柔暗角，使全屏流体与 NEXUS 黑曜界面自然融为一体
    vec2 centered = (vUv - 0.5) * 2.0;
    float vig = 1.0 - dot(centered, centered) * 0.18;
    finalCol *= clamp(vig, 0.55, 1.0);

    gl_FragColor = vec4(finalCol, 1.0);
  }
`;
