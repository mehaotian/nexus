import { AdditiveBlending, Color, DoubleSide, ShaderMaterial, Vector2 } from "three";

/**
 * 04 几何生成器自定义 GLSL 着色器集合：
 * 采用黑曜石 × 拉丝暗钛 × 香槟金 × 冰铂白的奢华建筑雕塑光学体系，彻底摒弃廉价荧光线框感。
 */

/**
 * 模式 0「超维环面结」：高精雕纹黑曜香槟金参数化流形着色器。
 * 结合精密轴向微棱槽法线、棚拍三点高光、香槟金测地光脉与丝滑掠射虹彩。
 */
export function createSculptedManifoldMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.6 },
      uDetail: { value: 0.65 },
      uPhase: { value: 0 },
      uPointer: { value: new Vector2(0, 0) },
      uWaveY: { value: -4.0 },
      uWaveStrength: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;
      uniform float uPhase;
      uniform vec2 uPointer;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec2 vUv;
      varying float vFlute;

      void main() {
        vUv = uv;
        // 建筑级精细微槽浮雕（沿管径方向形成精密 CNC 铣削质感）
        float fluteCount = 8.0 + floor(uDetail * 10.0);
        float flute = sin(uv.y * 6.2831853 * fluteCount + uv.x * 12.56637 + uPhase);
        float ripple = sin(uv.x * 6.2831853 * (4.0 + floor(uDetail * 4.0)) - uTime * 1.15 + uPhase);
        float disp = (flute * 0.016 + ripple * 0.032) * (0.35 + uIntensity * 0.85);

        vec3 p = position + normal * disp;
        // 随指针轻微优雅弯折空间曲率
        p.x += sin(p.y * 1.4 + uTime * 0.5) * uPointer.x * 0.14;
        p.y += cos(p.x * 1.4 + uTime * 0.5) * uPointer.y * 0.14;

        vFlute = flute;
        vec4 worldPos = modelMatrix * vec4(p, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;
      uniform float uPhase;
      uniform float uWaveY;
      uniform float uWaveStrength;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec2 vUv;
      varying float vFlute;

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.8);

        // 模拟高端暗房三点棚拍照明（铂白顶主光 + 暖香槟金侧刀光 + 深靛蓝轮廓背光）
        vec3 L1 = normalize(vec3(0.45, 0.82, 0.62));
        vec3 L2 = normalize(vec3(0.85, 0.18, 0.45));
        vec3 L3 = normalize(vec3(-0.72, -0.35, -0.6));

        float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 54.0);
        float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 34.0);
        float diff1 = max(dot(N, L1), 0.0);
        float rim3 = pow(max(dot(N, L3), 0.0), 2.2) * fresnel;

        // 基底：深邃抛光黑曜暗钛 + CNC 微槽明暗质感
        vec3 obsidian = vec3(0.032, 0.038, 0.058);
        vec3 titanium = vec3(0.14, 0.16, 0.22);
        vec3 gold = vec3(0.94, 0.79, 0.56);
        vec3 platinum = vec3(0.93, 0.96, 1.0);
        vec3 indigo = vec3(0.48, 0.46, 0.98);

        float grooveShade = 0.5 + 0.5 * vFlute;
        vec3 col = mix(obsidian, titanium, diff1 * 0.65 + grooveShade * 0.18);

        // 沿测地线流淌的细密香槟金能量脉络（克制且高级）
        float veinA = smoothstep(0.94, 0.996, abs(sin(vUv.y * 6.2831853 * 3.0 + vUv.x * 6.2831853 * 2.0 - uTime * 0.65 + uPhase)));
        float veinB = smoothstep(0.965, 0.998, abs(sin(vUv.x * 6.2831853 * 6.0 - uTime * 0.9)));
        float goldMask = clamp(veinA * 0.85 + veinB * 0.45, 0.0, 1.0);

        col = mix(col, gold * 1.25, goldMask * (0.42 + uIntensity * 0.42));
        col += platinum * spec1 * (0.95 + grooveShade * 0.35);
        col += gold * spec2 * (0.78 + uIntensity * 0.32);
        col += mix(indigo, gold, 0.5 + 0.5 * sin(vWorldPos.y * 1.8 + uTime * 0.5)) * fresnel * (0.55 + uDetail * 0.35);
        col += indigo * rim3 * 0.65;

        // 相位重构时的金色垂直光脉冲波（取代旧版丑陋的绿色方块平面）
        float waveHit = exp(-pow((vWorldPos.y - uWaveY) * 4.8, 2.0)) * uWaveStrength;
        col += mix(gold, platinum, 0.4) * waveHit * 1.55;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 模式 0 环绕环面结测地线流动的精密金色微尘粒子着色器。
 */
export function createManifoldDustMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1.5 },
      uBoost: { value: 0 },
      uColorA: { value: new Color("#E8C48E") },
      uColorB: { value: new Color("#9AB6FF") },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aSize;

      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uBoost;

      varying float vMix;
      varying float vAlpha;

      void main() {
        vec3 p = position;
        float drift = sin(uTime * 1.1 + aSeed * 6.28318) * 0.06;
        p += normalize(position + 1e-4) * (drift + uBoost * 0.14);

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;

        vMix = fract(aSeed * 3.7);
        vAlpha = 0.42 + 0.48 * (0.5 + 0.5 * sin(uTime * 2.4 + aSeed * 12.0));
        gl_PointSize = clamp(aSize * uPixelRatio * (11.5 / max(1.6, -mvPos.z)), 1.5, 11.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;

      varying float vMix;
      varying float vAlpha;

      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = exp(-d * d * 24.0);
        vec3 col = mix(uColorA, uColorB, vMix * 0.55);
        gl_FragColor = vec4(col * 1.4, glow * vAlpha);
      }
    `,
  });
}

/**
 * 模式 1「量子晶格核」内部悬浮的折射黑曜香槟金晶核着色器。
 */
export function createVaultHeartMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.6 },
      uDetail: { value: 0.65 },
      uPhase: { value: 0 },
      uWaveStrength: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;
      uniform float uPhase;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying float vHarmonic;

      void main() {
        float freq = 3.0 + floor(uDetail * 4.0);
        float h = sin(position.x * freq + uTime * 1.4 + uPhase)
                * cos(position.y * freq - uTime * 1.1)
                * sin(position.z * freq + uTime * 0.9);
        vec3 p = position + normal * (h * (0.045 + uIntensity * 0.08));
        vHarmonic = h;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uWaveStrength;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying float vHarmonic;

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.4);

        vec3 L1 = normalize(vec3(0.5, 0.85, 0.55));
        float spec = pow(max(dot(N, normalize(L1 + V)), 0.0), 48.0);

        vec3 deep = vec3(0.022, 0.028, 0.056);
        vec3 gold = vec3(0.95, 0.78, 0.52);
        vec3 pearl = vec3(0.92, 0.96, 1.0);
        vec3 violet = vec3(0.46, 0.42, 0.96);

        vec3 col = mix(deep, violet * 0.32, smoothstep(-0.2, 0.8, vHarmonic) * 0.55);
        col += mix(gold, violet, 0.35 + 0.35 * sin(uTime + vHarmonic * 4.0)) * fresnel * 1.05;
        col += pearl * spec * 1.15;
        col += gold * uWaveStrength * 0.75;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
