import { LabBeacon } from "../shared/LabBeacon";

/**
 * 粒子实验室的场景入口。粒子模拟会在 M3 替换灯光挂点之后的内容。
 */
export default function ParticleScene() {
  return <LabBeacon labId="particle" />;
}
