import { BufferAttribute, BufferGeometry } from "three";

export type ParticleFormationBuffers = {
  geometry: BufferGeometry;
  count: number;
};

/**
 * 确定性伪随机数发生器，保证各画质档位下的星云与奇点分布均匀稳定。
 */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 近似高斯分布采样，用于构建自然的星系核球与旋臂弥散厚度。
 */
function sampleGaussian(rand: () => number): number {
  const u1 = Math.max(rand(), 1e-6);
  const u2 = rand();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(Math.PI * 2.0 * u2);
}

/**
 * 洛伦兹混沌系统的微分方程右端项。
 */
function lorenzDerivative(x: number, y: number, z: number): [number, number, number] {
  const sigma = 10.0;
  const rho = 28.0;
  const beta = 8.0 / 3.0;
  return [sigma * (y - x), x * (rho - z) - y, x * y - beta * z];
}

/**
 * 四阶龙格-库塔积分推进洛伦兹轨迹，确保流线平滑不发散。
 */
function stepLorenzRK4(x: number, y: number, z: number, dt: number): [number, number, number] {
  const [k1x, k1y, k1z] = lorenzDerivative(x, y, z);
  const [k2x, k2y, k2z] = lorenzDerivative(x + 0.5 * dt * k1x, y + 0.5 * dt * k1y, z + 0.5 * dt * k1z);
  const [k3x, k3y, k3z] = lorenzDerivative(x + 0.5 * dt * k2x, y + 0.5 * dt * k2y, z + 0.5 * dt * k2z);
  const [k4x, k4y, k4z] = lorenzDerivative(x + dt * k3x, y + dt * k3y, z + dt * k3z);
  return [
    x + (dt / 6.0) * (k1x + 2.0 * k2x + 2.0 * k3x + k4x),
    y + (dt / 6.0) * (k1y + 2.0 * k2y + 2.0 * k3y + k4y),
    z + (dt / 6.0) * (k1z + 2.0 * k2z + 2.0 * k3z + k4z),
  ];
}

/**
 * 预计算多条洛伦兹与超混沌流线点云及切向量，用于 GPU 端丝带流动。
 */
function buildLorenzField(count: number, rand: () => number): { positions: Float32Array; tangents: Float32Array; phases: Float32Array } {
  const positions = new Float32Array(count * 3);
  const tangents = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  const ribbonCount = 10;
  const perRibbon = Math.ceil(count / ribbonCount);
  const scale = 0.148;
  const zOffset = 25.5;
  let cursor = 0;

  for (let r = 0; r < ribbonCount && cursor < count; r += 1) {
    let x = 0.6 + (r - ribbonCount * 0.5) * 0.42;
    let y = 0.8 + (rand() - 0.5) * 0.8;
    let z = 18.0 + (r % 4) * 2.1;

    // 预热积分让轨迹稳定落入双翼奇异吸引子流形
    for (let burn = 0; burn < 420; burn += 1) {
      [x, y, z] = stepLorenzRK4(x, y, z, 0.0045);
    }

    const steps = Math.min(perRibbon, count - cursor);
    for (let s = 0; s < steps; s += 1) {
      [x, y, z] = stepLorenzRK4(x, y, z, 0.0038);
      const [dx, dy, dz] = lorenzDerivative(x, y, z);
      const invLen = 1.0 / Math.max(Math.hypot(dx, dy, dz), 1e-4);

      const t = s / Math.max(steps - 1, 1);
      const i3 = cursor * 3;
      const spread = 0.045 + (r % 3) * 0.018;

      // 映射到视觉更舒展的双翼三维朝向（X 横展、Y 上扬、Z 纵深）
      const px = x * scale + sampleGaussian(rand) * spread;
      const py = (z - zOffset) * scale * 0.96 + sampleGaussian(rand) * spread;
      const pz = y * scale * 0.88 + sampleGaussian(rand) * spread;

      positions[i3] = px;
      positions[i3 + 1] = py;
      positions[i3 + 2] = pz;

      tangents[i3] = dx * invLen;
      tangents[i3 + 1] = dz * invLen;
      tangents[i3 + 2] = dy * invLen;

      phases[cursor] = t;
      cursor += 1;
    }
  }

  return { positions, tangents, phases };
}

/**
 * 一次性生成三种宇宙形态的 GPU 顶点属性，供顶点着色器零卡顿混合变形。
 */
export function buildParticleFormationBuffers(count: number): ParticleFormationBuffers {
  const rand = createSeededRandom(20260101 + count);

  const aPosGalaxy = new Float32Array(count * 3);
  const aPosSingularity = new Float32Array(count * 3);
  const aMeta = new Float32Array(count * 4);

  const lorenz = buildLorenzField(count, rand);

  const coreThreshold = Math.floor(count * 0.16);
  const diskThreshold = Math.floor(count * 0.78);

  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    const i4 = i * 4;

    if (i < coreThreshold) {
      // --- 形态 0：星系核心核球 ---
      const coreR = Math.pow(rand(), 1.65) * 1.15 + 0.04;
      const theta = rand() * Math.PI * 2.0;
      const phi = Math.acos(2.0 * rand() - 1.0);
      aPosGalaxy[i3] = coreR * Math.sin(phi) * Math.cos(theta);
      aPosGalaxy[i3 + 1] = coreR * Math.cos(phi) * 0.56;
      aPosGalaxy[i3 + 2] = coreR * Math.sin(phi) * Math.sin(theta);

      // --- 形态 1：黑洞高亮光子环 + 引力透镜上下光弧 ---
      const photonAngle = rand() * Math.PI * 2.0;
      const isLensedArc = rand() < 0.34;
      if (isLensedArc) {
        // 引力透镜弯曲形成的上下极光环
        const arcR = 1.04 + Math.abs(sampleGaussian(rand)) * 0.11;
        aPosSingularity[i3] = Math.cos(photonAngle) * arcR;
        aPosSingularity[i3 + 1] = Math.sin(photonAngle) * arcR;
        aPosSingularity[i3 + 2] = sampleGaussian(rand) * 0.08;
      } else {
        // 赤道面锐利光子环
        const ringR = 0.98 + Math.abs(sampleGaussian(rand)) * 0.14;
        aPosSingularity[i3] = Math.cos(photonAngle) * ringR;
        aPosSingularity[i3 + 1] = sampleGaussian(rand) * 0.055;
        aPosSingularity[i3 + 2] = Math.sin(photonAngle) * ringR;
      }

      aMeta[i4] = rand() * 0.28; // 偏星核白与高能青
      aMeta[i4 + 1] = 0.95 + rand() * 1.05;
      aMeta[i4 + 2] = lorenz.phases[i];
      aMeta[i4 + 3] = 0.0; // 核心/光子环角色
    } else if (i < diskThreshold) {
      // --- 形态 0：四旋臂对数螺旋星系 + 立体波浪盘面 ---
      const armIndex = i % 4;
      const u = rand();
      const radius = 0.36 + Math.pow(u, 1.15) * 4.45;
      const spiralWind = Math.log(radius + 0.42) * 3.18;
      const armBase = (armIndex * Math.PI) * 0.5 + spiralWind;
      const angularScatter = sampleGaussian(rand) * (0.075 + 0.082 * (radius / 4.6));
      const angle = armBase + angularScatter;

      const radialJitter = sampleGaussian(rand) * (0.06 + radius * 0.032);
      const finalR = Math.max(0.26, radius + radialJitter);
      const waveY = Math.sin(angle * 2.0 - finalR * 1.15) * 0.18 * Math.min(finalR * 0.35, 1.0);
      const diskThickness = (0.22 / (0.72 + finalR * 0.52)) + 0.035;

      aPosGalaxy[i3] = Math.cos(angle) * finalR;
      aPosGalaxy[i3 + 1] = waveY + sampleGaussian(rand) * diskThickness;
      aPosGalaxy[i3 + 2] = Math.sin(angle) * finalR;

      // --- 形态 1：相对论吸积盘（在本地 XZ 平面，顶点着色器统一倾斜与旋转） ---
      const accU = rand();
      const accR = 1.16 + Math.pow(accU, 1.55) * 3.85;
      const accAngle = rand() * Math.PI * 2.0;
      const accHeight = sampleGaussian(rand) * (0.032 + (accR - 1.1) * 0.038);

      aPosSingularity[i3] = Math.cos(accAngle) * accR;
      aPosSingularity[i3 + 1] = accHeight;
      aPosSingularity[i3 + 2] = Math.sin(accAngle) * accR;

      aMeta[i4] = 0.18 + Math.min(finalR / 5.2, 1.0) * 0.68 + (rand() - 0.5) * 0.14;
      aMeta[i4 + 1] = 0.58 + rand() * 0.92;
      aMeta[i4 + 2] = lorenz.phases[i];
      aMeta[i4 + 3] = 0.5; // 主盘面/旋臂角色
    } else {
      // --- 形态 0：外围深空星尘晕 ---
      const haloR = 1.6 + Math.pow(rand(), 0.72) * 4.2;
      const haloTheta = rand() * Math.PI * 2.0;
      const haloPhi = Math.acos(2.0 * rand() - 1.0);
      aPosGalaxy[i3] = haloR * Math.sin(haloPhi) * Math.cos(haloTheta);
      aPosGalaxy[i3 + 1] = haloR * Math.cos(haloPhi) * 0.68;
      aPosGalaxy[i3 + 2] = haloR * Math.sin(haloPhi) * Math.sin(haloTheta);

      // --- 形态 1：上下两极相对论高能喷流（螺旋准直束） ---
      const poleSign = i % 2 === 0 ? 1.0 : -1.0;
      const jetProgress = rand(); // 0..1 沿喷流长度分布
      const jetY = poleSign * (0.98 + jetProgress * 4.15);
      const beamRadius = (0.055 + Math.pow(jetProgress, 1.35) * 0.42) * (0.35 + rand() * 0.85);
      const helixAngle = jetProgress * 11.5 + rand() * Math.PI * 2.0;

      aPosSingularity[i3] = Math.cos(helixAngle) * beamRadius;
      aPosSingularity[i3 + 1] = jetY;
      aPosSingularity[i3 + 2] = Math.sin(helixAngle) * beamRadius;

      aMeta[i4] = 0.55 + rand() * 0.45; // 偏电蓝与量子紫
      aMeta[i4 + 1] = 0.62 + rand() * 1.05;
      aMeta[i4 + 2] = jetProgress;
      aMeta[i4 + 3] = 1.0; // 喷流/外晕角色
    }
  }

  const geometry = new BufferGeometry();
  // Three.js 需要 position 作为主属性，同步放入星系初始坐标并关闭视锥剔除
  geometry.setAttribute("position", new BufferAttribute(aPosGalaxy, 3));
  geometry.setAttribute("aPosGalaxy", new BufferAttribute(aPosGalaxy, 3));
  geometry.setAttribute("aPosSingularity", new BufferAttribute(aPosSingularity, 3));
  geometry.setAttribute("aPosAttractor", new BufferAttribute(lorenz.positions, 3));
  geometry.setAttribute("aAttractorTangent", new BufferAttribute(lorenz.tangents, 3));
  geometry.setAttribute("aMeta", new BufferAttribute(aMeta, 4));

  return { geometry, count };
}
