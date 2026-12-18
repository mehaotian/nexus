import { Quaternion, Vector3 } from "three";

export const DOME_RADIUS = 3.6;
export const CORE_RADIUS = 0.54;
export const MAX_ENERGY_LINKS = 240;

export type PhysicsMode = 0 | 1 | 2;

export type RigidBody = {
  pos: Vector3;
  vel: Vector3;
  quat: Quaternion;
  angVel: Vector3;
  radius: number;
  mass: number;
  invMass: number;
  invInertia: number;
  flash: number;
  paletteIndex: 0 | 1 | 2;
  corePhase: number;
};

export type PhysicsStepParams = {
  dt: number;
  mode: PhysicsMode;
  intensity: number;
  speed: number;
  detail: number;
  reduced: boolean;
  pointerActive: boolean;
  pointerPos: Vector3;
  pointerVel: Vector3;
};

/**
 * 确定性伪随机数生成器，保证每次进入或切换画质档时刚体分布均衡且美观。
 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * 根据画质分级返回物理沙盒中的刚体数量。
 */
export function bodyCountForTier(tier: "low" | "medium" | "high"): number {
  if (tier === "high") return 88;
  if (tier === "medium") return 64;
  return 42;
}

/**
 * 纯 TypeScript 三维刚体碰撞物理引擎。采用固定子步积分与零帧内分配策略，支持三种力场与交互脉冲。
 */
export class RigidBodyWorld {
  public readonly bodies: RigidBody[] = [];

  private readonly delta = new Vector3();
  private readonly normal = new Vector3();
  private readonly relVel = new Vector3();
  private readonly tangent = new Vector3();
  private readonly swirl = new Vector3();
  private readonly axis = new Vector3();
  private readonly tempQuat = new Quaternion();

  /**
   * 构造并初始化指定数量的三维多面体刚体群。
   */
  constructor(count: number) {
    this.rebuild(count);
  }

  /**
   * 按目标数量重新生成无重叠的刚体初始分布与初速度。
   */
  public rebuild(count: number): void {
    this.bodies.length = 0;
    const rand = seededRandom(202603 + count * 97);

    for (let i = 0; i < count; i += 1) {
      const radius = 0.165 + rand() * 0.135;
      const mass = Math.max(0.08, radius * radius * radius * 28);
      const invMass = 1 / mass;
      const invInertia = 2.5 / (mass * radius * radius);

      const pos = new Vector3();
      let placed = false;
      for (let attempt = 0; attempt < 48; attempt += 1) {
        const u = rand();
        const v = rand();
        const theta = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const r = CORE_RADIUS + 0.52 + Math.pow(rand(), 0.55) * (DOME_RADIUS - CORE_RADIUS - 0.95);
        pos.set(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi) * 0.85,
          r * Math.sin(phi) * Math.sin(theta),
        );

        let overlaps = false;
        for (let j = 0; j < this.bodies.length; j += 1) {
          const other = this.bodies[j];
          const minDist = radius + other.radius + 0.06;
          if (pos.distanceToSquared(other.pos) < minDist * minDist) {
            overlaps = true;
            break;
          }
        }
        if (!overlaps) {
          placed = true;
          break;
        }
      }

      if (!placed) {
        const angle = (i / Math.max(1, count)) * Math.PI * 2;
        const ringR = 1.35 + (i % 4) * 0.45;
        pos.set(Math.cos(angle) * ringR, ((i % 5) - 2) * 0.42, Math.sin(angle) * ringR);
      }

      // 赋予轻度切向轨道初速度，入场即可看到鲜活碰撞与旋转
      const vel = new Vector3(
        -pos.z * 0.55 + (rand() - 0.5) * 1.1,
        (rand() - 0.5) * 0.9,
        pos.x * 0.55 + (rand() - 0.5) * 1.1,
      );

      const quat = new Quaternion().setFromAxisAngle(
        new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
        rand() * Math.PI * 2,
      );

      const angVel = new Vector3(
        (rand() - 0.5) * 3.2,
        (rand() - 0.5) * 3.2,
        (rand() - 0.5) * 3.2,
      );

      const paletteRoll = rand();
      const paletteIndex: 0 | 1 | 2 = paletteRoll < 0.44 ? 0 : paletteRoll < 0.74 ? 1 : 2;

      this.bodies.push({
        pos,
        vel,
        quat,
        angVel,
        radius,
        mass,
        invMass,
        invInertia,
        flash: 0.15 + rand() * 0.25,
        paletteIndex,
        corePhase: rand() * Math.PI * 2,
      });
    }
  }

  /**
   * 推进一帧刚体动力学积分、力场作用、指针斥力与碰撞解算。
   */
  public step(params: PhysicsStepParams): void {
    const { mode, intensity, speed, detail, reduced, pointerActive, pointerPos, pointerVel } = params;
    const clampedDt = Math.min(params.dt, 0.033);
    const timeScale = (0.28 + speed * 1.72) * (reduced ? 0.36 : 1.0);
    const effectiveDt = clampedDt * timeScale;
    if (effectiveDt <= 0.00001) return;

    const substeps = 2;
    const subDt = effectiveDt / substeps;
    const restitution = 0.52 + detail * 0.46;
    const bodyCount = this.bodies.length;

    for (let s = 0; s < substeps; s += 1) {
      this.applyForces(subDt, mode, intensity, pointerActive, pointerPos, pointerVel);
      this.integrate(subDt, mode);
      this.resolveBodyCollisions(restitution);
      this.resolveBoundaryCollisions(mode, restitution);
    }

    // 衰减碰撞荧光能量
    const decay = Math.exp(-clampedDt * (reduced ? 2.4 : 3.8));
    for (let i = 0; i < bodyCount; i += 1) {
      this.bodies[i].flash *= decay;
      if (this.bodies[i].flash < 0.002) this.bodies[i].flash = 0;
    }
  }

  /**
   * 从指定爆心释放剧烈的径向动能冲击波，使全体刚体获得向外与切向爆发冲量并瞬时闪亮。
   */
  public triggerShockwave(origin: Vector3, intensity: number): void {
    const power = 4.6 + intensity * 8.2;
    const swirlPower = 2.0 + intensity * 3.8;

    for (let i = 0; i < this.bodies.length; i += 1) {
      const body = this.bodies[i];
      this.delta.subVectors(body.pos, origin);
      const dist = this.delta.length();

      if (dist > 0.001) {
        this.normal.copy(this.delta).divideScalar(dist);
      } else {
        this.normal.set(Math.cos(i * 1.7), 0.35, Math.sin(i * 1.7)).normalize();
      }

      const falloff = 0.58 + 0.72 / (1 + dist * 0.42);
      body.vel.addScaledVector(this.normal, power * falloff);

      // 叠加旋涡切向冲量，使爆裂轨迹具备轨道弧度
      this.swirl.set(-this.normal.z, 0.22 * Math.sin(i), this.normal.x).normalize();
      body.vel.addScaledVector(this.swirl, swirlPower * falloff);

      // 触发剧烈翻滚自旋与全员 HDR 荧光
      body.angVel.x += (this.normal.z - this.normal.y) * (5.5 + intensity * 5.0);
      body.angVel.y += (this.normal.x + this.normal.z) * (4.5 + intensity * 4.5);
      body.angVel.z += (this.normal.y - this.normal.x) * (5.5 + intensity * 5.0);
      body.flash = Math.min(1.8, Math.max(body.flash, 1.35 + falloff * 0.35));
    }
  }

  /**
   * 在不分配新对象的前提下，收集高能或紧邻刚体对的激光能量连线顶点与 HDR 颜色。
   */
  public collectEnergyLinks(
    positions: Float32Array,
    colors: Float32Array,
    detail: number,
  ): number {
    const count = this.bodies.length;
    const maxDist = 0.88 + detail * 1.18;
    const maxDistSq = maxDist * maxDist;
    const flashGate = 0.22 + (1 - detail) * 0.38;
    let linkCount = 0;

    for (let i = 0; i < count; i += 1) {
      if (linkCount >= MAX_ENERGY_LINKS) break;
      const a = this.bodies[i];

      for (let j = i + 1; j < count; j += 1) {
        if (linkCount >= MAX_ENERGY_LINKS) break;
        const b = this.bodies[j];

        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > maxDistSq) continue;

        const sumRadius = a.radius + b.radius;
        const energy = a.flash + b.flash;
        const nearContact = distSq < sumRadius * sumRadius * 2.1;
        if (energy < flashGate && !nearContact) continue;

        const dist = Math.sqrt(distSq);
        const proximity = Math.max(0, 1 - dist / maxDist);
        const strength = Math.min(1.8, proximity * (0.45 + energy * 0.95));

        const base = linkCount * 6;
        positions[base] = a.pos.x;
        positions[base + 1] = a.pos.y;
        positions[base + 2] = a.pos.z;
        positions[base + 3] = b.pos.x;
        positions[base + 4] = b.pos.y;
        positions[base + 5] = b.pos.z;

        // 高能连线采用 HDR 电青与量子紫混合，触发全局选择性 Bloom
        const violetTint = a.paletteIndex === 2 && b.paletteIndex === 2 ? 0.55 : 0.14;
        const r = (0.28 + violetTint * 0.85) * strength;
        const g = (1.32 - violetTint * 0.38) * strength;
        const bl = (1.28 + violetTint * 0.55) * strength;

        colors[base] = r;
        colors[base + 1] = g;
        colors[base + 2] = bl;
        colors[base + 3] = r;
        colors[base + 4] = g;
        colors[base + 5] = bl;

        linkCount += 1;
      }
    }

    return linkCount;
  }

  /**
   * 依据当前物理力场模式与指针斥力球，对每个刚体施加加速度与力矩。
   */
  private applyForces(
    dt: number,
    mode: PhysicsMode,
    intensity: number,
    pointerActive: boolean,
    pointerPos: Vector3,
    pointerVel: Vector3,
  ): void {
    const repulsorRange = 1.25 + intensity * 0.55;
    const repulsorRangeSq = repulsorRange * repulsorRange;
    const swipeSpeed = Math.min(pointerVel.length(), 18);

    for (let i = 0; i < this.bodies.length; i += 1) {
      const body = this.bodies[i];
      const distSq = body.pos.lengthSq();
      const dist = Math.sqrt(distSq) + 0.0001;

      if (mode === 0) {
        // 模式 0：中心引力井（强中心黑洞吸引 + 轻度切向轨道进动，避免静滞堆叠）
        const pull = (6.8 + intensity * 18.5) / (0.68 + distSq * 0.32);
        body.vel.addScaledVector(body.pos, (-pull / dist) * dt);

        const planarLen = Math.hypot(body.pos.x, body.pos.z) + 0.001;
        const swirlAccel = (1.1 + intensity * 2.1) / (0.7 + planarLen * 0.5);
        body.vel.x += (-body.pos.z / planarLen) * swirlAccel * dt;
        body.vel.z += (body.pos.x / planarLen) * swirlAccel * dt;
      } else if (mode === 1) {
        // 模式 1：零重力漂浮（保持真空动能底噪，防止失重舱停转）
        const speedSq = body.vel.lengthSq();
        const minSpeed = 0.65 + intensity * 1.15;
        if (speedSq < minSpeed * minSpeed) {
          if (speedSq > 0.001) {
            body.vel.multiplyScalar(1 + dt * 1.4);
          } else {
            body.vel.set(Math.cos(i * 2.1), Math.sin(i * 1.3) * 0.6, Math.sin(i * 2.1)).multiplyScalar(minSpeed);
          }
        }
        // 微弱电磁涡流扰动，维持三维空间立体穿梭
        body.vel.x += Math.sin(body.pos.y * 1.4 + body.corePhase) * (0.18 + intensity * 0.45) * dt;
        body.vel.y += Math.cos(body.pos.z * 1.4 + body.corePhase) * (0.18 + intensity * 0.45) * dt;
        body.vel.z += Math.sin(body.pos.x * 1.4 + body.corePhase) * (0.18 + intensity * 0.45) * dt;
      } else {
        // 模式 2：轨道漩涡（强赤道切向旋风 + 赤道面聚束 + 环形径向束缚）
        const planarLen = Math.hypot(body.pos.x, body.pos.z) + 0.001;
        const tx = -body.pos.z / planarLen;
        const tz = body.pos.x / planarLen;

        const cyclone = (6.4 + intensity * 17.5) / (0.55 + planarLen * 0.36);
        body.vel.x += tx * cyclone * dt;
        body.vel.z += tz * cyclone * dt;

        // 将刚体拉向赤道平面形成高速旋转碰撞环
        const eqPull = 5.4 + intensity * 11.0;
        body.vel.y += (-body.pos.y * eqPull - body.vel.y * 1.65) * dt;

        // 向理想轨道半径 r≈2.15 约束
        const idealR = 2.15;
        const radialError = planarLen - idealR;
        const radialSpring = (3.6 + intensity * 6.5) * radialError;
        body.vel.x -= (body.pos.x / planarLen) * radialSpring * dt;
        body.vel.z -= (body.pos.z / planarLen) * radialSpring * dt;

        // 给刚体叠加自旋扭矩，呼应电磁旋风
        body.angVel.y += (1.2 + intensity * 2.4) * dt;
      }

      // 指针斥力/磁力干扰球：直接暴力撞开、拨动并加速旋转刚体
      if (pointerActive) {
        this.delta.subVectors(body.pos, pointerPos);
        const pDistSq = this.delta.lengthSq();
        if (pDistSq < repulsorRangeSq) {
          const pDist = Math.sqrt(pDistSq) + 0.0001;
          const falloff = 1 - pDist / repulsorRange;
          this.normal.copy(this.delta).divideScalar(pDist);

          const pushAccel = (30 + intensity * 46) * falloff * falloff;
          body.vel.addScaledVector(this.normal, pushAccel * dt);

          // 叠加指针划过的切向拨动速度，手感极度跟手
          if (swipeSpeed > 0.15) {
            body.vel.addScaledVector(pointerVel, falloff * 3.8 * dt);
          }

          // 猛烈加速旋转并点亮碰撞火花
          body.angVel.x += (this.normal.y * 14 + pointerVel.z * 1.5) * falloff * dt;
          body.angVel.y += (this.normal.z * 14 + pointerVel.x * 1.5) * falloff * dt;
          body.angVel.z += (-this.normal.x * 14 + pointerVel.y * 1.5) * falloff * dt;
          body.flash = Math.min(1.8, Math.max(body.flash, 0.55 + falloff * 1.05));
        }
      }
    }
  }

  /**
   * 执行半隐式欧拉位移、四元数姿态积分以及速度上限安全阻尼。
   */
  private integrate(dt: number, mode: PhysicsMode): void {
    const linearDrag = mode === 1 ? Math.pow(0.9992, dt * 60) : Math.pow(0.9935, dt * 60);
    const angularDrag = Math.pow(0.992, dt * 60);
    const maxSpeed = 12.5;
    const maxAngSpeed = 14.0;

    for (let i = 0; i < this.bodies.length; i += 1) {
      const body = this.bodies[i];
      body.vel.multiplyScalar(linearDrag);
      body.angVel.multiplyScalar(angularDrag);

      const speedSq = body.vel.lengthSq();
      if (speedSq > maxSpeed * maxSpeed) {
        body.vel.multiplyScalar(maxSpeed / Math.sqrt(speedSq));
      }

      const angSq = body.angVel.lengthSq();
      if (angSq > maxAngSpeed * maxAngSpeed) {
        body.angVel.multiplyScalar(maxAngSpeed / Math.sqrt(angSq));
      }

      body.pos.addScaledVector(body.vel, dt);

      const angSpeed = Math.sqrt(body.angVel.lengthSq());
      if (angSpeed > 0.0001) {
        this.axis.copy(body.angVel).divideScalar(angSpeed);
        this.tempQuat.setFromAxisAngle(this.axis, angSpeed * dt);
        body.quat.premultiply(this.tempQuat).normalize();
      }
    }
  }

  /**
   * 解算两两刚体之间的弹性碰撞冲量、穿透修正、切向自旋转移与 HDR 碰撞火花。
   */
  private resolveBodyCollisions(restitution: number): void {
    const count = this.bodies.length;

    for (let i = 0; i < count; i += 1) {
      const a = this.bodies[i];
      for (let j = i + 1; j < count; j += 1) {
        const b = this.bodies[j];

        this.delta.subVectors(b.pos, a.pos);
        const minDist = a.radius + b.radius;
        const distSq = this.delta.lengthSq();
        if (distSq >= minDist * minDist) continue;

        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          this.normal.copy(this.delta).divideScalar(dist);
        } else {
          this.normal.set(1, 0, 0);
        }

        const invMassSum = a.invMass + b.invMass;
        const penetration = minDist - dist;
        const correction = (penetration / invMassSum) * 0.82;
        a.pos.addScaledVector(this.normal, -correction * a.invMass);
        b.pos.addScaledVector(this.normal, correction * b.invMass);

        this.relVel.subVectors(b.vel, a.vel);
        const velAlongNormal = this.relVel.dot(this.normal);
        if (velAlongNormal > 0) continue;

        const impulseMag = (-(1 + restitution) * velAlongNormal) / invMassSum;
        a.vel.addScaledVector(this.normal, -impulseMag * a.invMass);
        b.vel.addScaledVector(this.normal, impulseMag * b.invMass);

        // 切向相对滑移转化为碰撞自旋，增强多面体翻滚真实感
        this.tangent.copy(this.relVel).addScaledVector(this.normal, -velAlongNormal);
        const tanLen = this.tangent.length();
        if (tanLen > 0.001) {
          this.tangent.divideScalar(tanLen);
          const frictionImpulse = Math.min(tanLen / invMassSum, impulseMag * 0.24);
          a.vel.addScaledVector(this.tangent, frictionImpulse * a.invMass * 0.5);
          b.vel.addScaledVector(this.tangent, -frictionImpulse * b.invMass * 0.5);

          this.axis.crossVectors(this.normal, this.tangent);
          a.angVel.addScaledVector(this.axis, frictionImpulse * a.radius * a.invInertia * 0.48);
          b.angVel.addScaledVector(this.axis, frictionImpulse * b.radius * b.invInertia * 0.48);
        }

        // 碰撞瞬时点亮能量晶核
        const impact = Math.abs(velAlongNormal);
        if (impact > 0.45) {
          const spark = Math.min(1.75, 0.35 + impact * 0.34);
          if (spark > a.flash) a.flash = spark;
          if (spark > b.flash) b.flash = spark;
        }
      }
    }
  }

  /**
   * 解算刚体与半径 3.6 约束穹顶内壁以及中央引力核球体的弹性碰撞。
   */
  private resolveBoundaryCollisions(mode: PhysicsMode, restitution: number): void {
    const coreEnabled = mode !== 1;
    const activeCoreRadius = mode === 0 ? CORE_RADIUS + 0.04 : CORE_RADIUS;

    for (let i = 0; i < this.bodies.length; i += 1) {
      const body = this.bodies[i];
      const dist = body.pos.length();
      const maxR = DOME_RADIUS - body.radius;

      // 约束穹顶球壳边界碰撞
      if (dist > maxR && dist > 0.0001) {
        this.normal.copy(body.pos).divideScalar(dist);
        body.pos.copy(this.normal).multiplyScalar(maxR);

        const vn = body.vel.dot(this.normal);
        if (vn > 0) {
          body.vel.addScaledVector(this.normal, -(1 + restitution) * vn);
          // 撞击穹顶壁施加轻度翻滚与碰撞闪光
          this.axis.crossVectors(this.normal, body.vel);
          body.angVel.addScaledVector(this.axis, 0.35);

          if (vn > 0.5) {
            const wallSpark = Math.min(1.65, 0.32 + vn * 0.32);
            if (wallSpark > body.flash) body.flash = wallSpark;
          }
        }
      }

      // 中央引力核球碰撞（防止刚体坍缩进原点，在引力井与漩涡模式下产生绚丽弹射）
      if (coreEnabled) {
        const minCoreDist = activeCoreRadius + body.radius;
        if (dist < minCoreDist) {
          if (dist > 0.0001) {
            this.normal.copy(body.pos).divideScalar(dist);
          } else {
            this.normal.set(0, 1, 0);
          }
          body.pos.copy(this.normal).multiplyScalar(minCoreDist);

          const vn = body.vel.dot(this.normal);
          if (vn < 0) {
            const boost = mode === 0 ? 1.06 : 1.0;
            body.vel.addScaledVector(this.normal, -(1 + restitution * boost) * vn);
            // 引力井弹射：给核球碰撞额外微小切向踢动，保持高能轨道活力
            if (mode === 0 && Math.abs(vn) < 1.2) {
              body.vel.addScaledVector(this.normal, 0.9);
            }
            const coreSpark = Math.min(1.75, 0.48 + Math.abs(vn) * 0.36);
            if (coreSpark > body.flash) body.flash = coreSpark;
          }
        }
      }
    }
  }
}
