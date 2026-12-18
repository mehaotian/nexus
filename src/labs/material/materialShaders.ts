import {
  AdditiveBlending,
  Color,
  DoubleSide,
  ShaderMaterial,
  Vector3,
} from "three";

/**
 * 05 材质实验室高端摄影棚光学着色器集合：
 * 彻底告别高饱和荧光塑料感，以真实光学薄膜干涉、镜面液态水银与金缮熔金黑曜石展现博物馆级材质美学。
 */

export type OpticalUniformMap = {
  uTime: { value: number };
  uIntensity: { value: number };
  uDetail: { value: number };
  uPulseProgress: { value: number };
  uPulseStrength: { value: number };
  uLightPos0: { value: Vector3 };
  uLightPos1: { value: Vector3 };
};

/**
 * 创建三套材质共享的实时光学与动态灯位 Uniforms。
 */
export function createOpticalUniforms(): OpticalUniformMap {
  return {
    uTime: { value: 0 },
    uIntensity: { value: 0.6 },
    uDetail: { value: 0.65 },
    uPulseProgress: { value: 1 },
    uPulseStrength: { value: 0 },
    uLightPos0: { value: new Vector3(2.8, 1.4, 2.4) },
    uLightPos1: { value: new Vector3(-2.6, -1.1, 2.2) },
  };
}

/**
 * 模式 0「二向色棱镜」：真实物理薄膜干涉（Thin-Film Spectral Interference）光学晶体着色器。
 * 在深邃透明晶核之上呈现珍珠白 → 香槟金 → 冰川青 → 皇家紫罗兰的丝滑掠射光谱色散。
 */
export function createDichroicCrystalMaterial(uniforms: OpticalUniformMap): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying float vRelief;

      // 丝滑有机液态雕刻微曲面（精致低频涟漪，杜绝凹凸疙瘩感）
      float evalRelief(vec3 p, float t, float detail) {
        float freq = 2.0 + detail * 1.9;
        float w1 = sin(p.x * freq + t * 0.55) * cos(p.y * freq - t * 0.42);
        float w2 = sin((p.y + p.z) * (freq * 1.25) + t * 0.68) * 0.48;
        float w3 = cos(length(p.xz) * (2.6 + detail * 1.8) - t * 0.8) * 0.34;
        return (w1 + w2 + w3) * (0.026 + detail * 0.036);
      }

      void main() {
        float eps = 0.025;
        float amp = 0.55 + uIntensity * 0.65;
        float r0 = evalRelief(position, uTime, uDetail) * amp;
        vec3 p0 = position + normal * r0;

        // 构造正交切空间有限差分法线，保证液态刻面反射丝滑无棱角瑕疵
        vec3 up = abs(normal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 T = normalize(cross(up, normal));
        vec3 B = normalize(cross(normal, T));
        vec3 pT = position + T * eps + normal * (evalRelief(position + T * eps, uTime, uDetail) * amp);
        vec3 pB = position + B * eps + normal * (evalRelief(position + B * eps, uTime, uDetail) * amp);
        vec3 displacedNormal = normalize(cross(pT - p0, pB - p0));
        if (dot(displacedNormal, normal) < 0.0) displacedNormal = -displacedNormal;

        vRelief = r0;
        vec4 wp = modelMatrix * vec4(p0, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * displacedNormal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;
      uniform float uPulseProgress;
      uniform float uPulseStrength;
      uniform vec3 uLightPos0;
      uniform vec3 uLightPos1;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying float vRelief;

      // 物理薄膜干涉光谱映射（模拟 420nm~740nm 光学镀膜随入射角连续色散）
      vec3 thinFilmPalette(float phase) {
        vec3 a = vec3(0.62, 0.66, 0.78);
        vec3 b = vec3(0.36, 0.34, 0.34);
        vec3 c = vec3(1.0, 1.0, 1.0);
        vec3 d = vec3(0.08, 0.24, 0.44);
        return clamp(a + b * cos(6.2831853 * (c * phase + d)), 0.0, 1.0);
      }

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 R = reflect(-V, N);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 3.2);

        // 程序化高对比摄影棚柔光箱反射
        float topBox = smoothstep(0.52, 0.88, R.y) * smoothstep(-0.85, 0.85, R.x);
        float sideBlade = smoothstep(0.76, 0.96, dot(R, normalize(vec3(0.82, 0.24, 0.48))));
        float backRim = smoothstep(0.72, 0.95, dot(R, normalize(vec3(-0.78, -0.22, -0.55))));

        // 实时交互双光轨高光
        vec3 L0 = normalize(uLightPos0 - vWorldPos);
        vec3 L1 = normalize(uLightPos1 - vWorldPos);
        float spec0 = pow(max(dot(N, normalize(L0 + V)), 0.0), 84.0);
        float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 56.0);

        // 光程差驱动薄膜干涉色彩
        float opd = (1.0 - ndotv) * (1.35 + uIntensity * 1.1) + vRelief * 4.5 + R.y * 0.28 + uTime * 0.08;
        vec3 irid = thinFilmPalette(opd);

        // 深邃内部折射基底 + 薄膜虹彩镀膜 + 锐利棚拍高光条
        vec3 glassCore = mix(vec3(0.03, 0.045, 0.095), vec3(0.11, 0.16, 0.28), pow(ndotv, 1.6));
        vec3 col = mix(glassCore, irid * 1.12, clamp(fresnel * (0.78 + uIntensity * 0.35), 0.0, 0.95));

        col += vec3(0.95, 0.97, 1.0) * topBox * 0.92;
        col += vec3(0.96, 0.83, 0.62) * sideBlade * 0.98;
        col += vec3(0.62, 0.58, 1.0) * backRim * 0.55;
        col += vec3(0.98, 0.93, 0.84) * spec0 * (1.25 + uIntensity * 0.5);
        col += vec3(0.74, 0.88, 1.0) * spec1 * 0.85;

        // 光场扫描脉冲波掠过表面
        float scanR = uPulseProgress * 3.8;
        float scanBand = exp(-pow((length(vWorldPos.xy) - scanR) * 5.2, 2.0)) * uPulseStrength;
        col += mix(vec3(0.98, 0.86, 0.66), irid, 0.45) * scanBand * 1.4;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 模式 1「液态水银核」：高保真程序化棚拍全景反射液态铬银着色器。
 * 采用平滑连续渐变 HDR 棚拍反射穹顶（零矩形硬切边）与表面张力流动法线，呈现真实熔融液态水银与香槟金流动镜面。
 */
export function createLiquidMercuryMaterial(uniforms: OpticalUniformMap): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;
      uniform float uPulseStrength;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;

      float mercuryWave(vec3 p) {
        float f = 1.9 + uDetail * 1.9;
        float a = sin(p.x * f + uTime * 1.05) * cos(p.y * f - uTime * 0.85);
        float b = sin((p.y - p.z) * (f * 1.25) + uTime * 1.3) * 0.48;
        float c = cos(p.z * (f * 0.9) - uTime * 0.72) * 0.36;
        return (a + b + c) * (0.028 + uIntensity * 0.052 + uPulseStrength * 0.032);
      }

      void main() {
        float eps = 0.024;
        vec3 upV = abs(normal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 T = normalize(cross(upV, normal));
        vec3 B = normalize(cross(normal, T));
        vec3 p0 = position + normal * mercuryWave(position);
        vec3 pT = position + T * eps + normal * mercuryWave(position + T * eps);
        vec3 pB = position + B * eps + normal * mercuryWave(position + B * eps);
        vec3 calcN = normalize(cross(pT - p0, pB - p0));
        if (dot(calcN, normal) < 0.0) calcN = -calcN;

        vec4 wp = modelMatrix * vec4(p0, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * calcN);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;
      uniform float uPulseProgress;
      uniform float uPulseStrength;
      uniform vec3 uLightPos0;
      uniform vec3 uLightPos1;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;

      // 连续柔和的摄影棚全景反射穹顶（天顶铂白柔光、地平线暗银带、香槟金弧光与冰蓝轮廓带）
      vec3 sampleStudioChrome(vec3 R, float t) {
        float y = clamp(R.y, -1.0, 1.0);
        float az = atan(R.z, R.x);

        vec3 darkSlate = vec3(0.045, 0.055, 0.088);
        vec3 midSilver = vec3(0.32, 0.37, 0.48);
        vec3 brightPlatinum = vec3(0.94, 0.97, 1.0);
        vec3 champagne = vec3(0.96, 0.82, 0.60);
        vec3 coolCyan = vec3(0.55, 0.78, 1.0);

        vec3 env = mix(darkSlate, midSilver, smoothstep(-0.65, 0.35, y));
        float horizonBand = exp(-pow((y - 0.04) * 3.8, 2.0));
        env = mix(env, brightPlatinum * 0.78, horizonBand * (0.45 + 0.35 * cos(az * 2.0 - t * 0.35)));

        float zenithSoftbox = smoothstep(0.38, 0.94, y) * (0.65 + 0.35 * cos(az + 0.5));
        env += brightPlatinum * zenithSoftbox * 0.92;

        float goldRibbon = exp(-pow((y - 0.22 * sin(az - t * 0.28)) * 4.6, 2.0)) * smoothstep(-0.2, 0.9, cos(az - 0.9));
        env += champagne * goldRibbon * 0.95;

        float coolRibbon = exp(-pow((y + 0.18) * 5.2, 2.0)) * smoothstep(0.0, 0.95, cos(az + 2.2));
        env += coolCyan * coolRibbon * 0.52;

        env += champagne * smoothstep(-0.25, -0.88, y) * 0.32;
        return env;
      }

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 R = reflect(-V, N);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.08 + 0.92 * pow(1.0 - ndotv, 3.0);

        vec3 envCol = sampleStudioChrome(R, uTime);

        vec3 L0 = normalize(uLightPos0 - vWorldPos);
        vec3 L1 = normalize(uLightPos1 - vWorldPos);
        float spec0 = pow(max(dot(N, normalize(L0 + V)), 0.0), 48.0 + uDetail * 36.0);
        float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 28.0 + uDetail * 24.0);

        vec3 rimTint = mix(vec3(0.84, 0.92, 1.0), vec3(0.98, 0.84, 0.62), 0.5 + 0.5 * sin(R.x * 3.0 + uTime * 0.5));
        vec3 col = envCol * (0.86 + uIntensity * 0.24);
        col += vec3(1.0, 0.98, 0.95) * spec0 * 1.15;
        col += vec3(0.96, 0.82, 0.6) * spec1 * 0.68;
        col += rimTint * fresnel * (0.34 + uIntensity * 0.28);

        float scanR = uPulseProgress * 3.8;
        float scanBand = exp(-pow((length(vWorldPos.xy) - scanR) * 5.0, 2.0)) * uPulseStrength;
        col += vec3(1.0, 0.94, 0.82) * scanBand * 0.85;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 模式 2「量子黑曜石」：深邃镜面火山黑曜玻璃 + 金缮熔融香槟金/靛紫量子脉纹着色器。
 */
export function createKintsugiObsidianMaterial(uniforms: OpticalUniformMap): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        // 锐利火山黑曜石微切面起伏
        float f = 3.2 + uDetail * 3.0;
        float ridge = abs(sin(position.x * f + uTime * 0.35) * cos(position.y * f - uTime * 0.28)
                        + sin(position.z * f * 1.15 + uTime * 0.25) * 0.55);
        vec3 p = position + normal * (ridge * (0.03 + uIntensity * 0.055));

        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;
      uniform float uPulseProgress;
      uniform float uPulseStrength;
      uniform vec3 uLightPos0;
      uniform vec3 uLightPos1;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;

      float hash3(vec3 p) {
        return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
      }

      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float n000 = hash3(i);
        float n100 = hash3(i + vec3(1,0,0));
        float n010 = hash3(i + vec3(0,1,0));
        float n110 = hash3(i + vec3(1,1,0));
        float n001 = hash3(i + vec3(0,0,1));
        float n101 = hash3(i + vec3(1,0,1));
        float n011 = hash3(i + vec3(0,1,1));
        float n111 = hash3(i + vec3(1,1,1));
        return mix(
          mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
          mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
          f.z
        );
      }

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 R = reflect(-V, N);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 3.0);

        // 精细金缮裂纹（双层域扭曲噪声取零等值线）
        vec3 qp = vLocalPos * (1.55 + uDetail * 1.15);
        float warp = noise3(qp + vec3(uTime * 0.12, -uTime * 0.09, uTime * 0.07));
        float seamField = abs(sin((qp.x + qp.y * 0.8 - qp.z * 0.6) * 2.4 + warp * 5.6));
        float seamCore = smoothstep(0.055, 0.008, seamField);
        float seamHalo = smoothstep(0.18, 0.015, seamField);

        vec3 L0 = normalize(uLightPos0 - vWorldPos);
        vec3 L1 = normalize(uLightPos1 - vWorldPos);
        float spec0 = pow(max(dot(N, normalize(L0 + V)), 0.0), 96.0);
        float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 64.0);
        float studioTop = smoothstep(0.62, 0.92, R.y);

        vec3 obsidian = vec3(0.016, 0.02, 0.032);
        vec3 goldHot = vec3(1.15, 0.92, 0.62);
        vec3 goldWarm = vec3(0.86, 0.6, 0.28);
        vec3 violetRim = vec3(0.54, 0.48, 1.0);

        vec3 col = obsidian;
        col += vec3(0.88, 0.93, 1.0) * studioTop * 0.55;
        col += vec3(0.95, 0.92, 0.86) * spec0 * 1.35;
        col += vec3(0.72, 0.78, 1.0) * spec1 * 0.72;
        col += mix(violetRim, goldWarm, 0.45) * fresnel * 0.62;

        // 熔金金缮光脉
        float pulseGlow = 0.72 + 0.28 * sin(uTime * 1.8 + warp * 6.0);
        col += goldWarm * seamHalo * (0.28 + uIntensity * 0.42);
        col += goldHot * seamCore * (0.95 + uIntensity * 0.85) * pulseGlow;

        float scanR = uPulseProgress * 3.8;
        float scanBand = exp(-pow((length(vWorldPos.xy) - scanR) * 5.0, 2.0)) * uPulseStrength;
        col += goldHot * scanBand * (0.65 + seamHalo * 1.2);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 光场脉冲扫描球面极薄光学涟漪着色器。
 */
export function createOpticalRippleMaterial(): {
  material: ShaderMaterial;
  uniforms: {
    uStrength: { value: number };
    uColor: { value: Color };
  };
} {
  const uniforms = {
    uStrength: { value: 0 },
    uColor: { value: new Color("#e8c48e") },
  };

  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      uniform vec3 uColor;
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float rim = pow(1.0 - abs(dot(N, V)), 3.6);
        gl_FragColor = vec4(uColor * 1.5, rim * uStrength * 0.65);
      }
    `,
  });

  return { material, uniforms };
}
