import {
  AdditiveBlending,
  Color,
  DataTexture,
  DoubleSide,
  EquirectangularReflectionMapping,
  PMREMGenerator,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

/**
 * 共享的超维环面结谐波顶点扭曲 GLSL 片段，保证实体曲面与外层全息线框骨架严格同频形变。
 */
const TORUS_DISPLACE_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uDetail;
  uniform float uPhase;
  uniform vec2 uPointer;

  vec3 deformHyperTorus(vec3 pos, vec3 nrm, vec2 uvCoord, float inflate, out float waveEnergy) {
    float harmonic = floor(2.0 + uDetail * 7.0);
    float twistAngle = pos.y * (0.35 + uIntensity * 0.85) + uPointer.x * (0.55 + pos.y * 0.35);
    float c = cos(twistAngle);
    float s = sin(twistAngle);

    vec3 twisted = vec3(
      pos.x * c - pos.z * s,
      pos.y + uPointer.y * 0.28 * sin(pos.x * 1.6 + uPhase),
      pos.x * s + pos.z * c
    );

    float w1 = sin(uvCoord.x * 6.2831853 * harmonic + uTime * 1.8 + uPhase);
    float w2 = cos(uvCoord.y * 6.2831853 * (2.0 + floor(uDetail * 4.0)) - uTime * 1.35 + uPhase * 0.7);
    float ptrBias = sin((twisted.x * uPointer.x + twisted.y * uPointer.y) * 3.2 + uTime * 2.1);
    float disp = (w1 * 0.55 + w2 * 0.35 + ptrBias * 0.28) * (0.04 + uIntensity * 0.24);

    waveEnergy = 0.5 + 0.5 * clamp(w1 * 0.6 + w2 * 0.4, -1.0, 1.0);

    vec3 rotNrm = normalize(vec3(
      nrm.x * c - nrm.z * s,
      nrm.y,
      nrm.x * s + nrm.z * c
    ));
    return twisted + rotNrm * (disp + inflate);
  }
`;

/**
 * 构建模式 0（超维环面结）的主体全息薄膜菲涅尔着色器材质，包含谐波脉动、能量沟槽与激光扫描高光带。
 */
export function createHyperTorusMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.6 },
      uDetail: { value: 0.65 },
      uPhase: { value: 0 },
      uPointer: { value: new Vector2(0, 0) },
      uScanY: { value: -3.0 },
      uScanBoost: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying float vWave;

      ${TORUS_DISPLACE_GLSL}

      void main() {
        vUv = uv;
        float waveEnergy = 0.0;
        vec3 displaced = deformHyperTorus(position, normal, uv, 0.0, waveEnergy);
        vWave = waveEnergy;

        float twistAngle = position.y * (0.35 + uIntensity * 0.85) + uPointer.x * (0.55 + position.y * 0.35);
        float c = cos(twistAngle);
        float s = sin(twistAngle);
        vec3 rotNormal = normalize(vec3(
          normal.x * c - normal.z * s,
          normal.y,
          normal.x * s + normal.z * c
        ));

        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * rotNormal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;
      uniform float uPhase;
      uniform float uScanY;
      uniform float uScanBoost;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying float vWave;

      void main() {
        vec3 geoN = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
        vec3 n = normalize(mix(normalize(vWorldNormal), geoN, 0.38));
        vec3 v = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(abs(dot(n, v)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.35);

        // 薄膜干涉与紫/青渐变底色
        vec3 deepIndigo = vec3(0.05, 0.07, 0.16);
        vec3 violet = vec3(0.68, 0.42, 1.08);
        vec3 cyan = vec3(0.22, 1.05, 0.92);
        vec3 iridescent = mix(violet, cyan, 0.5 + 0.5 * sin(ndotv * 5.2 + vWave * 3.1 + uPhase));

        // 表面全息能量沟槽纹路
        float grooveFreq = 18.0 + floor(uDetail * 36.0);
        float grooveWave = abs(sin((vUv.x * grooveFreq + vUv.y * 6.0) * 3.14159 - uTime * 1.4));
        float groove = smoothstep(0.92, 0.995, grooveWave);

        // 立体主光与边缘镜面反射
        vec3 lightDir = normalize(vec3(0.55, 0.78, 0.62));
        vec3 halfVec = normalize(lightDir + v);
        float diff = max(dot(n, lightDir), 0.0);
        float spec = pow(max(dot(n, halfVec), 0.0), 42.0);

        vec3 col = mix(deepIndigo, iridescent * 0.58, 0.28 + diff * 0.52);
        col += iridescent * fresnel * (1.15 + uIntensity * 0.55);
        col += mix(cyan, violet, vWave) * groove * (0.45 + uDetail * 0.85);
        col += vec3(0.88, 0.96, 1.15) * spec * 0.75;

        // 全息激光扫描线切过表面时触发 HDR 高光灼亮
        float scanDist = abs(vWorldPos.y - uScanY);
        float scanCore = exp(-scanDist * 22.0);
        float scanHalo = exp(-scanDist * 5.5) * 0.45;
        vec3 scanColor = mix(vec3(0.38, 1.65, 1.55), vec3(1.15, 0.82, 1.85), 0.35);
        col += scanColor * (scanCore * (1.35 + uScanBoost * 1.1) + scanHalo * (0.65 + uScanBoost * 0.55));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 构建模式 0 外层微膨胀的发光全息线框骨架材质，与主体共享顶点谐波扭曲。
 */
export function createHyperTorusWireMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    wireframe: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.6 },
      uDetail: { value: 0.65 },
      uPhase: { value: 0 },
      uPointer: { value: new Vector2(0, 0) },
      uScanY: { value: -3.0 },
      uScanBoost: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying float vWave;

      ${TORUS_DISPLACE_GLSL}

      void main() {
        float waveEnergy = 0.0;
        float inflate = 0.045 + uIntensity * 0.038;
        vec3 displaced = deformHyperTorus(position, normal, uv, inflate, waveEnergy);
        vWave = waveEnergy;
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDetail;
      uniform float uScanY;
      uniform float uScanBoost;
      varying vec3 vWorldPos;
      varying float vWave;

      void main() {
        vec3 cyan = vec3(0.26, 1.35, 1.24);
        vec3 violet = vec3(0.95, 0.58, 1.48);
        vec3 col = mix(violet, cyan, vWave);

        float scanBand = exp(-abs(vWorldPos.y - uScanY) * 9.0);
        col *= (0.45 + uDetail * 0.72) + scanBand * (1.25 + uScanBoost * 1.15);

        float alpha = clamp(0.14 + uDetail * 0.26 + scanBand * 0.55, 0.0, 0.95);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 构建模式 1（量子晶格核）内部液态变形核的自定义 GLSL 谐波流体核着色器材质。
 */
export function createLiquidCoreMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.6 },
      uDetail: { value: 0.65 },
      uPhase: { value: 0 },
      uPointer: { value: new Vector2(0, 0) },
      uScanY: { value: -3.0 },
      uScanBoost: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDetail;
      uniform float uPhase;
      uniform vec2 uPointer;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vField;

      float harmonicField(vec3 p) {
        float k = 2.6 + uDetail * 5.2;
        float f1 = sin(p.x * k + uTime * 1.9 + uPhase) * cos(p.y * k - uTime * 1.4);
        float f2 = sin((p.y + p.z) * (k * 0.85) + uTime * 1.5 - uPhase * 0.6);
        float f3 = cos((p.x - p.z) * (k * 0.7) + uPointer.x * 2.4 + uPointer.y * 2.4);
        return (f1 * 0.45 + f2 * 0.35 + f3 * 0.25);
      }

      void main() {
        vec3 dir = normalize(position);
        float field = harmonicField(dir);
        float amp = 0.05 + uIntensity * 0.22;
        vec3 displaced = position + dir * (field * amp);
        vField = 0.5 + 0.5 * clamp(field, -1.0, 1.0);

        // 通过切向微扰估算变形后的平滑法线
        vec3 refUp = abs(dir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 t1 = normalize(cross(refUp, dir));
        vec3 t2 = normalize(cross(dir, t1));
        float eps = 0.04;
        vec3 p1 = normalize(dir + t1 * eps);
        vec3 p2 = normalize(dir + t2 * eps);
        vec3 d1 = p1 * (length(position) + harmonicField(p1) * amp) - displaced;
        vec3 d2 = p2 * (length(position) + harmonicField(p2) * amp) - displaced;
        vec3 smoothNrm = normalize(cross(d1, d2));

        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * smoothNrm);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIntensity;
      uniform float uScanY;
      uniform float uScanBoost;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vField;

      void main() {
        vec3 n = normalize(vWorldNormal);
        vec3 v = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(abs(dot(n, v)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.0);

        vec3 coreDark = vec3(0.09, 0.07, 0.24);
        vec3 violet = vec3(0.95, 0.48, 1.48);
        vec3 cyan = vec3(0.32, 1.48, 1.38);

        vec3 energy = mix(violet, cyan, vField);
        vec3 col = mix(coreDark, energy * 0.72, 0.35 + vField * 0.55);
        col += energy * fresnel * (1.25 + uIntensity * 0.65);

        float scanBand = exp(-abs(vWorldPos.y - uScanY) * 18.0);
        col += vec3(0.65, 1.95, 1.85) * scanBand * (1.1 + uScanBoost * 1.1);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 构建横贯整个几何体的全息激光扫描平面着色器材质，包含高亮外环、同心刻度与扫描能量薄片。
 */
export function createLaserScanMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uBoost: { value: 0 },
      uFade: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;

      void main() {
        vLocal = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBoost;
      uniform float uFade;
      varying vec2 vLocal;

      void main() {
        float r = length(vLocal);
        if (r > 2.95) discard;

        // 激光主外圈与次内圈
        float outerRing = exp(-abs(r - 2.68) * 34.0);
        float innerRing = exp(-abs(r - 1.72) * 28.0) * 0.55;

        // 细密扫描同心波与径向角度刻度
        float angle = atan(vLocal.y, vLocal.x);
        float radialTicks = smoothstep(0.92, 0.99, abs(sin(angle * 24.0))) * smoothstep(2.15, 2.68, r) * (1.0 - smoothstep(2.68, 2.86, r));
        float sweepWave = 0.5 + 0.5 * sin(r * 16.0 - uTime * 8.0);
        float sheet = (1.0 - smoothstep(0.0, 2.7, r)) * (0.08 + sweepWave * 0.08 + uBoost * 0.16);

        vec3 cyan = vec3(0.28, 1.65, 1.52);
        vec3 violet = vec3(1.12, 0.58, 1.75);
        vec3 col = mix(cyan, violet, 0.35 + 0.35 * sin(angle * 2.0 + uTime * 2.2));

        float intensity = (outerRing * (1.55 + uBoost * 1.15) + innerRing + radialTicks * 0.95 + sheet) * uFade;
        float alpha = clamp(intensity * 0.72, 0.0, 0.95);
        gl_FragColor = vec4(col * intensity, alpha);
      }
    `,
  });
}

/**
 * 为分形星轨塔的倒角金属建筑模块离线生成科幻全息反射环境贴图。
 */
export function createGeometryEnvMap(gl: WebGLRenderer): {
  envMap: Texture;
  target: WebGLRenderTarget;
  source: DataTexture;
} {
  const width = 64;
  const height = 32;
  const data = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x += 1) {
      const u = x / (width - 1);
      const idx = (y * width + x) * 4;

      let r = 16;
      let g = 18;
      let b = 38;

      const crown = Math.exp(-Math.pow((v - 0.16) * 7.0, 2));
      r += crown * 215;
      g += crown * 228;
      b += crown * 255;

      const violetRim = Math.exp(-Math.pow((v - 0.48) * 7.5, 2)) * (0.55 + 0.45 * Math.cos(u * Math.PI * 2));
      r += violetRim * 188;
      g += violetRim * 112;
      b += violetRim * 255;

      const cyanRim = Math.exp(-Math.pow((v - 0.56) * 8.0, 2)) * (0.55 - 0.45 * Math.cos(u * Math.PI * 2));
      r += cyanRim * 58;
      g += cyanRim * 242;
      b += cyanRim * 222;

      data[idx] = Math.min(255, Math.round(r));
      data[idx + 1] = Math.min(255, Math.round(g));
      data[idx + 2] = Math.min(255, Math.round(b));
      data[idx + 3] = 255;
    }
  }

  const source = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType);
  source.mapping = EquirectangularReflectionMapping;
  source.needsUpdate = true;

  const pmrem = new PMREMGenerator(gl);
  const target = pmrem.fromEquirectangular(source);
  pmrem.dispose();

  return { envMap: target.texture, target, source };
}

/**
 * 构建外围刻度星环的高对比度青/紫发光着色辅助颜色。
 */
export function makeHdrColor(hex: string, multiplier: number): Color {
  return new Color(hex).multiplyScalar(multiplier);
}
